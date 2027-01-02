// A list of different ways to say something, in the Sentence panel and the window for typing a sentence. Each is drawn as its clips, see
// ClipStrip.js. Pointing at one plays it, with a line which follows the sound

import { ClipStrip } from "./ClipStrip.js";

export const LISTEN_DELAY = 80; // Milliseconds over one before it plays, so moving past others is silent

// The same for anything which sounds the same. It's for an option, or anything else with { runs, fades }
export function getSoundKey({ runs, fades = [] }) {
	return JSON.stringify([runs.map((run) => [run[0].recording.id, run[0].start, run[run.length - 1].end]), fades]);
}

export class AlternativeList {
	// "onPoint" gets the option under the mouse, or null once there isn't one. "onChoose" gets the position of the one which was clicked.
	// "getColor" is for the colour of the track they'd be on. "onDrag" is only for lists which can be dragged from. It gets the option, or null
	// once it has been let go of
	constructor(mixing, element, { onPoint, onChoose, getColor, onDrag = null }) {
		Object.assign(this, { mixing, element, onPoint, getColor, canDrag: onDrag !== null });
		this.options = [];
		this.rows = []; // { item, strip, key, isVisible } for each option
		this.marked = -1; // The position of the highlighted one
		this.pointed = null; // The option under the mouse
		this.broken = new WeakSet(); // Recordings which couldn't be decoded
		this.playhead = document.createElement("span");
		this.playhead.className = "playhead";
		const find = (e) => {
			const item = e.target.closest("[role=option]");
			return item ? [...element.children].indexOf(item) : -1;
		};
		// The list can appear or change under a mouse which isn't moving, and that shouldn't interrupt anything
		let place = "";
		element.addEventListener("pointermove", (e) => {
			const moved = `${e.clientX} ${e.clientY}`;
			const option = this.options[find(e)] || null;
			if (moved === place || option === this.pointed) return;
			place = moved;
			this.pointed = option;
			if (option) onPoint(option);
		});
		element.addEventListener("pointerleave", () => this.leave());
		element.addEventListener("click", (e) => {
			if (find(e) >= 0) onChoose(find(e));
		});
		element.addEventListener("dragstart", (e) => {
			const option = this.options[find(e)];
			this.leave(); // Or it would keep playing
			if (!option || !onDrag(option)) {
				e.preventDefault();
				return;
			}
			e.dataTransfer.effectAllowed = "copy";
			e.dataTransfer.setData("text/plain", mixing.describeOption(option).pieces.join(" ")); // Some browsers need something
		});
		element.addEventListener("dragend", () => onDrag && onDrag(null));
		new ResizeObserver(() => this.draw()).observe(element);
		// Only those on screen are decoded
		this.observer = new IntersectionObserver((entries) => {
			for (const { target, isIntersecting } of entries) {
				const row = this.rows.find(({ item }) => item === target);
				if (row) row.isVisible = isIntersecting;
			}
			this.load();
		});
	}

	leave() {
		if (!this.pointed) return;
		this.pointed = null;
		this.onPoint(null);
	}

	show(options) {
		this.pointed = null;
		this.options = options;
		this.marked = -1;
		this.broken = new WeakSet(); // They could have been replaced since
		this.observer.disconnect();
		this.rows = options.map((option, i) => {
			const { pieces, before, after, names, length } = this.mixing.describeOption(option);
			const item = document.createElement("div"); // Some browsers can't drag buttons
			item.draggable = this.canDrag;
			item.id = `${this.element.id}${i}`;
			item.setAttribute("role", "option");
			const text = pieces.join(" | ");
			item.setAttribute("aria-label", `${text}, ${length}`);
			item.title = `${[before, text, after].filter(Boolean).join(" ")} (${names.join(", ")}), ${length}`;
			const canvas = document.createElement("canvas");
			item.append(canvas);
			return { item, strip: new ClipStrip(this.mixing.view, canvas, this.mixing.previews.create(option)), key: getSoundKey(option), isVisible: false };
		});
		this.element.hidden = options.length === 0;
		this.element.replaceChildren(...this.rows.map(({ item }) => item));
		this.draw();
		this.rows.forEach(({ item }) => this.observer.observe(item));
		this.followSound(); // What's playing could be in the new list too
	}

	// For options which sound the same as those already here, so nothing under the mouse is interrupted
	refresh(options) {
		if (this.pointed) this.pointed = options[this.options.indexOf(this.pointed)] || null;
		this.options = options;
		this.element.hidden = options.length === 0;
		this.draw();
	}

	// While looking for others. The old ones stay, and it's empty if there aren't any
	setBusy(isBusy) {
		if (isBusy) {
			this.element.setAttribute("aria-busy", true);
			this.element.hidden = false;
		} else {
			this.element.removeAttribute("aria-busy");
			this.element.hidden = this.options.length === 0;
		}
	}

	// Highlights the one in this position, or none
	mark(index) {
		const changed = [this.marked, index];
		this.marked = index;
		this.rows.forEach(({ item }, i) => item.setAttribute("aria-selected", i === index));
		if (changed[0] !== index) changed.forEach((i) => this.rows[i] && this.drawRow(this.rows[i]));
	}

	/* Drawing */

	drawRow(row) {
		row.strip.draw(this.getColor(), this.rows.indexOf(row) === this.marked);
		row.item.classList.toggle("busy", row.strip.preview.pieces.some(({ file, snippet }) => !snippet && !this.broken.has(file)));
	}

	draw() {
		if (this.rows.length === 0 || this.element.clientWidth === 0) return;
		this.rows.forEach((row) => this.drawRow(row));
		this.load();
	}

	// Decodes one recording at a time, starting from the top. The list can change while it does
	async load() {
		if (this.isLoading) return;
		this.isLoading = true;
		try {
			for (let file = this.findNext(); file; file = this.findNext()) await this.loadFile(file);
		} finally {
			this.isLoading = false;
		}
	}

	getMissing(row) {
		return row.isVisible ? row.strip.getMissing().filter(({ file }) => !this.broken.has(file)) : [];
	}

	findNext() {
		for (const row of this.rows) {
			const [piece] = this.getMissing(row);
			if (piece) return piece.file;
		}
		return null;
	}

	async loadFile(file) {
		const { snippets } = this.mixing.previews;
		const whole = await snippets.decode(file);
		if (!whole) {
			this.broken.add(file);
			this.rows.forEach((row) => this.drawRow(row));
			return;
		}
		const wanted = this.rows.map((row) => ({ row, pieces: this.getMissing(row).filter((piece) => piece.file === file) })).filter(({ pieces }) => pieces.length > 0);
		for (const { row, pieces } of wanted) {
			for (const piece of pieces) piece.snippet = snippets.cut(file, whole, piece.from, piece.to);
			this.drawRow(row);
		}
		// Finding peaks is slower, so the waveforms don't wait for it
		for (const { row, pieces } of wanted) {
			const unknown = pieces.filter((piece) => row.strip.needsMarks(piece));
			if (unknown.length === 0) continue;
			for (const { snippet } of unknown) await snippets.findMarks(file, whole, snippet);
			if (this.rows.includes(row)) this.drawRow(row);
		}
	}

	/* The playhead */

	// Moves the line across whichever is playing, until it stops
	followSound() {
		cancelAnimationFrame(this.frame);
		const sound = this.mixing.playing;
		const row = sound && this.rows.find(({ key }) => key === sound.key);
		if (!row) {
			this.playhead.remove();
			return;
		}
		if (this.playhead.parentElement !== row.item) row.item.append(this.playhead);
		this.playhead.style.transform = `translateX(${Math.floor(sound.progress * (row.item.clientWidth - 1))}px)`;
		this.frame = requestAnimationFrame(() => this.followSound());
	}
}
