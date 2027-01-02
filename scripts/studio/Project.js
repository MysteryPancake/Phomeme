// Everything the user can edit, with undo. This only holds plain data, so it can be copied and saved as JSON.
// Times are in seconds, volumes are in decibels, and panning is from -100 (left) to 100 (right). The audio itself is in Library.js
//
// bpm, beats, beatUnit: the tempo and time signature. Use setTempo in Clips.js to change the tempo, as clips follow it. For 6/8, beats is 6 and beatUnit is 8
// tuning: which pitches the rows of the piano roll are at, see Tunings.js. Only there if it isn't the standard one
// groups: { id, name, files, duration }, a recording. The files are { audio, transcript }, with the ID of each it has
// tracks: { id, name, color, volume, pan, muted, solo, height }, from top to bottom. Those which were never resized have no height
// clips: { id, group, track, start, offset, duration, volume, pan }, where the offset is how far into the recording it begins.
// Linked timeline clips share a numeric link ID.
// Clips can also have "stretch", "pitch", "formants", "blend" and "window", see getSound in Clips.js.
// Clips with notes which were changed also have "notes", and "noteEdges" if they were split, joined or slid. See the end of Notes.js
// Optional soundEdges correct the placement of unpitched sections in recording time, without moving the pitch.
// Reversed clips also have "reversed", and play the same part of the recording backwards
// sentences: see Sentences.js. Clips which belong to one also have its ID, as "sentence", and "parts"

import { keepBoundaries } from "./ClipJoins.js";
import { startRemembering, stopRemembering } from "./Remembered.js";

export const UNDO_LIMIT = 200;
export const DEFAULT_TEMPO = 120;
export const DEFAULT_SIGNATURE = { beats: 4, beatUnit: 4 };

// When each thing was last put on an undo or redo stack, so the newest of several stacks can be found
const orders = new WeakMap();
let lastOrder = 0;

export function push(stack, item) {
	orders.set(item, ++lastOrder);
	stack.push(item);
}

export function getLastOrder(stack) {
	return stack.length > 0 ? orders.get(stack[stack.length - 1]) : 0;
}

export function createState() {
	return { nextId: 1, bpm: DEFAULT_TEMPO, ...DEFAULT_SIGNATURE, groups: [], tracks: [], clips: [], sentences: [] };
}

function copyState(state) {
	return structuredClone(state);
}

// Uses the old version of everything inside something new which is the same, so they only take memory once. Returns the old one if all of it is.
// Things with IDs can move around in their list. Each old one is only used once, or editing one thing could change another
function share(before, after) {
	if (Object.is(before, after)) return before;
	if (!before || !after || typeof before !== "object" || typeof after !== "object" || Array.isArray(before) !== Array.isArray(after)) return after;
	const byId = Array.isArray(before) && before.length > 0 && before[0]?.id !== undefined ? new Map(before.map((item) => [item.id, item])) : null;
	let isSame = Object.keys(before).length === Object.keys(after).length;
	for (const key of Object.keys(after)) {
		let old = before[key];
		if (byId) {
			old = byId.get(after[key].id);
			byId.delete(after[key].id);
		}
		after[key] = share(old, after[key]);
		if (!Object.hasOwn(before, key) || !Object.is(after[key], before[key])) isSame = false;
	}
	return isSame ? before : after;
}

// The states themselves always stay separate
function shareState(before, after) {
	for (const key of Object.keys(after)) after[key] = share(before[key], after[key]);
}

// Changes every version of a session in place, for things which aren't part of its undo. Versions share whatever is the same in them, so without this a change to one
// could be done again by the next. Returns what the edit did for the version it has now
export function editHistory({ state, undoStack, redoStack }, edit) {
	const versions = [...undoStack, state, ...[...redoStack].reverse()];
	for (const version of versions) {
		stopRemembering(version);
		Object.assign(version, copyState(version));
	}
	const results = versions.map(edit);
	for (let i = 1; i < versions.length; i++) shareState(versions[i - 1], versions[i]);
	return results[undoStack.length];
}

// Everything belonging to one open project: its state, its history and what was last saved
// Every edit begins with a copy of the state, and "copy" can replace how that's made
export function createSession(state, copy = copyState) {
	return { copy: copy, state: state, undoStack: [], redoStack: [], before: null, saved: state };
}

export function isUnsaved(session) {
	return session.state !== session.saved;
}

// Edits one session at a time. The page shares one of these, and switching tabs changes which session it holds.
// Another can be made to edit a session which isn't on screen
export class Project {
	constructor(session = createSession(createState())) {
		this.listeners = [];
		this.onEdit = () => {}; // Called after each new edit, but not after undo
		this.session = session;
		this.remembered = null; // The last finished state. Only one is remembered, as undo can keep hundreds
	}

	// Finish or cancel any dragging first
	switchTo(session) {
		this.session = session;
		this.notify();
	}

	// Replaces everything, and forgets the history
	open(state) {
		this.switchTo(createSession(state));
	}

	get state() {
		return this.session.state;
	}

	// The state from before whatever is being dragged, or null if nothing is
	get before() {
		return this.session.before;
	}

	get undoStack() {
		return this.session.undoStack;
	}

	get redoStack() {
		return this.session.redoStack;
	}

	onChange(listener) {
		this.listeners.push(listener);
	}

	notify() {
		if (this.remembered) stopRemembering(this.remembered);
		this.remembered = this.state;
		startRemembering(this.state);
		for (const listener of this.listeners) {
			listener();
		}
	}

	// Makes one change which can be undone. The function edits the state it's given
	change(edit) {
		this.begin();
		this.update(edit);
		this.commit();
	}

	// For dragging: begin, then update as often as needed, then commit or cancel. It becomes a single undo.
	// Every update starts again from how things were at the beginning, so small errors can't build up
	begin() {
		if (this.isChanging) this.commit();
		this.session.before = this.state;
	}

	// Does nothing if the drag was already finished by something else, such as a file being imported
	update(edit) {
		if (!this.isChanging) return;
		const state = this.session.copy(this.session.before);
		edit(state);
		if (state.clips) keepBoundaries(state.clips);
		this.session.state = state;
		this.notify();
	}

	commit() {
		if (!this.isChanging) return;
		const session = this.session;
		const before = session.before;
		session.before = null;
		if (JSON.stringify(before) === JSON.stringify(session.state)) {
			session.state = before;
		} else {
			if (session.copy === copyState) shareState(before, session.state); // Other ways of copying share things already
			push(session.undoStack, before);
			if (session.undoStack.length > UNDO_LIMIT) session.undoStack.shift();
			session.redoStack = [];
			this.onEdit();
		}
		this.notify();
	}

	cancel() {
		if (!this.isChanging) return;
		this.session.state = this.session.before;
		this.session.before = null;
		this.notify();
	}

	get isChanging() {
		return this.session.before !== null;
	}

	undo() {
		this.step(this.undoStack, this.redoStack);
	}

	redo() {
		this.step(this.redoStack, this.undoStack);
	}

	step(from, to) {
		this.cancel();
		if (from.length === 0) return;
		push(to, this.state);
		this.session.state = from.pop();
		this.notify();
	}
}
