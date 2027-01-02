// Dragging the start or end of notes on the piano roll, for the select, ripple edit and slip tools. NoteTiming.js does the edits. They change clips, so they show on the tracks too

import { BRACKET_WIDTH, drawBracket, LONGEST_ARM } from "./ClipDrawing.js";
import { clipEnd, findById, fromRecordingTime, getSourceEnd, toRecordingTime, WIDEST_SHIFT } from "./Clips.js";
import { carriesOn, findNeighbour, moveEdge, slideEdge } from "./Neighbours.js";
import { findChange, getRatio, SHORTEST_NOTE, toNumber } from "./Notes.js";
import { slideChanges, slideNotes } from "./NoteSlides.js";
import { moveNoteAlone, planStretch, stretchNote } from "./NoteTiming.js";

const EDGE_REACH = 6; // Pixels inside a note
const MOST_REACH = 1 / 4; // Of a note for that, so there's always room to drag it up and down
const SAME_TIME = 1e-6;
const HIDDEN = 0.05; // Seconds past the end of a clip where the pitch changes after sliding it, so none of that is heard in the tiny fade there
const SEARCHED = 5; // Seconds on each side of an edge to find the pitch of before it's slid
const TOOLS = ["select", "ripple", "slip"]; // The others are for pitch
const SHARED_COLOR = "rgba(255, 255, 255, 0.75)";
const RIPPLE_COLOR = "rgba(255, 154, 60, 0.85)"; // The same as on the tracks

const getMiddle = ({ start, end }) => (start + end) / 2;

export class NoteEdges {
	constructor(editing) {
		this.editing = editing;
		this.roll = editing.roll;
		this.studio = editing.studio;
		this.lit = null; // The edge under the mouse
		this.keys = {}; // Which are held, from readKeys in NoteEditing.js
		this.moved = null; // Where the edge being dragged is now
	}

	// Which edge of a note is at a point, as { clip, note, isStart, held, time, isOuter, slide }, or null. The start is whichever is on the left. "held" is when the note is in the
	// project, without what was trimmed off. It's an outer edge if the clip ends there and nothing carries on from it. "slide" is what the slip tool would do
	find({ x, y }) {
		const { view } = this.roll;
		const tool = this.studio.input.chosenTool;
		if (!TOOLS.includes(tool)) return null;
		const found = this.roll.findNote(x, y);
		if (!found) return null;
		const { clip, note } = found;
		const held = this.getPlace(clip, note);
		const [from, to] = [held.start, held.end].map((time) => view.toX(time));
		const reach = Math.min(EDGE_REACH, (to - from) * MOST_REACH);
		if (x > from + reach && x < to - reach) return null;
		const isStart = x <= from + reach;
		const neighbour = findNeighbour(view.project.state, clip, isStart);
		const isDotted = neighbour !== null && (isStart ? carriesOn(neighbour, clip) : carriesOn(clip, neighbour));
		const clipEdge = isStart ? clip.start : clipEnd(clip);
		const isAtEnd = Math.abs((isStart ? held.start : held.end) - clipEdge) < SHORTEST_NOTE;
		if (isAtEnd) held[isStart ? "start" : "end"] = clipEdge;
		const edge = { clip, note, isStart, held, time: isStart ? held.start : held.end, isOuter: isAtEnd && !isDotted, slide: null };
		if (tool !== "slip") return edge;
		edge.slide = this.findSlide(edge, isAtEnd, isDotted ? neighbour : null);
		return edge.slide && edge;
	}

	// Either { first, second }, which are the IDs of two clips, or { index }, which is the second of two notes in the same clip. There can be noise or silence between them. Null if there's nothing to slide
	findSlide({ clip, note, isStart }, isAtEnd, neighbour) {
		if (isAtEnd) {
			const fade = (this.roll.view.edges.get(clip.id) || {})[isStart ? "before" : "after"];
			if (fade && fade.first && fade.second) return { first: fade.first.id, second: fade.second.id };
			return neighbour && (isStart ? { first: neighbour.id, second: clip.id } : { first: clip.id, second: neighbour.id });
		}
		const index = isStart === Boolean(clip.reversed) ? note.index + 1 : note.index;
		const all = this.roll.getClipNotes(clip);
		const beside = all[index - 1] && all[index] && all[index === note.index ? index - 1 : index];
		if (beside && beside.piece === note.piece && this.roll.isHeard(clip, beside)) return { index: index };
		// The clip was split in the noise after the note, so its edge isn't at the same time
		return neighbour && { ...(isStart ? { first: neighbour.id, second: clip.id } : { first: clip.id, second: neighbour.id }), from: isStart ? clip.start : clipEnd(clip) };
	}

	// When a note is heard in the project
	getPlace(clip, { start, end }) {
		const [from, to] = [start, end].map((time) => fromRecordingTime(clip, time)).sort((a, b) => a - b);
		return { start: Math.max(clip.start, from), end: Math.min(clipEnd(clip), to) };
	}

	// Everything inside a clip, for planStretch. Whatever is between two notes is one piece, even if some of it is silent
	getPieces(clip) {
		const notes = (this.roll.getFile(clip) ? this.roll.getClipNotes(clip) : []).filter((note) => this.roll.isHeard(clip, note)).map((note) => ({ ...this.getPlace(clip, note), isNote: true })).sort((a, b) => a.start - b.start);
		const pieces = [];
		let last = clip.start;
		for (const note of [...notes, { start: clipEnd(clip), end: clipEnd(clip) }]) {
			if (note.start - last > SAME_TIME) pieces.push({ start: last, end: note.start, isNote: false });
			if (note.isNote) pieces.push(note);
			last = note.end;
		}
		return pieces;
	}

	/* Dragging */

	// What the keys and the tool do to an edge
	getMode({ edge, tool, keys }) {
		const isRipple = tool === "ripple" && !keys.moveAlone;
		const isAlone = Boolean(keys.moveAlone) || isRipple;
		return { isRipple: isRipple, isAlone: isAlone, isStretching: Boolean(keys.stretchClip) || (!isAlone && !edge.isOuter) };
	}

	// Like the timeline, every update begins from how things were before
	start(drag) {
		const { state } = this.studio.project;
		const { selection } = this.roll.view;
		drag.before = { state: state, clips: selection, notes: this.editing.selection };
		drag.plan = null;
		this.moved = { time: drag.edge.time };
	}

	apply(drag, distance) {
		const { edge, before, keys } = drag;
		const { project, input } = this.studio;
		const { clip, isStart, held, slide } = edge;
		const { isRipple, isAlone, isStretching } = this.getMode(drag);
		if (!slide && isStretching && !isAlone && !drag.plan) drag.plan = planStretch(before.state, clip, held, isStart, (clip) => this.getPieces(clip));
		distance += this.snap(drag, distance, { isRipple, isStretching, isAlone });
		let time = edge.time;
		let notes = null;
		project.update((state) => {
			if (slide && slide.index === undefined) {
				const from = slide.from ?? edge.time;
				time = from + this.slideClips(state, slide.first, slide.second, edge.time + distance - from);
			} else if (slide) ({ time, notes } = this.slideNote(state, edge, distance, before.notes));
			else if (isAlone) time = moveNoteAlone(state, edge, distance, { isStretching, isRipple, allTracks: input.ripplesAllTracks });
			else if (isStretching) time = stretchNote(state, drag.plan, distance);
			else {
				const now = findById(state.clips, clip.id);
				moveEdge(state, now, edge.time + distance, isStart);
				time = isStart ? now.start : clipEnd(now);
			}
		});
		this.moved = { time: isRipple && isStart ? edge.time : time };
		this.followSelection(before, notes);
	}

	// Returns how much further to go so the edge lines up with something, the same as on the tracks
	snap({ edge, before, plan, keys }, distance, { isRipple, isStretching, isAlone }) {
		const { input, view } = this.studio;
		view.snapLine = null;
		if (keys.noSnap) return 0;
		const { clip, isStart, slide, held } = edge;
		const moving = new Set(slide && slide.index === undefined ? [slide.first, slide.second] : plan && isStretching && !isAlone ? plan.ids : [clip.id]);
		const { clips } = before.state;
		const time = edge.time + distance;
		let targets = input.snapsTo.clips ? [0, view.playhead] : [];
		for (const other of clips) {
			if (moving.has(other.id)) continue;
			if (input.snapsTo.clips) targets.push(other.start, clipEnd(other));
			targets.push(...input.getBoundaries(other));
		}
		// The start of a note stays still while rippling, and everything after the end moves with it
		if (isRipple) targets = isStart ? [] : targets.filter((target) => target <= edge.time + SAME_TIME || target === view.playhead);
		const nearby = isStretching ? [] : input.getBoundaries(clip, true);
		const move = input.getSnap([time], targets, { nearby: nearby, origin: isRipple && isStart ? edge.time : 0, ...(slide ? {} : isStart ? { high: held.end } : { low: held.start }) });
		const line = move === 0 ? undefined : [...targets, ...nearby].find((target) => Math.abs(target - time - move) < 1e-9);
		if (line !== undefined) view.snapLine = isRipple && isStart ? edge.time : line;
		return move;
	}

	// Moves the edge between two notes of a clip. What crosses it takes the pitch of the note it joins, and the timing stays the same. Returns where the edge is now,
	// and which notes to select
	slideNote(state, { clip: { id }, slide: { index }, time }, distance, selection) {
		const clip = findById(state.clips, id);
		const all = this.roll.getClipNotes(clip);
		const pair = [all[index - 1], all[index]];
		const wanted = toRecordingTime(clip, time + distance);
		const clamp = (time) => Math.max(pair[0].end, Math.min(pair[1].start, time)); // Nothing changes while it's in the noise between them
		const still = { time: fromRecordingTime(clip, clamp(wanted)), notes: selection };
		if (clamp(wanted) === wanted) return still;
		const result = this.slide(clip, all, index, wanted);
		if (!result) return still;
		const before = this.roll.addShifts(clip, all);
		this.applySlide(clip, result);
		this.roll.hold(clip, result.pair.map(({ start, end }, i) => ({ start, end, pitch: before[index - 1 + i].pitch })));
		const times = selection.get(id) || [];
		const isIn = (note, time) => time >= note.start && time < note.end;
		const kept = times.filter((time) => !pair.some((note) => isIn(note, time)));
		const chosen = result.pair.filter((note, i) => times.some((time) => isIn(pair[i], time))).map(getMiddle);
		return { time: fromRecordingTime(clip, result.edge), notes: new Map(selection).set(id, [...kept, ...chosen]) };
	}

	// See slideNotes
	slide(clip, all, index, time, canPass = false) {
		return slideNotes(all, clip.noteEdges, index, time, {
			measure: (i) => this.editing.glides.measure(clip, all, i),
			getNotes: (noteEdges) => this.roll.getClipNotes({ ...clip, noteEdges }),
			canPass: canPass
		});
	}

	applySlide(clip, result, settings) {
		const changed = slideChanges(clip.notes, result, settings);
		this.editing.setEdges(clip, result.noteEdges);
		if (changed) clip.notes = changed;
		else delete clip.notes;
	}

	// Slides the edge between two clips, like slideEdge. If it was dotted, whatever one clip takes from the other gets the pitch of the note it joins. The tracks use this too.
	// Returns how far it went
	slideClips(state, firstId, secondId, wanted) {
		const [first, second] = [firstId, secondId].map((id) => findById(state.clips, id));
		const isDotted = Boolean(first && second) && carriesOn(first, second);
		const before = new Map(state.clips.map((clip) => [clip.id, { start: clip.offset, end: getSourceEnd(clip) }]));
		const distance = slideEdge(state, firstId, secondId, wanted);
		if (!isDotted) return distance;
		for (const clip of state.clips) {
			const old = before.get(clip.id);
			if (old.start - clip.offset > SAME_TIME) this.followPitch(state, clip, old.start, clip.offset);
			if (getSourceEnd(clip) - old.end > SAME_TIME) this.followPitch(state, clip, old.end, getSourceEnd(clip));
		}
		return distance;
	}

	// After one end of a clip moved further into the recording, this makes what it took the same pitch as the note beside it
	followPitch(state, clip, from, to) {
		const file = this.roll.getFile(clip);
		if (!file) return;
		const isLeft = to < from;
		const { pieces } = this.studio.library.pitchLines.getLine(file);
		if (!pieces.some(({ start, end }) => start <= Math.min(from, to) + SAME_TIME && end >= Math.max(from, to) - SAME_TIME)) {
			this.studio.setStatus("The pitch of this recording is still being found, so it can't follow yet");
			return;
		}
		const all = this.roll.getClipNotes(clip);
		// Only a sliver of a note doesn't count, as clips aren't always split exactly at peaks
		const own = isLeft ? all.findIndex(({ end }) => end > from + SHORTEST_NOTE / 2) : all.findLastIndex(({ start }) => start < from - SHORTEST_NOTE / 2);
		const other = own < 0 ? undefined : all[own + (isLeft ? -1 : 1)];
		if (!other || (isLeft ? other.end <= to : other.start >= to)) return;
		const setting = this.findSetting(state, clip, all[own], isLeft);
		const result = this.slide(clip, all, isLeft ? own : own + 1, to + (isLeft ? -HIDDEN : HIDDEN), true);
		if (!result) return;
		const settings = result.pair[1] ? [] : [setting];
		if (result.pair[1]) settings[isLeft ? 1 : 0] = setting;
		this.applySlide(clip, result, settings);
		const { start, end } = result.pair[result.pair[1] && isLeft ? 1 : 0];
		this.roll.hold(clip, [{ start, end, pitch: all[own].pitch * setting.shift * (clip.pitch ?? 1) }]);
	}

	// The { shift, drift } which gives a clip the same pitch as one of its notes has where it's heard. It can be in a later clip, if this one only has the "s" beside it
	findSetting(state, clip, note, isLeft) {
		let owner = clip;
		const seen = new Set();
		while (!this.roll.isHeard(owner, note) && !seen.has(owner)) {
			seen.add(owner);
			const isStart = isLeft === Boolean(clip.reversed);
			const next = findNeighbour(state, owner, isStart);
			if (!next || !(isStart ? carriesOn(next, owner) : carriesOn(owner, next))) break;
			owner = next;
		}
		if (!this.roll.isHeard(owner, note)) owner = clip;
		const change = findChange(owner.notes, getMiddle(note)) || { shift: 1 };
		const shift = getRatio(change, note.pitch) * (owner.pitch ?? 1) / (clip.pitch ?? 1);
		return { shift: Math.max(1 / WIDEST_SHIFT, Math.min(WIDEST_SHIFT, shift)), drift: change.drift };
	}

	// Searches around the edge the slip tool is over, as the piano roll could be hidden. Call this while drawing
	searchSlide() {
		const { input, library, project } = this.studio;
		const slide = input.drag ? input.drag.slide : input.hover && input.findSlide(input.hover);
		if (!slide) return;
		for (const [id, isStart] of [[slide.first, false], [slide.second, true]]) {
			const clip = findById(project.state.clips, id);
			const file = clip && this.roll.getFile(clip);
			if (!file) continue;
			const edge = toRecordingTime(clip, isStart ? clip.start : clipEnd(clip));
			library.pitchLines.prepare(file, edge - SEARCHED, edge + SEARCHED);
		}
	}

	// Splitting gives some of the selected notes to new clips. Those have to be selected too if their clip was, or their notes would become ghosts
	followSelection({ state: before, clips: selected, notes }, chosen = null) {
		const { view } = this.roll;
		const { clips } = this.studio.project.state;
		const isInside = (clip, time) => time >= clip.offset - SAME_TIME && time <= getSourceEnd(clip) + SAME_TIME;
		const isFrom = (clip, old) => clip.track === old.track && clip.group === old.group;
		const middles = new Map(clips.map((clip) => [clip, (clip.offset + getSourceEnd(clip)) / 2]));
		const getDistance = (clip, old) => Math.abs(clip.start - old.start);
		const moved = new Map();
		for (const [id, times] of chosen || notes) {
			const old = findById(before.clips, id);
			if (!old) continue;
			for (const time of times) {
				const [clip] = clips.filter((clip) => isFrom(clip, old) && isInside(clip, time)).sort((a, b) => (b.id === id) - (a.id === id) || getDistance(a, old) - getDistance(b, old));
				if (clip) moved.set(clip.id, [...(moved.get(clip.id) || []), time]);
			}
		}
		this.editing.selection = moved;
		if (view.isRangeActive || selected.size === 0) return;
		const known = new Set(before.clips.map(({ id }) => id));
		const added = clips.filter((clip) => {
			if (known.has(clip.id)) return false;
			const [old] = before.clips.filter((old) => isFrom(clip, old) && isInside(old, middles.get(clip))).sort((a, b) => getDistance(clip, a) - getDistance(clip, b));
			return old && selected.has(old.id);
		});
		const wanted = new Set([...selected, ...added.map(({ id }) => id)]);
		if (wanted.size === view.selection.size && [...wanted].every((id) => view.selection.has(id))) return;
		this.studio.select(wanted);
		this.studio.setArea("notes");
	}

	// Once the mouse is let go of, or the drag was cancelled
	finish({ before }, isCancelled) {
		const { view } = this.roll;
		this.moved = null;
		this.lit = null;
		view.snapLine = null;
		if (!isCancelled || !before) return;
		this.editing.selection = before.notes;
		if (view.isRangeActive || view.selection === before.clips) return;
		this.studio.select(before.clips);
		this.studio.setArea("notes");
	}

	/* Drawing */

	light(edge) {
		const describe = (edge) => edge && [edge.clip.id, edge.note.index, edge.isStart].join();
		if (describe(this.lit) !== describe(edge)) this.roll.view.queueDraw();
		this.lit = edge;
	}

	// The same brackets as on the tracks. Notes which touch both get one, unless only one of them changes
	draw(context) {
		const { drag } = this.editing;
		const isDragging = Boolean(drag) && drag.type === "edge";
		const edge = isDragging ? drag.edge : drag ? null : this.lit;
		if (!edge) return;
		const { view } = this.roll;
		const mode = isDragging ? this.getMode(drag) : this.getMode({ edge: edge, tool: this.studio.input.chosenTool, keys: this.keys });
		const time = isDragging && this.moved ? this.moved.time : edge.time;
		const x = Math.round(view.toX(time));
		const size = Math.round(this.roll.noteHeight);
		const arm = Math.max(BRACKET_WIDTH, Math.min(LONGEST_ARM, Math.floor((view.toX(edge.held.end) - view.toX(edge.held.start)) / 2)));
		context.fillStyle = mode.isRipple && !edge.slide ? RIPPLE_COLOR : SHARED_COLOR;
		const draw = (pitch, isStart) => drawBracket(context, x, Math.round(this.roll.toY(toNumber(pitch))) - size, size * 2, arm, isStart);
		draw(edge.note.pitch, edge.isStart);
		if (mode.isAlone && !edge.slide) return;
		const beside = edge.beside === undefined ? edge.beside = this.findBeside(edge) : edge.beside;
		if (beside) draw(beside.pitch, !edge.isStart);
	}

	// The note which touches an edge, or null
	findBeside({ clip, note, isStart, time, slide }) {
		if (slide && slide.index !== undefined) return this.roll.addShifts(clip, this.roll.getClipNotes(clip))[slide.index === note.index ? slide.index - 1 : slide.index];
		const neighbour = findNeighbour(this.studio.project.state, clip, isStart);
		for (const other of [clip, neighbour].filter((other) => other && this.roll.getFile(other))) {
			const notes = this.roll.addShifts(other, this.roll.getClipNotes(other)).filter((note) => this.roll.isHeard(other, note));
			const beside = notes.find((note) => {
				const place = this.getPlace(other, note);
				return Math.abs((isStart ? place.end : place.start) - time) < SAME_TIME * 10;
			});
			if (beside) return beside;
		}
		return null;
	}
}
