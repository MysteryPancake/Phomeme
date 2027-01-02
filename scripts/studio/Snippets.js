// Short pieces of recordings, for drawing and listening to alternatives before they're used. Alternatives can be from dozens of recordings,
// and all of them decoded would take gigabytes, so this only keeps the pieces

import { isSameLength } from "./FileFinder.js";
import { Peaks } from "./Peaks.js";
import { LOWEST_PITCH } from "./PitchLines.js";

const LIMIT = 64 * 1024 * 1024; // Bytes to remember

function getSize({ buffer }) {
	return buffer.length * buffer.numberOfChannels * 4;
}

export class Snippets {
	constructor(library, limit = LIMIT) {
		Object.assign(this, { library, limit });
		this.kept = new Map(); // By file and time. Those used longest ago are first
		this.size = 0;
		this.decoding = new Map(); // Promises by blob, as several things can need the same recording at once
	}

	// A piece which was already made, or null. They're { source, start, end, buffer, peaks, first, marks, detection }, where "first" is which
	// sample of the recording the buffer starts at. The marks are null until findMarks
	find(file, start, end) {
		const key = `${file.id} ${start} ${end}`;
		const snippet = this.kept.get(key);
		if (!snippet || snippet.source !== (file.blob || file.buffer)) return null;
		this.kept.delete(key);
		this.kept.set(key, snippet);
		return snippet;
	}

	// The same, but makes it. Null if the recording can't be used
	async get(file, start, end) {
		const found = this.find(file, start, end);
		if (found) return found;
		const whole = await this.decode(file);
		return whole && this.cut(file, whole, start, end);
	}

	// The same, but with its marks too
	async getMarked(file, start, end) {
		const found = this.find(file, start, end);
		if (found && this.hasMarks(file, found)) return found;
		const whole = await this.decode(file);
		if (!whole) return null;
		const snippet = this.cut(file, whole, start, end);
		await this.findMarks(file, whole, snippet);
		return snippet;
	}

	// All of a recording, which isn't kept. Null if it can't be used
	async decode(file) {
		if (file.buffer) return file.buffer;
		const { blob } = file;
		if (file.status !== "ready" || !blob) return null;
		if (!this.decoding.has(blob)) this.decoding.set(blob, this.library.decode(blob).catch(() => null).finally(() => this.decoding.delete(blob)));
		const buffer = await this.decoding.get(blob);
		// A different length means it's another recording with the same name, see Files.js
		return buffer && (file.duration === null || isSameLength(file.duration, buffer.duration)) ? buffer : null;
	}

	cut(file, whole, start, end) {
		const found = this.find(file, start, end);
		if (found) return found;
		const { sampleRate, numberOfChannels } = whole;
		// One more sample on each side, as the times can be between two
		const first = Math.max(0, Math.min(whole.length - 1, Math.floor(start * sampleRate) - 1));
		const last = Math.max(first + 1, Math.min(whole.length, Math.ceil(end * sampleRate) + 1));
		const buffer = new AudioBuffer({ numberOfChannels, length: last - first, sampleRate });
		const channels = Array.from({ length: numberOfChannels }, (_, i) => whole.getChannelData(i).subarray(first, last));
		channels.forEach((samples, i) => buffer.copyToChannel(samples, i));
		const snippet = { source: file.blob || file.buffer, start, end, buffer, peaks: new Peaks(channels.map((_, i) => buffer.getChannelData(i))), first, marks: null, detection: null, finding: null };
		const key = `${file.id} ${start} ${end}`;
		if (this.kept.has(key)) this.size -= getSize(this.kept.get(key)); // From a file which was replaced
		this.kept.delete(key);
		this.kept.set(key, snippet);
		this.size += getSize(snippet);
		for (const [other, old] of this.kept) {
			if (this.size <= this.limit || old === snippet) break;
			this.kept.delete(other);
			this.size -= getSize(old);
		}
		return snippet;
	}

	hasMarks(file, snippet) {
		return snippet.marks !== null && snippet.detection === file.detection;
	}

	// Finds the peaks of the voice, as samples in the snippet, unless they're known. Some are just outside, as the PSOLA windows there can reach in
	async findMarks(file, whole, snippet) {
		if (this.hasMarks(file, snippet)) return;
		const { detection } = file;
		// Drawing and listening can both need them at once
		if (!snippet.finding || snippet.finding.detection !== detection) snippet.finding = { detection, promise: this.searchMarks(file, whole, snippet) };
		await snippet.finding.promise;
	}

	async searchMarks(file, whole, snippet) {
		const { detection } = file;
		const { start, end, first } = snippet;
		const reach = 1 / LOWEST_PITCH;
		let times = [];
		try {
			({ times } = await this.library.pitchLines.voices.run("pitch", { blob: file.blob, buffer: whole, detection }, Math.max(0, start - reach), Math.min(whole.duration, end + reach)));
		} catch (error) {
			this.library.pitchLines.onProblem(file, error.message); // It isn't tried again
		}
		Object.assign(snippet, { marks: times.map((time) => time * whole.sampleRate - first), detection });
	}
}
