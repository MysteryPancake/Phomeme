// Changes the pitch, length and formants of a voice separately, by moving its pitch periods around
//
//	const voice = new Psola([samples], sampleRate);
//	const result = voice.render({ pitch: 1.5, stretch: 2, formants: 1 });
//	voice.setDetection({ method: "yin" }, 44100, 88200); // If the pitch is wrong in one part
//
// Everything is measured in samples. The original audio is never changed

import { Detection } from "./Detection.js";
import { createMarks, Kind } from "./PitchMarks.js";
import { planGrains, SHORTEST_PERIOD } from "./Grains.js";
import { createInterpolator } from "../audio/Resample.js";
import { VoiceAudio } from "./VoiceAudio.js";

const SAME = 1e-6; // Samples, for rounding errors
const TUKEY_FADE = 0.5; // How much of each side fades. 1 is the same as hann, and lower is steeper

// Each maps 0 (edge) to 1 (peak), and adds up to 1 with its own mirror image
export const windows = {
	triangle: function(x) {
		return x;
	},
	hann: function(x) {
		return 0.5 - 0.5 * Math.cos(Math.PI * x);
	},
	tukey: function(x) { // Like hann, but flat at the top and bottom
		const progress = Math.max(0, Math.min(1, (x - 0.5) / TUKEY_FADE + 0.5));
		return 0.5 - 0.5 * Math.cos(Math.PI * progress);
	}
};

export const windowNames = Object.keys(windows);

export const renderDefaults = {
	pitch: 1, // Ratio, or a function which returns one for a position in the source. It also gets the pitch there, in periods per sample
	stretch: 1, // Ratio of the new length to the old length
	stretches: undefined, // Optional list of { end, output } in samples relative to the start, overriding stretch
	formants: 1, // Ratio
	window: "hann",
	interpolation: "sinc16", // How to read between samples, see Resample.js. Faster ones suit previews
	blend: true, // Fade the sound and pitch between neighbouring peaks, instead of repeating the nearest one
	start: 0, // Part of the source to use
	end: undefined
};

export function mixToMono(channels) {
	const mono = new Float32Array(channels[0].length);
	for (const channel of channels) {
		for (let i = 0; i < mono.length; i++) {
			mono[i] += channel[i] / channels.length;
		}
	}
	return mono;
}

function findOffset(mono) {
	let average = 0;
	for (const value of mono) {
		average += value / mono.length;
	}
	return average;
}

// One channel for finding the pitch. A constant offset would hide which side the peaks are on, so it's taken away.
// Part of a recording should use the offset of all of it
export function prepareMono(channels, offset = null) {
	const mono = mixToMono(channels);
	const found = offset ?? findOffset(mono);
	return { offset: found, samples: mono.map((value) => value - found) };
}

// Decides how far each grain reaches, using the smaller of the original and new spacing.
// Wider would let in the neighbouring peaks, narrower would leave gaps
export function measureGrains(grains, formants) {
	for (let i = 0; i < grains.length; i++) {
		const grain = grains[i];
		const previous = grains[i - 1];
		const next = grains[i + 1];
		// Any faster would raise even the lowest harmonic past half the sample rate, leaving nothing to hear
		const fastest = Math.max(1, Math.min(...grain.parts.map(({ before, after }) => Math.max(before, after))) / SHORTEST_PERIOD);
		grain.speed = grain.kind === Kind.VOICED ? Math.min(formants, fastest) : 1;
		for (const part of grain.parts) {
			part.left = Math.min(part.before / grain.speed, previous ? grain.output - previous.output : Infinity);
			part.right = Math.min(part.after / grain.speed, next ? next.output - grain.output : Infinity);
		}
		// Unrelated noise gets quieter in the middle of a normal fade, so use an equal power fade
		if (next && grain.kind !== Kind.VOICED && next.kind !== Kind.VOICED) {
			const moved = next.parts[0].source - grain.parts[0].source;
			const related = !grain.reversed && !next.reversed && Math.abs(moved - next.output + grain.output) < 0.5;
			grain.powerRight = !related;
			next.powerLeft = !related;
		}
	}
}

// The average of some audio under a window, which reaches some samples to the left and right of its center
function findLevel(samples, center, left, right, shape) {
	let total = 0;
	let weights = 0;
	for (let i = Math.floor(center - left) + 1; i < center + right; i++) {
		const weight = shape(1 - Math.abs(i - center) / (i < center ? left : right));
		total += weight * (samples[i] || 0);
		weights += weight;
	}
	return weights > 0 ? total / weights : 0;
}

// A full window covers the whole period evenly, but a narrower one mostly covers the peak. Peaks lean to one side, so the
// result would drift away from the middle
function canDrift(grain, part) {
	return grain.kind === Kind.VOICED && (part.left * grain.speed <= part.before - 1e-3 || part.right * grain.speed <= part.after - 1e-3);
}

// The levels are a Map which remembers the original level around each peak, as neighbouring grains share them.
// Only samples from "low" up to "high" are changed
export function addPart(result, samples, interpolator, grain, part, shape, levels, low, high) {
	const direction = grain.reversed ? -grain.speed : grain.speed;
	// Leave out the left edge, as the grain which ends there already covers it
	const first = Math.floor(grain.output - part.left) + 1;
	const last = Math.floor(grain.output + part.right);
	const isDrifting = canDrift(grain, part);
	// Drift is measured over the whole window, even if some of it is outside the result
	const from = isDrifting ? first : Math.max(low, first);
	const to = isDrifting ? last : Math.min(high - 1, last);
	if (to < from || first >= high || last < low) return;
	const volumes = new Float64Array(to - from + 1);
	const values = new Float64Array(to - from + 1);
	let total = 0;
	let weights = 0;
	for (let i = from; i <= to; i++) {
		const offset = i - grain.output;
		const width = offset < 0 ? part.left : part.right;
		let volume = shape(width > 0 ? 1 - Math.abs(offset) / width : 1);
		if (offset < 0 ? grain.powerLeft : grain.powerRight) {
			volume = Math.sqrt(volume);
		}
		// Measured as it will be heard, since it could be reading less than one sample of the recording
		const value = interpolator.read(samples, part.source + offset * direction);
		volumes[i - from] = volume;
		values[i - from] = value;
		total += volume * value;
		weights += volume;
	}
	let drift = 0;
	if (isDrifting && weights > 0) {
		const key = `${part.source} ${part.before} ${part.after}`;
		if (!levels.has(key)) levels.set(key, findLevel(samples, part.source, part.before, part.after, shape));
		drift = total / weights - levels.get(key);
	}
	for (let i = Math.max(low, from); i <= Math.min(high - 1, to); i++) {
		result[i] += part.amount * volumes[i - from] * (values[i - from] - drift);
	}
}

function isClose(a, b) {
	return a === b || Math.abs(a - b) < SAME;
}

function soundsSame(a, b) {
	return a.kind === b.kind && a.speed === b.speed && a.reversed === b.reversed && Boolean(a.powerLeft) === Boolean(b.powerLeft) && Boolean(a.powerRight) === Boolean(b.powerRight) &&
		a.parts.length === b.parts.length && a.parts.every((part, i) => ["source", "before", "after", "left", "right", "amount"].every((name) => isClose(part[name], b.parts[i][name])));
}

// Where two lists of measured grains sound different, as a list of { low, high } in samples. They're sorted and never touch
function findChanges(before, after, length) {
	const changes = [];
	const add = ({ output, parts }) => {
		const low = Math.max(0, Math.floor(output - Math.max(...parts.map(({ left }) => left))));
		const high = Math.min(length, Math.floor(output + Math.max(...parts.map(({ right }) => right))) + 1);
		if (high > low) changes.push({ low: low, high: high });
	};
	for (let i = 0, j = 0; i < before.length || j < after.length;) {
		const [a, b] = [before[i], after[j]];
		if (a && b && isClose(a.output, b.output)) {
			if (!soundsSame(a, b)) [a, b].forEach(add);
			i++;
			j++;
		} else if (!b || (a && a.output < b.output)) {
			add(a);
			i++;
		} else {
			add(b);
			j++;
		}
	}
	const joined = [];
	for (const change of changes.sort((a, b) => a.low - b.low)) {
		const last = joined[joined.length - 1];
		if (last && change.low <= last.high) last.high = Math.max(last.high, change.high);
		else joined.push(change);
	}
	return joined;
}

function findFastest(grains) {
	return grains.reduce((speed, grain) => Math.max(speed, grain.speed), 1);
}

// Adds grains together. Each is { kind, output, reversed, parts }, see Grains.js. This measures how far they reach too.
// The last result can be given as "before", which is { channels, grains } with the same length and settings. Whatever sounds the same is copied from it
export function renderGrains(source, grains, length, { formants = 1, window, interpolation }, before = null) {
	measureGrains(grains, formants);
	const shape = windows[window];
	const normal = createInterpolator(interpolation);
	const fastest = findFastest(grains); // It can be limited, see measureGrains
	const shifted = fastest > 1 ? createInterpolator(interpolation, fastest) : normal;
	const canCopy = before && before.channels[0].length === length && findFastest(before.grains) === fastest;
	const changes = canCopy ? findChanges(before.grains, grains, length) : [{ low: 0, high: length }];
	// Which grains reach each change, in the same order so rounding is the same too
	const needed = changes.map(() => []);
	for (const grain of grains) {
		const from = grain.output - Math.max(...grain.parts.map(({ left }) => left));
		const to = grain.output + Math.max(...grain.parts.map(({ right }) => right));
		let [low, high] = [0, changes.length]; // The first change which ends after this starts
		while (low < high) {
			const middle = (low + high) >> 1;
			if (changes[middle].high <= from) low = middle + 1;
			else high = middle;
		}
		for (let i = low; i < changes.length && changes[i].low <= to; i++) needed[i].push(grain);
	}
	return source.map(function(samples, channel) {
		const result = canCopy ? before.channels[channel].slice() : new Float32Array(length);
		const levels = new Map();
		changes.forEach(({ low, high }, i) => {
			if (canCopy) result.fill(0, low, high);
			for (const grain of needed[i]) {
				for (const part of grain.parts) {
					addPart(result, samples, grain.kind === Kind.VOICED ? shifted : normal, grain, part, shape, levels, low, high);
				}
			}
		});
		return result;
	});
}

// Makes the new audio from marks which were already found. The settings are in renderDefaults.
// If only the pitch changed since the last result, giving that as "before" is much faster, see renderGrains
export function renderMarks(source, marks, settings, before = null) {
	const options = Object.assign({}, renderDefaults, settings);
	const total = source[0].length;
	const start = Math.max(0, Math.round(options.start));
	const end = Math.min(total, Math.round(options.end === undefined ? total : options.end));
	if (end <= start) return { channels: source.map(() => new Float32Array(0)), grains: [] };
	const grains = planGrains(marks, start, end, options);
	if (!before && !options.stretches && options.stretch === 1 && options.formants === 1 && options.pitch !== 1) {
		// Without any changes the grains add up to the original, so whatever keeps its pitch can be copied from that
		const original = planGrains(marks, start, end, { ...options, pitch: 1 });
		measureGrains(original, 1);
		before = { channels: source.map((samples) => samples.subarray(start, end)), grains: original };
	}
	const length = options.stretches ? options.stretches.at(-1).output : (end - start) * options.stretch;
	const channels = renderGrains(source, grains, Math.round(length), options, before);
	return { channels: channels, grains: grains };
}

export class Psola {
	// "channels" is an array with one Float32Array per channel, "detection" is described in Detection.js
	constructor(channels, sampleRate, detection) {
		this.channels = channels;
		this.sampleRate = sampleRate;
		this.length = channels[0].length;
		this.mono = prepareMono(channels).samples;
		this.detection = new Detection(new VoiceAudio(this.mono, sampleRate), detection);
		this.updateMarks();
	}

	updateMarks() {
		this.marks = createMarks(this.mono, this.sampleRate, this.detection.findChains(), this.detection.audio.loudness);
	}

	// Changes how the pitch is found, for part of the audio or all of it
	setDetection(settings, start, end) {
		this.detection.set(settings, start, end);
		this.updateMarks();
	}

	// Returns the new audio, and the grains used to make it
	render(settings) {
		return renderMarks(this.channels, this.marks, settings);
	}
}
