// A small picture of the whole timeline with a box around what's visible.
// Drag the box to scroll, drag its ends to zoom, or press elsewhere to jump there

import { pixelRatio, uiBounds, uiX } from "./UiScale.js";

const HANDLE_REACH = 9; // How close to an end counts as grabbing it
const SMALLEST_BOX = 24; // The box stays big enough to grab when zoomed in far

export class Overview {
	// The margin lines it up with the tracks. When dragged, onChange gets where the box starts, its length,
	// and if its end should stay still when it's too short. Everything can be in seconds or samples, as long as it matches
	constructor(canvas, margin, onChange) {
		this.canvas = canvas;
		this.context = canvas.getContext("2d");
		this.margin = margin;
		this.onChange = onChange;
		this.total = 0;
		this.clips = [];
		this.rows = 1;
		this.drag = null; // { part, x, start, length, total }
		this.picture = document.createElement("canvas");
		this.addDragging();
	}

	// Clips are { start, length, row, color, background, getPeak }. getPeak returns the loudest value between two
	// points of the clip, from 0 to 1. Clips with no sound have "boxes" instead, which are the { start, end } of each word
	setClips(clips, rows) {
		this.clips = clips;
		this.rows = Math.max(1, rows);
		this.pictureKey = null;
	}

	get scale() {
		return (this.width - this.margin) / this.total;
	}

	// How far along the bar x is, from 0 to 1
	toFraction(x) {
		return Math.max(0, Math.min(1, (x - this.margin) / (this.width - this.margin)));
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
		const toX = (e) => uiX(e) - uiBounds(canvas).left;
		const showCursor = (e) => {
			canvas.style.cursor = { start: "ew-resize", end: "ew-resize", middle: "grab", outside: "pointer" }[this.findPart(toX(e))];
		};
		canvas.addEventListener("pointerdown", (e) => {
			if (!this.total || e.button !== 0) return;
			const x = toX(e);
			let part = this.findPart(x);
			let start = this.start;
			if (part === "outside") {
				// this.start only changes at the next draw, so remember where it's going or dragging would jump back
				start = Math.max(0, Math.min(this.total - this.length, (x - this.margin) / this.scale - this.length / 2));
				this.onChange(start, this.length);
				part = "middle";
			}
			this.drag = { part: part, x: x, start: start, length: this.length, total: this.total };
			canvas.setPointerCapture(e.pointerId);
			if (part === "middle") canvas.style.cursor = "grabbing";
		});
		canvas.addEventListener("pointermove", (e) => {
			const { drag } = this;
			if (!this.total) return;
			if (!drag) {
				showCursor(e);
				return;
			}
			const moved = (toX(e) - drag.x) / this.scale;
			const end = drag.start + drag.length;
			if (drag.part === "middle") {
				this.onChange(Math.min(this.total - drag.length, drag.start + moved), drag.length);
			} else if (drag.part === "start") {
				// The other end stays still
				const start = Math.max(0, Math.min(end - 1, drag.start + moved));
				this.onChange(start, end - start, true);
			} else {
				this.onChange(drag.start, Math.max(1, Math.min(this.total - drag.start, drag.length + moved)));
			}
		});
		const finish = (e) => {
			this.drag = null;
			if (this.latest) this.draw(...this.latest);
			showCursor(e);
		};
		canvas.addEventListener("pointerup", finish);
		canvas.addEventListener("pointercancel", finish);
	}

	// Drawing every clip is slow, so keep a picture of them until something changes
	drawPicture(height, ratio) {
		const key = [this.width, height, ratio, this.total].join();
		if (this.pictureKey === key) return;
		this.pictureKey = key;
		this.picture.width = this.canvas.width;
		this.picture.height = this.canvas.height;
		const context = this.picture.getContext("2d");
		context.setTransform(ratio, 0, 0, ratio, 0, 0);
		context.fillStyle = "#14181d";
		context.fillRect(0, 0, this.width, height);
		context.fillStyle = "#0c0f13";
		context.fillRect(this.margin, 0, this.width, height);
		const rowHeight = height / this.rows;
		const size = Math.max(1, rowHeight - (rowHeight > 6 ? 2 : 0));
		for (const clip of this.clips) {
			const x = this.margin + clip.start * this.scale;
			const width = Math.max(1, Math.round(clip.length * this.scale));
			const middle = (clip.row + 0.5) * rowHeight;
			context.fillStyle = clip.background;
			context.fillRect(x, middle - size / 2, width, size);
			context.fillStyle = clip.color;
			if (clip.boxes) {
				for (const { start, end } of clip.boxes) {
					const left = Math.round(this.margin + start * this.scale);
					// With a gap between words, unless they're too small
					context.fillRect(left, middle - size / 4, Math.max(1, Math.round(this.margin + end * this.scale) - left - 1), size / 2);
				}
				continue;
			}
			for (let i = 0; i < width; i++) {
				const peak = Math.max(1, Math.min(1, clip.getPeak(i / width, (i + 1) / width)) * size);
				context.fillRect(x + i, middle - peak / 2, 1, peak);
			}
		}
	}

	draw(start, length, total, playhead) {
		this.latest = [start, length, total, playhead];
		// The total gets smaller while scrolling back from past the end, but that would move the box away from the mouse
		Object.assign(this, { start, length, total: this.drag ? Math.max(total, this.drag.total) : total });
		const ratio = pixelRatio();
		const context = this.context;
		this.width = this.canvas.clientWidth;
		const height = this.canvas.clientHeight;
		this.canvas.width = Math.round(this.width * ratio);
		this.canvas.height = Math.round(height * ratio);
		if (!this.total || !this.canvas.width || !this.canvas.height) return;
		this.drawPicture(height, ratio);
		context.drawImage(this.picture, 0, 0);
		context.setTransform(ratio, 0, 0, ratio, 0, 0);
		const box = this.getBox();
		context.fillStyle = "rgba(255, 255, 255, 0.16)";
		context.fillRect(box.start, 0, box.end - box.start, height);
		context.fillStyle = "#62b3ff";
		context.fillRect(Math.round(this.margin + playhead * this.scale), 0, 1, height);
	}
}
