// Sends parts of recordings to a worker which runs the PSOLA library. It's shared by Shifter.js and PitchLines.js,
// so anything one of them searched for its pitch is ready for the other

import { cropParts } from "../psola/Detection.js";
import { mixToMono } from "../psola/Psola.js";
import { getNeeded, PADDING } from "../psola/VoiceRegions.js";

// The pitch detection settings which affect some of a recording, as a list of parts in seconds
export function getDetection(file, start, end) {
	return cropParts(file.detection || [], start - PADDING, end + PADDING);
}

export class VoiceWorker {
	constructor() {
		this.worker = null;
		this.sources = new WeakMap(); // Numbers for recordings, by their original file as they can be decoded more than once
		this.lastSource = 0;
		this.measured = new Set(); // The sources which the worker knows about
		this.waiting = new Map(); // Job IDs to { resolve, reject }
		this.lastId = 0;
		this.size = 0; // Bytes of sound the worker remembers, for MemoryUse.js
	}

	// The audio has to be loaded
	getSource(file) {
		const original = file.blob || file.buffer;
		if (!this.sources.has(original)) this.sources.set(original, ++this.lastSource);
		return this.sources.get(original);
	}

	// The type is "render" for { channels, marks, reaches }, where the marks are the samples with a peak of the voice and the reaches are how far
	// the window around each one goes to the [left, right], or "pitch" for { times, pitches, silence, bursts }, see VoiceRegions.js for both and their settings.
	// The start and end are in seconds. Jobs are done in order
	run(type, file, start, end, { isReversed = false, ...settings } = {}) {
		const { buffer } = file;
		const { length, sampleRate } = buffer;
		const source = this.getSource(file);
		const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
		const toSample = (time) => Math.max(0, Math.min(length, Math.round(time * sampleRate)));
		const [from, to] = [toSample(start), toSample(end)];
		const { first, last } = getNeeded(from, to, length, sampleRate);
		const detection = getDetection(file, start, end).map((part) => ({ ...part, start: Math.round(part.start * sampleRate), end: Math.round(part.end * sampleRate) }));
		// Keep source cuts fractional, even when a span is shorter than a sample. The
		// rounded source endpoints still have to produce the exact requested duration.
		if (settings.stretches) {
			let output = 0;
			const scale = (to - from) / (end - start);
			settings.stretches = settings.stretches.map((part) => {
				output += (part.end - part.start) * part.stretch * sampleRate;
				return { end: (part.end - start) * scale, output };
			});
		}
		const job = {
			id: ++this.lastId, type: type, source: source, sampleRate: sampleRate, channels: channels.map((samples) => samples.slice(first, last)), first: first,
			settings: { ...settings, start: from, end: to, detection: detection }, isReversed: isReversed
		};
		// The worker needs all of it once, to measure how loud it is. That only uses one channel, so the others aren't copied
		if (!this.measured.has(source)) job.whole = [mixToMono(channels)];
		this.measured.add(source);
		if (!this.worker) this.start();
		return new Promise((resolve, reject) => {
			this.waiting.set(job.id, { resolve, reject });
			this.worker.postMessage(job, [...job.channels, ...(job.whole || [])].map((samples) => samples.buffer));
		});
	}

	start() {
		this.worker = new Worker(new URL("ShiftWorker.js", import.meta.url), { type: "module" });
		this.worker.onmessage = ({ data: { id, result, problem, size = this.size } }) => {
			this.size = size;
			const { resolve, reject } = this.waiting.get(id);
			this.waiting.delete(id);
			if (problem) reject(new Error(problem));
			else resolve(result);
		};
		this.worker.onerror = (e) => {
			e.preventDefault();
			// It might have lost everything it knew
			this.worker.terminate();
			this.worker = null;
			this.measured.clear();
			this.size = 0;
			const waiting = [...this.waiting.values()];
			this.waiting.clear();
			for (const { reject } of waiting) reject(new Error(e.message || "the page couldn't start a worker"));
		};
	}
}
