// Selecting notes on the piano roll, moving them up or down, splitting, joining and deleting them, and changing how far their pitch drifts. Glides.js changes how long it takes between them, including crossfades. NoteEdges.js changes when they start and end. Only that, deleting notes and changing crossfades can change clips. What's stored is described at the end of Notes.js

import { uiBounds, uiX, uiY } from "./UiScale.js";
import { editBoundaries } from "./Neighbours.js";
import { canSplit, splitClips, clipEnd, copyParts, findById, fromRecordingTime, pasteClips, removeParts, ripplePasteClips, toRecordingTime, WIDEST_SHIFT } from "./Clips.js";
import { formatPitch } from "./MixControls.js";
import { mouseMatches } from "./MouseBindings.js";
import { applyChanges, changeEdges, findChange, findGlide, isSameEdge, noteSpan, planChanges, toNumber, WIDEST_DRIFT } from "./Notes.js";
import { count } from "./Page.js";
import { Glides } from "./Glides.js";
import { NoteEdges } from "./NoteEdges.js";
import { getSplitCursor, NoteSplitting } from "./SplitTool.js";

const DRAG_START = 3; // Pixels before a click becomes a drag
const JOIN_REACH = 4; // Pixels from the edge between two notes which join them when double clicked, the same as clips
const DRIFT_PER_PIXEL = 0.01;

// Whole percentages, so it can be exactly flat
function limitDrift(drift) {
	return Math.max(-WIDEST_DRIFT, Math.min(WIDEST_DRIFT, Math.round(drift * 100) / 100));
}
const DOUBLE_CLICK_TIME = 500; // Milliseconds. Browsers don't say how long it is, but this is usual
const MOST_SHAKE = 6; // Pixels the mouse can move during a double click. It was a drag if it went further
const SCROLL_SPEED = 0.2; // Of how far the mouse is past the top or bottom, each frame

const LIMIT_ERROR = 1e-6; // Semitones

const getMiddle = ({ start, end }) => (start + end) / 2;

export class NoteEditing {
	constructor(roll) {
		this.roll = roll;
		this.studio = roll.studio;
		this.selection = new Map(); // Clip IDs to a list of times, each inside one note. Notes have no IDs, as they're found again whenever more of the pitch is known
		this.lingering = null; // What's still drawn as selected after a click, see "narrow"
		this.tab = null; // Which session the selection is for
		this.drag = null;
		this.hover = null; // Where the mouse is over the notes
		this.pressed = []; // What there was before each of the last two presses, for double clicking, as { selection, state, reach }. The reach is how many pixels it was dragged
		this.held = null; // Tracks whose selected notes can still be changed after pressing one on another track, see "activate"
		this.glides = new Glides(this);
		this.edges = new NoteEdges(this);
		this.splitting = new NoteSplitting(this);
		const { pianoNotes } = roll;
		pianoNotes.addEventListener("pointerdown", (e) => this.press(e));
		pianoNotes.addEventListener("pointermove", (e) => this.move(e));
		pianoNotes.addEventListener("pointerup", () => this.release());
		pianoNotes.addEventListener("pointerleave", () => {
			this.hover = null;
			this.glides.light(null);
			this.edges.light(null);
			if (this.splitting.isActive) this.roll.view.queueDraw();
		});
		pianoNotes.addEventListener("dblclick", (e) => this.doubleClick(e));
		pianoNotes.addEventListener("pointercancel", () => this.cancel());
		roll.pianoRoll.addEventListener("scroll", () => this.apply());
		for (const type of ["keydown", "keyup"]) {
			window.addEventListener(type, (e) => {
				if (e.repeat) return;
				this.readKeys(e);
				if (!this.drag) {
					if (this.edges.lit || this.splitting.isActive) this.roll.view.queueDraw();
					return;
				}
				Object.assign(this.drag, { noSnap: this.edges.keys.noSnap, keys: this.edges.keys });
				this.apply();
			});
		}
	}

	get project() {
		return this.studio.project;
	}

	// Which keys are held, for dragging edges. They can be pressed or let go of halfway
	readKeys(e) {
		const [noSnap, stretchClip, moveAlone] = ["ignoreSnap", "stretchClip", "moveAlone"].map((id) => mouseMatches(id, e));
		this.edges.keys = { noSnap, stretchClip, moveAlone };
		this.splitting.splitsAll = mouseMatches("splitAll", e);
		return this.edges.keys;
	}

	/* The selection */

	isSelected(clip, { start, end, owner }) {
		return (this.selection.get((owner || clip).id) || []).some((time) => time >= start && time < end);
	}

	// What to draw as selected, which can be behind what is
	looksSelected(clip, note) {
		const { lingering } = this;
		const isLingering = lingering !== null && lingering.selection === this.selection;
		return this.isSelected(clip, note) || (isLingering && lingering.notes.some((item) => item.clip.id === clip.id && getMiddle(item.note) >= note.start && getMiddle(item.note) < note.end));
	}

	// Clicking one of several selected notes leaves only that one. The others still look selected until it's too late for a double click, which
	// keeps them all, or they'd flash. Selecting anything else or changing the notes stops it
	narrow(found) {
		const { lingering } = this;
		const notes = lingering && lingering.selection === this.selection ? lingering.notes : this.selected;
		this.select([found]);
		this.lingering = { selection: this.selection, notes: notes };
		this.waitToNarrow();
	}

	waitToNarrow() {
		clearTimeout(this.lingerTimer);
		this.lingerTimer = setTimeout(() => this.stopLingering(), DOUBLE_CLICK_TIME);
	}

	stopLingering() {
		clearTimeout(this.lingerTimer);
		this.lingering = null;
		this.roll.view.queueDraw();
	}

	// Clips have different IDs in each session
	checkTab() {
		const tab = this.studio.tabs.current;
		if (this.tab !== tab) this.selection = new Map();
		this.tab = tab;
	}

	// The notes are a list of { clip, note }
	select(notes, added = new Map()) {
		this.selection = new Map(added);
		for (const { clip, note } of notes) {
			const id = (note.owner || clip).id;
			if (!this.isSelected(clip, note)) this.selection.set(id, [...(this.selection.get(id) || []), getMiddle(note)]);
		}
		this.roll.view.queueDraw();
	}

	deselect(clip, { start, end, owner }) {
		const id = (owner || clip).id;
		this.selection = new Map(this.selection).set(id, this.selection.get(id).filter((time) => time < start || time >= end));
		this.roll.view.queueDraw();
	}

	clear() {
		this.select([]);
	}

	selectAll() {
		this.select(this.roll.editable.flatMap((track) => this.roll.getAllNotes(track)));
	}

	// Selected notes which can be changed, as { clip, note }. Those which became ghosts can't
	get selected() {
		if (this.selection.size === 0) return [];
		const selected = new Map();
		for (const track of this.roll.editable) {
			for (const { clip, note } of this.roll.getAllNotes(track)) {
				if (!this.isSelected(clip, note)) continue;
				const owner = note.owner || clip;
				const key = owner.id + " " + note.start;
				if (!note.owner || !selected.has(key)) selected.set(key, { clip: owner, note: note.owner ? { ...note, soundOnly: false } : note });
			}
		}
		return [...selected.values()];
	}

	// Which tracks those are, as a list of IDs. Bringing another to the front some other way lets go of them
	get heldTracks() {
		const { held, lingering } = this;
		const { view } = this.roll;
		if (!held || held.active !== view.activeTrack || view.blankRow !== null) return [];
		const ids = new Set([...this.selection].filter(([, times]) => times.length > 0).map(([id]) => id));
		if (lingering && lingering.selection === this.selection) for (const { clip } of lingering.notes) ids.add(clip.id);
		return this.project.state.clips.filter((clip) => ids.has(clip.id) && held.tracks.has(clip.track)).map(({ track }) => track);
	}

	/* Changing them */

	// Everything needed to move the selected notes from where they are now
	plan() {
		this.stopLingering();
		const clips = new Map();
		for (const { clip, note } of this.selected) {
			if (note.soundOnly) continue;
			if (!clips.has(clip.id)) clips.set(clip.id, { id: clip.id, all: this.roll.getClipNotes(clip), changes: clip.notes, notes: [] });
			clips.get(clip.id).notes.push(note);
		}
		const notes = [...clips.values()].flatMap(({ notes }) => notes);
		const [widest, { lowest, highest }] = [12 * Math.log2(WIDEST_SHIFT), this.roll.limits];
		const shifts = notes.map(({ shift }) => 12 * Math.log2(shift));
		const numbers = notes.map(({ pitch }) => toNumber(pitch));
		const get = (pick, values) => values.reduce((a, b) => pick(a, b), pick === Math.min ? Infinity : -Infinity);
		return {
			clips: [...clips.values()],
			// How many semitones they can all go. Those which were already too far can only come back
			low: Math.min(0, Math.max(lowest - get(Math.min, numbers), -widest - get(Math.min, shifts))),
			high: Math.max(0, Math.min(highest - get(Math.max, numbers), widest - get(Math.max, shifts)))
		};
	}

	// Gives notes another shift or drift. The function gets each one, and returns what's different
	change(state, { clips }, getChange) {
		for (const { id, all, changes, notes } of clips) {
			const clip = findById(state.clips, id);
			if (!clip) continue;
			const wanted = new Map(notes.map((note) => [all[note.index], { shift: note.shift, drift: note.drift, center: note.center, ...getChange(note) }]));
			const changed = applyChanges(changes, planChanges(all, changes, wanted));
			if (changed) clip.notes = changed;
			else delete clip.notes;
		}
	}

	// Moves every note by the semitones a function gives it
	shift(state, plan, getDistance) {
		this.change(state, plan, (note) => ({ shift: note.shift * Math.pow(2, getDistance(note) / 12) }));
	}

	// How many semitones a note goes if it's moved by some rows. They aren't all the same size in every tuning
	getDistance({ pitch }, rows) {
		const number = toNumber(pitch);
		return this.roll.tuning.move(number, rows) - number;
	}

	// As many rows as every note can go, towards where they were if they can't go any further
	limitRows(rows, { clips, low, high }) {
		const notes = clips.flatMap(({ notes }) => notes);
		const fits = (size) => notes.every((note) => {
			const distance = this.getDistance(note, Math.sign(rows) * size);
			return distance >= low - LIMIT_ERROR && distance <= high + LIMIT_ERROR;
		});
		let [most, tooMany] = [0, Math.abs(rows) + 1];
		if (fits(Math.abs(rows))) return rows;
		while (tooMany - most > 1) {
			const middle = (most + tooMany) >> 1;
			if (fits(middle)) most = middle;
			else tooMany = middle;
		}
		return most === 0 ? 0 : Math.sign(rows) * most;
	}

	// For the arrow keys
	step(wanted) {
		if (!this.canStep) return;
		const plan = this.plan();
		const rows = this.limitRows(wanted, plan);
		if (rows === 0) return;
		this.project.change((state) => this.shift(state, plan, (note) => this.getDistance(note, rows)));
		const distances = plan.clips.flatMap(({ notes }) => notes.map((note) => formatPitch(Math.round(this.getDistance(note, rows) * 100) / 100)));
		const moved = distances.every((distance) => distance === distances[0]) ? distances[0] : `${count(Math.abs(rows), "row")} ${rows > 0 ? "up" : "down"}`;
		this.studio.setStatus(`Moved ${count(distances.length, "note")} (${moved})`);
	}

	// An octave, or however far it is until the tuning repeats
	stepOctave(direction) {
		this.step(direction * this.roll.tuning.count);
	}

	// The keys do nothing unless notes were used last
	get canStep() {
		return this.studio.area === "notes" && this.selected.some(({ note }) => !note.soundOnly);
	}

	// If the snap and flatten commands have anything to change. That's the selected notes, or else the one under the mouse
	get canTune() {
		return this.canStep || Boolean(this.hovered && !this.hovered.note.soundOnly);
	}

	// Selects what those commands change. Returns whether there was anything
	startTuning() {
		if (!this.canTune) {
			this.studio.setStatus("Select some notes first", "warning");
			return false;
		}
		if (this.canStep) return true;
		const { clip, note } = this.hovered;
		if (!this.isSelected(clip, note)) this.select([{ clip, note }]);
		this.studio.setArea("notes");
		return true;
	}

	snapChosen() {
		if (this.startTuning()) this.snap();
	}

	flattenChosen() {
		if (this.startTuning()) this.toggleDrift();
	}

	// Puts every selected note on its closest key
	snap() {
		const plan = this.plan();
		const getChange = ({ shift, pitch }) => {
			const { tuning } = this.roll;
			const number = toNumber(pitch);
			return { shift: Math.max(1 / WIDEST_SHIFT, Math.min(WIDEST_SHIFT, shift * Math.pow(2, (tuning.getNumber(tuning.find(number)) - number) / 12))) };
		};
		this.project.change((state) => this.change(state, plan, getChange));
		this.studio.setStatus(`Snapped ${count(this.selected.length, "note")} to the keys`);
	}

	// The drift tool
	get isDrifting() {
		return this.studio.input.chosenTool === "drift";
	}

	addDrift(state, plan, amount) {
		this.change(state, plan, ({ drift }) => ({ drift: limitDrift(drift + amount) }));
	}

	// Sounds with no pitch can be selected too, but have nothing to flatten
	get areFlat() {
		const notes = this.selected.filter(({ note }) => !note.soundOnly);
		return notes.length > 0 && notes.every(({ note }) => note.drift === 0);
	}

	// Makes the selected notes flat, or puts them back if they all are already
	toggleDrift() {
		const plan = this.plan();
		const drift = this.areFlat ? 1 : 0;
		this.project.change((state) => this.change(state, plan, () => ({ drift: drift })));
		this.showDrift(drift);
	}

	showDrift(drift) {
		this.studio.setStatus(`Pitch drift ${Math.round(drift * 100)}%`);
	}

	reset() {
		const plan = this.plan();
		const glides = this.glides.selected.filter(({ crossfade }) => !crossfade); // Those are more than the pitch
		this.project.change((state) => {
			this.change(state, plan, () => ({ shift: 1, drift: 1 }));
			this.glides.apply(state, glides, () => null);
		});
	}

	/* Splitting and joining. Separating notes also splits their clip. */

	// A note and the time in its recording to split it at, as { clip, note, time }, or null if it's too short there
	checkCut({ clip, note }, time) {
		if (time <= note.start || time >= note.end) return null;
		// Anywhere in the noise between joined notes takes them apart again
		const gap = (note.gaps || []).find(({ start, end }) => time > start && time < end);
		if (gap) time = getMiddle(gap);
		const noteEdges = changeEdges(clip.noteEdges, time, true);
		return this.roll.getClipNotes({ ...clip, noteEdges }).length > this.roll.getClipNotes(clip).length ? { clip, note, time } : null;
	}

	// The note under the mouse, as { clip, note }, or null
	get hovered() {
		return this.hover && this.roll.findNote(this.hover.x, this.hover.y);
	}

	// What splitting would do at a point, like "gather" returns. If the note there is selected it's for every selected note at that time, like clips
	findCut({ x, y }) {
		const clipCut = this.findClipCut({ x, y });
		if (clipCut) return this.gather(clipCut.time, clipCut.notes, { clipCuts: [clipCut] });
		const attachment = this.findAttachment({ x, y });
		const edges = attachment ? [attachment] : this.findEdge({ x, y });
		if (edges.length) return this.gather(edges[0].time, edges[0].notes.map((note) => ({ clip: edges[0].clip, note })), { edges });
		const found = this.roll.findNote(x, y);
		const time = this.roll.view.toTime(x);
		const cut = found && this.checkCut(found, toRecordingTime(found.clip, time));
		return cut && this.gather(time, [found], { cuts: [cut] });
	}

	// What the split command would do. That's where the mouse is if it's over a note, or else the playhead. Selected notes come first there
	get cut() {
		if (this.hover && (this.hovered || this.findClipCut(this.hover) || this.findEdge(this.hover).length)) return this.findCut(this.hover);
		const { playhead } = this.roll.view;
		const at = this.atPlayhead;
		const selected = this.findCuts(at.filter((item) => this.isSelected(item.clip, item.note)), playhead);
		if (selected) return selected;
		const boundary = this.clipCuts.find((cut) => this.atBoundary(cut));
		if (boundary) return boundary.joined ? { clipCuts: [boundary], edges: [], cuts: [] } : null;
		for (const item of at) {
			const cut = this.findCuts([item], playhead);
			if (cut) return cut;
		}
		return null;
	}

	// Adds the other selected notes at a time to what was found there, if any of the notes it's for are selected
	gather(time, items, found) {
		const others = items.some(({ clip, note }) => this.isSelected(clip, note)) ? this.findNotesAt(time).filter(({ clip, note }) => this.isSelected(clip, note)) : [];
		return this.findCuts(others, time, found);
	}

	// What splitting does to some notes at a time, as { clipCuts, edges, cuts }, or null if that's nothing. Those are where clips were already split, edges between notes which
	// split their clip, and what checkCut gives. Each clip only has one
	findCuts(items, time, { clipCuts = [], edges = [], cuts = [] } = {}) {
		const found = { clipCuts: [...clipCuts], edges: [...edges], cuts: [...cuts] };
		const used = new Set([...clipCuts.flatMap(({ ids }) => ids), ...[...edges, ...cuts].map(({ clip }) => clip.id)]);
		const boundaries = items.length > 0 ? this.clipCuts.filter((cut) => this.atBoundary(cut, time)) : [];
		for (const item of items) {
			const { clip } = item;
			if (used.has(clip.id)) continue;
			used.add(clip.id);
			const boundary = boundaries.find(({ ids }) => ids.includes(clip.id));
			if (boundary) {
				for (const id of boundary.ids) used.add(id);
				if (boundary.joined) found.clipCuts.push(boundary);
				continue;
			}
			const edge = this.findEdgeAt(item, time);
			const cut = !edge && this.checkCut(item, toRecordingTime(clip, time));
			if (edge) found.edges.push(edge);
			else if (cut) found.cuts.push(cut);
			else used.delete(clip.id); // Another of its notes could be long enough
		}
		return found.clipCuts.length + found.edges.length + found.cuts.length > 0 ? found : null;
	}

	// The edge of a note or of its attached sounds at a time, like in findEdge, or null
	findEdgeAt({ clip, note }, place) {
		const time = toRecordingTime(clip, place);
		for (const part of note.sections.slice(1)) {
			const at = fromRecordingTime(clip, part.start);
			if (Math.abs(time - part.start) < 0.001 && canSplit(clip, at)) return { clip, notes: [note], time: at };
		}
		// A split lands on the nearest pitch peak, which can be just beside the playhead.
		const isStart = isSameEdge(time, noteSpan(note).start);
		if (!isStart && !isSameEdge(time, noteSpan(note).end)) return null;
		const notes = this.roll.getHeardNotes(clip);
		const i = notes.findIndex((other) => other.start === note.start);
		const pair = isStart ? notes.slice(Math.max(0, i - 1), i + 1) : notes.slice(i, i + 2);
		if (pair.length < 2 || noteSpan(pair[0]).end !== noteSpan(pair[1]).start) return null;
		return { clip, notes: pair, time: fromRecordingTime(clip, noteSpan(pair[0]).end) };
	}

	// Every note under the playhead which can be changed, as a list of { clip, note }
	get atPlayhead() {
		return this.findNotesAt(this.roll.view.playhead);
	}

	// The same for any time
	findNotesAt(place) {
		const isInside = ({ clip, note }) => {
			const time = toRecordingTime(clip, place);
			return place >= clip.start && place <= clipEnd(clip) && time >= noteSpan(note).start && time <= noteSpan(note).end;
		};
		const notes = this.roll.editable.flatMap((track) => this.roll.getAllNotes(track)).filter(isInside);
		const isSelected = ({ clip, note }) => this.isSelected(clip, note);
		return [...notes.filter(isSelected), ...notes.filter((item) => !isSelected(item))];
	}

	setEdges(clip, edges) {
		if (edges) clip.noteEdges = edges;
		else delete clip.noteEdges;
	}

	// What's selected, to give to "follow" once clips were split or joined. The spans are where the notes were on the timeline
	remember() {
		const getSpan = (clip, note) => {
			const { start, end } = noteSpan(note);
			const [from, to] = [start, end].map((time) => fromRecordingTime(clip, time)).sort((a, b) => a - b);
			return { id: clip.id, track: clip.track, from: from, to: to };
		};
		return { state: this.project.state, clips: this.roll.view.selection, notes: this.selection, spans: this.selected.map(({ clip, note }) => getSpan(clip, note)) };
	}

	// Selects the same notes, including both halves of any which were split along with their clip
	follow(before) {
		if (before.notes.size === 0 && before.clips.size === 0) return;
		this.edges.followSelection(before);
		if (before.spans.length === 0) return;
		const known = new Set(before.state.clips.map(({ id }) => id));
		const wasSelected = ({ clip, note }) => {
			const middle = fromRecordingTime(clip, getMiddle(noteSpan(note)));
			return before.spans.some(({ id, track, from, to }) => (clip.id === id || !known.has(clip.id)) && clip.track === track && middle > from && middle < to);
		};
		this.select(this.roll.editable.flatMap((track) => this.roll.getAllNotes(track)).filter(wasSelected), this.selection);
	}

	split(cut = this.cut) {
		if (!cut) {
			this.studio.setStatus(this.hovered ? "That's too close to the edge to split" : "Put the mouse or playhead over a note first", "warning");
			return;
		}
		this.studio.setArea("notes");
		if (this.separates(cut)) this.separate(cut);
		else this.splitNotes(cut.cuts);
	}

	// If any clips come apart, instead of only notes
	separates(cut) {
		return Boolean(cut) && cut.edges.length + cut.clipCuts.length > 0;
	}

	// A second split turns a note edge into two independent clip edges. Linked tracks split with it. Notes which are only being split for the first time can be done along with them
	separate({ edges = [], clipCuts = [], cuts = [] }) {
		const before = this.remember();
		this.project.change((state) => {
			this.addCuts(state, cuts);
			const ids = new Set(clipCuts.flatMap((cut) => cut.ids));
			editBoundaries(state, ids, "separate");
			// Taking a sound off a note changes how it's sung, so its sentence stays whole
			for (const { clip, notes, time = fromRecordingTime(clip, notes[0].end) } of edges) {
				const left = findById(state.clips, clip.id);
				if (!canSplit(left, time)) continue;
				const halves = splitClips(state, new Set([left.id]), time);
				ids.add(left.id);
				for (const half of halves) ids.add(half.id);
			}
			editBoundaries(state, ids, "separate", { keepsSentences: true });
		});
		if (edges.length + cuts.length > 0) this.follow(before);
		this.studio.setArea("notes");
		this.studio.setStatus(`Separated the clips${cuts.length > 0 ? ` and split ${count(cuts.length, "note")}` : ""}`);
	}

	addCuts(state, cuts) {
		for (const { clip: { id }, time } of cuts) {
			const clip = findById(state.clips, id);
			this.setEdges(clip, changeEdges(clip.noteEdges, time, true));
		}
	}

	// Splits notes, given as a list of what checkCut gives. Returns a list of what each one became, as { clip, note }
	cutNotes(cuts) {
		this.project.change((state) => this.addCuts(state, cuts));
		return cuts.map(({ clip: { id }, note }) => {
			const clip = findById(this.project.state.clips, id);
			return this.roll.getClipNotes(clip).filter((half) => half.end > note.start && half.start < note.end).map((half) => ({ clip: clip, note: half }));
		});
	}

	// Notes which were selected stay selected, with both halves
	splitNotes(cuts) {
		if (cuts.length === 0) return;
		const wasSelected = cuts.map(({ clip, note }) => this.isSelected(clip, note));
		const halves = this.cutNotes(cuts);
		this.select(halves.filter((list, i) => wasSelected[i]).flat(), this.selection);
		this.studio.setStatus(`Split ${count(cuts.length, "note")}`);
	}

	// A stripe can be detached at either end without cutting the pitch into another note.
	findAttachment({ x, y }) {
		const found = this.roll.findNote(x, y);
		if (!found) return null;
		const { clip, note } = found;
		for (const part of note.sections.slice(1)) {
			const time = fromRecordingTime(clip, part.start);
			const edge = this.roll.view.toX(time);
			if (Math.abs(x - edge) <= JOIN_REACH && canSplit(clip, time) && edge - note.from >= 2 && note.to - edge >= 2) {
				return { clip, notes: [note], time, from: edge, to: edge, isTouching: true };
			}
		}
		return null;
	}

	// Two notes which touch, if a point is at the edge between them, as a list like in "joinable"
	findEdge({ x, y }) {
		const { view, rowHeight } = this.roll;
		for (const { clip, notes } of this.roll.editable.flatMap((track) => this.roll.getShown(track).reverse())) {
			for (const [i, first] of notes.entries()) {
				const second = notes[i + 1];
				if (!second || noteSpan(first).end !== noteSpan(second).start) continue;
				const time = fromRecordingTime(clip, noteSpan(first).end);
				const edge = view.toX(time);
				const reach = Math.min(JOIN_REACH, ...[first, second].map(({ from, to }) => (to - from) / 4));
				const heights = [first, second].map(({ pitch }) => this.roll.toY(toNumber(pitch)));
				if (Math.abs(x - edge) <= reach && y >= Math.min(...heights) - rowHeight && y <= Math.max(...heights) + rowHeight) return [{ clip: clip, notes: [first, second], time }];
			}
		}
		return [];
	}

	// The same where a clip was split, or undefined
	findClipCut({ x, y }) {
		const { rowHeight } = this.roll;
		return this.clipCuts.find((cut) => {
			const heights = cut.notes.map(({ note }) => this.roll.toY(toNumber(note.pitch)));
			return Math.abs(x - cut.x) <= JOIN_REACH && y >= Math.min(...heights) - rowHeight && y <= Math.max(...heights) + rowHeight;
		});
	}

	// If two notes are beside each other, even with noise or silence between them. They can't be joined if the pitch between them isn't known yet
	areBeside(first, second) {
		return second.index === first.index + 1 && second.piece === first.piece;
	}

	// What the join command would do, as a list of { clip, notes }. Each becomes one note. That's the selected notes which are beside each other. If there
	// are none, it's the note under the mouse, the only selected one or the one at the playhead, and whichever is beside it on the closest side
	get joinable() {
		if (this.hover && this.findClipCut(this.hover)) return [];
		// Splitting keeps every selected note selected, so this only joins those which were split there again
		const pointed = this.hover ? this.findEdge(this.hover) : [];
		if (this.wasCut(pointed) && this.areBeside(...pointed[0].notes)) return [...pointed, ...this.findSplitWith(pointed[0])];
		const lists = this.selectedLists;
		const joinable = lists.filter(({ notes }) => notes.length > 1);
		if (joinable.length > 0) return joinable;
		const item = this.hovered || (lists.length === 1 ? { clip: lists[0].clip, note: lists[0].notes[0] } : this.atPlayhead[0]);
		const pair = item && this.findPair(item);
		return pair ? [pair] : [];
	}

	// The selected notes as a list of { clip, notes }, where the notes of each are beside each other
	get selectedLists() {
		const lists = [];
		for (const { clip, note } of this.selected) {
			const last = lists.at(-1);
			if (last && last.clip === clip && this.areBeside(last.notes.at(-1), note)) last.notes.push(note);
			else lists.push({ clip: clip, notes: [note] });
		}
		return lists;
	}

	// The other selected notes which the user split at the same time as an edge from findEdge, if that's between selected notes. They're like in "joinable"
	findSplitWith({ clip, notes, time }) {
		if (!this.areSelected(clip, notes)) return [];
		return this.selectedLists.filter((list) => list.clip !== clip).flatMap((list) => list.notes.slice(1).flatMap((second, i) => {
			const pair = { clip: list.clip, notes: [list.notes[i], second] };
			return isSameEdge(toRecordingTime(list.clip, time), list.notes[i].end) && this.wasCut([pair]) ? [pair] : [];
		}));
	}

	areSelected(clip, notes) {
		return notes.every((note) => this.isSelected(clip, note));
	}

	// If the user split notes at an edge from findEdge
	wasCut(edge) {
		return edge.some(({ clip, notes: [{ end }] }) => clip.noteEdges && clip.noteEdges.cuts.some((time) => isSameEdge(time, end)));
	}

	// The closest side is from the mouse if it's above, below or over the note, as splitting one can move it away from the mouse. Otherwise it's from the playhead
	findPair({ clip, note }) {
		const all = this.roll.editable.flatMap((track) => this.roll.getAllNotes(track)).filter((item) => item.clip.id === clip.id).map((item) => item.note);
		const i = all.findIndex(({ index }) => index === note.index);
		const pairs = [[all[i - 1], all[i]], [all[i], all[i + 1]]].filter(([first, second]) => first && second && this.areBeside(first, second));
		const { view } = this.roll;
		const edges = [note.start, note.end].map((time) => view.toX(fromRecordingTime(clip, time)));
		const isBeside = this.hover && this.hover.x >= Math.min(...edges) - JOIN_REACH && this.hover.x <= Math.max(...edges) + JOIN_REACH;
		const x = isBeside ? this.hover.x : view.toX(view.playhead);
		const getDistance = ([, second]) => Math.abs(x - edges[second.index === note.index ? 0 : 1]);
		pairs.sort((a, b) => getDistance(a) - getDistance(b));
		return pairs.length > 0 ? { clip: clip, notes: pairs[0] } : null;
	}

	get clipCuts() {
		return this.roll.editable.flatMap((track) => this.roll.findClipCuts(this.roll.getShown(track)));
	}

	atBoundary({ time, notes }, place = this.roll.view.playhead) {
		return notes.some(({ clip }) => isSameEdge(toRecordingTime(clip, time), toRecordingTime(clip, place)));
	}

	// Notes which are cut because their clip was split need the clips joined instead. That's every cut with both sides selected, or the one on the closest side
	// of the note under the mouse. Returns what findClipCuts does
	get joinableCuts() {
		const pointed = this.hover && this.findClipCut(this.hover);
		const cuts = this.clipCuts.filter((cut) => cut.canJoin);
		const chosen = cuts.filter((cut) => this.isCutSelected(cut));
		if (pointed) {
			if (!pointed.canJoin) return [];
			// Like above, those which were split together
			const isOther = (cut) => cut.ids.join() !== pointed.ids.join() && this.atBoundary(cut, pointed.time);
			return [pointed, ...(this.isCutSelected(pointed) ? chosen.filter(isOther) : [])];
		}
		if (chosen.length > 0) return chosen;
		const { hovered, hover } = this;
		// Selected notes come before the playhead
		if (!hovered) return this.selectedLists.some(({ notes }) => notes.length > 1) ? [] : cuts.filter((cut) => this.atBoundary(cut));
		const getDistance = ({ x }) => Math.abs(hover.x - x);
		const isBeside = ({ clip, note }) => clip.id === hovered.clip.id && note.index === hovered.note.index;
		const [closest] = cuts.filter(({ notes }) => notes.some(isBeside)).sort((a, b) => getDistance(a) - getDistance(b));
		if (!closest) return [];
		const pairs = this.joinable;
		const isCloser = pairs.every(({ clip, notes }) => notes.length === 2 && getDistance(closest) <= Math.abs(hover.x - this.roll.view.toX(fromRecordingTime(clip, notes[1].start))));
		return isCloser ? [closest] : [];
	}

	// If the notes on both sides of something from findClipCuts are selected
	isCutSelected({ notes }) {
		return notes.length > 1 && notes.every(({ clip, note }) => this.isSelected(clip, note));
	}

	get canJoin() {
		return this.joinable.length > 0 || this.joinableCuts.length > 0;
	}

	// The lists are notes to join inside clips at the same time, like "joinable" returns
	joinClips(cuts, lists = []) {
		const ids = new Set(cuts.flatMap((cut) => cut.ids));
		const chains = this.findChains(cuts, lists);
		this.studio.editing.join(ids, (state) => {
			// After merging clips, also remove the note edges at the original recording times.
			for (const { track, time, notes } of chains) {
				const clip = state.clips.find((clip) => clip.track === track && clip.start < time && clipEnd(clip) > time);
				if (clip) this.mergeNotes(clip, notes);
			}
		});
		this.studio.setArea("notes");
		this.studio.setStatus(`Joined the clips${lists.length > 0 ? " and notes" : ""}`);
	}

	// Which notes become one, as a list of { track, time, notes }. The time is anywhere inside them in the project. Lists on both sides of a cut become one if it's merging, so the longest note of all of them decides the pitch
	findChains(cuts, lists) {
		let chains = lists.map(({ clip, notes }) => ({ track: clip.track, time: fromRecordingTime(clip, (notes[0].end + notes[1].start) / 2), notes, first: clip.id, last: clip.id }));
		for (const { step, time, notes: sides } of cuts) {
			if (step !== "merge" || sides.length !== 2) continue;
			const [first, second] = [...sides].sort((a, b) => a.note.index - b.note.index || a.clip.offset - b.clip.offset);
			const isSame = first.note.index === second.note.index; // The clip was split inside it
			if (!isSame && (first.note.end !== second.note.start || !this.areBeside(first.note, second.note))) continue;
			const before = chains.find(({ last, notes }) => last === first.clip.id && notes.at(-1).index === first.note.index);
			const after = chains.find((chain) => chain !== before && chain.first === second.clip.id && chain.notes[0].index === second.note.index);
			if (isSame && !before && !after) continue;
			const [left, right] = [before ? before.notes : [first.note], after ? after.notes : [second.note]];
			chains = chains.filter((chain) => chain !== before && chain !== after);
			chains.push({ track: first.clip.track, time, notes: [...left, ...(isSame ? right.slice(1) : right)], first: before ? before.first : first.clip.id, last: after ? after.last : second.clip.id });
		}
		return chains;
	}

	// If they were changed differently, the longest one's pitch and drift are used for all of it, like joining clips. The whole note is selected if any of it was,
	// as the selection is stored as times inside notes
	join(lists = this.joinable, cuts = this.joinableCuts) {
		if (cuts.length > 0) {
			// If the cuts are between selected notes, the rest of the selection is joined along with them
			this.joinClips(cuts, cuts.every((cut) => this.isCutSelected(cut)) ? lists.filter(({ clip, notes }) => this.areSelected(clip, notes)) : []);
			return;
		}
		if (lists.length === 0) {
			this.studio.setStatus("Put the mouse or playhead over a note first", "warning");
			return;
		}
		this.studio.setArea("notes");
		this.project.change((state) => {
			for (const { clip: { id }, notes } of lists) this.mergeNotes(findById(state.clips, id), notes);
		});
		this.roll.view.queueDraw();
		this.studio.setStatus(lists.length === 1 ? "Joined the notes" : `Joined them into ${count(lists.length, "note")}`);
	}

	mergeNotes(clip, notes) {
		this.setEdges(clip, notes.slice(1).reduce((edges, { start }, i) => changeEdges(edges, (notes[i].end + start) / 2, false), clip.noteEdges));
		const all = this.roll.getClipNotes(clip);
		const middle = getMiddle({ start: notes[0].start, end: notes.at(-1).end });
		const note = all.find(({ start, end }) => middle >= start && middle < end);
		const describe = (note) => {
			const { shift = 1, drift = 1, center = 0 } = findChange(clip.notes, getMiddle(note)) || {};
			return [shift, drift, center].join();
		};
		const isTouching = notes.slice(1).every(({ start }, i) => start === notes[i].end); // Or what's between them hasn't been changed yet
		const hasGlide = notes.slice(1).some(({ start }) => findGlide(clip.notes, start)); // There's no longer anything to glide between
		if (isTouching && !hasGlide && notes.every((other) => describe(other) === describe(notes[0]))) return note;
		const { shift, drift } = notes.reduce((best, other) => other.end - other.start > best.end - best.start ? other : best);
		const changed = applyChanges(clip.notes, planChanges(all, clip.notes, new Map([[note, { shift, drift }]])));
		if (changed) clip.notes = changed;
		else delete clip.notes;
		return note;
	}

	/* Deleting them, which cuts their time out of the clip, so trimming can bring it back */

	get canDelete() {
		return !this.drag && this.selected.length > 0;
	}

	// Include attached consonants and recorded silence, even after stretching made several clips.
	get selectedParts() {
		const parts = [];
		for (const { clip, note } of this.selected) {
			for (const part of this.edges.family(clip, note)) parts.push({ id: part.clip.id, start: part.start, end: part.end });
		}
		const result = [];
		for (const part of parts.sort((a, b) => a.id - b.id || a.start - b.start)) {
			const last = result.at(-1);
			if (last && last.id === part.id && part.start <= last.end + 1e-6) last.end = Math.max(last.end, part.end);
			else result.push(part);
		}
		return result;
	}

	// They become ordinary clips, so they can be pasted anywhere
	copy() {
		this.studio.editing.copied = copyParts(this.project.state, this.selectedParts);
		this.studio.setStatus(`Copied ${count(this.selected.length, "note")}`);
	}

	// Puts a copy straight after the last selected note, like duplicating clips. The new notes are selected instead, so doing it again carries on from there
	duplicate(isRipple = false) {
		if (!this.canDelete) return;
		const { view } = this.roll;
		const { editing, input } = this.studio;
		const total = this.selected.length;
		const { clips, sentences } = copyParts(this.project.state, this.selectedParts);
		if (clips.length === 0) return;
		const time = Math.max(...clips.map(clipEnd));
		const before = this.remember();
		let created = [];
		this.project.change((state) => {
			created = isRipple ? ripplePasteClips(state, clips, time, input.ripplesAllTracks, sentences) : pasteClips(state, clips, time, sentences);
			if (!isRipple) editing.overwrite(state);
		});
		const ids = new Set(created.map(({ id }) => id));
		this.edges.followSelection(before);
		// The copies have to be selected with the rest, or their notes would be ghosts. The selected time doesn't cover them, so its clips are used instead
		if (view.isRangeActive || view.selection.size > 0) this.studio.select(new Set([...view.selection, ...ids]));
		this.studio.setArea("notes");
		this.select(this.roll.editable.flatMap((track) => this.roll.getAllNotes(track)).filter(({ clip }) => ids.has(clip.id)));
		this.studio.setStatus(`Duplicated ${count(total, "note")}`);
	}

	delete(isRipple = false) {
		if (!this.canDelete) return;
		const [parts, total] = [this.selectedParts, this.selected.length];
		const { view } = this.roll;
		const before = new Set(this.project.state.clips.map(({ id }) => id));
		const tracks = new Set(parts.map(({ id }) => findById(this.project.state.clips, id).track));
		const { selection } = view;
		this.clear();
		this.project.change((state) => removeParts(state, parts, isRipple, this.studio.input.ripplesAllTracks));
		// Whatever is after a deleted note is another clip now, which has to stay selected with the rest or its notes would become ghosts
		const added = this.project.state.clips.filter(({ id, track }) => !before.has(id) && tracks.has(track));
		if (!view.isRangeActive && selection.size > 0 && added.length > 0) {
			this.studio.select(new Set([...view.selection, ...added.map(({ id }) => id)]));
			this.studio.setArea("notes");
		}
		this.studio.setStatus(`Deleted ${count(total, "note")}`);
	}

	getSelectAllItem() {
		return { label: "Select all notes", disabled: this.roll.editable.every((track) => this.roll.getAllNotes(track).length === 0), action: () => {
			this.studio.setArea("notes");
			this.selectAll();
		} };
	}

	getMenuItems(e) {
		this.hover = this.getPoint(e);
		const glide = this.glides.find(this.hover);
		const cut = this.findCut(this.hover);
		if (!this.hovered && !cut && !glide) return null;
		const { selected, joinable, joinableCuts } = this;
		const glides = (glide ? this.glides.getGroup(glide) : this.glides.selected).filter(({ stored }) => stored);
		// Capture the cut and joins now, before the pointer moves into the menu.
		return [
			this.studio.getItem("split", { label: this.separates(cut) ? "Separate notes" : "Split note here", disabled: !cut, action: () => this.split(cut) }),
			this.studio.getItem("join", { label: "Join notes", disabled: joinable.length + joinableCuts.length === 0, action: () => this.join(joinable, joinableCuts) }),
			null,
			this.studio.getItem("snapNotes"),
			this.studio.getItem("flattenNotes"),
			{ label: selected.length > 1 ? `Reset pitch of ${count(selected.length, "note")}` : "Reset pitch of note", disabled: !selected.some(({ note }) => note.shift !== 1 || note.drift !== 1) && !this.glides.selected.some(({ stored, crossfade }) => stored && !crossfade), action: () => this.reset() },
			{ label: glides.length > 1 ? `Reset ${count(glides.length, "pitch glide")}` : "Reset pitch glide", disabled: glides.length === 0, action: () => this.glides.reset(glides) },
			null,
			this.studio.getItem("cut"),
			this.studio.getItem("copy"),
			this.studio.getItem("paste"),
			this.studio.getItem("duplicate"),
			null,
			this.getSelectAllItem(),
			null,
			this.studio.getItem("delete"),
			this.studio.getItem("rippleDelete")
		];
	}

	/* The mouse */

	getPoint(e) {
		const box = uiBounds(this.roll.pianoNotes);
		return { x: uiX(e) - box.left, y: uiY(e) - box.top };
	}

	// Right clicking a note selects it, unless it already is
	pressRight(found) {
		if (found && !this.isSelected(found.clip, found.note)) this.select([found]);
		if (found) this.activate(found.clip);
	}

	// Brings a note's track to the front. The track which was there might only have been shown because it was in front, and its selected notes
	// have to stay with this one, or only some of them would change
	activate(clip) {
		const before = this.held && this.held.active === clip.track ? this.held.tracks : [];
		this.held = { active: clip.track, tracks: new Set([...before, ...this.roll.editable.map(({ id }) => id)]) };
		this.roll.place = { tab: this.studio.tabs.current, track: clip.track }; // It's already where the user is looking
		this.studio.activateTrack(clip.track);
	}

	press(e) {
		if (this.drag || this.studio.input.isDragging || this.project.isChanging) return;
		this.studio.setArea("notes");
		const { x, y } = this.getPoint(e);
		this.hover = { x, y };
		const found = this.roll.findNote(x, y);
		if (e.button === 2) this.pressRight(found);
		if (e.button !== 0) return;
		this.readKeys(e);
		if (this.splitting.press(e, { x, y })) return;
		this.roll.pianoNotes.setPointerCapture(e.pointerId);
		const isAdding = mouseMatches("addClips", e);
		const press = { selection: this.selection, state: this.project.state, reach: 0 };
		this.pressed = [this.pressed.at(-1), press];
		const drag = { press: press, startX: x, x: x, y: y, time: this.roll.view.toTime(x), number: this.roll.toNumber(y), startY: y, noSnap: mouseMatches("ignoreSnap", e), keys: this.readKeys(e), hasMoved: false };
		const glide = this.glides.find({ x, y });
		const edge = glide ? null : this.edges.find({ x, y });
		if (glide) {
			// See getGroup for which others change with it
			this.drag = { ...drag, type: "glide", glide: glide };
			this.activate(glide.clip);
		} else if (found) {
			const isSelected = this.isSelected(found.clip, found.note);
			if (!isSelected) this.select([found], isAdding ? this.selection : undefined);
			else clearTimeout(this.lingerTimer); // This could be the second click, which can be held down
			// Pressing one of several could be for dragging all of them, so the rest wait until it's let go
			this.drag = { ...drag, type: edge ? "edge" : "move", edge: edge, tool: this.studio.input.chosenTool, held: found, onClick: isSelected && (() => isAdding ? this.deselect(found.clip, found.note) : this.narrow(found)) };
			this.activate(found.clip);
			this.preview();
		} else {
			if (!isAdding) this.clear();
			this.drag = { ...drag, type: "box", before: this.selection, onClick: (drag) => this.clickNothing(drag) };
		}
		this.scrollNearEdges();
	}

	// Like on the timeline, this moves the playhead. It lines up with the track in front. Only the timeline clears the time selection, as the author asked
	clickNothing({ time, noSnap }) {
		this.studio.playback.seek(this.studio.input.snapTime(time, noSnap, [], this.studio.activeRow));
	}

	// Snaps the note and any others which were selected, like in Melodyne. With the drift tool or the key for it, it makes them flat instead, and with the glide tool it makes those instant. At the edge between two notes
	// it joins them, like clips. The first click only left the one which was clicked. If several were selected it's for all of them, so only a dotted line joins,
	// as nothing shows where other edges are
	doubleClick(e) {
		const { x, y } = this.getPoint(e);
		const isFlattening = mouseMatches("flattenClick", e, true);
		if ((mouseMatches("addClips", e) && !isFlattening) || this.splitting.isActive) return;
		if (this.pressed.some((press) => press && press.reach > MOST_SHAKE)) return;
		this.undoShaking();
		const glide = this.glides.find({ x, y });
		if (glide) {
			this.glides.toggle(this.glides.getGroup(glide));
			return;
		}
		const cut = this.findClipCut({ x, y });
		if (cut) {
			if (cut.canJoin) this.joinClips([cut]);
			return;
		}
		const [first] = this.pressed;
		const edge = this.findEdge({ x, y });
		if (edge.length && !this.areBeside(...edge[0].notes)) return;
		if (edge.length > 0 && (this.wasCut(edge) || !this.hadSeveral(first, edge))) {
			this.join(edge, []);
			return;
		}
		const found = this.roll.findNote(x, y);
		if (!found) return;
		const now = this.selection;
		this.selection = first ? first.selection : now;
		if (!this.isSelected(found.clip, found.note)) this.selection = now;
		if (this.isDrifting || isFlattening) this.toggleDrift();
		else if (this.glides.isActive) this.glides.toggle(this.glides.selected);
		else this.snap();
	}

	// Puts back what the mouse changed by moving slightly during either click. Otherwise one note would no longer be as flat as the rest
	undoShaking() {
		const [first, second] = this.pressed;
		if (!first || !second) return;
		for (const { reach } of [first, second]) {
			if (reach >= DRAG_START && this.project.state !== first.state) this.project.undo();
		}
	}

	// If any notes beside an edge were selected along with others before a press
	hadSeveral(press, edge) {
		if (!press) return false;
		const now = this.selection;
		this.selection = press.selection;
		const several = this.selected.length > 1 && edge.some(({ clip, notes }) => notes.some((note) => this.isSelected(clip, note)));
		this.selection = now;
		return several;
	}

	move(e) {
		const point = this.getPoint(e);
		this.hover = point;
		if (this.drag ? this.drag.type === "split" : this.splitting.isActive) {
			this.readKeys(e);
			if (this.drag) Object.assign(this.drag, point);
			this.glides.light(null);
			this.edges.light(null);
			this.roll.pianoNotes.style.cursor = getSplitCursor(this.splitting.plan);
			this.roll.view.queueDraw();
			return;
		}
		if (!this.drag) {
			const glide = this.glides.find(point);
			this.glides.light(glide);
			this.readKeys(e);
			const edge = glide ? null : this.edges.find(point);
			this.edges.light(edge);
			const isRipple = edge && this.edges.getMode({ tool: this.studio.input.chosenTool, keys: this.edges.keys }).isRipple;
			this.roll.pianoNotes.style.cursor = isRipple ? "col-resize" : edge || (glide && glide.side) ? "ew-resize" : glide || this.roll.findNote(point.x, point.y) ? "ns-resize" : "text";
			return;
		}
		Object.assign(this.drag, point, { noSnap: mouseMatches("ignoreSnap", e), keys: this.readKeys(e) });
		this.apply();
	}

	apply() {
		if (!this.drag) return;
		if (this.drag.type === "split") {
			this.roll.view.queueDraw();
			return;
		}
		this.applyDrag(this.drag);
		this.preview();
	}

	// Plays the note which was pressed, even if others move with it
	preview() {
		const { type, held, x } = this.drag;
		if (type === "move" && (!held.note.soundOnly || held.note.owner)) this.studio.notePreview.update((held.note.owner || held.clip).id, held.note, this.roll.view.toTime(x));
	}

	applyDrag(drag) {
		const { roll } = this;
		drag.press.reach = Math.max(drag.press.reach, Math.abs(drag.x - drag.startX), Math.abs(drag.y - drag.startY));
		if (!drag.hasMoved) {
			// Dragging an edge straight up or down moves the note, as the edges of short ones are most of it
			const [across, up] = [Math.abs(drag.x - drag.startX), Math.abs(drag.y - drag.startY)];
			if (drag.type === "edge" && up >= DRAG_START && up > across) drag.type = "move";
			if (drag.type === "edge" && across < DRAG_START) return;
			const isSideways = drag.type === "box" || drag.type === "edge" || Boolean(drag.glide && drag.glide.side);
			const isFar = (!(drag.glide && drag.glide.side) && Math.abs(drag.y - drag.startY) >= DRAG_START) || (isSideways && Math.abs(drag.x - roll.view.toX(drag.time)) >= DRAG_START);
			if (!isFar) return;
			drag.hasMoved = true;
			if (drag.type !== "box") {
				drag.plan = this.plan();
				drag.glides = drag.glide ? this.glides.getGroup(drag.glide) : this.glides.selected;
				if (drag.type === "edge") this.edges.start(drag);
				this.project.begin();
			}
		}
		if (drag.type === "box") {
			this.select(this.findInBox(drag), drag.before);
			return;
		}
		if (drag.type === "edge") {
			this.edges.apply(drag, roll.view.toTime(drag.x) - drag.time);
			return;
		}
		if (drag.glide && drag.glide.side) {
			this.glides.dragSide(drag.glides, drag.glide.side, roll.view.toTime(drag.x) - drag.time);
			return;
		}
		if (drag.type === "glide" || drag.tool === "glide") {
			this.glides.drag(drag.glides, drag.startY - drag.y);
			return;
		}
		if (drag.held.note.soundOnly && !drag.held.note.owner) return;
		if (drag.tool === "drift") {
			const amount = (drag.startY - drag.y) * DRIFT_PER_PIXEL;
			this.project.update((state) => this.addDrift(state, drag.plan, amount));
			this.showDrift(limitDrift(drag.held.note.drift + amount));
			return;
		}
		const number = toNumber(drag.held.note.pitch);
		// Notes which were slightly off a key stay that way, unless they're double clicked
		const moved = roll.toNumber(drag.y) - drag.number;
		const { tuning } = roll;
		const row = tuning.find(number);
		const rows = drag.noSnap ? 0 : this.limitRows(tuning.find(tuning.getNumber(row) + moved) - row, drag.plan);
		const getDistance = drag.noSnap ? () => Math.max(drag.plan.low, Math.min(drag.plan.high, moved)) : (note) => this.getDistance(note, rows);
		const distance = getDistance(drag.held.note);
		this.project.update((state) => this.shift(state, drag.plan, getDistance));
		this.studio.setStatus(`${tuning.describe(number + distance)} (${formatPitch(Math.round(distance * 100) / 100)})`);
	}

	// Like the timeline, holding the mouse past the top or bottom keeps scrolling
	scrollNearEdges() {
		requestAnimationFrame(() => {
			if (!this.drag) return;
			const { pianoRoll } = this.roll;
			const past = Math.min(0, this.drag.y) + Math.max(0, this.drag.y - pianoRoll.clientHeight);
			const changesPitch = this.drag.type === "box" || (this.drag.type === "move" && !["drift", "glide"].includes(this.drag.tool));
			if (this.drag.hasMoved && changesPitch && past !== 0) pianoRoll.scrollTop += past * SCROLL_SPEED;
			this.scrollNearEdges();
		});
	}

	release() {
		if (this.drag && this.drag.type === "split") {
			this.splitting.release();
			return;
		}
		const { drag } = this;
		this.drag = null;
		if (!drag) return;
		this.studio.notePreview.stop();
		const wasListening = drag.type === "move" && drag.press.reach > MOST_SHAKE; // Moving sideways only plays it, so it isn't a click
		if (drag.type !== "box" && drag.hasMoved) this.project.commit();
		else if (drag.onClick && !drag.hasMoved && !wasListening) drag.onClick(drag);
		if (drag.type === "edge") this.edges.finish(drag, false);
		this.roll.view.queueDraw();
	}

	// Returns whether there was anything to cancel
	cancel() {
		const { drag } = this;
		this.drag = null;
		if (!drag) return false;
		this.studio.notePreview.stop();
		this.stopLingering();
		if (drag.type === "box") {
			this.selection = drag.before;
		} else if (drag.hasMoved) {
			this.project.cancel();
			if (drag.type === "edge") this.edges.finish(drag, true);
			this.studio.setStatus("Ready");
		}
		this.roll.view.queueDraw();
		return true;
	}

	/* The box */

	// Where a box is on screen. One side is at the same time and height even if the view moves
	getBox({ x, y, time, number }) {
		const [left, right] = [x, this.roll.view.toX(time)].sort((a, b) => a - b);
		const [top, bottom] = [y, this.roll.toY(number)].sort((a, b) => a - b);
		return { left, right, top, bottom };
	}

	findInBox(drag) {
		const { left, right, top, bottom } = this.getBox(drag);
		const reach = this.roll.noteHeight / 2;
		const isInside = (item, { from, to, pitch }) => {
			const y = this.roll.toY(toNumber(pitch));
			return Math.min(to, item.right) >= left && Math.max(from, item.left) <= right && y + reach >= top && y - reach <= bottom;
		};
		return this.roll.editable.flatMap((track) => this.roll.getShown(track)).flatMap((item) => item.notes.filter((note) => isInside(item, note)).map((note) => ({ clip: item.clip, note: note })));
	}

	drawBox(context) {
		if (!this.drag || this.drag.type !== "box" || !this.drag.hasMoved) return;
		const { left, right, top, bottom } = this.getBox(this.drag);
		context.fillStyle = "rgba(255, 255, 255, 0.12)";
		context.fillRect(left, top, right - left, bottom - top);
		context.strokeStyle = "rgba(255, 255, 255, 0.6)";
		context.lineWidth = 1;
		context.strokeRect(Math.round(left) + 0.5, Math.round(top) + 0.5, Math.round(right - left), Math.round(bottom - top));
	}
}
