// The simplest way to guess a pitch: count how often the audio crosses zero.
// Harmonics add extra crossings, so it only works well on voices which are close to a sine wave

import { lowPass } from "../audio/Resample.js";

const HOP = 0.005; // Seconds between measurements
const WINDOW = 0.03; // Seconds of crossings to use each time
const UNEVEN = 0.25; // How much the spacing can vary before it counts as noise

// The positions where the audio rises through zero, or falls through it if the direction is -1
export function findCrossings(samples, direction = 1) {
	const crossings = [];
	for (let i = 1; i < samples.length; i++) {
		const before = samples[i - 1] * direction;
		const after = samples[i] * direction;
		if (before < 0 && after >= 0) crossings.push(i - after / (after - before));
	}
	return crossings;
}

// Returns the same as trackLags in LagMethods.js
export function trackCrossings(audio, options) {
	const samples = lowPass(audio.small, Math.min(0.45, options.maxPitch / audio.smallRate));
	const crossings = findCrossings(samples);
	const hop = HOP * audio.smallRate;
	const reach = Math.max(WINDOW, 3 / options.minPitch) * audio.smallRate / 2;
	const quietest = audio.smallLoudness * options.silence;
	const periods = new Float32Array(Math.ceil(samples.length / hop));
	let first = 0;
	let end = 0;
	for (let i = 0; i < periods.length; i++) {
		const center = i * hop;
		while (first < crossings.length && crossings[first] < center - reach) first++;
		while (end < crossings.length && crossings[end] < center + reach) end++;
		const count = end - first - 1;
		if (count < 2 || Math.abs(samples[Math.round(center)]) === 0) continue;
		const average = (crossings[end - 1] - crossings[first]) / count;
		let spread = 0;
		for (let j = first + 1; j < end; j++) {
			spread += Math.abs(crossings[j] - crossings[j - 1] - average) / count;
		}
		let energy = 0;
		const from = Math.round(crossings[first]);
		const to = Math.round(crossings[end - 1]);
		for (let j = from; j < to; j++) {
			energy += samples[j] * samples[j];
		}
		const frequency = audio.smallRate / average;
		if (spread > UNEVEN * average || Math.sqrt(energy / (to - from)) < quietest) continue;
		if (frequency >= options.minPitch && frequency <= options.maxPitch) periods[i] = average;
	}
	return { hop: hop, periods: periods };
}
