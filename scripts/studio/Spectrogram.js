// Spectrograms of recordings. Only what's on screen is made, in pieces which are remembered. Each zoom level has its own pieces,
// and the nearest ones are shown until they're ready

import { getReach } from "../audio/Spectrum.js";

const COLUMNS = 256; // In each piece
const ROWS = 320;
const SMALLEST_HOP = 32; // Samples between columns
const MOST_MOMENTS = 4; // In each column when zoomed out, or a long recording would take ages
const LIMIT = 160; // Pieces to remember, which are about 330 kB each

// What has to be measured for a piece, as { samples, moments }. Moments are positions in those samples, with enough on both sides to measure them
export function getMoments(channels, piece, hop, reach) {
	const size = reach * 2;
	const perColumn = Math.max(1, Math.min(MOST_MOMENTS, Math.ceil(hop / size)));
	const starts = Array.from({ length: COLUMNS * perColumn }, (_, i) => Math.round((piece * COLUMNS + (i + 0.5) / perColumn) * hop) - reach);
	const mix = (samples, at, start, length) => {
		for (const channel of channels) {
			for (let i = Math.max(0, -start); i < length && start + i < channel.length; i++) samples[at + i] += channel[start + i] / channels.length;
		}
	};
	const whole = starts[starts.length - 1] + size - starts[0];
	const isApart = whole > starts.length * size;
	const samples = new Float32Array(isApart ? starts.length * size : whole);
	if (isApart) starts.forEach((start, i) => mix(samples, i * size, start, size));
	else mix(samples, 0, starts[0], whole);
	return { samples: samples, moments: starts.map((start, i) => (isApart ? i * size : start - starts[0]) + reach) };
}

export class Spectrogram {
	constructor() {
		this.onReady = () => {}; // Called after each piece
		this.worker = null;
		this.sources = new WeakMap(); // Numbers for recordings, by their original file as they can be decoded more than once
		this.lastSource = 0;
		this.pieces = new Map(); // { source, hop, piece, image } by key. Those used longest ago are first, and the image is null if it failed
		this.wanted = [];
		this.isBusy = false;
	}

	// Call this before drawing, and "search" afterwards
	begin() {
		this.wanted = [];
	}

	// The times are seconds in the recording, and toX gives their place on screen
	draw(context, file, start, end, toX, top, height) {
		const original = file.blob || file.buffer;
		if (!original || !file.duration) return;
		if (!this.sources.has(original)) this.sources.set(original, ++this.lastSource);
		const source = this.sources.get(original);
		const sampleRate = file.buffer ? file.buffer.sampleRate : file.spectrogramRate;
		if (!sampleRate) return;
		file.spectrogramRate = sampleRate; // It's still needed if the audio is unloaded
		const perPixel = (end - start) * sampleRate / (toX(end) - toX(start));
		const hop = Math.max(SMALLEST_HOP, Math.pow(2, Math.floor(Math.log2(perPixel))));
		const length = hop * COLUMNS / sampleRate; // Seconds in each piece
		const distance = (piece) => Math.abs(Math.log2(piece.hop / hop));
		const drawPiece = ({ hop, piece, image }) => {
			const [from, to] = [piece, piece + 1].map((i) => Math.round(toX(i * hop * COLUMNS / sampleRate)));
			if (image && to > toX(start) && from < toX(end)) context.drawImage(image, from, top, to - from + 1, height); // They overlap, or there would be a faint line between them
		};
		const others = [...this.pieces.values()].filter((piece) => piece.source === source && piece.hop !== hop);
		const visible = [];
		for (let piece = Math.max(0, Math.floor(start / length)); piece * length < Math.min(end, file.duration); piece++) {
			const key = `${source} ${hop} ${piece}`;
			const found = this.pieces.get(key);
			if (found) {
				this.pieces.delete(key); // So it's last
				this.pieces.set(key, found);
				visible.push(found);
			} else if (file.buffer) {
				this.wanted.push({ key: key, file: file, source: source, hop: hop, piece: piece });
			}
		}
		// The nearest zoom levels go on top
		if (this.wanted.length > 0) others.sort((a, b) => distance(b) - distance(a)).forEach(drawPiece);
		visible.forEach(drawPiece);
	}

	search() {
		if (this.isBusy || this.wanted.length === 0) return;
		const { key, file, source, hop, piece } = this.wanted.shift();
		const { buffer } = file;
		if (!this.worker) this.worker = new Worker(new URL("SpectrogramWorker.js", import.meta.url), { type: "module" });
		const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
		const { samples, moments } = getMoments(channels, piece, hop, getReach(buffer.sampleRate));
		this.isBusy = true;
		const finish = (image) => {
			this.isBusy = false;
			this.pieces.set(key, { source: source, hop: hop, piece: piece, image: image });
			for (const old of this.pieces.keys()) {
				if (this.pieces.size <= LIMIT) break;
				this.pieces.delete(old);
			}
			this.onReady();
		};
		this.worker.onmessage = ({ data }) => {
			const image = new OffscreenCanvas(COLUMNS, ROWS);
			image.getContext("2d").putImageData(new ImageData(data, COLUMNS, ROWS), 0, 0);
			finish(image);
		};
		this.worker.onerror = (e) => {
			e.preventDefault();
			console.warn("Part of a spectrogram couldn't be made", e.message);
			this.worker.terminate();
			this.worker = null;
			finish(null);
		};
		this.worker.postMessage({ samples: samples, sampleRate: buffer.sampleRate, moments: moments, columns: COLUMNS, rows: ROWS }, [samples.buffer]);
	}
}
