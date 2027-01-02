// The split tool. Clicking splits a clip or note, and clicking a boundary toggles the timing join. It happens when the mouse is let go, so dragging first adjusts where.
// Both classes work the same way: "find" says what would happen at a point, which is what's drawn, and letting go does exactly that.
// ClipSplitting is for the tracks and NoteSplitting is for the piano roll

import { canSplit, clipEnd, findById, fromRecordingTime, linkedIds, splitClips, toRecordingTime } from "./Clips.js";
import { touches } from "./ClipJoins.js";
import { carriesOn, editBoundaries, findJoinable, findJoinableAt, findNeighbour, isJoined } from "./Neighbours.js";
import { findCutTime, noteSpan, toNumber } from "./Notes.js";

const JOIN_REACH = 4; // Pixels from an edge which join it, the same as double clicking with the select tool
const MOST_REACH = 1 / 4; // Of a clip or note for that, so small ones can still be split
const DOUBLE_CLICK_TIME = 500; // Milliseconds. The second click would undo the first
const SAME_PLACE = 6; // Pixels between two clicks which count as that
const WIDEST_GAP = 0.3; // Seconds of noise or silence between two notes which can be clicked to join them, such as an "s"
const OTHER_EDGES = 0.5; // How visible the edges which aren't under the mouse are
const CURSORS = { split: "text", join: "pointer", separate: "pointer", none: "not-allowed" };
const TOO_CLOSE = "That's too close to the edge of the clip to split it";
const JOIN_COLOR = "rgba(255, 255, 255, 0.4)";

export function getSplitCursor(plan) {
	return plan ? CURSORS[plan.type] : "text";
}

// Dark on both sides, as the names of selected clips are white
function drawSplit(context, x, top, height) {
	x = Math.round(x);
	context.fillStyle = "rgba(7, 9, 12, 0.7)";
	context.fillRect(x - 1, top, 3, height);
	context.fillStyle = "#ffffff";
	context.fillRect(x, top, 1, height);
}

function drawJoin(context, left, right, top, height) {
	context.fillStyle = JOIN_COLOR;
	context.fillRect(Math.round(left), top, Math.round(right - left) + 1, height);
}

// Ignores the second click of a double click
class ClickGuard {
	constructor() {
		this.last = null;
	}

	remember({ x, y }) {
		this.last = { x: x, y: y, time: performance.now() };
	}

	isRepeat({ x, y }) {
		const { last } = this;
		return last !== null && performance.now() - last.time < DOUBLE_CLICK_TIME && Math.hypot(x - last.x, y - last.y) <= SAME_PLACE;
	}
}

export class ClipSplitting {
	constructor(input) {
		this.input = input;
		this.view = input.view;
		this.project = input.project;
		this.guard = new ClickGuard();
	}

	// What would happen at a point, or null if there's no clip. It's { type, time, ids, message }, where the type is "split", "join", "separate" or "none" if it can't do either.
	// The IDs are every clip it affects, including linked ones
	find({ x, y, noSnap, splitAll }) {
		const hit = this.view.findClip(x, y);
		if (!hit) return null;
		const { clip } = hit;
		const { state } = this.project;
		const edge = this.findEdge(clip, x);
		if (edge) {
			const { pair, message } = edge;
			if (!pair) return { type: "none", message: message };
			const time = pair[1].start;
			return { type: isJoined(...pair) ? "separate" : "join", time: time, ids: splitAll ? findJoinableAt(state, time, touches) : new Set(pair.map(({ id }) => id)) };
		}
		const place = this.view.toTime(x);
		const snapped = this.input.snapTime(place, noSnap, [this.view.playhead], this.view.toRow(y));
		// Close to the edge of a clip it would snap to that, where there's nothing to split
		const time = canSplit(clip, snapped) ? snapped : place;
		if (!canSplit(clip, time)) return { type: "none", message: TOO_CLOSE };
		const ids = splitAll ? null : linkedIds(state, new Set([clip.id]));
		return { type: "split", time: time, ids: new Set(state.clips.filter((other) => (!ids || ids.has(other.id)) && canSplit(other, time)).map(({ id }) => id)) };
	}

	// The edge of a clip which is close enough to click, or null. It's { pair } with the clips on both sides if two clips touch, in order. Otherwise it's { message }, as splitting
	// there would only leave a sliver. Unlike findContinuedClips, this includes the names of clips
	findEdge(clip, x) {
		const [start, end] = [clip.start, clipEnd(clip)].map((time) => this.view.toX(time));
		const reach = Math.min(JOIN_REACH, (end - start) * MOST_REACH);
		const isStart = Math.abs(x - start) <= Math.abs(x - end);
		if (Math.abs(x - (isStart ? start : end)) > reach) return null;
		const other = findNeighbour(this.project.state, clip, isStart);
		const pair = isStart ? [other, clip] : [clip, other];
		if (!other) return { message: TOO_CLOSE };
		return { pair: pair };
	}

	// For where the mouse is. While it's held, moving it up or down doesn't change which track it's for
	get plan() {
		const { drag, hover, rulerDrag, tool } = this.input;
		if (drag) return drag.type === "split" ? this.find({ ...drag.point, y: drag.startY }) : null;
		return tool === "split" && hover && !rulerDrag ? this.find(hover) : null;
	}

	// Returns whether it was for this. Anywhere else selects time or moves the playhead, like the select tool
	press(e, point) {
		if (!this.find(point)) return false;
		if (this.guard.isRepeat(point)) return true;
		const { input, view } = this;
		input.actions.activateRow(view.toRow(point.y));
		view.lanes.setPointerCapture(e.pointerId);
		input.drag = { type: "split", startY: point.y, point: point, moved: false };
		view.queueDraw();
		return true;
	}

	release() {
		const { plan, input } = this;
		const { point } = input.drag;
		this.guard.remember(point);
		input.finish();
		if (plan) input.actions.useSplitTool(plan);
		input.showCursor(point);
	}

	// The lanes are { y, height } by the ID of each track
	draw(context, lanes) {
		const { plan, view } = this;
		if (!plan || plan.type === "none") return;
		const { state } = this.project;
		if (plan.type !== "split") {
			for (const clip of findJoinable(state, plan.ids, touches).flatMap((list) => list.slice(1))) {
				const { y, height } = lanes.get(clip.track);
				const x = view.toX(clip.start);
				drawJoin(context, x - JOIN_REACH, x + JOIN_REACH, y, height);
			}
			return;
		}
		for (const track of new Set(state.clips.filter(({ id }) => plan.ids.has(id)).map(({ track }) => track))) {
			const { y, height } = lanes.get(track);
			drawSplit(context, view.toX(plan.time), y, height);
		}
	}
}

export class NoteSplitting {
	constructor(editing) {
		this.editing = editing;
		this.roll = editing.roll;
		this.studio = editing.studio;
		this.splitsAll = false; // If the key for that is held
		this.guard = new ClickGuard();
	}

	get isActive() {
		return this.studio.input.chosenTool === "split";
	}

	// Notes beside each other in the same clip, as a list of { clip, notes, from, to, top, bottom, isTouching }. The times are in pixels, and are the same if they touch
	getEdges() {
		const { roll, editing } = this;
		const { view } = roll;
		return roll.editable.flatMap((track) => roll.getShown(track).reverse()).flatMap(({ clip, left, right, notes }) => notes.slice(1).flatMap((second, i) => {
			const first = notes[i];
			const ending = noteSpan(first).end;
			const beginning = noteSpan(second).start;
			if (!editing.areBeside(first, second) || beginning - ending > WIDEST_GAP) return [];
			const [from, to] = [ending, beginning].map((time) => view.toX(fromRecordingTime(clip, time))).sort((a, b) => a - b);
			if (from < left || to > right) return [];
			return [{ clip: clip, notes: [first, second], time: fromRecordingTime(clip, ending), from: from, to: to, isTouching: ending === beginning, ...this.getHeights([first, second]) }];
		}));
	}

	getHeights(notes) {
		const heights = notes.map(({ pitch }) => this.roll.toY(toNumber(pitch)));
		return { top: Math.min(...heights) - this.roll.noteHeight, bottom: Math.max(...heights) + this.roll.noteHeight };
	}

	isAcross({ from, to, notes, isTouching }, x) {
		if (!isTouching) return x > from && x < to;
		return Math.abs(x - from) <= Math.min(JOIN_REACH, ...notes.map((note) => (note.to - note.from) * MOST_REACH));
	}

	// What would happen at a point, or null if there's no note. It's { type: "split", cuts }, with what placeCut gives, { type: "join", edges } from getEdges, { type: "join", clipCuts } where
	// the clip was split instead, or { type: "none", message }. The clip is whichever was pointed at
	find({ x, y }) {
		const { editing, roll, splitsAll } = this;
		const clipCut = editing.findClipCut({ x, y });
		if (clipCut) return { type: clipCut.joined ? "separate" : "join", clip: clipCut.notes[0].clip, clipCuts: splitsAll ? editing.clipCuts.filter((cut) => Math.abs(cut.x - clipCut.x) <= JOIN_REACH) : [clipCut] };
		const attachment = editing.findAttachment({ x, y });
		if (attachment) {
			const edges = [attachment];
			if (splitsAll) {
				for (const { note } of editing.findNotesAt(attachment.time)) {
					const other = editing.findAttachment({ x, y: roll.toY(toNumber(note.pitch)) });
					if (other && !edges.some((edge) => edge.clip === other.clip)) edges.push(other);
				}
			}
			return { type: "separate", clip: attachment.clip, edges: edges.map((edge) => ({ ...edge, ...this.getHeights(edge.notes) })) };
		}
		const found = roll.findNote(x, y);
		const edges = this.getEdges().filter((edge) => this.isAcross(edge, x));
		// Another track can have a note in the gap between two
		const edge = edges.find(({ top, bottom, isTouching }) => y >= top && y <= bottom && (isTouching || !found));
		if (edge) return { type: edge.isTouching ? "separate" : "join", clip: edge.clip, edges: splitsAll ? edges.filter((other) => other.isTouching === edge.isTouching) : [edge] };
		if (!found) return null;
		const time = roll.view.toTime(x);
		const cut = this.placeCut(found, time);
		if (!cut) return { type: "none", clip: found.clip, message: "That's too close to the end of the note to split it" };
		const isSame = ({ clip, note }) => clip.id === found.clip.id && note.index === found.note.index;
		const others = splitsAll ? editing.findNotesAt(time).filter((item) => !isSame(item)).map((item) => this.placeCut(item, time)).filter(Boolean) : [];
		return { type: "split", clip: found.clip, cuts: [cut, ...others] };
	}

	// Where a note would be split, as { clip, note, time }, which is at a peak in its recording. It's null if that's too close to either end
	placeCut({ clip, note }, time) {
		if (note.soundOnly) return null;
		const { times } = this.studio.library.pitchLines.getLine(this.roll.getFile(clip)).pieces[note.piece];
		const place = findCutTime(times, note, toRecordingTime(clip, time));
		return place === null ? null : { clip: clip, note: note, time: place };
	}

	get plan() {
		const { drag, hover } = this.editing;
		if (drag) return drag.type === "split" ? this.find({ x: drag.x, y: drag.startY }) : null;
		return this.isActive && hover ? this.find(hover) : null;
	}

	// Returns whether it was for this. Anywhere else moves the playhead or selects notes with a box
	press(e, point) {
		const plan = this.isActive ? this.find(point) : null;
		if (!plan) return false;
		if (this.guard.isRepeat(point)) return true;
		const { editing, roll } = this;
		roll.pianoNotes.setPointerCapture(e.pointerId);
		editing.drag = { type: "split", x: point.x, y: point.y, startY: point.y };
		editing.activate(plan.clip);
		roll.view.queueDraw();
		return true;
	}

	release() {
		const { plan, editing } = this;
		this.guard.remember(editing.drag);
		editing.drag = null;
		if (plan) this.apply(plan);
		this.roll.view.queueDraw();
	}

	// The same notes stay selected, including both halves of any which were split
	apply({ cuts, edges, clipCuts, message }) {
		const { editing } = this;
		if (message) {
			this.studio.setStatus(message);
			return;
		}
		if (clipCuts || edges?.[0].isTouching) {
			editing.separate({ clipCuts, edges }, true);
			return;
		}
		const before = editing.selection;
		if (edges) {
			editing.join(edges, []);
			editing.select([], before);
			return;
		}
		editing.splitNotes(cuts.map(({ clip, note, time }) => editing.checkCut({ clip, note }, time)).filter(Boolean), before);
	}

	draw(context) {
		const isHeld = Boolean(this.editing.drag) && this.editing.drag.type === "split";
		if (!this.isActive && !isHeld) return;
		const { roll, plan } = this;
		context.globalAlpha = OTHER_EDGES;
		for (const { from, notes } of this.getEdges().filter(({ isTouching }) => isTouching)) roll.drawCut(context, from, notes);
		context.globalAlpha = 1;
		if (!plan) return;
		for (const { from, to, top, bottom, isTouching } of plan.edges || []) {
			drawJoin(context, isTouching ? from - JOIN_REACH : from, isTouching ? to + JOIN_REACH : to, Math.round(top), Math.round(bottom - top));
		}
		for (const { x, notes } of plan.clipCuts || []) {
			const { top, bottom } = this.getHeights(notes.map(({ note }) => note));
			drawJoin(context, x - JOIN_REACH, x + JOIN_REACH, Math.round(top), Math.round(bottom - top));
		}
		for (const { clip, note, time } of plan.cuts || []) {
			const { top, bottom } = this.getHeights([note]);
			drawSplit(context, roll.view.toX(fromRecordingTime(clip, time)), Math.round(top), Math.round(bottom - top));
		}
	}
}

// Splits or joins clips without changing which are selected, apart from including both halves. Returns what should be selected
export function applyClipPlan(state, { type, time, ids }, selection) {
	if (type !== "split") {
		editBoundaries(state, ids, "toggle");
		return selection;
	}
	const halves = splitClips(state, ids, time);
	const isSelected = (half) => state.clips.some((clip) => selection.has(clip.id) && carriesOn(clip, half));
	return new Set([...selection, ...halves.filter(isSelected).map(({ id }) => id)]);
}
