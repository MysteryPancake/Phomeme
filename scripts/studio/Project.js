// Everything the user can edit, with undo. This only holds plain data, so it can be copied and saved as JSON.
// Times are in seconds, volumes are in decibels, and panning is from -100 (left) to 100 (right). The audio itself is in Library.js
//
// bpm, beats, beatUnit: the tempo and time signature, which only affect the grid. For 6/8, beats is 6 and beatUnit is 8
// groups: { id, name, files, duration }, a recording. The files are { audio, transcript }, with the ID of each it has
// tracks: { id, name, color, volume, pan, muted, solo, height }, from top to bottom. Those which were never resized have no height
// clips: { id, group, track, start, offset, duration, volume, pan }, where the offset is how far into the recording it begins.
// Clips can also have "layers", if they aren't just their recording, and "isOpen", if the layers are shown. See Layers.js.
// Reversed clips also have "reversed", and play the same part of the recording backwards

import { fitOpenLayers } from "./Clips.js";

const UNDO_LIMIT = 200;

export function createState() {
	return { nextId: 1, bpm: 120, beats: 4, beatUnit: 4, groups: [], tracks: [], clips: [] };
}

// Everything belonging to one open project: its state, its history and what was last saved
// Every edit begins with a copy of the state, and "copy" can replace how that's made
export function createSession(state, copy = (state) => structuredClone(state)) {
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
		this.session = session;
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
		fitOpenLayers(state);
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
			session.undoStack.push(before);
			if (session.undoStack.length > UNDO_LIMIT) session.undoStack.shift();
			session.redoStack = [];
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
		to.push(this.state);
		this.session.state = from.pop();
		this.notify();
	}
}
