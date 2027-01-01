// The four ways Praat finds the pitch. Translated to JavaScript from Sound_to_Pitch.cpp and Pitch.cpp, and changed to fit Phomeme, in January 2027.
// Praat is copyright (C) 1992-2026 Paul Boersma, and is under the GNU General Public License, version 3 or later: https://github.com/praat/praat.github.io
// See "Praat" in docs/psola.md for what's different
//
// Each slides the audio against itself, and its strength at each distance ("lag") is how well it repeats, where 1 is perfect.
// - Autocorrelation fades out both ends of 3 of the longest periods, then corrects the strength for how much was faded
// - Cross-correlation compares 1 of the longest periods to the sound after it, without fading
// - The filtered ones muffle the sound first, so the harmonics of each vowel can't be mistaken for the pitch

import { findPath } from "./LagMethods.js";

const MAX_CANDIDATES = 15;
const SINC_REACH = 16; // How many lags on each side to use when reading between them
const ATTENUATION = 0.03; // How loud the highest pitch is after muffling
const IGNORED = 0.02; // How many of the loudest seconds to ignore, from 0 to 1
const JUMP_COST = 0.35; // Cost of moving by one octave in 0.01 seconds
const SWITCH_COST = 0.14; // Cost of a voice starting or stopping in 0.01 seconds

// "silence" is the volume which counts as silence relative to the loudest moment, in multiples of the Silence setting. Its default of 1% gives Praat's defaults.
// "voicing" is how strong a pitch has to be, and "octaveCost" is a preference for short periods. "hop" is the seconds between measurements
const raw = { silence: 3, voicing: 0.45, octaveCost: 0.01 };
const ac = { correlate: autocorrelate, hop: 0.01 };
const cc = { correlate: crossCorrelate, hop: 0.005 };
const filtered = { isFiltered: true, silence: 9, voicing: 0.5, octaveCost: 0.055 };
export const praatMethods = {
	rawAc: { ...raw, ...ac },
	rawCc: { ...raw, ...cc },
	filteredAc: { ...filtered, ...ac },
	filteredCc: { ...filtered, ...cc }
};

// Muffles the sound more the higher it gets. Praat does this to the spectrum, but the same curve can be added up directly.
// A step above 1 only works out some of the samples
export function muffle(samples, sampleRate, maxPitch, step = 1) {
	const cutoff = maxPitch / Math.sqrt(-2 * Math.log(ATTENUATION));
	const width = sampleRate / (2 * Math.PI * cutoff);
	const weights = Float64Array.from({ length: Math.ceil(width * 4) + 1 }, (_, i) => Math.exp(-0.5 * (i / width) ** 2));
	const sum = weights.reduce((total, weight) => total + weight, 0) * 2 - 1;
	const output = new Float32Array(Math.ceil(samples.length / step));
	for (let i = 0; i < output.length; i++) {
		const center = i * step;
		let total = samples[center] * weights[0];
		for (let j = 1; j < weights.length; j++) {
			total += ((samples[center - j] || 0) + (samples[center + j] || 0)) * weights[j];
		}
		output[i] = total / sum;
	}
	return output;
}

export function findPeak(samples) {
	let peak = 0;
	for (const value of samples) peak = Math.max(peak, Math.abs(value));
	return peak;
}

// How loud the loudest moment is. Praat uses the whole sound, but then one drum can make a whole song count as silence,
// so this ignores the loudest seconds of long recordings
export function findLoudest(samples, sampleRate) {
	const second = Math.ceil(sampleRate);
	const peaks = Array.from({ length: Math.ceil(samples.length / second) }, (_, i) => findPeak(samples.subarray(i * second, (i + 1) * second)));
	peaks.sort((a, b) => b - a);
	return peaks[Math.floor(peaks.length * IGNORED)] || 0;
}

// Sound around one moment, moved so its average is 0. The average is over the longest period on both sides
function cut(samples, center, start, length, longest) {
	const from = Math.max(0, Math.round(center) - longest);
	const to = Math.min(samples.length, Math.round(center) + longest);
	let mean = 0;
	for (let i = from; i < to; i++) mean += samples[i] / (to - from);
	return Float64Array.from({ length: length }, (_, i) => start + i >= 0 && start + i < samples.length ? samples[start + i] - mean : 0);
}

// These return a function which gives the sound used at a moment, and the strength of every lag up to the last
function autocorrelate(samples, longest, lastLag) {
	const size = longest * 3;
	const fade = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * (i + 1) / (size + 1)));
	const multiply = (values, lag) => {
		let product = 0;
		for (let i = lag; i < size; i++) product += values[i] * values[i - lag];
		return product;
	};
	const faded = Float64Array.from({ length: lastLag + 1 }, (_, lag) => multiply(fade, lag));
	return (center) => {
		const frame = cut(samples, center, Math.round(center - size / 2), size, longest).map((value, i) => value * fade[i]);
		const energy = multiply(frame, 0);
		return {
			sound: frame,
			strengths: Float64Array.from(faded, (amount, lag) => energy > 0 ? multiply(frame, lag) * faded[0] / (energy * amount) : 0)
		};
	};
}

// Praat always starts the first piece at the same place, so the middle of both is earlier than the moment for short lags.
// Here they're centered for every lag, so the pitch isn't early
function crossCorrelate(samples, longest, lastLag) {
	const size = longest + lastLag;
	return (center) => {
		const frame = cut(samples, center, Math.round(center - size / 2), size, longest);
		const energy = new Float64Array(size + 1);
		for (let i = 0; i < size; i++) energy[i + 1] = energy[i] + frame[i] * frame[i];
		const strengths = new Float64Array(lastLag + 1);
		for (let lag = 0; lag <= lastLag; lag++) {
			const start = (lastLag - lag) >> 1;
			let product = 0;
			for (let i = start; i < start + longest; i++) product += frame[i] * frame[i + lag];
			const both = (energy[start + longest] - energy[start]) * (energy[start + lag + longest] - energy[start + lag]);
			strengths[lag] = both > 0 ? product / Math.sqrt(both) : 0;
		}
		return { sound: frame, strengths: strengths };
	};
}

// The strength between two lags. Lags below 0 mirror those above it
function readBetween(strengths, lag) {
	const whole = Math.round(lag);
	const offset = lag - whole;
	if (Math.abs(offset) < 1e-6) return strengths[whole];
	const reach = Math.min(SINC_REACH, strengths.length - 1 - whole);
	const sine = Math.sin(Math.PI * offset) / Math.PI;
	let total = 0;
	for (let i = -reach; i <= reach; i++) {
		const distance = offset - i;
		const fade = 0.5 + 0.5 * Math.cos(Math.PI * distance / (reach + 1));
		total += strengths[Math.abs(whole + i)] * (i % 2 === 0 ? sine : -sine) / distance * fade;
	}
	return total;
}

// The exact top of a bump, which is usually between two lags
function findTop(strengths, lag) {
	let top = lag;
	let best = strengths[lag];
	for (const step of [1, 0.25, 0.06]) {
		const before = readBetween(strengths, top - step);
		const after = readBetween(strengths, top + step);
		const curve = 2 * best - before - after;
		if (curve <= 0) break;
		const moved = top + step * Math.max(-1, Math.min(1, (after - before) / (2 * curve)));
		const strength = readBetween(strengths, moved);
		if (strength < best) break;
		top = moved;
		best = strength;
	}
	// Very short pieces can go above 1
	return { lag: top, strength: best > 1 ? 1 / best : best };
}

// Returns the same as trackLags in LagMethods.js
export function trackPraat(audio, method, options) {
	const rate = audio.smallRate;
	const samples = method.isFiltered ? muffle(audio.small, rate, options.maxPitch) : audio.small;
	const loudest = audio.getLoudest(method.isFiltered ? options.maxPitch : null);
	const hop = method.hop * rate;
	const minLag = rate / options.maxPitch;
	const maxLag = rate / options.minPitch;
	const longest = Math.floor(maxLag);
	const correlate = method.correlate(samples, longest, longest + 2 + SINC_REACH);
	const silence = method.silence * options.silence;
	const moments = [];
	for (let center = 0; center < samples.length; center += hop) {
		const { sound, strengths } = correlate(center);
		const middle = sound.length / 2;
		const volume = loudest > 0 ? Math.min(1, findPeak(sound.subarray(Math.floor(middle - longest / 2), Math.ceil(middle + longest / 2))) / loudest) : 0;
		// Quiet sound needs a stronger pitch. Every cost is how far the strength is below 1
		const quietness = silence > 0 ? Math.max(0, 2 - volume * (1 + method.voicing) / silence) : 0;
		const moment = [{ lag: 0, cost: 1 - method.voicing - quietness }];
		if (volume > 0) {
			const found = [];
			for (let lag = Math.max(2, Math.floor(minLag)); lag <= longest + 1; lag++) {
				if (strengths[lag] <= method.voicing / 2 || strengths[lag] <= strengths[lag - 1] || strengths[lag] < strengths[lag + 1]) continue;
				const top = findTop(strengths, lag);
				if (top.lag < minLag || top.lag > maxLag) continue;
				found.push({ lag: top.lag, cost: 1 - top.strength + method.octaveCost * Math.log2(top.lag / minLag) });
			}
			moment.push(...found.sort((a, b) => a.cost - b.cost).slice(0, MAX_CANDIDATES));
		}
		moments.push(moment);
	}
	return { hop: hop, periods: findPath(moments, JUMP_COST * 0.01 / method.hop, SWITCH_COST * 0.01 / method.hop) };
}
