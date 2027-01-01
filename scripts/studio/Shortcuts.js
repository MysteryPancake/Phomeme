// Which keys do what. Keys are written like "Ctrl+Shift+Z", with Command counting as Ctrl on a Mac

import { COMMANDS } from "./Commands.js";
import { MOUSE, isMouseKey } from "./MouseBindings.js";

const items = [...COMMANDS, ...MOUSE];
const byId = new Map(items.map((item) => [item.id, item]));

function scope(id) {
	const item = byId.get(id);
	return item.gesture ? item.scope || id : "keyboard";
}

const NAMES = { " ": "Space", ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right" };
const MODIFIERS = ["Control", "Shift", "Alt", "Meta"];
const NOT_KEYS = ["AltGraph", "Dead", "Process", "Unidentified"];

// Turns a keyboard event into the same shortcut for both Preferences and the editor.
export function readKeys(e) {
	if (!e.key || NOT_KEYS.includes(e.key)) return null;
	const key = NAMES[e.key] || (e.key.length === 1 ? e.key.toUpperCase() : e.key);
	// Shift is already part of symbols: Shift and = is just +
	const isSymbol = key.length === 1 && key === key.toLowerCase();
	// On some keyboards symbols need AltGr, which looks like Ctrl and Alt together
	const isAltGr = isSymbol && e.getModifierState && e.getModifierState("AltGraph");
	const parts = [];
	if ((e.ctrlKey || e.metaKey || key === "Control" || key === "Meta") && !isAltGr) parts.push("Ctrl");
	if ((e.altKey || key === "Alt") && !isAltGr) parts.push("Alt");
	if ((e.shiftKey || key === "Shift") && !isSymbol) parts.push("Shift");
	if (!MODIFIERS.includes(key)) parts.push(key);
	return parts.join("+");
}

// Wait for release when the keys could also be part of a mouse gesture.
export function listenForKeys(onKey, onHold, capture = false) {
	let pending = null;
	let pointerDown = false;
	let pressed = null;
	const cancel = () => pending = null;
	for (const type of ["blur", "pointerdown", "pointerup", "pointercancel"]) {
		window.addEventListener(type, () => {
			pointerDown = type === "pointerdown";
			cancel();
		}, true);
	}
	window.addEventListener("wheel", cancel, { capture: true, passive: true });
	// Even keys consumed by a focused control count as part of a combination.
	window.addEventListener("keydown", (e) => {
		if (e.repeat) return;
		cancel();
		if (!MODIFIERS.includes(e.key)) pressed = readKeys(e);
	}, true);
	window.addEventListener("keydown", (e) => {
		const keys = readKeys(e);
		if (MODIFIERS.includes(e.key) || (!capture && isMouseKey(keys))) {
			if (!e.repeat && onHold(e, keys) && !pointerDown) pending = keys;
		} else if (!e.repeat || keys === pressed) {
			// Letting go of Ctrl before C shouldn't turn copying into splitting
			onKey(e, keys);
		}
	}, capture);
	window.addEventListener("keyup", (e) => {
		const keys = pending;
		cancel();
		if (keys) onKey(e, keys);
	}, capture);
}

export class Shortcuts {
	// Only the commands which were changed are stored
	constructor(storage, storageKey) {
		this.storage = storage;
		this.storageKey = storageKey;
		this.changed = {};
		this.listeners = [];
		try {
			const saved = JSON.parse(storage.getItem(storageKey)) || {};
			for (const { id } of items) {
				if (Array.isArray(saved[id]) && saved[id].every((keys) => typeof keys === "string")) this.changed[id] = saved[id];
			}
		} catch (error) {
			// Damaged, or the browser doesn't allow storage, so use the defaults
		}
	}

	onChange(listener) {
		this.listeners.push(listener);
	}

	getDefault(id) {
		return byId.get(id).keys;
	}

	get(id) {
		if (this.changed[id]) return this.changed[id];
		// A default gives way if the user chose it for something else
		const taken = Object.keys(this.changed).filter((other) => scope(id) === scope(other)).flatMap((other) => this.changed[other]);
		return this.getDefault(id).filter((keys) => !taken.includes(keys));
	}

	// For menus, which only have room for one
	getFirst(id) {
		return this.get(id)[0] || "";
	}

	isChanged(id) {
		return JSON.stringify(this.get(id)) !== JSON.stringify(this.getDefault(id));
	}

	// Which command some keys belong to
	find(keys, target = null) {
		const group = target ? scope(target) : "keyboard";
		const command = items.find(({ id }) => scope(id) === group && this.get(id).includes(keys));
		return command ? command.id : null;
	}

	takeFromOthers(id, list) {
		for (const other of Object.keys(this.changed)) {
			if (other !== id && scope(other) === scope(id)) this.changed[other] = this.changed[other].filter((keys) => !list.includes(keys));
		}
	}

	// Keys only ever do one thing in each context, so this takes them from whatever had them before
	set(id, list) {
		this.takeFromOthers(id, list);
		this.changed[id] = [...new Set(list)];
		this.finishChange();
	}

	reset(id) {
		delete this.changed[id];
		this.takeFromOthers(id, this.getDefault(id));
		this.finishChange();
	}

	resetAll(group = items) {
		for (const { id } of group) delete this.changed[id];
		this.finishChange();
	}

	finishChange() {
		for (const id of Object.keys(this.changed)) {
			if (JSON.stringify(this.changed[id]) === JSON.stringify(this.getDefault(id))) delete this.changed[id];
		}
		try {
			this.storage.setItem(this.storageKey, JSON.stringify(this.changed));
		} catch (error) {
			// They still work, they just won't be remembered
		}
		for (const listener of this.listeners) {
			listener();
		}
	}
}
