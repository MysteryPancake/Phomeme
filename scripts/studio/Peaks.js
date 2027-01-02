// The lowest and highest samples of every small block, so waveforms draw quickly at any zoom. Each section is worked out once it's needed,
// as doing a whole recording at once made the page freeze, and clips often only show a little of it

const SMALLEST_BLOCK = 64;
const GROWING_BLOCK = 256;
const GROWTH = 4; // How much bigger the blocks get on each level
const SECTION = SMALLEST_BLOCK * GROWTH ** 5; // Samples to work out at once, which is also the biggest block

export class Peaks {
	constructor(channels) {
		this.channels = channels;
		this.length = channels[0].length;
		this.low = 0;
		this.high = 0;
		this.levels = [];
		this.isKnown = new Uint8Array(Math.ceil(this.length / SECTION)); // Which sections have been worked out
		for (let size = SMALLEST_BLOCK; size <= SECTION; size *= GROWTH) {
			const count = Math.ceil(this.length / size);
			this.levels.push({ size: size, lows: new Float32Array(count), highs: new Float32Array(count) });
			if (count <= 1000) break;
		}
	}

	// Works out any sections between two samples which aren't known yet
	prepare(from, to) {
		const last = Math.min(this.isKnown.length, Math.ceil(to / SECTION));
		for (let section = Math.floor(from / SECTION); section < last; section++) {
			if (this.isKnown[section]) continue;
			this.isKnown[section] = 1;
			const start = section * SECTION;
			const end = Math.min(this.length, start + SECTION);
			this.levels.forEach(({ size, lows, highs }, i) => {
				const below = this.levels[i - 1];
				for (let block = start / size; block * size < end; block++) {
					if (below) this.readBlocks(below, block * GROWTH, Math.min(below.lows.length, (block + 1) * GROWTH));
					else this.readSamples(block * size, Math.min(end, (block + 1) * size));
					lows[block] = this.low;
					highs[block] = this.high;
				}
			});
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
			this.prepare(Math.floor(from / level.size) * level.size, Math.ceil(to / level.size) * level.size);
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
