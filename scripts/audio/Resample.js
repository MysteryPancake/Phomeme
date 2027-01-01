// Reading between samples, and removing high frequencies

const STEPS = 256; // Fractions of a sample stored in the table. Anything between them is blended

function sinc(x) {
	return x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
}

// Goes from 1 in the middle to 0 at the edges
function taper(x) {
	return Math.abs(x) < 1 ? 0.5 + 0.5 * Math.cos(Math.PI * x) : 0;
}

function normalize(values) {
	const sum = values.reduce(function(total, value) {
		return total + value;
	}, 0);
	return values.map(function(value) {
		return value / sum;
	});
}

// Every interpolator reads audio at any position. Whole positions return the exact sample, and past the ends is silent

class Nearest {
	read(samples, position) {
		return samples[Math.round(position)] || 0;
	}
}

class Linear {
	read(samples, position) {
		const index = Math.floor(position);
		const amount = position - index;
		return (samples[index] || 0) * (1 - amount) + (samples[index + 1] || 0) * amount;
	}
}

// A curve through the samples on both sides. Its slope at each sample matches the line between that sample's neighbours
class Hermite {
	read(samples, position) {
		const index = Math.floor(position);
		const after = position - index;
		if (after === 0) return samples[index] || 0;
		const before = 1 - after;
		const outside = -0.5 * after * before;
		return outside * (before * (samples[index - 1] || 0) + after * (samples[index + 2] || 0))
			+ before * (1 + after - 1.5 * after * after) * (samples[index] || 0)
			+ after * (1 + before - 1.5 * before * before) * (samples[index + 1] || 0);
	}
}

// Uses a table of windowed sinc weights. "points" is how many samples are mixed together, more is sharper but slower.
// "speed" is how fast the audio will be read. Above 1, frequencies which would no longer fit are removed at the same time,
// which needs more points. The other interpolators don't do this
class Sinc {
	constructor(points, speed) {
		const crossings = points / 2;
		const cutoff = Math.min(1, 1 / speed);
		this.keepsWhole = cutoff === 1;
		this.reach = Math.ceil(crossings / cutoff);
		this.size = this.reach * 2;
		// Wider filters are smoother, so they need less detail. Otherwise the table would be huge at high speeds
		this.steps = Math.max(4, Math.ceil(STEPS * cutoff));
		this.table = new Float64Array((this.steps + 1) * this.size);
		for (let step = 0; step <= this.steps; step++) {
			const weights = new Float64Array(this.size);
			for (let i = 0; i < this.size; i++) {
				const distance = (i + 1 - this.reach - step / this.steps) * cutoff;
				weights[i] = sinc(distance) * taper(distance / crossings);
			}
			this.table.set(normalize(weights), step * this.size);
		}
	}

	read(samples, position) {
		const index = Math.floor(position);
		const place = (position - index) * this.steps;
		if (place === 0 && this.keepsWhole) return index >= 0 && index < samples.length ? samples[index] : 0;
		const step = Math.floor(place);
		const row = step * this.size;
		const nextRow = row + this.size;
		const first = index + 1 - this.reach;
		const end = Math.min(this.size, samples.length - first);
		let near = 0;
		let far = 0;
		for (let i = Math.max(0, -first); i < end; i++) {
			const value = samples[first + i];
			near += value * this.table[row + i];
			far += value * this.table[nextRow + i];
		}
		return near + (far - near) * (place - step);
	}
}

function sincOption(points, quality) {
	return { id: `sinc${points}`, quality: quality, name: `Sinc, ${points} points`, create: function(speed) {
		return new Sinc(points, speed);
	} };
}

// Sorted from fastest to slowest, which is also roughest to cleanest, and grouped by quality
export const interpolations = [
	{ id: "nearest", quality: "Low", name: "None (nearest sample)", create: () => new Nearest() },
	{ id: "linear", quality: "Low", name: "Linear", create: () => new Linear() },
	{ id: "hermite", quality: "Medium", name: "Cubic (Hermite)", create: () => new Hermite() },
	sincOption(8, "Medium"),
	sincOption(16, "Medium"),
	sincOption(32, "High"),
	sincOption(64, "High"),
	sincOption(128, "High")
];

export function createInterpolator(id, speed = 1) {
	const found = interpolations.find(function(interpolation) {
		return interpolation.id === id;
	});
	if (!found) throw new Error(`Unknown interpolation: ${id}`);
	return found.create(speed);
}

// Convert a block of one channel. Absolute sample offsets keep the phase continuous across blocks.
// Include neighbouring input samples on each side for the interpolator, except at the ends of the signal.
export function resampleBlock(samples, interpolator, speed, inputStart, outputStart, length) {
	const output = new Float32Array(length);
	for (let i = 0; i < length; i++) {
		output[i] = interpolator.read(samples, (outputStart + i) * speed - inputStart);
	}
	return output;
}

// Removes frequencies above the cutoff, which is a fraction of the sample rate. A step above 1 only works out every second sample,
// or every third and so on, which is that much faster
export function lowPass(samples, cutoff, step = 1) {
	const reach = Math.ceil(3 / cutoff);
	// Both sides of the filter are the same, so only store one and add the samples in pairs
	const weights = new Float64Array(reach + 1);
	let sum = 0;
	for (let i = 0; i <= reach; i++) {
		weights[i] = sinc(2 * cutoff * i) * taper(i / (reach + 1));
		sum += i === 0 ? weights[i] : 2 * weights[i];
	}
	const padded = new Float32Array(samples.length + reach * 2);
	padded.set(samples, reach);
	const result = new Float32Array(Math.ceil(samples.length / step));
	for (let i = 0; i < result.length; i++) {
		const center = i * step + reach;
		let total = padded[center] * weights[0];
		for (let j = 1; j <= reach; j++) {
			total += (padded[center - j] + padded[center + j]) * weights[j];
		}
		result[i] = total / sum;
	}
	return result;
}
