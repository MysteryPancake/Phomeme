// Shifts parts of a recording without finding the pitch of the rest, which would be slow for long ones.
// Whatever has been searched is remembered, so nothing is searched twice, and parts which share some of the recording share its peaks

import { cropChains, cropParts, findMethod, joinChains, MARGIN } from "./Detection.js";
import { createMarks, findRelease, Kind } from "./PitchMarks.js";
import { prepareMono, renderMarks } from "./Psola.js";
import { measureVoice, VoiceAudio } from "./VoiceAudio.js";

// Seconds to search on each side of what's used. Grains reach outside it, and it leaves room for making a clip slightly longer.
// Detection looks even further, by its margin, but the peaks out there aren't reliable enough to keep
export const PADDING = 0.1;

// Seconds. A shorter piece might only have one peak, which has no pitch, so some of what's beside it is searched again too
const SHORTEST = 0.1;

// Seconds to add at once to what was already searched. Dragging the edge of a clip needs slightly more each time, and
// tiny pieces have too little sound to agree on which bump of each period is the peak
const GROWTH = 0.5;

const MOST_MARKS = 50; // Parts to remember the marks of

// Which samples are needed to render some of a recording, as { first, last }
export function getNeeded(start, end, length, sampleRate) {
	const reach = Math.ceil((PADDING + GROWTH + SHORTEST + MARGIN) * sampleRate);
	return { first: Math.max(0, start - reach), last: Math.min(length, end + reach) };
}

export class VoiceRegions {
	// Needs the whole recording to measure it, but doesn't keep it
	constructor(channels, sampleRate) {
		const mono = prepareMono(channels);
		this.sampleRate = sampleRate;
		this.length = channels[0].length;
		this.offset = mono.offset;
		this.measurements = measureVoice(mono.samples, sampleRate);
		this.marks = new Map(); // Marks by the part they're for and its detection, until anything else is searched
		this.searches = new Map(); // What was searched with each detection settings, see getSearched
	}

	// Everything searched with some settings, as { start, end, chains }. They're sorted by time, and never touch or overlap
	getSearched(settings) {
		return this.searches.get(JSON.stringify(settings)) || [];
	}

	// The channels only have the samples from getNeeded, beginning at "first". The start and end are whole samples in the recording.
	// The detection is a list of parts, see cropParts in Detection.js. The other settings are in renderDefaults
	// A pitch function gets positions in the recording. The last result can be given as "before", see renderMarks in Psola.js
	render(channels, first, { detection = [], ...settings }, before = null) {
		const { start, end, pitch = 1 } = settings;
		const padding = Math.ceil(PADDING * this.sampleRate);
		const from = Math.max(0, start - padding);
		const to = Math.min(this.length, end + padding);
		const crop = (samples) => samples.subarray(from - first, to - first);
		const key = JSON.stringify([from, to, detection]);
		if (!this.marks.has(key)) {
			const mono = prepareMono(channels, this.offset).samples;
			const chains = this.findChains(mono, first, from, to, detection).map((chain) => chain.map((peak) => peak - from));
			if (this.marks.size >= MOST_MARKS) this.marks.clear();
			this.marks.set(key, createMarks(crop(mono), this.sampleRate, chains, this.measurements.loudness));
		}
		const marks = this.marks.get(key);
		return renderMarks(channels.map(crop), marks, { ...settings, pitch: typeof pitch === "function" ? (position, original) => pitch(position + from, original) : pitch, start: start - from, end: end - from }, before);
	}

	// The pitch at every peak between two samples, as { times, pitches, silence, bursts } in seconds and Hz. The channels are the same as for rendering.
	// It looks further on both sides, as a short piece might only have one peak, which has no pitch without those beside it
	findPitch(channels, first, { start, end, detection = [] }) {
		const padding = Math.ceil(PADDING * this.sampleRate);
		const mono = prepareMono(channels, this.offset).samples;
		const times = [];
		const pitches = [];
		const chains = this.findChains(mono, first, Math.max(0, start - padding), Math.min(this.length, end + padding), detection);
		for (const chain of chains) {
			chain.forEach((peak, i) => {
				if (peak < start || peak >= end) return;
				const [before, after] = [Math.max(0, i - 1), Math.min(chain.length - 1, i + 1)];
				times.push(peak / this.sampleRate);
				pitches.push((after - before) * this.sampleRate / (chain[after] - chain[before]));
			});
		}
		// Keep runs of recorded silence for timing, including those before the first and after the last peak.
		const samples = mono.subarray(start - first, end - first);
		// Removing the recording's DC offset can turn digital silence into a nonzero constant.
		// This mono buffer belongs to this search only. Rendering still uses the original samples.
		for (let i = 0; i < samples.length; i++) {
			if (Math.abs(samples[i] + this.offset) < 1e-7) samples[i] = 0;
		}
		const loudness = Math.max(1e-6, this.measurements.loudness);
		const { positions, kinds } = createMarks(samples, this.sampleRate, chains.map((chain) => chain.map((peak) => peak - start)), loudness);
		const silence = [];
		const bursts = [];
		for (let i = 0; i < kinds.length; i++) {
			if (kinds[i] === Kind.NOISE && kinds[i - 1] === Kind.VOICED) {
				const release = findRelease(samples, this.sampleRate, positions[i], loudness);
				if (release !== null) bursts.push((start + release) / this.sampleRate);
			}
			if (kinds[i] === Kind.BURST && kinds[i - 1] !== Kind.BURST) bursts.push((start + positions[i]) / this.sampleRate);
			if (kinds[i] !== Kind.SILENCE) continue;
			const from = positions[i];
			while (kinds[i + 1] === Kind.SILENCE) i++;
			silence.push({ start: (start + from) / this.sampleRate, end: (start + positions[i + 1]) / this.sampleRate });
		}
		return { times, pitches, silence, bursts };
	}

	// The peaks between two positions, where each part can have its own settings
	findChains(mono, first, from, to, detection) {
		const chains = [];
		for (const { start, end, settings } of cropParts(detection, from, to)) {
			cropChains(this.search(mono, first, start, end, settings), start, end).forEach((chain, i) => {
				if (i === 0 && chains.length > 0 && joinChains(chains[chains.length - 1], chain)) return;
				chains.push(chain);
			});
		}
		return chains;
	}

	// Searches between two positions, if it hasn't been already. Returns the chains of everything joined to it
	search(mono, first, from, to, settings) {
		let searched = this.getSearched(settings);
		let position = from;
		const missing = [];
		for (const { start, end } of searched) {
			if (end <= position) continue;
			if (start >= to) break;
			if (start > position) missing.push({ start: position, end: start });
			position = end;
		}
		if (position < to) missing.push({ start: position, end: to });
		const shortest = SHORTEST * this.sampleRate;
		for (const gap of missing) {
			let { start, end } = this.grow(gap, searched);
			if (end - start < shortest) {
				[start, end] = [Math.max(from, Math.floor(start - shortest)), Math.min(to, Math.ceil(end + shortest))];
				searched = cutOut(searched, start, end);
			}
			searched.push({ start: start, end: end, chains: this.detect(mono, first, start, end, settings) });
		}
		if (missing.length > 0) {
			this.marks.clear();
			searched = join(searched);
			this.searches.set(JSON.stringify(settings), searched);
		}
		const found = searched.find((part) => part.start <= from && part.end >= to);
		return found ? found.chains : [];
	}

	// Makes a missing piece longer if it's beside something which was searched, without reaching the next one
	grow({ start, end }, searched) {
		const growth = Math.ceil(GROWTH * this.sampleRate);
		const shortest = SHORTEST * this.sampleRate;
		const before = Math.max(0, ...searched.filter((part) => part.end <= start).map((part) => part.end));
		const after = Math.min(this.length, ...searched.filter((part) => part.start >= end).map((part) => part.start));
		const isAfter = searched.some((part) => part.end === start);
		const isBefore = searched.some((part) => part.start === end);
		const grown = { start: isBefore ? Math.max(before, Math.min(start, end - growth)) : start, end: isAfter ? Math.min(after, Math.max(end, start + growth)) : end };
		// Don't leave a tiny piece for next time
		if (isBefore && grown.start - before < shortest) grown.start = before;
		if (isAfter && after - grown.end < shortest) grown.end = after;
		return grown;
	}

	detect(mono, first, start, end, settings) {
		const margin = Math.ceil(MARGIN * this.sampleRate);
		const from = Math.max(first, start - margin);
		const audio = new VoiceAudio(mono.subarray(from - first, end + margin - first), this.sampleRate, this.measurements);
		const chains = findMethod(settings.method).find(audio, settings);
		return cropChains(chains.map((chain) => chain.map((peak) => peak + from)), start, end);
	}
}

// What was searched, without anything between two positions
function cutOut(searched, start, end) {
	return searched.flatMap((part) => [[part.start, Math.min(part.end, start)], [Math.max(part.start, end), part.end]]
		.filter(([from, to]) => to > from).map(([from, to]) => ({ start: from, end: to, chains: cropChains(part.chains, from, to) })));
}

// Parts which touch become one
function join(searched) {
	const joined = [];
	for (const part of searched.sort((a, b) => a.start - b.start)) {
		const last = joined[joined.length - 1];
		if (!last || last.end < part.start) {
			joined.push(part);
			continue;
		}
		const [before, after] = [last.chains[last.chains.length - 1], part.chains[0]];
		const isJoined = before && after && joinChains(before, after);
		last.chains.push(...(isJoined ? part.chains.slice(1) : part.chains));
		last.end = part.end;
	}
	return joined;
}
