// The volume and panning controls, shared by tracks and clips. Laid out like Audacity's: a dial for panning, then a volume slider.
// Values appear above while dragging. Double click to reset, or right click to type

import { getDragSpeed, isCtrl } from "./Controls.js";
import { SILENT } from "./Engine.js";

const RADIUS = 9;
const SWEEP = 135; // Degrees either side of the top
const DRAG_DISTANCE = 160; // Pixels to turn a dial from one end to the other
const THUMB_SIZE = 14; // The style sheet uses the same number
const NAMESPACE = "http://www.w3.org/2000/svg";

function toPoint(degrees, radius) {
	const angle = degrees * Math.PI / 180;
	return `${(12 + Math.sin(angle) * radius).toFixed(2)} ${(12 - Math.cos(angle) * radius).toFixed(2)}`;
}

function getArc(from, to) {
	const [start, end] = [Math.min(from, to), Math.max(from, to)];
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

// What dials and sliders have in common. Each has to draw itself, and say how far it's been dragged
class Control {
	// Options are { label, low, high, initial, step, fineStep, format(value), parse(text), apply(state, value) }.
	// parse returns null if it doesn't understand
	constructor(project, options) {
		this.project = project;
		Object.assign(this, options);
		this.value = this.initial;
		this.drag = null;

		this.element = document.createElement("div");
		this.element.tabIndex = 0;
		this.element.setAttribute("role", "slider");
		this.element.setAttribute("aria-label", this.label);
		this.element.setAttribute("aria-valuemin", this.low);
		this.element.setAttribute("aria-valuemax", this.high);
		controls.set(this.element, this);

		this.bubble = document.createElement("span");
		this.bubble.className = "bubble";
		this.createLook();
		this.element.append(this.bubble);
		this.addListeners();
		this.show(this.initial);
	}

	// From 0 to 1
	toFraction(value) {
		return (value - this.low) / (this.high - this.low);
	}

	// Null means several things are selected and they're different. Changing it makes them the same
	show(newValue) {
		this.isMixed = newValue === null;
		this.value = this.isMixed ? this.initial : newValue;
		const text = this.isMixed ? "Varies" : this.format(this.value);
		this.draw(this.value);
		this.bubble.textContent = text;
		this.element.title = `${this.label}: ${text}`;
		this.element.classList.toggle("changed", this.value !== this.initial);
		this.element.classList.toggle("mixed", this.isMixed);
		this.element.setAttribute("aria-valuenow", this.value);
		this.element.setAttribute("aria-valuetext", text);
	}

	limit(value, step = this.fineStep) {
		const rounded = Math.round(value / step) * step;
		return Math.max(this.low, Math.min(this.high, parseFloat(rounded.toFixed(3))));
	}

	set(value) {
		this.project.change((state) => this.apply(state, this.limit(value)));
	}

	reset() {
		this.set(this.initial);
	}

	getMenuItems() {
		return [
			{ label: `Type ${this.label.toLowerCase()}...`, action: () => this.edit() },
			{ label: `Reset ${this.label.toLowerCase()}`, disabled: this.value === this.initial && !this.isMixed, action: () => this.reset() }
		];
	}

	// Moves by a fraction of the whole distance
	dragBy(fraction, isFine) {
		const drag = this.drag;
		if (!drag.moved) this.project.begin();
		drag.moved = true;
		drag.value = Math.max(this.low, Math.min(this.high, drag.value + fraction * (this.high - this.low)));
		this.project.update((state) => this.apply(state, this.limit(drag.value, isFine ? this.fineStep : this.step)));
	}

	addListeners() {
		const element = this.element;
		element.addEventListener("pointerdown", (e) => {
			if (e.button !== 0 || this.input) return;
			element.setPointerCapture(e.pointerId);
			this.drag = { x: e.clientX, y: e.clientY, value: this.value, distance: 0, moved: false };
			element.classList.add("dragging");
			this.press(e);
		});
		element.addEventListener("pointermove", (e) => {
			const drag = this.drag;
			if (!drag) return;
			// Adding up small steps lets Ctrl be pressed halfway without a jump
			const fraction = this.getMovement(e.clientX - drag.x, drag.y - e.clientY) * getDragSpeed(e);
			drag.distance += Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y);
			drag.x = e.clientX;
			drag.y = e.clientY;
			if (drag.moved || drag.distance >= 3) this.dragBy(fraction, isCtrl(e));
		});
		element.addEventListener("pointerup", () => {
			if (this.drag && this.drag.moved) this.project.commit();
			this.finishDrag();
		});
		element.addEventListener("pointercancel", () => this.cancel());
		element.addEventListener("dblclick", (e) => {
			if (!this.input) this.reset();
			e.stopPropagation();
		});
		element.addEventListener("keydown", (e) => {
			if (this.input) return;
			if (e.key === "Escape" && this.drag) {
				this.cancel();
				e.preventDefault();
				return;
			}
			const moves = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 };
			if (e.key === "Enter") {
				this.edit();
			} else if (moves[e.key] && !this.drag) {
				this.set(this.value + moves[e.key] * (isCtrl(e) ? this.fineStep : this.step));
			} else {
				return;
			}
			e.preventDefault();
			e.stopPropagation();
		});
	}

	// Before it moves. Sliders use this to jump to the mouse
	press() {}

	finishDrag() {
		this.drag = null;
		this.element.classList.remove("dragging");
	}

	cancel() {
		if (this.drag && this.drag.moved) this.project.cancel();
		this.finishDrag();
	}

	// Swaps the value for a text box
	edit() {
		if (this.input) return;
		const input = document.createElement("input");
		this.input = input;
		input.type = "text";
		input.className = "bubble";
		input.value = this.isMixed ? "" : this.format(this.value);
		input.setAttribute("aria-label", this.label);
		this.bubble.replaceWith(input);
		input.focus();
		input.select();
		const finish = (isAccepted) => {
			if (!this.input) return;
			this.input = null;
			const value = this.parse(input.value);
			input.replaceWith(this.bubble);
			if (isAccepted && value !== null) this.set(value);
		};
		input.addEventListener("keydown", (e) => {
			if (e.key !== "Enter" && e.key !== "Escape") return;
			finish(e.key === "Enter");
			e.stopPropagation();
		});
		input.addEventListener("blur", () => finish(true));
	}
}

class Dial extends Control {
	createLook() {
		this.element.className = "control dial";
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
		this.element.append(picture);
	}

	draw(value) {
		const toDegrees = (value) => (this.toFraction(value) * 2 - 1) * SWEEP;
		const degrees = toDegrees(value);
		this.fill.setAttribute("d", value === this.initial ? "" : getArc(toDegrees(this.initial), degrees));
		this.needle.setAttribute("d", `M${toPoint(degrees, 1)}L${toPoint(degrees, 5)}`);
	}

	// Up and right both turn it clockwise
	getMovement(right, up) {
		return (right + up) / DRAG_DISTANCE;
	}
}

class Slider extends Control {
	createLook() {
		this.element.className = "control mixSlider";
		for (const name of ["rail", "thumb"]) {
			const part = document.createElement("div");
			part.className = name;
			this.element.append(part);
		}
	}

	draw(value) {
		this.element.style.setProperty("--fraction", this.toFraction(value));
	}

	get travel() {
		return Math.max(1, this.element.clientWidth - THUMB_SIZE);
	}

	// Pressing the thumb doesn't move it, but pressing anywhere else brings it there. Holding Ctrl is for small changes, so it never jumps
	press(e) {
		if (isCtrl(e)) return;
		const x = e.clientX - this.element.getBoundingClientRect().left - THUMB_SIZE / 2;
		const jump = x / this.travel - this.toFraction(this.value);
		if (Math.abs(jump * this.travel) > THUMB_SIZE / 2) this.dragBy(jump);
	}

	getMovement(right) {
		return right / this.travel;
	}
}

// Both controls in a row. "change" gets the state, "volume" or "pan", and the new value
export class MixControls {
	constructor(project, change) {
		this.volume = new Slider(project, {
			label: "Volume", low: SILENT, high: 12, initial: 0, step: 0.5, fineStep: 0.1, format: formatVolume, parse: parseVolume,
			apply: (state, value) => change(state, "volume", value)
		});
		this.pan = new Dial(project, {
			label: "Panning", low: -100, high: 100, initial: 0, step: 1, fineStep: 1, format: formatPan, parse: parsePan,
			apply: (state, value) => change(state, "pan", value)
		});
		this.element = document.createElement("div");
		this.element.className = "mixControls";
		this.element.append(this.pan.element, this.volume.element);
	}

	show(volume, pan) {
		this.volume.show(volume);
		this.pan.show(pan);
	}
}
