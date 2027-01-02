// Makes FLAC files, which are lossless. The format is described in RFC 9639: https://www.rfc-editor.org/rfc/rfc9639
// Each block of samples is guessed from the samples before it, and only the differences are stored, as Rice codes

const BLOCK = 4096;
const MOST_ORDER = 12; // The most allowed at 48000 Hz and below if files should play everywhere
const MOST_SPLITS = 8;
const PRECISION = 14; // Bits for each coefficient
const MOST_SHIFT = 15;
const MOST_DIFFERENCE = 2 ** 30;
const MOST_FRAME_HEADER = 16; // Bytes, including the checksum after the frame

// Predictors which are part of the format, so their coefficients aren't stored. The closest sample is first
const FIXED = [[], [1], [2, -1], [3, -3, 1], [4, -6, 4, -1]];
const RATES = { 88200: 1, 176400: 2, 192000: 3, 8000: 4, 16000: 5, 22050: 6, 24000: 7, 32000: 8, 44100: 9, 48000: 10, 96000: 11 };
const DEPTHS = { 16: 4, 24: 6 };

const crc8 = createTable(8, 0x07);
const crc16 = createTable(16, 0x8005);

function createTable(bits, polynomial) {
	return Uint16Array.from({ length: 256 }, (_, i) => {
		let value = i << (bits - 8);
		for (let j = 0; j < 8; j++) value = (value << 1) ^ (value >> (bits - 1) & 1 ? polynomial : 0);
		return value & (2 ** bits - 1);
	});
}

class BitWriter {
	constructor(size) {
		this.bytes = new Uint8Array(size);
		this.length = 0;
		this.current = 0;
		this.free = 8;
	}

	// Up to 32 bits. Negative numbers are stored as two's complement
	write(value, bits) {
		while (bits > 0) {
			const count = Math.min(this.free, bits);
			bits -= count;
			this.current = (this.current << count) | ((value >>> bits) & ((1 << count) - 1));
			this.free -= count;
			if (this.free === 0) {
				this.bytes[this.length++] = this.current;
				this.current = 0;
				this.free = 8;
			}
		}
	}

	writeZeros(count) {
		for (; count > 32; count -= 32) this.write(0, 32);
		this.write(0, count);
	}

	align() {
		if (this.free < 8) this.write(0, this.free);
	}
}

// The checksum of the sound is left as zeros, which means unknown, as the header is written before the sound is made
export function flacHeader(count, length, sampleRate, depth) {
	const writer = new BitWriter(42);
	for (const letter of "fLaC") writer.write(letter.charCodeAt(0), 8);
	writer.write(0x80, 8); // The only metadata
	writer.write(34, 24);
	writer.write(BLOCK, 16);
	writer.write(BLOCK, 16);
	writer.write(0, 24); // Smallest and largest frames, also unknown
	writer.write(0, 24);
	writer.write(sampleRate, 20);
	writer.write(count - 1, 3);
	writer.write(depth - 1, 5);
	writer.write(Math.floor(length / 2 ** 32), 4);
	writer.write(length, 32);
	return writer.bytes;
}

// The size if nothing could be compressed, which files are never above
export function mostFlacSize(count, length, depth) {
	return 42 + length * count * depth / 8 + Math.ceil(length / BLOCK) * (MOST_FRAME_HEADER + count);
}

export class FlacEncoder {
	constructor(count, sampleRate, depth) {
		this.sampleRate = sampleRate;
		this.depth = depth;
		this.waiting = Array.from({ length: count }, () => new Int32Array(BLOCK));
		this.filled = 0;
		this.frames = 0;
	}

	// Gives the frames which are finished. The rest waits for more samples
	encode(channels) {
		const scale = 2 ** (this.depth - 1);
		const length = channels[0].length;
		const frames = [];
		for (let from = 0; from < length;) {
			const count = Math.min(BLOCK - this.filled, length - from);
			channels.forEach((channel, j) => {
				const waiting = this.waiting[j];
				for (let i = 0; i < count; i++) {
					waiting[this.filled + i] = Math.max(-scale, Math.min(scale - 1, Math.round(channel[from + i] * scale)));
				}
			});
			from += count;
			this.filled += count;
			if (this.filled === BLOCK) frames.push(this.flush());
		}
		return joinBytes(frames);
	}

	// Only the last frame can be shorter than the others
	flush() {
		const length = this.filled;
		if (length === 0) return new Uint8Array(0);
		this.filled = 0;
		return this.createFrame(this.waiting.map((channel) => channel.subarray(0, length)), length);
	}

	createFrame(channels, length) {
		const { depth, sampleRate } = this;
		const writer = new BitWriter(MOST_FRAME_HEADER + channels.length * (1 + Math.ceil(length * depth / 8)));
		const { layout, parts } = chooseLayout(channels, depth);
		writer.write(0xfff8, 16);
		writer.write(length === BLOCK ? 12 : 7, 4);
		writer.write(RATES[sampleRate] || 0, 4); // 0 means it's only in the file's header
		writer.write(layout, 4);
		writer.write(DEPTHS[depth], 3);
		writer.write(0, 1);
		writeNumber(writer, this.frames++);
		if (length !== BLOCK) writer.write(length - 1, 16);
		writer.write(getChecksum(writer, crc8, 8), 8);
		for (const part of parts) writePart(writer, part);
		writer.align();
		writer.write(getChecksum(writer, crc16, 16), 16);
		return writer.bytes.subarray(0, writer.length);
	}
}

function joinBytes(parts) {
	const bytes = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
	let position = 0;
	for (const part of parts) {
		bytes.set(part, position);
		position += part.length;
	}
	return bytes;
}

function getChecksum({ bytes, length }, table, bits) {
	let value = 0;
	for (let i = 0; i < length; i++) {
		value = ((value << 8) ^ table[(value >> (bits - 8)) ^ bytes[i]]) & (2 ** bits - 1);
	}
	return value;
}

// The same as UTF-8, but for bigger numbers too
function writeNumber(writer, value) {
	if (value < 128) return writer.write(value, 8);
	let extra = 1;
	while (value >= 2 ** (6 + 5 * extra)) extra++;
	writer.write((0xff00 >> (extra + 1)) | (value >>> (6 * extra)), 8);
	for (let i = extra - 1; i >= 0; i--) writer.write(0x80 | ((value >>> (6 * i)) & 63), 8);
}

// Channels are often similar, so one can be replaced by their difference, or both by their average and difference
function chooseLayout(channels, depth) {
	const parts = channels.map((channel) => choosePart(channel, depth));
	if (channels.length !== 2) return { layout: channels.length - 1, parts };
	const [left, right] = channels;
	const [leftPart, rightPart] = parts;
	const middle = choosePart(left.map((sample, i) => (sample + right[i]) >> 1), depth);
	const side = choosePart(left.map((sample, i) => sample - right[i]), depth + 1);
	const layouts = [
		{ layout: 1, parts },
		{ layout: 8, parts: [leftPart, side] },
		{ layout: 9, parts: [side, rightPart] },
		{ layout: 10, parts: [middle, side] }
	];
	const getSize = ({ parts: [first, second] }) => first.size + second.size;
	return layouts.reduce((best, layout) => getSize(layout) < getSize(best) ? layout : best);
}

// Finds the smallest way to store one channel. Sizes are in bits, and never less than what's written
function choosePart(samples, depth) {
	const length = samples.length;
	if (samples.every((sample) => sample === samples[0])) {
		return { type: 0, samples: samples.slice(0, 1), depth, size: 8 + depth };
	}
	let best = { type: 1, samples, depth, size: 8 + length * depth };
	const consider = function(type, coefficients, shift, extra) {
		const order = coefficients.length;
		const differences = findDifferences(samples, coefficients, shift);
		if (!differences) return;
		const codes = chooseCodes(differences, order);
		const size = 8 + order * depth + extra + codes.size;
		if (size < best.size) best = { type, samples: samples.subarray(0, order), depth, size, coefficients, shift, differences, codes };
	};
	FIXED.forEach((coefficients, order) => {
		if (order < length) consider(8 + order, coefficients, 0, 0);
	});
	const predictor = findPredictor(samples, depth);
	if (predictor) {
		const order = predictor.coefficients.length;
		consider(31 + order, predictor.coefficients, predictor.shift, 9 + order * PRECISION);
	}
	return best;
}

// Differences are folded so they're never negative: 0, -1, 1, -2, 2... Null if any are too big to store.
// The sums can need more than 32 bits, so they can't use integer operators
function findDifferences(samples, coefficients, shift) {
	const order = coefficients.length;
	const scale = 2 ** -shift;
	const differences = new Int32Array(samples.length);
	for (let i = order; i < samples.length; i++) {
		let sum = 0;
		for (let j = 0; j < order; j++) sum += coefficients[j] * samples[i - 1 - j];
		const difference = samples[i] - Math.floor(sum * scale);
		if (Math.abs(difference) >= MOST_DIFFERENCE) return null;
		differences[i] = difference < 0 ? -2 * difference - 1 : 2 * difference;
	}
	return differences;
}

// Splits the differences into equal pieces, each with the Rice parameter which suits it
function chooseCodes(differences, order) {
	const length = differences.length;
	let splits = 0;
	while (splits < MOST_SPLITS && length % 2 ** (splits + 1) === 0 && length >> (splits + 1) > order) splits++;
	let sums = new Float64Array(2 ** splits);
	const piece = length >> splits;
	for (let i = 0; i < sums.length; i++) {
		let sum = 0;
		for (let j = i === 0 ? order : i * piece; j < (i + 1) * piece; j++) sum += differences[j];
		sums[i] = sum;
	}
	let best;
	for (; splits >= 0; splits--) {
		const parameters = [];
		let size = 6;
		sums.forEach((sum, i) => {
			const count = (length >> splits) - (i === 0 ? order : 0);
			const getSize = (parameter) => count * (parameter + 1) + Math.floor(sum / 2 ** parameter);
			const low = Math.min(29, Math.max(0, Math.floor(Math.log2(sum / count * Math.LN2))));
			const parameter = getSize(low + 1) < getSize(low) ? low + 1 : low;
			parameters.push(parameter);
			size += getSize(parameter);
		});
		const bits = Math.max(...parameters) > 14 ? 5 : 4;
		size += bits * parameters.length;
		if (!best || size < best.size) best = { size, splits, parameters, bits };
		sums = sums.slice(0, sums.length / 2).map((_, i) => sums[2 * i] + sums[2 * i + 1]);
	}
	return best;
}

let taper = new Float64Array(0);

// A Tukey window, half of which is flat
function getTaper(length) {
	if (taper.length !== length) {
		taper = Float64Array.from({ length }, (_, i) => {
			const edge = Math.min(i + 0.5, length - i - 0.5) / (length / 4);
			return edge < 1 ? 0.5 - 0.5 * Math.cos(Math.PI * edge) : 1;
		});
	}
	return taper;
}

// Linear prediction, using the Levinson-Durbin method. The order is chosen from how big the differences should be
function findPredictor(samples, depth) {
	const length = samples.length;
	const most = Math.min(MOST_ORDER, length - 1);
	const shape = getTaper(length);
	const tapered = Float64Array.from(samples, (sample, i) => sample * shape[i]);
	const correlation = [];
	for (let lag = 0; lag <= most; lag++) {
		let sum = 0;
		for (let i = lag; i < length; i++) sum += tapered[i] * tapered[i - lag];
		correlation.push(sum);
	}
	let error = correlation[0];
	let coefficients = [];
	let best = null;
	let bestSize = Infinity;
	for (let order = 1; order <= most && error > 0; order++) {
		let sum = correlation[order];
		for (let j = 0; j < order - 1; j++) sum -= coefficients[j] * correlation[order - 1 - j];
		const reflection = sum / error;
		const last = coefficients;
		coefficients = [...last.map((value, j) => value - reflection * last[order - 2 - j]), reflection];
		error *= 1 - reflection * reflection;
		const bits = error > 0 ? Math.max(0, 0.5 * Math.log2(error / (2 * length))) : 0;
		const size = bits * (length - order) + order * (PRECISION + depth);
		if (size < bestSize) {
			bestSize = size;
			best = coefficients;
		}
	}
	return best && roundPredictor(best);
}

// Carries what was lost by rounding each coefficient into the next
function roundPredictor(coefficients) {
	const biggest = Math.max(...coefficients.map(Math.abs));
	if (!(biggest > 0 && biggest < Infinity)) return null;
	const most = 2 ** (PRECISION - 1);
	const shift = Math.max(0, Math.min(MOST_SHIFT, PRECISION - 2 - Math.floor(Math.log2(biggest))));
	let lost = 0;
	const rounded = coefficients.map((value) => {
		const exact = value * 2 ** shift + lost;
		const whole = Math.max(-most, Math.min(most - 1, Math.round(exact)));
		lost = exact - whole;
		return whole;
	});
	return { coefficients: rounded, shift };
}

function writePart(writer, { type, samples, depth, coefficients, shift, differences, codes }) {
	writer.write(type << 1, 8);
	for (const sample of samples) writer.write(sample, depth);
	if (!codes) return;
	if (type >= 32) {
		writer.write(PRECISION - 1, 4);
		writer.write(shift, 5);
		for (const coefficient of coefficients) writer.write(coefficient, PRECISION);
	}
	const { splits, parameters, bits } = codes;
	writer.write(bits - 4, 2);
	writer.write(splits, 4);
	const piece = differences.length >> splits;
	parameters.forEach((parameter, i) => {
		writer.write(parameter, bits);
		for (let j = i === 0 ? coefficients.length : i * piece; j < (i + 1) * piece; j++) {
			// The rest as zeros and a one, then the lowest bits. Most fit in a single write
			const zeros = differences[j] >>> parameter;
			if (zeros + parameter > 31) writer.writeZeros(zeros);
			writer.write((1 << parameter) | (differences[j] & ((1 << parameter) - 1)), (zeros + parameter > 31 ? 0 : zeros) + 1 + parameter);
		}
	});
}
