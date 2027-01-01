// Shifts parts of a recording without finding the pitch of the rest, which would be slow for long ones.
// Whatever has been searched is remembered, so nothing is searched twice, and parts which share some of the recording share its peaks

import { cropChains, cropParts, findMethod, joinChains, MARGIN } from "./Detection.js";
import { createMarks } from "./PitchMarks.js";
import { prepareMono, renderMarks } from "./Psola.js";
import { measureVoice, VoiceAudio } from "./VoiceAudio.js";

// Seconds to search on each side of what's used. Grains reach outside it, and it leaves room for making a clip slightly longer.
// Detection looks even further, by its margin, but the peaks out there aren't reliable enough to keep
export const PADDING = 0.1;

// Seconds. A shorter piece might only have one peak, which has no pitch, so some of what's beside it is searched again too
const SHORTEST = 0.1;

// Which samples are needed to render some of a recording, as { first, last }
export function getNeeded(start, end, length, sampleRate) {
	const reach = Math.ceil((PADDING + MARGIN) * sampleRate);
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
		this.searches = new Map(); // What was searched with each detection settings, see getSearched
	}

	// Everything searched with some settings, as { start, end, chains }. They're sorted by time, and never touch or overlap
	getSearched(settings) {
		return this.searches.get(JSON.stringify(settings)) || [];
	}

	// The channels only have the samples from getNeeded, beginning at "first". The start and end are whole samples in the recording.
	// The detection is a list of parts, see cropParts in Detection.js. The other settings are in renderDefaults
	render(channels, first, { detection = [], ...settings }) {
		const { start, end } = settings;
		const padding = Math.ceil(PADDING * this.sampleRate);
		const from = Math.max(0, start - padding);
		const to = Math.min(this.length, end + padding);
		const mono = prepareMono(channels, this.offset).samples;
		const chains = this.findChains(mono, first, from, to, detection).map((chain) => chain.map((peak) => peak - from));
		const crop = (samples) => samples.subarray(from - first, to - first);
		const marks = createMarks(crop(mono), this.sampleRate, chains, this.measurements.loudness);
		return renderMarks(channels.map(crop), marks, { ...settings, start: start - from, end: end - from });
	}

	// The pitch at every peak between two samples, as { times, pitches } in seconds and Hz. The channels are the same as for rendering
	findPitch(channels, first, { start, end, detection = [] }) {
		const mono = prepareMono(channels, this.offset).samples;
		const times = [];
		const pitches = [];
		for (const chain of this.findChains(mono, first, start, end, detection)) {
			chain.forEach((peak, i) => {
				const [before, after] = [Math.max(0, i - 1), Math.min(chain.length - 1, i + 1)];
				times.push(peak / this.sampleRate);
				pitches.push((after - before) * this.sampleRate / (chain[after] - chain[before]));
			});
		}
		return { times: times, pitches: pitches };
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
		for (let { start, end } of missing) {
			const shortest = SHORTEST * this.sampleRate;
			if (end - start < shortest) {
				[start, end] = [Math.max(from, Math.floor(start - shortest)), Math.min(to, Math.ceil(end + shortest))];
				searched = cutOut(searched, start, end);
			}
			searched.push({ start: start, end: end, chains: this.detect(mono, first, start, end, settings) });
		}
		if (missing.length > 0) {
			searched = join(searched);
			this.searches.set(JSON.stringify(settings), searched);
		}
		const found = searched.find((part) => part.start <= from && part.end >= to);
		return found ? found.chains : [];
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
