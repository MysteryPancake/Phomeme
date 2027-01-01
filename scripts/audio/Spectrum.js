// Turns sound into columns of colours, for spectrograms. This doesn't know about the screen, so a worker can use it

import { lowPass } from "./Resample.js";

export const LOWEST = 50; // Hz, at the bottom
export const HIGHEST = 20000;
const QUIETEST = -100; // Decibels, where a sine wave as loud as possible is 0
const LOUDEST = -15;

// From quiet to loud, as [position, red, green, blue]
const COLORS = [[0, 0, 0, 0], [0.25, 16, 6, 48], [0.45, 84, 14, 112], [0.62, 176, 22, 62], [0.77, 242, 66, 14], [0.9, 255, 178, 36], [1, 255, 255, 176]];

// What the lines across a spectrogram are labelled with. The picture is the same for both
export const scales = [
	{ id: "cents", name: "Cents" },
	{ id: "hertz", name: "Hertz" }
];

// How far up a frequency is, from 0 to 1. Octaves are all the same size
export function toHeight(frequency) {
	return Math.log2(frequency / LOWEST) / Math.log2(HIGHEST / LOWEST);
}

export function toFrequency(height) {
	return LOWEST * Math.pow(HIGHEST / LOWEST, height);
}

// Lines to draw across a spectrogram, as { frequency, label }. Cents have one for every C, or fewer if they don't fit.
// The gap is the least room between them, as a fraction of the height
export function getScaleLines(scale, gap) {
	if (scale === "hertz") return [[100, "100 Hz"], [1000, "1 kHz"], [10000, "10 kHz"]].map(([frequency, label]) => ({ frequency: frequency, label: label }));
	const octaves = Math.ceil(gap * Math.log2(HIGHEST / LOWEST));
	const lines = [];
	for (let octave = 2; octave <= 10; octave += octaves) {
		lines.push({ frequency: 440 * Math.pow(2, octave - 4 - 9 / 12), label: `C${octave}` }); // A4 is 440 Hz, and C4 is 9 semitones below it
	}
	return lines;
}

// A Fourier transform of a fixed size, which has to be a power of 2. It can listen to only the middle part of that
export class Fourier {
	constructor(size, length = size) {
		this.size = size;
		this.length = length;
		this.real = new Float64Array(size);
		this.imaginary = new Float64Array(size);
		const bits = Math.log2(size);
		this.order = Uint32Array.from({ length: size }, (_, i) => {
			let reversed = 0;
			for (let bit = 0; bit < bits; bit++) reversed |= (i >> bit & 1) << (bits - 1 - bit);
			return reversed;
		});
		this.cosines = Float64Array.from({ length: size / 2 }, (_, i) => Math.cos(2 * Math.PI * i / size));
		this.sines = Float64Array.from({ length: size / 2 }, (_, i) => -Math.sin(2 * Math.PI * i / size));
		this.window = Float64Array.from({ length: size }, (_, i) => {
			const place = (i - size / 2) / length;
			return Math.abs(place) < 0.5 ? 0.5 + 0.5 * Math.cos(2 * Math.PI * place) : 0;
		});
	}

	// Adds the power of each frequency to "powers", which has half as many. The loudest sine wave possible adds 1
	addPowers(samples, start, powers) {
		const { size, real, imaginary, order, cosines, sines, window } = this;
		for (let i = 0; i < size; i++) {
			real[order[i]] = (samples[start + i] || 0) * window[i];
		}
		imaginary.fill(0);
		for (let length = 2; length <= size; length *= 2) {
			const half = length / 2;
			const step = size / length;
			for (let first = 0; first < size; first += length) {
				for (let i = 0; i < half; i++) {
					const [a, b] = [first + i, first + i + half];
					const [cosine, sine] = [cosines[i * step], sines[i * step]];
					const x = real[b] * cosine - imaginary[b] * sine;
					const y = real[b] * sine + imaginary[b] * cosine;
					real[b] = real[a] - x;
					imaginary[b] = imaginary[a] - y;
					real[a] += x;
					imaginary[a] += y;
				}
			}
		}
		const scale = 16 / (this.length * this.length); // The window halves the volume, and half of it is in negative frequencies
		for (let i = 0; i < powers.length; i++) {
			powers[i] += (real[i] * real[i] + imaginary[i] * imaginary[i]) * scale;
		}
	}
}

const palette = Array.from({ length: 256 }, (_, i) => {
	const position = i / 255;
	const next = Math.max(1, COLORS.findIndex(([end]) => end >= position));
	const [from, to] = [COLORS[next - 1], COLORS[next]];
	const amount = (position - from[0]) / (to[0] - from[0]);
	return [1, 2, 3].map((part) => Math.round(from[part] + (to[part] - from[part]) * amount));
});

// How long to listen for each frequency, in seconds. Low ones need longer to tell them apart, and high ones change faster.
// This is a variable Q transform, which suits voices better than a constant Q, as that smears low notes
function getWindowTime(frequency) {
	return 40 / (frequency + 600);
}

const LONGEST_WINDOW = 0.058; // Seconds
const SIZES = 4; // Each window is half as long as the last

// A real variable Q transform is about 10 times slower, so this blends a few Fourier transforms with different windows instead.
// Longer ones skip samples, as they only need low frequencies, so they're all about the same size
function createLayers(sampleRate) {
	return Array.from({ length: SIZES }, (_, i) => {
		const time = LONGEST_WINDOW / Math.pow(2, i);
		const highest = i < SIZES - 1 ? 40 / (time / 2) - 600 : HIGHEST; // Where only the next one is used
		const step = Math.pow(2, Math.max(0, Math.floor(Math.log2(sampleRate / 4 / highest))));
		const length = time * sampleRate / step;
		const size = Math.pow(2, Math.ceil(Math.log2(length * 2.5))); // Longer than the window, or low notes would have visible steps
		return { step: step, fourier: new Fourier(size, length), powers: new Float64Array(size / 2), perHertz: size * step / sampleRate };
	});
}

// How many samples are needed on each side of a moment, including some for the filter
export function getReach(sampleRate) {
	return Math.ceil((LONGEST_WINDOW / 2 + 0.004) * sampleRate);
}

// The power between two frequencies
function readPower({ powers, perHertz }, low, high) {
	const [from, to] = [low * perHertz, high * perHertz];
	if (to - from < 1) { // Low rows are closer together than what was measured
		const middle = (from + to) / 2;
		const below = Math.floor(middle);
		return (powers[below] || 0) * (1 - middle + below) + (powers[below + 1] || 0) * (middle - below);
	}
	let power = 0;
	for (let bin = Math.round(from); bin < Math.min(powers.length, Math.round(to)); bin++) power = Math.max(power, powers[bin]);
	return power;
}

const layersByRate = new Map(); // Setting them up takes a while, so they're kept

// Returns the pixels of an image, as red, green, blue and alpha. Each column is the average of some moments, which
// are positions in the samples. They're in the order of the columns
export function drawSpectrum(samples, sampleRate, moments, columns, rows) {
	if (!layersByRate.has(sampleRate)) layersByRate.set(sampleRate, createLayers(sampleRate));
	const layers = layersByRate.get(sampleRate);
	const sounds = layers.map(({ step }) => step > 1 ? lowPass(samples, 0.35 / step, step) : samples);
	const pixels = new Uint8ClampedArray(columns * rows * 4);
	const perColumn = moments.length / columns;
	const plan = Array.from({ length: rows }, (_, row) => {
		const place = Math.log2(LONGEST_WINDOW / getWindowTime(toFrequency(1 - (row + 0.5) / rows)));
		const first = Math.max(0, Math.min(SIZES - 2, Math.floor(place)));
		return { low: toFrequency(1 - (row + 1) / rows), high: toFrequency(1 - row / rows), first: first, blend: Math.max(0, Math.min(1, place - first)) };
	});
	const toDecibels = (power) => 10 * Math.log10(power / perColumn + 1e-20);
	for (let column = 0; column < columns; column++) {
		layers.forEach(({ step, fourier, powers }, i) => {
			powers.fill(0);
			for (let j = 0; j < perColumn; j++) fourier.addPowers(sounds[i], Math.round(moments[column * perColumn + j] / step) - fourier.size / 2, powers);
		});
		for (let row = 0; row < rows; row++) {
			const { low, high, first, blend } = plan[row];
			let decibels = 0;
			if (blend < 1) decibels += (1 - blend) * toDecibels(readPower(layers[first], low, high));
			if (blend > 0) decibels += blend * toDecibels(readPower(layers[first + 1], low, high));
			const color = palette[Math.round(255 * Math.max(0, Math.min(1, (decibels - QUIETEST) / (LOUDEST - QUIETEST))))];
			pixels.set(color, (row * columns + column) * 4);
			pixels[(row * columns + column) * 4 + 3] = 255;
		}
	}
	return pixels;
}
