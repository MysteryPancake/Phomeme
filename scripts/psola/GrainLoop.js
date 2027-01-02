// Repeats whichever peak of a voice is at a position, at any pitch, for as long as it's needed. Moving the position plays through the voice.
// It makes the sound a block at a time, so it can run on the browser's audio thread. The grains are the same ones Psola.js would use

import { addPart, measureGrains, windows } from "./Psola.js";
import { SHORTEST_PERIOD } from "./Grains.js";
import { Kind } from "./PitchMarks.js";
import { createInterpolator } from "../audio/Resample.js";

// Seconds to cover most of the distance to a new position or pitch. Mice move in steps, which would sound jagged. The pitch has to keep up with the mouse, so it's about one period
const POSITION_GLIDE = 0.03;
const PITCH_GLIDE = 0.004;
const LONGEST_SPACING = 0.25; // Seconds between two grains
const SAME = 0.01; // Samples, for rounding errors

export class GrainLoop {
	// The voice is { channels, first, marks, formants, window, interpolation, blend }. The channels begin at the position "first". The marks are its peaks as { source, before, after },
	// where the source is an index in the channels and the others are how far its full window goes. There has to be at least one. The rest are in renderDefaults
	constructor(sampleRate, voice) {
		this.sampleRate = sampleRate;
		this.voice = voice;
		this.interpolator = createInterpolator(voice.interpolation, Math.max(1, voice.formants));
		this.longest = Math.ceil(LONGEST_SPACING * sampleRate);
		this.mixed = [0, 1].map(() => new Float32Array(this.longest * 4)); // Grains which were added, some of them not heard yet
		this.levels = this.mixed.map(() => new Map()); // See addPart in Psola.js
		this.cursor = 0; // What was heard so far, in there
		this.last = 0; // Where the last grain was
		this.next = null; // Where the next one goes
		this.position = null;
		this.pitch = null;
		this.target = null;
	}

	// Where to go next, in samples and Hz. It's silent until the first time, then glides to the others
	moveTo(position, pitch) {
		this.target = { position, pitch };
		if (this.position === null) Object.assign(this, this.target);
	}

	// The closest peak, or a mix of the ones on both sides, like createParts in Grains.js
	findParts() {
		const { marks, first, blend } = this.voice;
		const source = this.position - first;
		let [low, high] = [0, marks.length]; // The first mark after it
		while (low < high) {
			const middle = (low + high) >> 1;
			if (marks[middle].source <= source) low = middle + 1;
			else high = middle;
		}
		const [previous, next] = [marks[low - 1], marks[low]];
		if (!previous || !next) return [{ ...(previous || next), amount: 1 }];
		const gap = next.source - previous.source;
		const progress = (source - previous.source) / gap;
		const isJoined = gap <= previous.after + SAME; // Or there's noise or silence between them
		if (!blend || !isJoined) return [{ ...(progress <= 0.5 ? previous : next), amount: 1 }];
		return [{ ...previous, amount: 1 - progress }, { ...next, amount: progress }];
	}

	addGrain() {
		const spacing = Math.max(SHORTEST_PERIOD, Math.min(this.longest, this.sampleRate / this.pitch));
		if (this.next === null) this.next = this.last + spacing;
		const grain = { kind: Kind.VOICED, output: this.next, reversed: false, parts: this.findParts() };
		const beside = (output) => ({ kind: Kind.VOICED, output: output, parts: [] });
		const after = this.next + spacing;
		const { channels, formants, window } = this.voice;
		measureGrains([beside(this.last), grain, beside(after)], formants);
		this.mixed.forEach((result, i) => {
			const samples = channels[Math.min(i, channels.length - 1)]; // Mono is the same on both sides
			for (const part of grain.parts) addPart(result, samples, this.interpolator, grain, part, windows[window], this.levels[i], 0, result.length);
		});
		const getProgress = (glide) => 1 - Math.exp(-spacing / (glide * this.sampleRate));
		this.position += (this.target.position - this.position) * getProgress(POSITION_GLIDE);
		this.pitch *= Math.pow(this.target.pitch / this.pitch, getProgress(PITCH_GLIDE));
		this.last = this.next;
		this.next = after;
	}

	// Fills the left and right outputs with what comes next
	read(outputs) {
		if (this.target === null) return;
		const { length } = outputs[0];
		if (this.cursor + length + this.longest * 2 + 2 > this.mixed[0].length) this.rewind();
		const end = this.cursor + length;
		// Nothing before the last grain can change any more
		while (this.last < end) this.addGrain();
		outputs.forEach((output, i) => output.set(this.mixed[i].subarray(this.cursor, end)));
		this.cursor = end;
	}

	// Makes room by forgetting what was heard
	rewind() {
		for (const samples of this.mixed) {
			samples.copyWithin(0, this.cursor);
			samples.fill(0, samples.length - this.cursor);
		}
		this.last -= this.cursor;
		this.next -= this.cursor;
		this.cursor = 0;
	}
}
