// A recording prepared for pitch detection, shared by every method so it's only done once

import { lowPass } from "../audio/Resample.js";

const SEARCH_RATE = 11025; // Searching is slow, so it uses a lower sample rate
const CUTOFF = 2000; // Hz. Breath and hiss above this only get in the way

// The usual volume of the loud parts
function findLoudness(samples, sampleRate) {
	const size = Math.round(sampleRate * 0.025);
	const volumes = [];
	for (let start = 0; start < samples.length; start += size) {
		const end = Math.min(samples.length, start + size);
		let energy = 0;
		for (let i = start; i < end; i++) {
			energy += samples[i] * samples[i];
		}
		volumes.push(Math.sqrt(energy / (end - start)));
	}
	volumes.sort(function(a, b) {
		return a - b;
	});
	return volumes[Math.floor(volumes.length * 0.95)] || 0;
}

// Voices push air in one direction, so peaks are sharper on one side. Which side depends on the recording
function findPolarity(samples) {
	let sum = 0;
	for (const value of samples) {
		sum += value * value * value;
	}
	return sum < 0 ? -1 : 1;
}

function getStep(sampleRate) {
	return Math.max(1, Math.floor(sampleRate / SEARCH_RATE));
}

function measure(samples, small, sampleRate) {
	return { loudness: findLoudness(samples, sampleRate), smallLoudness: findLoudness(small, sampleRate / getStep(sampleRate)), polarity: findPolarity(small) };
}

// What has to be known about a whole recording before searching any part of it. This is much faster than searching
export function measureVoice(samples, sampleRate) {
	return measure(samples, lowPass(samples, CUTOFF / sampleRate, getStep(sampleRate)), sampleRate);
}

export class VoiceAudio {
	// If the samples are only part of a recording, the measurements are from measureVoice for all of it
	constructor(samples, sampleRate, measurements = null) {
		this.length = samples.length;
		this.sampleRate = sampleRate;
		this.offset = 0; // Where this part starts in the recording
		this.smooth = lowPass(samples, CUTOFF / sampleRate);
		// A copy with fewer samples, "step" is how many were skipped
		this.step = getStep(sampleRate);
		this.smallRate = sampleRate / this.step;
		this.small = new Float32Array(Math.ceil(samples.length / this.step));
		for (let i = 0; i < this.small.length; i++) {
			this.small[i] = this.smooth[i * this.step];
		}
		Object.assign(this, measurements || measure(samples, this.small, sampleRate)); // loudness, smallLoudness and polarity
	}

	// Part of the recording. It keeps the volume and polarity of the whole, so short parts aren't misjudged
	slice(start, end) {
		const first = Math.max(0, Math.floor(start / this.step));
		const last = Math.min(this.small.length, Math.ceil(end / this.step));
		const part = Object.create(this);
		part.offset = first * this.step;
		part.small = this.small.subarray(first, last);
		part.smooth = this.smooth.subarray(first * this.step, last * this.step);
		part.length = part.smooth.length;
		return part;
	}
}
