// The volume and panning controls, shared by tracks and clips. Each is a knob and a number, and its tooltip says which it is.
// Drag the knob or the number up or down to change it, or scroll over either. Double click the knob to reset it, or click the number to type.
// If several things are selected and they're different, turning it changes them all by the same amount. Typing or resetting makes them the same
import { uiY } from "./UiScale.js";
import { LONGEST_STRETCH, LOUDEST, SHORTEST_STRETCH, SILENT, WIDEST_SHIFT } from "./Clips.js";
import { getDragSpeed, isCtrl, isFine } from "./Controls.js";
import { addNumberEditing, formatOffset } from "./NumberEditing.js";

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
	// Options are { label, low, high, perPixel, step, fineStep, wheelStep, unit, format(value), parse(text), apply(state, edit) }.
	// They all start at 0, which points up. parse returns null if it doesn't understand. "edit" is a function which takes the value something has
	// now and returns the new one, and apply should use it on everything which is selected
	constructor(project, options) {
		this.project = project;
		Object.assign(this, options);
		this.value = 0;
		this.drag = null;
		this.turning = null; // While it's being changed: { isMixed, at, low, high, offset }. If the values are different, "at" is how far they've all moved

		this.element = document.createElement("div");
		this.element.className = `control ${this.label.toLowerCase()}`;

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

		this.element.append(this.knob, this.number);
		controls.set(this.element, this);
		this.addListeners();
		this.addTyping();
		this.show([0]);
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

	// Takes the value of everything which is selected. If they're different it's blank, and shows how much they've changed by while it's turned
	show(values) {
		this.values = values;
		this.isMixed = values.some((value) => value !== values[0]);
		const isOffset = this.turning !== null && this.turning.isMixed;
		this.value = isOffset ? this.turning.offset : this.isMixed ? 0 : values[0];
		const text = isOffset ? formatOffset(this.value, this.unit) : this.isMixed ? "Varies" : this.format(this.value);
		this.draw();
		if (document.activeElement !== this.number) this.number.value = this.isMixed && !isOffset ? "" : text;
		this.element.title = `${this.label}: ${text}`;
		this.element.classList.toggle("changed", this.value !== 0);
		this.element.classList.toggle("mixed", this.isMixed && !isOffset);
		this.knob.setAttribute("aria-valuenow", this.value);
		this.knob.setAttribute("aria-valuetext", text);
	}

	// For when it can't change anything
	setDisabled(isDisabled) {
		this.number.disabled = isDisabled;
		this.knob.tabIndex = isDisabled ? -1 : 0;
		this.knob.setAttribute("aria-disabled", isDisabled);
		this.element.classList.toggle("disabled", isDisabled);
	}

	limit(value, step = this.fineStep, { low, high } = this) {
		const rounded = Math.round(value / step) * step;
		return Math.max(low, Math.min(high, parseFloat(rounded.toFixed(3))));
	}

	// Gives everything the same value
	set(value) {
		this.project.change((state) => this.apply(state, () => this.limit(value)));
	}

	/* Turning it. Call start, then turnBy for each movement, then finish */

	start() {
		this.project.begin(); // This can finish another change, so check the values afterwards
		const { isMixed, values, low, high } = this;
		// Different values can move until all of them have reached an end
		const limits = isMixed ? { low: low - Math.max(...values), high: high - Math.min(...values) } : { low, high };
		this.turning = { isMixed, ...limits, at: isMixed ? 0 : this.value, offset: 0 };
	}

	// Going past an end doesn't count, so turning back works straight away
	turnBy(amount, isFine) {
		const { turning } = this;
		turning.at = Math.max(turning.low, Math.min(turning.high, turning.at + amount));
		const value = this.limit(turning.at, isFine ? this.fineStep : this.step, turning);
		turning.offset = value;
		// Each stops at the ends by itself, and always counts from where it began, so turning back brings back their differences.
		// They aren't rounded to a step, or that would change the differences too
		const edit = turning.isMixed ? (before) => parseFloat(Math.max(this.low, Math.min(this.high, before + value)).toFixed(6)) : () => value;
		this.project.update((state) => this.apply(state, edit));
	}

	finish(isAccepted = true) {
		this.turning = null;
		if (isAccepted) this.project.commit();
		else this.project.cancel();
		this.show(this.values); // Something else could have finished the change already
	}

	reset() {
		this.set(0);
	}

	getMenuItems() {
		if (this.number.disabled) return [];
		return [
			{ label: `Reset ${this.label.toLowerCase()}`, disabled: this.value === 0 && !this.isMixed, action: () => this.reset() },
			{ label: `Type ${this.label.toLowerCase()}...`, action: () => this.number.focus() }
		];
	}

	addListeners() {
		const element = this.knob;
		element.addEventListener("pointerdown", (e) => {
			if (e.button !== 0 || this.number.disabled) return;
			element.setPointerCapture(e.pointerId);
			this.drag = { y: uiY(e), distance: 0, moved: false };
		});
		element.addEventListener("pointermove", (e) => {
			const drag = this.drag;
			if (!drag) return;
			// Adding up small steps lets Ctrl be pressed halfway without a jump
			const up = drag.y - uiY(e);
			drag.distance += Math.abs(up);
			drag.y = uiY(e);
			// Up turns it clockwise
			if (!drag.moved && drag.distance < 3) return;
			if (!drag.moved) this.start();
			drag.moved = true;
			this.turnBy(up * this.perPixel * getDragSpeed(e), isFine(e));
		});
		element.addEventListener("pointerup", () => {
			if (this.drag && this.drag.moved) this.finish();
			this.drag = null;
		});
		element.addEventListener("pointercancel", () => this.cancel());
		element.addEventListener("dblclick", () => !this.number.disabled && this.reset());
		this.element.addEventListener("dblclick", (e) => e.stopPropagation()); // Or it would rename the track
		element.addEventListener("keydown", (e) => {
			if (this.number.disabled) return;
			if (e.key === "Escape" && this.drag) {
				this.cancel();
				e.preventDefault();
				return;
			}
			const moves = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 };
			if (e.key === "Enter") {
				this.number.focus();
			} else if (moves[e.key] && !this.drag) {
				this.start();
				this.turnBy(moves[e.key] * (isCtrl(e) ? this.fineStep : this.step), true);
				this.finish();
			} else {
				return;
			}
			e.preventDefault();
			e.stopPropagation();
		});
	}

	cancel() {
		if (this.drag && this.drag.moved) this.finish(false);
		this.drag = null;
	}

	addTyping() {
		let last = 0;
		addNumberEditing(this.number, (text) => {
			const value = this.parse(text);
			if (value !== null) this.set(value);
			this.show(this.values); // Tidies what was typed, or puts it back
		}, {
			getScale: () => this.perPixel,
			step: this.wheelStep,
			start: () => {
				last = 0;
				this.start();
			},
			move: (amount, isFine) => {
				this.turnBy(amount - last, isFine);
				last = amount;
			},
			end: () => this.finish(),
			cancel: () => this.finish(false)
		}, this.knob);
	}
}

// Both controls in a row. "change" gets the state, "volume" or "pan", and a function which takes the old value and returns the new one
export class MixControls {
	constructor(project, change) {
		this.volume = new Knob(project, {
			label: "Volume", low: SILENT, high: LOUDEST, perPixel: 0.25, step: 0.5, fineStep: 0.1, wheelStep: 1, unit: " dB",
			format: formatVolume, parse: parseVolume, apply: (state, edit) => change(state, "volume", edit)
		});
		this.pan = new Knob(project, {
			label: "Panning", low: -100, high: 100, perPixel: 1.25, step: 1, fineStep: 1, wheelStep: 10, unit: "",
			format: formatPan, parse: parsePan, apply: (state, edit) => change(state, "pan", edit)
		});
		this.element = document.createElement("div");
		this.element.className = "mixControls";
		this.element.append(this.volume.element, this.pan.element);
	}

	// Both are lists, with the value of everything which is selected
	show(volumes, pans) {
		this.volume.show(volumes);
		this.pan.show(pans);
	}
}

// Pitch is shown in semitones, and stretching as a percentage of the original length. Clips store both as ratios
function toSemitones(ratio) {
	return Math.round(Math.log2(ratio) * 1200) / 100;
}

export function formatPitch(semitones) {
	return `${semitones > 0 ? "+" : ""}${semitones} st`;
}

export function parsePitch(text) {
	const clean = text.trim().toLowerCase().replace("\u2212", "-").replace(/\s*(st|semitones?)$/, "");
	return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(clean) ? parseFloat(clean) : null;
}

// The knob is how far it is from 100%
export function formatStretch(change) {
	return `${parseFloat((100 + change).toFixed(1))}%`;
}

export function parseStretch(text) {
	const clean = text.trim().replace(/\s*%$/, "");
	return /^(\d+\.?\d*|\.\d+)$/.test(clean) ? parseFloat(clean) - 100 : null;
}

// Only clips have these, and the Clip panel puts them in rows. "change" gets the state, "pitch", "stretch" or "formants", and a function
// which takes the old ratio and returns the new one
export class ShiftControls {
	constructor(project, change) {
		const limit = 12 * Math.log2(WIDEST_SHIFT);
		const createSemitones = (label, name) => {
			return new Knob(project, {
				label: label, low: -limit, high: limit, perPixel: 0.1, step: 1, fineStep: 0.01, wheelStep: 1, unit: " st",
				format: formatPitch, parse: parsePitch, apply: (state, edit) => change(state, name, (ratio) => Math.pow(2, edit(Math.log2(ratio) * 12) / 12))
			});
		};
		this.pitch = createSemitones("Pitch", "pitch");
		this.formants = createSemitones("Formants", "formants");
		this.stretch = new Knob(project, {
			label: "Stretch", low: (SHORTEST_STRETCH - 1) * 100, high: (LONGEST_STRETCH - 1) * 100, perPixel: 0.5, step: 1, fineStep: 0.1, wheelStep: 5, unit: "%",
			format: formatStretch, parse: parseStretch, apply: (state, edit) => change(state, "stretch", (ratio) => 1 + edit((ratio - 1) * 100) / 100)
		});
	}

	// Lists of ratios, one for each clip
	show(pitches, stretches, formants) {
		this.pitch.show(pitches.map(toSemitones));
		this.formants.show(formants.map(toSemitones));
		this.stretch.show(stretches.map((stretch) => Math.round((stretch - 1) * 1000) / 10));
	}
}
