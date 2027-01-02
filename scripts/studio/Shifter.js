// Makes the sound of clips whose pitch or length was changed, in a worker. Each is made before it's played, and remembered.
// Only the parts of a recording which clips use are searched for their pitch, see VoiceRegions.js

import { clipEnd, getSound, getSourceEnd, getStretch, canRenderTogether, isShifted, soundKey } from "./Clips.js";
import { findEdges, findFades, getReach } from "./Crossfades.js";
import { Peaks } from "./Peaks.js";
import { recall } from "./Remembered.js";
import { renderDefaults } from "../psola/Psola.js";
import { getDetection } from "./VoiceWorker.js";

const LIMIT = 256 * 1024 * 1024; // Bytes of sound to remember, besides what the session on screen uses

// Clips which carry straight on from each other are made as one piece, so splitting a clip can't be heard. Returns a Map of clip IDs to
// { audio, start, end, isReversed, at }, and everything from getSound in Clips.js. The start and end are in the recording, and "at" is when it begins in the project.
// Different rates add "stretches" in recording order, including unchanged spans at their original speed.
// Runs are slightly longer than their clips where a sentence joins them to something else, see Crossfades.js
export function findRuns(state) {
	return recall(state, findAllRuns);
}

function findAllRuns(state) {
	const runs = new Map();
	const groups = new Map(state.groups.map((group) => [group.id, group.files.audio]));
	const last = new Map(); // The last run on each track with the same recording and settings
	if (!state.clips.some(isShifted)) return runs;
	const edges = findEdges(findFades(state));
	const clips = state.clips.filter((clip) => groups.get(clip.group) && (!clip.kind || clip.kind === "audio"));
	const chains = [];
	for (const clip of clips.sort((a, b) => a.start - b.start)) {
		const key = clip.track + " " + soundKey(clip);
		let chain = last.get(key);
		const before = chain?.at(-1);
		if (!before || !canRenderTogether(before, clip)) {
			chain = [];
			chains.push(chain);
			last.set(key, chain);
		}
		chain.push(clip);
	}
	for (const chain of chains) {
		if (!chain.some(isShifted)) continue;
		const first = chain[0];
		const at = getReach(first, edges).start;
		// PSOLA always reads forward. Reversal happens after the entire render.
		if (first.reversed) chain.reverse();
		const stretches = [];
		for (const clip of chain) {
			const reach = getReach(clip, edges);
			const stretch = getStretch(clip);
			const earlier = (clip.start - reach.start) / stretch;
			const later = (reach.end - clipEnd(clip)) / stretch;
			const start = clip.offset - (clip.reversed ? later : earlier);
			const end = getSourceEnd(clip) + (clip.reversed ? earlier : later);
			const previous = stretches.at(-1);
			if (previous && previous.stretch === stretch) previous.end = end;
			else stretches.push({ start: previous ? previous.end : start, end, stretch });
		}
		const run = { audio: groups.get(first.group), ...getSound(first), isReversed: Boolean(first.reversed), start: stretches[0].start, end: stretches.at(-1).end, at };
		if (stretches.length > 1) run.stretches = stretches;
		for (const clip of chain) runs.set(clip.id, run);
	}
	return runs;
}

export class Shifter {
	// The voices are a VoiceWorker
	constructor(library, voices, limit = LIMIT) {
		this.library = library;
		this.voices = voices;
		this.limit = limit;
		this.onMade = () => {}; // Called after each sound
		this.onReady = () => {}; // Called once everything waiting has been made
		this.onProblem = () => {}; // Gets the audio file and why it couldn't be
		this.made = new Map(); // Finished sounds by key, or null if they failed. Those used longest ago are first
		this.marks = new WeakMap(); // Which samples of finished sounds have a peak of the voice
		this.reaches = new WeakMap(); // How far the PSOLA window around each of those goes, as [left, right]
		this.peaks = new WeakMap(); // Summaries of finished sounds for drawing, made once they're needed
		this.interpolation = renderDefaults.interpolation; // For playing. Exports have their own
		this.keys = new WeakMap(); // The last key of each run, as { key, source, sampleRate, detection, interpolation }
		this.queue = new Map(); // { file, run, place, interpolation, isKept }, by key. The place is its position out of every run. Anything an export needs is kept, even if the session changes
		this.current = null; // The key being made
		this.lastPlace = -1; // Of the last one to be started
		this.exporting = new Map(); // States which are being prepared to their interpolation, so their sounds aren't forgotten before they're used
		this.waiting = []; // What to call after each one
	}

	// Everything which affects the sound, or null if the recording isn't loaded. Every draw asks for these, so the last one is remembered
	getKey(run, interpolation = this.interpolation) {
		const file = this.library.get(run.audio);
		if (!file || !file.buffer) return null;
		const { sampleRate } = file.buffer;
		const source = this.voices.getSource(file);
		const { detection } = file;
		const last = this.keys.get(run);
		if (last && last.source === source && last.sampleRate === sampleRate && last.detection === detection && last.interpolation === interpolation) return last.key;
		const key = this.createKey(run, file, source, sampleRate, interpolation);
		this.keys.set(run, { key, source, sampleRate, detection, interpolation });
		return key;
	}

	createKey({ audio, start, end, at, ...settings }, file, source, sampleRate, interpolation) {
		const rounded = Object.values(settings).map((value) => typeof value === "number" ? value.toFixed(9) : value);
		return JSON.stringify([source, Math.round(start * sampleRate), Math.round(end * sampleRate), ...rounded, interpolation, getDetection(file, start, end)]);
	}

	// An audio buffer, or null if it isn't ready
	find(run, interpolation = this.interpolation) {
		return this.made.get(this.getKey(run, interpolation)) || null;
	}

	// If a key is waiting or being made
	isComing(key) {
		return key === this.current || this.queue.has(key);
	}

	getMarks(sound) {
		return this.marks.get(sound);
	}

	getReaches(sound) {
		return this.reaches.get(sound);
	}

	getPeaks(sound) {
		if (!this.peaks.has(sound)) {
			this.peaks.set(sound, new Peaks(Array.from({ length: sound.numberOfChannels }, (_, i) => sound.getChannelData(i))));
		}
		return this.peaks.get(sound);
	}

	// The runs which can still be made, by key
	getMissing(state, interpolation = this.interpolation) {
		const missing = new Map();
		[...new Set(findRuns(state).values())].forEach((run, i) => {
			const key = this.getKey(run, interpolation);
			if (key !== null && !this.made.has(key)) missing.set(key, { file: this.library.get(run.audio), run: run, place: i, interpolation: interpolation });
		});
		return missing;
	}

	isReady(state) {
		return this.getMissing(state).size === 0;
	}

	countReady(state) {
		return [...findRuns(state).values()].filter((run) => this.find(run)).length;
	}

	// Call this after anything changes. What's no longer needed isn't made, so while dragging it skips to the latest
	update(state) {
		const missing = this.getMissing(state);
		for (const [key, { isKept }] of this.queue) {
			if (!isKept && !missing.has(key)) this.queue.delete(key);
		}
		for (const [key, job] of missing) {
			if (key !== this.current && !this.queue.has(key)) this.queue.set(key, job);
		}
		this.trim(state);
		this.next();
	}

	// Waits until everything in a state has been made, for exporting. Returns a Map of clip IDs to audio buffers
	async prepare(state, signal, interpolation = this.interpolation) {
		this.exporting.set(state, interpolation);
		try {
			return await this.makeAll(state, signal, interpolation);
		} finally {
			this.exporting.delete(state);
		}
	}

	async makeAll(state, signal, interpolation) {
		while (true) {
			signal.throwIfAborted();
			const missing = this.getMissing(state, interpolation);
			if (missing.size === 0) break;
			for (const [key, job] of missing) {
				if (key !== this.current) this.queue.set(key, { ...job, isKept: true });
			}
			const finished = new Promise((resolve) => this.waiting.push(resolve));
			this.next();
			await finished;
		}
		const sounds = new Map();
		for (const [id, run] of findRuns(state)) {
			const sound = this.find(run, interpolation);
			if (!sound) throw new Error("Some clips couldn't be stretched or shifted.");
			sounds.set(id, sound);
		}
		return sounds;
	}

	next() {
		if (this.current !== null || this.queue.size === 0) return;
		// Takes turns. Dragging replaces the whole queue again and again, so the first of several clips would always be next
		const waiting = [...this.queue];
		const [key, { file, run, place, interpolation }] = waiting.find(([, job]) => job.place > this.lastPlace) || waiting[0];
		this.lastPlace = place;
		this.queue.delete(key);
		const { buffer } = file;
		if (!buffer) { // It was unloaded while this was waiting
			this.next();
			return;
		}
		this.current = key;
		const { start, end, audio, at, ...settings } = run;
		this.voices.run("render", file, start, end, { ...settings, interpolation: interpolation }).then(({ channels, marks, reaches }) => {
			const sound = channels[0].length > 0 ? createBuffer(channels, buffer.sampleRate) : null;
			if (sound) {
				this.marks.set(sound, marks);
				this.reaches.set(sound, reaches);
			}
			this.finish(key, file, sound);
		}, (error) => this.finish(key, file, null, error.message));
	}

	finish(key, file, sound, problem) {
		this.made.set(key, sound);
		this.current = null;
		if (problem) this.onProblem(file, problem);
		this.onMade();
		for (const resolve of this.waiting.splice(0)) resolve();
		this.next();
		if (this.current === null) this.onReady();
	}

	// Forgets what was used longest ago, until there's little enough
	trim(state) {
		for (const run of findRuns(state).values()) {
			const key = this.getKey(run);
			if (!this.made.has(key)) continue;
			const sound = this.made.get(key);
			this.made.delete(key);
			this.made.set(key, sound);
		}
		const used = new Set([[state, this.interpolation], ...this.exporting].flatMap(([state, interpolation]) => [...findRuns(state).values()].map((run) => this.getKey(run, interpolation))));
		let total = 0;
		for (const [key, sound] of [...this.made].reverse()) {
			if (used.has(key) || !sound) continue;
			total += sound.length * sound.numberOfChannels * 4;
			if (total > this.limit) this.made.delete(key);
		}
	}
}

function createBuffer(channels, sampleRate) {
	const buffer = new AudioBuffer({ numberOfChannels: channels.length, length: channels[0].length, sampleRate: sampleRate });
	channels.forEach((samples, i) => buffer.copyToChannel(samples, i));
	return buffer;
}
