// The volume and panning controls, shared by tracks and clips. Laid out like Adobe Audition's: each is a letter, a knob and a number.
// Drag the knob or the number up or down to change it. Double click the knob to reset it, or click the number to type
import { LOUDEST, SILENT } from "./Clips.js";
import { getDragSpeed, isCtrl, isFine } from "./Controls.js";
import { addNumberEditing } from "./NumberEditing.js";

const RADIUS = 9;
const SWEEP = 135; // Degrees from the top to the lowest value
const NAMESPACE = "http://www.w3.org/2000/svg";

function toPoint(degrees, radius) {
	const angle = degrees * Math.PI / 180;
	return `${(12 + Math.sin(angle) * radius).toFixed(2)} ${(12 - Math.cos(angle) * radius).toFixed(2)}`;
}

function getArc(from, to) {
	const [start, end] = [Math.min(from, to), Math.max(from, to)];
	if (end - start >= 360) return `${getArc(0, 180)}${getArc(180, 359.9)}`;
	return `M${toPoint(start, RADIUS)}A${RADIUS} ${RADIUS} 0 ${end - start > 180 ? 1 : 0} 1 ${toPoint(end, RADIUS)}`;
}

export function formatVolume(decibels) {
	return `${decibels <= SILENT ? "-\u221e" : `${decibels > 0 ? "+" : ""}${decibels}`} dB`;
}

export function parseVolume(text) {
	const clean = text.trim().toLowerCase().replace("\u2212", "-").replace(/\s*db$/, "");
	if (["-\u221e", "-inf", "off"].includes(clean)) return SILENT;
	return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(clean) ? parseFloat(clean) : null;
}

export function formatPan(pan) {
	return pan === 0 ? "0" : `${pan < 0 ? "L" : "R"}${Math.abs(pan)}`;
}

// Accepts L30, 30L or -30
export function parsePan(text) {
	const clean = text.trim().toUpperCase();
	const side = clean.replace(/[^LR]/g, "");
	const number = clean.replace(/[LR]/g, "").trim();
	if (side.length > 1 || !/^[+-]?\d+\.?\d*$/.test(number)) return null;
	if (side === "") return parseFloat(number);
	return Math.abs(parseFloat(number)) * (side === "L" ? -1 : 1);
}

const controls = new WeakMap(); // Elements to controls, for the right click menu

export function findControl(target) {
	const element = target.closest(".control");
	return element ? controls.get(element) : null;
}

class Knob {
	// Options are { label, letter, low, high, perPixel, step, fineStep, wheelStep, format(value), parse(text), apply(state, value) }.
	// They all start at 0, which points up. parse returns null if it doesn't understand
	constructor(project, options) {
		this.project = project;
		Object.assign(this, options);
		this.value = 0;
		this.drag = null;

		this.element = document.createElement("div");
		this.element.className = `control ${this.label.toLowerCase()}`;
		const letter = document.createElement("span");
		letter.className = "letter";
		letter.textContent = this.letter;
		letter.setAttribute("aria-hidden", "true");

		this.knob = document.createElement("div");
		this.knob.className = "knob";
		this.knob.tabIndex = 0;
		this.knob.setAttribute("role", "slider");
		this.knob.setAttribute("aria-label", this.label);
		this.knob.setAttribute("aria-valuemin", this.low);
		this.knob.setAttribute("aria-valuemax", this.high);
		this.createPicture();

		this.number = document.createElement("input");
		this.number.type = "text";
		this.number.className = "time";
		this.number.autocomplete = "off";
		this.number.spellcheck = false;
		this.number.setAttribute("aria-label", this.label);

		this.element.append(letter, this.knob, this.number);
		controls.set(this.element, this);
		this.addListeners();
		this.addTyping();
		this.show(0);
	}

	createPicture() {
		const picture = document.createElementNS(NAMESPACE, "svg");
		picture.setAttribute("viewBox", "0 0 24 24");
		const [back, fill, needle] = ["back", "fill", "needle"].map((name) => {
			const path = document.createElementNS(NAMESPACE, "path");
			path.setAttribute("class", name);
			picture.append(path);
			return path;
		});
		back.setAttribute("d", getArc(-SWEEP, SWEEP));
		this.fill = fill;
		this.needle = needle;
		this.knob.append(picture);
	}

	// Volume has no end, so its needle keeps going round
	draw() {
		const degrees = this.value / -this.low * SWEEP;
		this.fill.setAttribute("d", this.value === 0 ? "" : getArc(0, degrees));
		this.needle.setAttribute("d", `M${toPoint(degrees, 1)}L${toPoint(degrees, 6)}`);
	}

	// Null means several things are selected and they're different. Changing it makes them the same
	show(newValue) {
		this.isMixed = newValue === null;
		this.value = this.isMixed ? 0 : newValue;
		const text = this.isMixed ? "Varies" : this.format(this.value);
		this.draw();
		if (document.activeElement !== this.number) this.number.value = this.isMixed ? "" : this.format(this.value);
		this.element.title = `${this.label}: ${text}`;
		this.element.classList.toggle("changed", this.value !== 0);
		this.element.classList.toggle("mixed", this.isMixed);
		this.knob.setAttribute("aria-valuenow", this.value);
		this.knob.setAttribute("aria-valuetext", text);
	}

	limit(value, step = this.fineStep) {
		const rounded = Math.round(value / step) * step;
		return Math.max(this.low, Math.min(this.high, parseFloat(rounded.toFixed(3))));
	}

	set(value) {
		this.project.change((state) => this.apply(state, this.limit(value)));
	}

	reset() {
		this.set(0);
	}

	getMenuItems() {
		return [
			{ label: `Reset ${this.label.toLowerCase()}`, disabled: this.value === 0 && !this.isMixed, action: () => this.reset() },
			{ label: `Type ${this.label.toLowerCase()}...`, action: () => this.number.focus() }
		];
	}

	dragBy(amount, isFine) {
		const drag = this.drag;
		if (!drag.moved) this.project.begin();
		drag.moved = true;
		drag.value = Math.max(this.low, Math.min(this.high, drag.value + amount));
		this.project.update((state) => this.apply(state, this.limit(drag.value, isFine ? this.fineStep : this.step)));
	}

	addListeners() {
		const element = this.knob;
		element.addEventListener("pointerdown", (e) => {
			if (e.button !== 0) return;
			element.setPointerCapture(e.pointerId);
			this.drag = { y: e.clientY, value: this.value, distance: 0, moved: false };
		});
		element.addEventListener("pointermove", (e) => {
			const drag = this.drag;
			if (!drag) return;
			// Adding up small steps lets Ctrl be pressed halfway without a jump
			const up = drag.y - e.clientY;
			drag.distance += Math.abs(up);
			drag.y = e.clientY;
			// Up turns it clockwise
			if (drag.moved || drag.distance >= 3) this.dragBy(up * this.perPixel * getDragSpeed(e), isFine(e));
		});
		element.addEventListener("pointerup", () => {
			if (this.drag && this.drag.moved) this.project.commit();
			this.finishDrag();
		});
		element.addEventListener("pointercancel", () => this.cancel());
		element.addEventListener("dblclick", () => this.reset());
		this.element.addEventListener("dblclick", (e) => e.stopPropagation()); // Or it would rename the track
		element.addEventListener("keydown", (e) => {
			if (e.key === "Escape" && this.drag) {
				this.cancel();
				e.preventDefault();
				return;
			}
			const moves = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 };
			if (e.key === "Enter") {
				this.number.focus();
			} else if (moves[e.key] && !this.drag) {
				this.set(this.value + moves[e.key] * (isCtrl(e) ? this.fineStep : this.step));
			} else {
				return;
			}
			e.preventDefault();
			e.stopPropagation();
		});
	}

	finishDrag() {
		this.drag = null;
	}

	cancel() {
		if (this.drag && this.drag.moved) this.project.cancel();
		this.finishDrag();
	}

	addTyping() {
		let before = 0;
		addNumberEditing(this.number, (text) => {
			const value = this.parse(text);
			if (value !== null) this.set(value);
			this.show(this.isMixed ? null : this.value); // Tidies what was typed, or puts it back
		}, {
			getScale: () => this.perPixel,
			step: this.wheelStep,
			start: () => {
				before = this.value;
				this.project.begin();
			},
			move: (amount, isFine) => this.project.update((state) => this.apply(state, this.limit(before + amount, isFine ? this.fineStep : this.step))),
			end: () => this.project.commit(),
			cancel: () => this.project.cancel()
		});
	}
}

// Both controls in a row. "change" gets the state, "volume" or "pan", and the new value
export class MixControls {
	constructor(project, change) {
		this.volume = new Knob(project, {
			label: "Volume", letter: "V", low: SILENT, high: LOUDEST, perPixel: 0.25, step: 0.5, fineStep: 0.1, wheelStep: 1,
			format: formatVolume, parse: parseVolume, apply: (state, value) => change(state, "volume", value)
		});
		this.pan = new Knob(project, {
			label: "Panning", letter: "P", low: -100, high: 100, perPixel: 1.25, step: 1, fineStep: 1, wheelStep: 10,
			format: formatPan, parse: parsePan, apply: (state, value) => change(state, "pan", value)
		});
		this.element = document.createElement("div");
		this.element.className = "mixControls";
		this.element.append(this.volume.element, this.pan.element);
	}

	show(volume, pan) {
		this.volume.show(volume);
		this.pan.show(pan);
	}
}
