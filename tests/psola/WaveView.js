// Draws audio with its pitch marks above a piano roll. The canvas only covers what's visible

import { Kind } from "../../scripts/psola/PitchMarks.js";

const NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
export const LABEL_WIDTH = 48;
export const RULER_HEIGHT = 20;
const FONT = "11px \"Segoe UI Variable Text\", \"Segoe UI\", system-ui, sans-serif";
const LOWEST_NOTE = 36;
const HIGHEST_NOTE = 80;
const kindColors = {
	[Kind.NOISE]: "#3b3a2b",
	[Kind.SILENCE]: "#111315",
	[Kind.BURST]: "#8a3a3a"
};

export function noteFromFrequency(frequency) {
	return 12 * Math.log2(frequency / 440) + 69;
}

export class WaveView {
	// The background is a dark version of the colour, behind the waveform
	constructor(canvas, color, background) {
		this.canvas = canvas;
		this.context = canvas.getContext("2d");
		this.color = color;
		this.background = background;
		this.samples = new Float32Array(0);
		this.marks = [];
		this.parts = []; // Each is { start, end, name }, shown if there's more than one
		this.selection = null;
		this.playhead = null;
	}

	// Marks are { position, kind, period }, where the kind is of the sound after it. The period can be null
	setAudio(samples, sampleRate, marks) {
		this.samples = samples;
		this.sampleRate = sampleRate;
		this.marks = marks;
	}

	resize() {
		const scale = window.devicePixelRatio || 1;
		this.width = this.canvas.clientWidth;
		this.height = this.canvas.clientHeight;
		this.canvas.width = Math.round(this.width * scale);
		this.canvas.height = Math.round(this.height * scale);
		this.context.setTransform(scale, 0, 0, scale, 0, 0);
	}

	toSample(x) {
		return this.scroll + (x - LABEL_WIDTH) * this.samplesPerPixel;
	}

	toX(sample) {
		return LABEL_WIDTH + (sample - this.scroll) / this.samplesPerPixel;
	}

	noteToY(note) {
		const amount = (note - LOWEST_NOTE) / (HIGHEST_NOTE - LOWEST_NOTE);
		return this.height - amount * (this.height - this.waveHeight);
	}

	draw(scroll, samplesPerPixel) {
		this.scroll = scroll;
		this.samplesPerPixel = samplesPerPixel;
		this.resize();
		this.waveHeight = Math.round(this.height * 0.5);
		const context = this.context;
		this.middle = (RULER_HEIGHT + this.waveHeight) / 2;
		this.size = (this.waveHeight - RULER_HEIGHT) / 2;
		context.font = FONT;
		context.fillStyle = "#15181b";
		context.fillRect(0, 0, this.width, this.height);
		context.save();
		context.beginPath();
		context.rect(LABEL_WIDTH, 0, this.width - LABEL_WIDTH, this.height);
		context.clip();
		this.drawNotes();
		this.drawClip();
		this.drawKinds();
		this.drawRuler();
		if (this.selection) this.drawSelection();
		this.drawWave();
		this.drawMarks();
		this.drawPitch();
		if (this.parts.length > 1) this.drawParts();
		if (this.playhead !== null) this.drawPlayhead();
		context.restore();
		this.drawLabels();
	}

	visibleMarks() {
		const first = this.toSample(LABEL_WIDTH);
		const last = this.toSample(this.width);
		return this.marks.filter(function(mark, i, marks) {
			const next = marks[i + 1];
			return mark.position <= last && (!next || next.position >= first);
		});
	}

	drawClip() {
		const start = this.toX(0);
		this.context.fillStyle = "#1b1f22";
		this.context.fillRect(0, 0, this.width, this.waveHeight);
		this.context.fillStyle = this.background;
		this.context.fillRect(start, RULER_HEIGHT, this.toX(this.samples.length) - start, this.waveHeight - RULER_HEIGHT);
	}

	drawRuler() {
		const context = this.context;
		context.fillStyle = "#24292d";
		context.fillRect(LABEL_WIDTH, 0, this.width, RULER_HEIGHT);
		if (this.samples.length === 0) return;
		// Use the smallest round step which leaves room for the labels
		const smallest = 80 * this.samplesPerPixel / this.sampleRate;
		const power = Math.pow(10, Math.floor(Math.log10(smallest)));
		const step = [1, 2, 5, 10].map((size) => size * power).find((size) => size >= smallest);
		const digits = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
		context.textBaseline = "middle";
		const last = Math.min(this.samples.length, this.toSample(this.width)) / this.sampleRate;
		for (let i = Math.max(0, Math.floor(this.scroll / this.sampleRate / step)); i * step <= last; i++) {
			const x = Math.round(this.toX(i * step * this.sampleRate)) + 0.5;
			context.fillStyle = "#5b666e";
			context.fillRect(x, RULER_HEIGHT - 7, 1, 7);
			context.fillStyle = "#98a3aa";
			context.fillText(`${(i * step).toFixed(digits)} s`, x + 5, RULER_HEIGHT / 2);
		}
	}

	drawPlayhead() {
		const x = Math.round(this.toX(this.playhead)) + 0.5;
		this.drawLine(x, "#ff9a3c");
		this.context.fillStyle = "#ff9a3c";
		this.context.beginPath();
		this.context.moveTo(x - 6, 0);
		this.context.lineTo(x + 6, 0);
		this.context.lineTo(x, 10);
		this.context.fill();
	}

	drawKinds() {
		const marks = this.visibleMarks();
		for (let i = 0; i < marks.length; i++) {
			const color = kindColors[marks[i].kind];
			if (!color) continue;
			const start = Math.floor(this.toX(marks[i].position));
			const end = Math.floor(this.toX(i < marks.length - 1 ? marks[i + 1].position : this.samples.length));
			this.context.fillStyle = color;
			this.context.fillRect(start, RULER_HEIGHT, end - start, this.waveHeight - RULER_HEIGHT);
		}
	}

	drawNotes() {
		for (let note = LOWEST_NOTE; note < HIGHEST_NOTE; note++) {
			const y = this.noteToY(note + 0.5);
			this.context.fillStyle = NOTES[note % 12].length > 1 ? "#1a1e21" : "#22272b";
			this.context.fillRect(LABEL_WIDTH, y, this.width, this.noteToY(note - 0.5) - y);
		}
	}

	drawLabels() {
		const context = this.context;
		for (let note = LOWEST_NOTE; note < HIGHEST_NOTE; note++) {
			const y = this.noteToY(note + 0.5);
			context.fillStyle = NOTES[note % 12].length > 1 ? "#1a1e21" : "#b4bcc1";
			context.fillRect(0, y, LABEL_WIDTH, this.noteToY(note - 0.5) - y - 0.5);
		}
		context.fillStyle = "#24292d";
		context.fillRect(0, 0, LABEL_WIDTH, this.waveHeight);
		context.textBaseline = "middle";
		for (let note = LOWEST_NOTE; note < HIGHEST_NOTE; note += 12) {
			// The keys are thinner than the text, so give it a background
			const y = Math.min(this.height - 8, this.noteToY(note));
			context.fillStyle = "#b4bcc1";
			context.fillRect(24, y - 7, LABEL_WIDTH - 24, 14);
			context.fillStyle = "#15181b";
			context.fillText(NOTES[note % 12] + (Math.floor(note / 12) - 1), 28, y);
		}
	}

	drawSelection() {
		const start = this.toX(this.selection.start);
		this.context.fillStyle = "rgba(255, 255, 255, 0.1)";
		this.context.fillRect(start, 0, this.toX(this.selection.end) - start, this.height);
	}

	drawWave() {
		const context = this.context;
		const { middle, size } = this;
		context.strokeStyle = this.color;
		context.beginPath();
		if (this.samplesPerPixel < 2) {
			for (let i = Math.max(0, Math.floor(this.scroll)); i < Math.min(this.samples.length, this.toSample(this.width) + 1); i++) {
				context.lineTo(this.toX(i), middle - this.samples[i] * size);
			}
		} else {
			for (let x = LABEL_WIDTH; x < this.width; x++) {
				const start = Math.max(0, Math.floor(this.toSample(x)));
				const end = Math.min(this.samples.length, Math.floor(this.toSample(x + 1)));
				if (start >= end) continue;
				const step = Math.max(1, Math.floor((end - start) / 200));
				let low = this.samples[start];
				let high = low;
				for (let i = start; i < end; i += step) {
					low = Math.min(low, this.samples[i]);
					high = Math.max(high, this.samples[i]);
				}
				context.moveTo(x + 0.5, middle - high * size - 0.5);
				context.lineTo(x + 0.5, middle - low * size + 0.5);
			}
		}
		context.stroke();
	}

	drawMarks() {
		if (this.samplesPerPixel > 40) return;
		const { middle, size } = this;
		this.context.fillStyle = "white";
		for (const mark of this.visibleMarks()) {
			if (mark.kind !== Kind.VOICED) continue;
			const value = this.samples[Math.round(mark.position)] || 0;
			this.context.beginPath();
			this.context.arc(this.toX(mark.position), middle - value * size, 3, 0, Math.PI * 2);
			this.context.fill();
		}
	}

	drawPitch() {
		const context = this.context;
		context.strokeStyle = this.color;
		context.lineWidth = 2;
		context.beginPath();
		let drawing = false;
		for (const mark of this.visibleMarks()) {
			if (mark.kind !== Kind.VOICED || !mark.period) {
				drawing = false;
				continue;
			}
			const x = this.toX(mark.position + mark.period / 2);
			const y = this.noteToY(noteFromFrequency(this.sampleRate / mark.period));
			if (drawing) {
				context.lineTo(x, y);
			} else {
				context.moveTo(x, y);
			}
			drawing = true;
		}
		context.stroke();
		context.lineWidth = 1;
	}

	drawParts() {
		const context = this.context;
		context.textBaseline = "top";
		for (const part of this.parts) {
			const start = this.toX(part.start);
			const end = this.toX(part.end);
			if (end < LABEL_WIDTH || start > this.width) continue;
			this.drawLine(start, "#98a3aa");
			// Keep the name visible while any of the part is, without covering the next one
			const left = Math.max(LABEL_WIDTH, start) + 4;
			context.save();
			context.beginPath();
			context.rect(left, 0, end - left - 4, this.height);
			context.clip();
			context.fillStyle = "#dde2e5";
			context.fillText(part.name, left, RULER_HEIGHT + 4);
			context.restore();
		}
	}

	drawLine(x, color) {
		this.context.strokeStyle = color;
		this.context.beginPath();
		this.context.moveTo(x, 0);
		this.context.lineTo(x, this.height);
		this.context.stroke();
	}
}
