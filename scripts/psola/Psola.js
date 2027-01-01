// Changes the pitch, length and formants of a voice separately, by moving its pitch periods around
//
//	const voice = new Psola([samples], sampleRate);
//	const result = voice.render({ pitch: 1.5, stretch: 2, formants: 1 });
//	voice.setDetection({ method: "yin" }, 44100, 88200); // If the pitch is wrong in one part
//
// Everything is measured in samples. The original audio is never changed

import { Detection } from "./Detection.js";
import { createMarks, Kind } from "./PitchMarks.js";
import { planGrains } from "./Grains.js";
import { createInterpolator } from "../audio/Resample.js";
import { VoiceAudio } from "./VoiceAudio.js";

// Each maps 0 (edge) to 1 (peak), and adds up to 1 with its own mirror image
const windows = {
	triangle: function(x) {
		return x;
	},
	hann: function(x) {
		return 0.5 - 0.5 * Math.cos(Math.PI * x);
	},
	hamming: function(x) { // Doesn't reach 0 at the edges
		return (0.54 - 0.46 * Math.cos(Math.PI * x)) / 1.08;
	}
};

export const windowNames = Object.keys(windows);

export const renderDefaults = {
	pitch: 1, // Ratio, or a function which returns one for a position in the source
	stretch: 1, // Ratio of the new length to the old length
	formants: 1, // Ratio
	window: "hann",
	interpolation: "sinc16", // How to read between samples, see Resample.js. Faster ones suit previews
	blend: true, // Fade the sound and pitch between neighbouring peaks, instead of repeating the nearest one
	start: 0, // Part of the source to use
	end: undefined
};

function mixToMono(channels) {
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
function measureGrains(grains, formants) {
	for (let i = 0; i < grains.length; i++) {
		const grain = grains[i];
		const previous = grains[i - 1];
		const next = grains[i + 1];
		grain.speed = grain.kind === Kind.VOICED ? formants : 1;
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

function addPart(result, samples, interpolator, grain, part, shape) {
	const direction = grain.reversed ? -grain.speed : grain.speed;
	// Leave out the left edge, as the grain which ends there already covers it
	const first = Math.max(0, Math.floor(grain.output - part.left) + 1);
	const last = Math.min(result.length - 1, Math.floor(grain.output + part.right));
	for (let i = first; i <= last; i++) {
		const offset = i - grain.output;
		const width = offset < 0 ? part.left : part.right;
		let volume = shape(width > 0 ? 1 - Math.abs(offset) / width : 1);
		if (offset < 0 ? grain.powerLeft : grain.powerRight) {
			volume = Math.sqrt(volume);
		}
		result[i] += part.amount * volume * interpolator.read(samples, part.source + offset * direction);
	}
}

// Makes the new audio from marks which were already found. The settings are in renderDefaults
export function renderMarks(source, marks, settings) {
	const options = Object.assign({}, renderDefaults, settings);
	const total = source[0].length;
	const start = Math.max(0, Math.round(options.start));
	const end = Math.min(total, Math.round(options.end === undefined ? total : options.end));
	if (end <= start) return { channels: source.map(() => new Float32Array(0)), grains: [] };
	const grains = planGrains(marks, start, end, options);
	measureGrains(grains, options.formants);
	const shape = windows[options.window];
	const length = Math.round((end - start) * options.stretch);
	const normal = createInterpolator(options.interpolation);
	const shifted = options.formants > 1 ? createInterpolator(options.interpolation, options.formants) : normal;
	const channels = source.map(function(samples) {
		const result = new Float32Array(length);
		for (const grain of grains) {
			for (const part of grain.parts) {
				addPart(result, samples, grain.kind === Kind.VOICED ? shifted : normal, grain, part, shape);
			}
		}
		return result;
	});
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
