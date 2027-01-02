// Shows how loud the sound is, and the loudest it has been. Anything past 0 dB gets cut off, which distorts it

import { pixelRatio } from "./UiScale.js";

const LOWEST = -60; // Decibels at the left end
const HIGHEST = 3;
const FALL = 30; // Decibels the bars fall each second, so short sounds can be seen
const NUMBER_WIDTH = 40;
const NARROW = 100; // Narrower than this, there's no room for the number
const SCALE_HEIGHT = 13;
// Where each colour starts
const COLORS = [[LOWEST, "#4fc76b"], [-18, "#e3c04a"], [-6, "#ee5d50"]];
const TOO_LOUD = "#ee5d50";
const TOO_LOUD_TEXT = "#ff8f84"; // Lighter, so it can be read on a selected track

export function toDecibels(level) {
	return level > 0 ? 20 * Math.log10(level) : -Infinity;
}

export function formatPeak(decibels) {
	if (decibels < LOWEST) return "-\u221e";
	// Round towards louder, so it never claims there's room when there isn't
	const rounded = Math.ceil(decibels * 10 - 1e-6) / 10;
	return `${rounded > 0 ? "+" : ""}${rounded.toFixed(1).replace("-0.0", "0.0")}`;
}

export class Meter {
	// Without a scale it's only the bars
	constructor(canvas, hasScale) {
		this.canvas = canvas;
		this.hasScale = hasScale;
		this.bars = [-Infinity, -Infinity];
		this.peaks = [-Infinity, -Infinity];
		canvas.addEventListener("click", () => this.reset());
		new ResizeObserver(() => this.draw()).observe(canvas);
	}

	// Forgets the loudest level
	reset() {
		this.peaks = [-Infinity, -Infinity];
		this.draw();
	}

	// Shows the loudest left and right samples since last time
	update(levels, seconds) {
		for (let i = 0; i < 2; i++) {
			const level = toDecibels(levels[i]);
			this.bars[i] = Math.max(level, this.bars[i] - seconds * FALL);
			this.peaks[i] = Math.max(level, this.peaks[i]);
		}
		this.draw();
	}

	get isFalling() {
		return this.bars.some((bar) => bar > LOWEST);
	}

	draw() {
		const ratio = pixelRatio();
		const { clientWidth: width, clientHeight: height } = this.canvas;
		this.canvas.width = Math.round(width * ratio);
		this.canvas.height = Math.round(height * ratio);
		const hasNumber = this.hasScale && width >= NARROW;
		const length = width - (hasNumber ? NUMBER_WIDTH : 0);
		if (length <= 0) return;
		const context = this.canvas.getContext("2d");
		context.setTransform(ratio, 0, 0, ratio, 0, 0);
		const barHeight = (height - (this.hasScale ? SCALE_HEIGHT : 0) - 1) / 2;
		const toX = (decibels) => length * Math.max(0, Math.min(1, (decibels - LOWEST) / (HIGHEST - LOWEST)));
		for (let i = 0; i < 2; i++) {
			const y = i * (barHeight + 1);
			context.fillStyle = "#050709";
			context.fillRect(0, y, length, barHeight);
			COLORS.forEach(([from, color], j) => {
				const end = Math.min(toX(this.bars[i]), j + 1 < COLORS.length ? toX(COLORS[j + 1][0]) : length);
				context.fillStyle = color;
				if (end > toX(from)) context.fillRect(toX(from), y, end - toX(from), barHeight);
			});
			if (this.peaks[i] > LOWEST) {
				context.fillStyle = this.peaks[i] > 0 ? TOO_LOUD : "#f4f6f8";
				context.fillRect(Math.min(length - 2, Math.round(toX(this.peaks[i])) - 1), y, 2, barHeight);
			}
		}
		const loudest = Math.max(...this.peaks);
		this.canvas.title = `Peak: ${formatPeak(loudest)} dB`;
		if (!this.hasScale) return;
		const font = "\"Segoe UI Variable Text\", \"Segoe UI\", system-ui, sans-serif";
		context.font = `10px ${font}`;
		context.textBaseline = "alphabetic";
		context.textAlign = "center";
		const step = length < 160 ? 24 : 12;
		for (let decibels = 0; decibels > LOWEST; decibels -= 6) {
			context.fillStyle = "rgba(244, 246, 248, 0.3)";
			context.fillRect(Math.round(toX(decibels)), 2 * barHeight + 2, 1, 3);
			context.fillStyle = "rgba(244, 246, 248, 0.7)";
			if (decibels % step === 0) context.fillText(decibels, toX(decibels), height);
		}
		if (!hasNumber) return;
		context.font = `12px ${font}`;
		context.textAlign = "right";
		context.fillStyle = loudest > 0 ? TOO_LOUD_TEXT : "#f4f6f8";
		context.fillText(formatPeak(loudest), width, 2 * barHeight - 2);
	}
}

// Keeps every meter moving
export class MeterGroup {
	// "getMeters" returns pairs of a meter and its key. "read" returns a Map of keys to the loudest left and right samples
	// since it was last called, and "isActive" whether anything is playing
	constructor(getMeters, read, isActive) {
		Object.assign(this, { getMeters, read, isActive });
		this.isRunning = false;
	}

	reset() {
		this.read(); // Forget anything which hasn't been shown yet
		for (const [meter] of this.getMeters()) {
			meter.reset();
		}
	}

	// Keeps going until the sound has stopped and the bars have fallen
	start() {
		if (this.isRunning) return;
		this.isRunning = true;
		let last = performance.now();
		const step = (now) => {
			const levels = this.read();
			const seconds = Math.max(0, now - last) / 1000;
			last = now;
			const meters = this.getMeters();
			for (const [meter, key] of meters) {
				meter.update(levels.get(key) || [0, 0], seconds);
			}
			this.isRunning = this.isActive() || meters.some(([meter]) => meter.isFalling);
			if (this.isRunning) requestAnimationFrame(step);
		};
		requestAnimationFrame(step);
	}
}
