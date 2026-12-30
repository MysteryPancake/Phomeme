// Which keys do what. Keys are written like "Ctrl+Shift+Z", with Command counting as Ctrl on a Mac

// In the order the Preferences window shows them. The default is a list, as a command can have several keys or none
export const COMMANDS = [
	{ id: "playStop", group: "Playback", label: "Play or stop", keys: ["Space"] },
	{ id: "playPause", group: "Playback", label: "Play or pause", keys: [] },
	{ id: "record", group: "Playback", label: "Record", keys: ["R"] },
	{ id: "toStart", group: "Playback", label: "Go to start", keys: ["Home"] },
	{ id: "toEnd", group: "Playback", label: "Go to end", keys: ["End"] },
	{ id: "loop", group: "Playback", label: "Loop on or off", keys: ["L"] },
	{ id: "undo", group: "Editing", label: "Undo", keys: ["Ctrl+Z"] },
	{ id: "redo", group: "Editing", label: "Redo", keys: ["Ctrl+Y", "Ctrl+Shift+Z"] },
	{ id: "cut", group: "Editing", label: "Cut", keys: ["Ctrl+X"] },
	{ id: "copy", group: "Editing", label: "Copy", keys: ["Ctrl+C"] },
	{ id: "paste", group: "Editing", label: "Paste at playhead", keys: ["Ctrl+V"] },
	{ id: "duplicate", group: "Editing", label: "Duplicate", keys: ["Ctrl+D"] },
	{ id: "delete", group: "Editing", label: "Delete", keys: ["Delete", "Backspace"] },
	{ id: "selectAll", group: "Editing", label: "Select all", keys: ["Ctrl+A"] },
	{ id: "addTrack", group: "Editing", label: "Add track", keys: [] },
	{ id: "split", group: "Clips", label: "Split at playhead", keys: ["K"] },
	{ id: "moveStart", group: "Clips", label: "Move start to playhead", keys: ["["] },
	{ id: "moveEnd", group: "Clips", label: "Move end to playhead", keys: ["]"] },
	{ id: "trimStart", group: "Clips", label: "Trim start to playhead", keys: ["Ctrl+["] },
	{ id: "trimEnd", group: "Clips", label: "Trim end to playhead", keys: ["Ctrl+]"] },
	{ id: "reverse", group: "Clips", label: "Reverse on or off", keys: [] },
	{ id: "rippleDelete", group: "Ripple", label: "Ripple delete", keys: ["Ctrl+Delete", "Ctrl+Backspace"] },
	{ id: "rippleCut", group: "Ripple", label: "Ripple cut", keys: ["Ctrl+Shift+X"] },
	{ id: "ripplePaste", group: "Ripple", label: "Ripple paste at playhead", keys: ["Ctrl+Shift+V"] },
	{ id: "rippleDuplicate", group: "Ripple", label: "Ripple duplicate", keys: ["Ctrl+Shift+D"] },
	{ id: "rippleTrimStart", group: "Ripple", label: "Ripple trim start to playhead", keys: ["Ctrl+{"] },
	{ id: "rippleTrimEnd", group: "Ripple", label: "Ripple trim end to playhead", keys: ["Ctrl+}"] },
	{ id: "zoomIn", group: "View", label: "Zoom in", keys: ["+", "="] },
	{ id: "zoomOut", group: "View", label: "Zoom out", keys: ["-"] },
	{ id: "fit", group: "View", label: "Fit to window", keys: [] },
	{ id: "snap", group: "View", label: "Snap on or off", keys: [] },
	{ id: "centrePlayhead", group: "View", label: "Centred playhead on or off", keys: [] },
	{ id: "new", group: "Project", label: "New", keys: [] },
	{ id: "open", group: "Project", label: "Open", keys: ["Ctrl+O"] },
	{ id: "save", group: "Project", label: "Save", keys: ["Ctrl+S"] },
	{ id: "close", group: "Project", label: "Close", keys: [] },
	{ id: "nextProject", group: "Project", label: "Next session", keys: [] },
	{ id: "previousProject", group: "Project", label: "Previous session", keys: [] },
	{ id: "import", group: "Project", label: "Import", keys: [] },
	{ id: "preferences", group: "Project", label: "Preferences", keys: ["Ctrl+,"] }
];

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
		return COMMANDS.find((command) => command.id === id).keys;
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
