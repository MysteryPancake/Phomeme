// Which keys do what. Keys are written like "Ctrl+Shift+Z", with Command counting as Ctrl on a Mac

import { COMMANDS, getCommand } from "./Commands.js";

const NAMES = { " ": "Space", ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right" };
const NOT_KEYS = ["Control", "Shift", "Alt", "Meta", "AltGraph", "CapsLock", "NumLock", "ScrollLock", "Dead", "Process", "Unidentified"];

// Turns a keyboard event into text, or null if only something like Ctrl is held
export function readKeys(e) {
	if (!e.key || NOT_KEYS.includes(e.key)) return null;
	const key = NAMES[e.key] || (e.key.length === 1 ? e.key.toUpperCase() : e.key);
	// Shift is already part of symbols: Shift and = is just +
	const isSymbol = key.length === 1 && key === key.toLowerCase();
	// On some keyboards symbols need AltGr, which looks like Ctrl and Alt together
	const isAltGr = isSymbol && e.getModifierState && e.getModifierState("AltGraph");
	const parts = [];
	if ((e.ctrlKey || e.metaKey) && !isAltGr) parts.push("Ctrl");
	if (e.altKey && !isAltGr) parts.push("Alt");
	if (e.shiftKey && !isSymbol) parts.push("Shift");
	return [...parts, key].join("+");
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
			for (const { id } of COMMANDS) {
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
		return getCommand(id).keys;
	}

	get(id) {
		if (this.changed[id]) return this.changed[id];
		// A default gives way if the user chose it for something else
		const taken = Object.values(this.changed).flat();
		return this.getDefault(id).filter((keys) => !taken.includes(keys));
	}

	// For menus, which only have room for one
	getFirst(id) {
		return this.get(id)[0] || "";
	}

	isChanged(id) {
		return JSON.stringify(this.get(id)) !== JSON.stringify(this.getDefault(id));
	}

	get isAnyChanged() {
		return COMMANDS.some(({ id }) => this.isChanged(id));
	}

	// Which command some keys belong to
	find(keys) {
		const command = COMMANDS.find(({ id }) => this.get(id).includes(keys));
		return command ? command.id : null;
	}

	takeFromOthers(id, list) {
		for (const other of Object.keys(this.changed)) {
			if (other !== id) this.changed[other] = this.changed[other].filter((keys) => !list.includes(keys));
		}
	}

	// Keys only ever do one thing, so this takes them from whatever had them before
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

	resetAll() {
		this.changed = {};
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
