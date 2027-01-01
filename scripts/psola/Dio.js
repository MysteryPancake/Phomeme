// DIO, from Morise, Kawahara and Katayose, 2009. A smarter way to use zero crossings.
//
// Harmonics add extra crossings, but filtering them out needs the pitch, which isn't known yet. So this tries many filters.
// When one is just above the pitch, only a sine wave is left. A sine wave has the same spacing between its rises, falls,
// peaks and dips, so the filter where all four agree is the right one

import { findPath } from "./LagMethods.js";
import { lowPass } from "../audio/Resample.js";
import { findCrossings } from "./ZeroCrossings.js";

const HOP = 0.005; // Seconds between measurements

export const dioDefaults = {
	bandsPerOctave: 2, // How many filters to try
	voicing: 0.08, // How much the four spacings can disagree before it counts as noise
	octaveCost: 0.01, // Preference for short periods
	jumpCost: 0.6, // Cost of moving by one octave between measurements
	switchCost: 0.1, // Cost of changing between pitched and unpitched
	quiet: 0.02 // How loud the filtered sound must be, relative to the loud parts. Filtered noise also looks like a wave, but the lowest harmonic of a voice can be quiet
};

// Returns the spacing between events at every hop, or 0 where there aren't any on both sides
function measureSpacing(events, hop, count) {
	const spacing = new Float32Array(count);
	let next = 0;
	for (let i = 0; i < count; i++) {
		const position = i * hop;
		// Each spacing belongs halfway between its two events, so blend the two nearest
		while (next < events.length - 1 && (events[next] + events[next + 1]) / 2 < position) next++;
		if (next < 1 || next >= events.length - 1) continue;
		const before = events[next] - events[next - 1];
		const after = events[next + 1] - events[next];
		const start = (events[next] + events[next - 1]) / 2;
		const end = (events[next + 1] + events[next]) / 2;
		spacing[i] = before + (after - before) * (position - start) / (end - start);
	}
	return spacing;
}

function findSlope(samples) {
	const slope = new Float32Array(samples.length);
	for (let i = 1; i < samples.length - 1; i++) {
		slope[i] = samples[i + 1] - samples[i - 1];
	}
	return slope;
}

// Returns the same as trackLags in LagMethods.js
export function trackBands(audio, options) {
	const settings = Object.assign({}, dioDefaults, options.dio);
	// Only the lowest harmonic matters, so use even fewer samples. More than 3 would let higher ones leak in
	const step = Math.max(1, Math.min(3, Math.floor(audio.smallRate / options.maxPitch / 5)));
	const rate = audio.smallRate / step;
	const samples = audio.small.filter((value, i) => i % step === 0);
	const hop = HOP * rate;
	const count = Math.ceil(samples.length / hop);

	// Rumble below the voice would move the crossings
	const rumble = lowPass(samples, options.minPitch * 0.6 / rate);
	const quietest = Math.pow(audio.smallLoudness * Math.max(settings.quiet, options.silence), 2);
	const moments = [];
	for (let i = 0; i < count; i++) {
		moments.push([{ lag: 0, cost: settings.voicing }]);
	}

	const bandCount = Math.ceil(Math.log2(options.maxPitch / options.minPitch) * settings.bandsPerOctave) + 1;
	for (let band = 1; band <= bandCount; band++) {
		const cutoff = options.minPitch * Math.pow(2, band / settings.bandsPerOctave);
		const filtered = lowPass(samples, Math.min(0.45, cutoff / rate)).map((value, i) => value - rumble[i]);
		const slope = findSlope(filtered);
		const spacings = [
			findCrossings(filtered),
			findCrossings(filtered, -1),
			findCrossings(slope),
			findCrossings(slope, -1)
		].map((events) => measureSpacing(events, hop, count));
		for (let i = 0; i < count; i++) {
			const values = spacings.map((spacing) => spacing[i]);
			if (Math.min(...values) <= 0) continue;
			const period = (values[0] + values[1] + values[2] + values[3]) / 4;
			const pitch = rate / period;
			// The filter only leaves a sine wave if the pitch is just below it
			if (pitch > cutoff || pitch < cutoff / 2 || pitch < options.minPitch || pitch > options.maxPitch) continue;
			const center = Math.round(i * hop);
			const from = Math.max(0, center - Math.round(period));
			const to = Math.min(filtered.length, center + Math.round(period));
			let energy = 0;
			for (let j = from; j < to; j++) {
				energy += filtered[j] * filtered[j];
			}
			if (energy < quietest * (to - from)) continue;
			let variance = 0;
			for (const value of values) {
				variance += Math.pow(value / period - 1, 2) / 4;
			}
			moments[i].push({
				lag: period * step,
				cost: Math.sqrt(variance) + settings.octaveCost * Math.log2(options.maxPitch / pitch)
			});
		}
	}
	return { hop: hop * step, periods: findPath(moments, settings.jumpCost, settings.switchCost) };
}
