// Everything the user can edit, with undo. This only holds plain data, so it can be copied and saved as JSON.
// Times are in seconds, volumes are in decibels, and panning is from -100 (left) to 100 (right). The audio itself is in Library.js
//
// groups: { id, name, audio, duration }, a recording and everything attached to it
// tracks: { id, name, color, volume, pan, muted, solo, height }, from top to bottom. Those which were never resized have no height
// clips: { id, group, track, start, offset, duration, volume, pan }, where the offset is how far into the recording it begins.
// Reversed clips also have "reversed", and play the same part of the recording backwards

const UNDO_LIMIT = 200;

export function createState() {
	return { nextId: 1, groups: [], tracks: [], clips: [] };
}

// Everything belonging to one open project: its state, its history and what was last saved
export function createSession(state) {
	return { state: state, undoStack: [], redoStack: [], before: null, saved: state };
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
		const state = structuredClone(this.session.before);
		edit(state);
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

	get isSaved() {
		return !isUnsaved(this.session);
	}
}
