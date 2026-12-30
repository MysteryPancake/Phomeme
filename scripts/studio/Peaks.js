// The lowest and highest samples of every small block, worked out once, so waveforms draw quickly at any zoom

const SMALLEST_BLOCK = 64;
const GROWING_BLOCK = 256;
const GROWTH = 4; // How much bigger the blocks get on each level

export class Peaks {
	constructor(channels) {
		this.channels = channels;
		this.length = channels[0].length;
		this.low = 0;
		this.high = 0;
		this.levels = [];
		const count = Math.ceil(this.length / SMALLEST_BLOCK);
		const first = { size: SMALLEST_BLOCK, lows: new Float32Array(count), highs: new Float32Array(count) };
		for (let i = 0; i < count; i++) {
			this.readSamples(i * SMALLEST_BLOCK, Math.min(this.length, (i + 1) * SMALLEST_BLOCK));
			first.lows[i] = this.low;
			first.highs[i] = this.high;
		}
		this.levels.push(first);
		for (let last = first; last.lows.length > 1000; last = this.levels[this.levels.length - 1]) {
			const size = Math.ceil(last.lows.length / GROWTH);
			const next = { size: last.size * GROWTH, lows: new Float32Array(size), highs: new Float32Array(size) };
			for (let i = 0; i < size; i++) {
				this.readBlocks(last, i * GROWTH, Math.min(last.lows.length, (i + 1) * GROWTH));
				next.lows[i] = this.low;
				next.highs[i] = this.high;
			}
			this.levels.push(next);
		}
	}

	// Sets low and high to the range between two samples. They're properties to avoid making an object for every pixel
	read(from, to) {
		from = Math.max(0, Math.floor(from));
		to = Math.min(this.length, Math.max(from + 1, Math.ceil(to)));
		if (from >= to) {
			this.low = 0;
			this.high = 0;
			return;
		}
		let level = null;
		for (const candidate of this.levels) {
			if (candidate.size * 2 <= to - from) level = candidate;
		}
		if (level) {
			this.readBlocks(level, Math.floor(from / level.size), Math.ceil(to / level.size));
		} else {
			this.readSamples(from, to);
		}
	}

	readSamples(from, to) {
		let low = Infinity;
		let high = -Infinity;
		for (const samples of this.channels) {
			for (let i = from; i < to; i++) {
				if (samples[i] < low) low = samples[i];
				if (samples[i] > high) high = samples[i];
			}
		}
		this.low = low;
		this.high = high;
	}

	readBlocks(level, from, to) {
		let low = Infinity;
		let high = -Infinity;
		for (let i = from; i < to; i++) {
			if (level.lows[i] < low) low = level.lows[i];
			if (level.highs[i] > high) high = level.highs[i];
		}
		this.low = low;
		this.high = high;
	}
}

// The same for a recording which is still being made. It has a single level, as the levels above would keep changing
export class GrowingPeaks {
	constructor() {
		this.length = 0;
		this.low = 0;
		this.high = 0;
		this.lows = [];
		this.highs = [];
	}

	add(channels) {
		for (const samples of channels) {
			for (let i = 0; i < samples.length; i++) {
				const block = Math.floor((this.length + i) / GROWING_BLOCK);
				if (block === this.lows.length) {
					this.lows.push(samples[i]);
					this.highs.push(samples[i]);
				}
				if (samples[i] < this.lows[block]) this.lows[block] = samples[i];
				if (samples[i] > this.highs[block]) this.highs[block] = samples[i];
			}
		}
		this.length += channels[0].length;
	}

	read(from, to) {
		const first = Math.max(0, Math.floor(from / GROWING_BLOCK));
		const last = Math.min(this.lows.length, Math.max(first + 1, Math.ceil(to / GROWING_BLOCK)));
		this.low = first < last ? Infinity : 0;
		this.high = first < last ? -Infinity : 0;
		for (let i = first; i < last; i++) {
			if (this.lows[i] < this.low) this.low = this.lows[i];
			if (this.highs[i] > this.high) this.high = this.highs[i];
		}
	}
}
