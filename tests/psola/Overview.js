// A small picture of the whole timeline with a box around what's visible.
// Drag the box to scroll, drag its ends to zoom, or press elsewhere to jump there

const HANDLE_WIDTH = 5;
const HANDLE_REACH = 9; // How close to an end counts as grabbing it
const SMALLEST_BOX = 24; // The box stays big enough to grab when zoomed in far

export class Overview {
	// The margin lines it up with the tracks. When dragged, onChange gets the first visible sample,
	// how many are visible, and if the end should stay still when that is too few
	constructor(canvas, margin, onChange) {
		this.canvas = canvas;
		this.context = canvas.getContext("2d");
		this.margin = margin;
		this.onChange = onChange;
		this.total = 0;
		this.peaks = new Map();
		this.addDragging();
	}

	// Clips are { samples, offset, row, color, background }
	setClips(clips) {
		this.clips = clips;
		this.peaks.clear();
	}

	get scale() {
		return (this.width - this.margin) / this.total;
	}

	getBox() {
		const start = this.margin + this.start * this.scale;
		const length = this.length * this.scale;
		const width = Math.max(SMALLEST_BOX, length);
		// Slide it as it grows, so it doesn't go past the end
		const progress = this.total > this.length ? this.start / (this.total - this.length) : 0;
		return { start: start - (width - length) * progress, end: start - (width - length) * progress + width };
	}

	findPart(x) {
		const box = this.getBox();
		const toStart = Math.abs(x - box.start);
		const toEnd = Math.abs(x - box.end);
		if (Math.min(toStart, toEnd) <= HANDLE_REACH) return toStart < toEnd ? "start" : "end";
		return x > box.start && x < box.end ? "middle" : "outside";
	}

	addDragging() {
		const canvas = this.canvas;
		const toX = (e) => e.clientX - canvas.getBoundingClientRect().left;
		let drag = null;
		canvas.addEventListener("pointerdown", (e) => {
			if (!this.total || e.button !== 0) return;
			const x = toX(e);
			let part = this.findPart(x);
			if (part === "outside") {
				this.onChange((x - this.margin) / this.scale - this.length / 2, this.length);
				part = "middle";
			}
			drag = { part: part, x: x, start: this.start, length: this.length };
			canvas.setPointerCapture(e.pointerId);
		});
		canvas.addEventListener("pointermove", (e) => {
			if (!this.total) return;
			if (!drag) {
				canvas.style.cursor = { start: "ew-resize", end: "ew-resize", middle: "grab", outside: "pointer" }[this.findPart(toX(e))];
				return;
			}
			const moved = (toX(e) - drag.x) / this.scale;
			const end = drag.start + drag.length;
			if (drag.part === "middle") {
				canvas.style.cursor = "grabbing";
				this.onChange(drag.start + moved, drag.length);
			} else if (drag.part === "start") {
				// The other end stays still
				const start = Math.max(0, Math.min(end - 1, drag.start + moved));
				this.onChange(start, end - start, true);
			} else {
				this.onChange(drag.start, Math.max(1, Math.min(this.total - drag.start, drag.length + moved)));
			}
		});
		const finish = function() {
			drag = null;
			canvas.style.cursor = "";
		};
		canvas.addEventListener("pointerup", finish);
		canvas.addEventListener("pointercancel", finish);
	}

	// Finding the loudest sample for every pixel is slow, so remember them
	getPeaks(clip, width) {
		const saved = this.peaks.get(clip);
		if (saved && saved.length === width) return saved;
		const peaks = new Float32Array(width);
		const size = clip.samples.length / width;
		const step = Math.max(1, Math.floor(size / 200));
		for (let x = 0; x < width; x++) {
			for (let i = Math.floor(x * size); i < (x + 1) * size && i < clip.samples.length; i += step) {
				peaks[x] = Math.max(peaks[x], Math.abs(clip.samples[i]));
			}
		}
		this.peaks.set(clip, peaks);
		return peaks;
	}

	draw(start, length, total, playhead) {
		Object.assign(this, { start, length, total });
		const ratio = window.devicePixelRatio || 1;
		const context = this.context;
		this.width = this.canvas.clientWidth;
		const height = this.canvas.clientHeight;
		this.canvas.width = Math.round(this.width * ratio);
		this.canvas.height = Math.round(height * ratio);
		context.setTransform(ratio, 0, 0, ratio, 0, 0);
		context.fillStyle = "#24292d";
		context.fillRect(0, 0, this.width, height);
		if (!total) return;
		const rows = Math.max(...this.clips.map((clip) => clip.row)) + 1;
		for (const clip of this.clips) {
			const x = this.margin + clip.offset * this.scale;
			const width = Math.max(1, Math.round(clip.samples.length * this.scale));
			const rowHeight = height / rows;
			const top = clip.row * rowHeight + 1;
			context.fillStyle = clip.background;
			context.fillRect(x, top, width, rowHeight - 2);
			context.fillStyle = clip.color;
			this.getPeaks(clip, width).forEach(function(peak, i) {
				const size = Math.max(1, Math.min(1, peak) * (rowHeight - 2));
				context.fillRect(x + i, top + (rowHeight - 2 - size) / 2, 1, size);
			});
		}
		const box = this.getBox();
		context.fillStyle = "rgba(21, 24, 27, 0.65)";
		context.fillRect(this.margin, 0, box.start - this.margin, height);
		context.fillRect(box.end, 0, this.width - box.end, height);
		context.fillStyle = "rgba(255, 255, 255, 0.1)";
		context.fillRect(box.start, 0, box.end - box.start, height);
		context.fillStyle = "#ff9a3c";
		context.fillRect(Math.round(this.margin + playhead * this.scale), 0, 1, height);
		context.fillStyle = "#dde2e5";
		context.fillRect(box.start, 0, HANDLE_WIDTH, height);
		context.fillRect(box.end - HANDLE_WIDTH, 0, HANDLE_WIDTH, height);
	}
}
