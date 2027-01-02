// The pitch glide tool, which changes how long the pitch takes to get from one note to the next. Inside a clip that's stored with its notes, see Notes.js.
// Between two clips it's how long they fade into each other for, as the pitch follows the fade, see Crossfades.js

import { clipEnd, findById, fromRecordingTime, getStretch, toRecordingTime } from "./Clips.js";
import { BRACKET_WIDTH, drawBracket, LONGEST_ARM } from "./ClipDrawing.js";
import { findCrossfades, getUsualLength, limitCrossfade, limitCrossfadeSide, moveCrossfadeSide, resetCrossfade, resizeCrossfade } from "./Crossfades.js";
import { applyChanges, findChange, findGlide, GLIDE, measureGlide, moveGlideSide, movePitches, planChanges, resizeGlide, toNumber } from "./Notes.js";
import { count } from "./Page.js";

const TIME_PER_PIXEL = 0.002; // Seconds
const LEAST_REACH = 6; // Pixels past each side which can be pressed, or short ones would be hard to find
const MOST_REACH = 1 / 3; // Of the notes on each side for that, so there's always room to press those instead
const SIDE_REACH = 5; // Pixels inside each side which drag only that one
const LEAST_MIDDLE = 2; // Pixels on both sides of the middle which never do, or short ones couldn't be dragged up and down
const LEAST_THICK = 8; // Pixels across before the brackets are as thick as those on clips, or they'd fill short ones
const SHORTEST = 1e-6; // Seconds. Anything under this is instant

const getMiddle = ({ start, end }) => (start + end) / 2;

function formatTime(seconds) {
	return `${Math.round(seconds * 1000)} ms`;
}

export class Glides {
	constructor(editing) {
		this.editing = editing;
		this.roll = editing.roll;
		this.studio = editing.studio;
		this.measured = new WeakMap(); // Lists of notes to what was measured in the recording, by the index of the second note
		this.lit = null; // The one under the mouse, like "find" returns
	}

	// If the tool is chosen
	get isActive() {
		return this.studio.input.chosenTool === "glide";
	}

	// How the pitch gets from one note to the next in the recording
	measure(clip, all, index) {
		if (!this.measured.has(all)) this.measured.set(all, new Map());
		const known = this.measured.get(all);
		if (!known.has(index)) {
			const { times, pitches } = this.studio.library.pitchLines.getLine(this.roll.getFile(clip)).pieces[all[index].piece];
			known.set(index, measureGlide(times, movePitches(times, pitches, clip.noteEdges && clip.noteEdges.slides), all[index - 1], all[index]));
		}
		return known.get(index);
	}

	// The glide into a note of a clip, or null if it doesn't touch the one before it. The start, end and length are how it is now, in the time of the recording.
	// "stored" is what the user changed
	get(clip, index) {
		const all = this.roll.getClipNotes(clip);
		const [first, second] = [all[index - 1], all[index]];
		if (!first || !second || first.end !== second.start) return null;
		const place = fromRecordingTime(clip, second.start);
		if (place <= clip.start || place >= clipEnd(clip)) return null;
		const recorded = this.measure(clip, all, index);
		const stored = findGlide(clip.notes, second.start);
		// Flat notes have nothing left of what was recorded, so only what createShift adds is heard
		const isFlat = [first, second].every((note) => (findChange(clip.notes, getMiddle(note)) || {}).drift === 0);
		const now = stored || (isFlat ? resizeGlide(recorded, GLIDE, first, second) : recorded);
		return { clip, all, index, first, second, recorded, stored, start: now.start, end: now.end, length: now.end - now.start };
	}

	// The glides between clips, which are crossfades. They belong to the second clip, and their times are in the project instead. The first and second are the closest
	// notes on both sides. Those without notes have no pitch to change. The function chooses which crossfades to check
	getCrossfades(isWanted = () => true) {
		const tracks = new Set(this.roll.editable.map(({ id }) => id));
		return findCrossfades(this.studio.project.state).filter((crossfade) => tracks.has(crossfade.first.track) && isWanted(crossfade)).flatMap((crossfade) => {
			const { first: before, second: clip, start, end, isJoin } = crossfade;
			const [ending, beginning] = [before, clip].map((clip) => this.roll.getHeardNotes(clip));
			const first = ending.at(before.reversed ? 0 : -1);
			const second = beginning.at(clip.reversed ? -1 : 0);
			if (!first || !second) return [];
			const stored = Boolean(isJoin) && (before.tail !== undefined || clip.lead !== undefined);
			return [{ clip, index: null, first, second, crossfade, stored, start, end, length: limitCrossfade(crossfade, end - start) }];
		});
	}

	// Both notes, with their clips
	getSides({ clip, first, second, crossfade }) {
		return [{ clip: crossfade ? crossfade.first : clip, note: first }, { clip: clip, note: second }];
	}

	isBesideSelected(glide) {
		return this.getSides(glide).some(({ clip, note }) => this.editing.isSelected(clip, note));
	}

	// Every glide into or out of the selected notes
	get selected() {
		const found = new Map();
		const { selected } = this.editing;
		if (selected.length === 0) return [];
		for (const { clip, note } of selected) {
			for (const index of [note.index, note.index + 1]) {
				const key = `${clip.id} ${index}`;
				const glide = !found.has(key) && this.get(clip, index);
				if (glide) found.set(key, glide);
			}
		}
		return [...found.values(), ...this.getCrossfades().filter((glide) => this.isBesideSelected(glide))];
	}

	// Every glide which isn't a ghost, even off screen. Crossfades need both of their clips to be selected, or in the selected range of time
	get covered() {
		const inside = this.roll.editable.flatMap((track) => this.roll.getAllNotes(track)).flatMap(({ clip, note }, i, all) => {
			const last = all[i - 1];
			return last && last.clip === clip && note.index === last.note.index + 1 ? this.get(clip, note.index) || [] : [];
		});
		return [...inside, ...this.getCrossfades()];
	}

	// What pressing a glide changes along with it. That's "notes" if it's beside one of several selected notes, "clips" if the selection has several clips, or null for only that
	// one. Clicking a note always leaves one selected, so a single one doesn't count
	getScope(glide) {
		if (this.editing.selected.length > 1) return this.isBesideSelected(glide) ? "notes" : null;
		if (!this.roll.focus) return null;
		const clips = new Set(this.roll.editable.flatMap((track) => this.roll.getAllNotes(track)).map(({ clip }) => clip.id));
		return clips.size > 1 ? "clips" : null;
	}

	// The glide and everything which changes with it
	getGroup(glide) {
		const scope = this.getScope(glide);
		return scope === "notes" ? this.selected : scope === "clips" ? this.covered : [glide];
	}

	// Where a glide is on screen, as { left, right, top, bottom }, and which part can be pressed as { from, to }. The edge is where the notes meet, and the widths are
	// how long the ones on each side are, from left to right
	place(glide, times, edge, widths) {
		const { noteHeight } = this.roll;
		const [left, right] = times.map((time) => this.roll.view.toX(time)).sort((a, b) => a - b);
		const heights = [glide.first, glide.second].map(({ pitch }) => this.roll.toY(toNumber(pitch)));
		return {
			...glide, left, right,
			// All of what's drawn, even if the notes are short
			from: Math.min(left, Math.max(edge - widths[0] * MOST_REACH, left - LEAST_REACH)),
			to: Math.max(right, Math.min(edge + widths[1] * MOST_REACH, right + LEAST_REACH)),
			top: Math.min(...heights) - noteHeight, bottom: Math.max(...heights) + noteHeight
		};
	}

	// Those on screen which can be changed, from front to back, from "place"
	get shown() {
		const { view } = this.roll;
		const inside = this.roll.editable.flatMap((track) => this.roll.getShown(track).reverse()).flatMap(({ clip, notes }) => notes.slice(1).flatMap((second, i) => {
			const first = notes[i];
			const glide = second.index === first.index + 1 && this.get(clip, second.index);
			if (!glide) return [];
			const widths = (clip.reversed ? [second, first] : [first, second]).map(({ from, to }) => to - from);
			return [this.place({ ...glide, first, second }, [glide.start, glide.end].map((time) => fromRecordingTime(clip, time)), view.toX(fromRecordingTime(clip, second.start)), widths)];
		}));
		const isOnScreen = ({ start, end }) => view.toX(end) >= -LEAST_REACH && view.toX(start) <= view.width + LEAST_REACH;
		const between = this.getCrossfades(isOnScreen).map((glide) => {
			const { start, end, crossfade } = glide;
			const widths = this.getSides(glide).map(({ clip, note }) => {
				const [from, to] = [note.start, note.end].map((time) => fromRecordingTime(clip, time)).sort((a, b) => a - b);
				return (Math.min(to, clipEnd(clip)) - Math.max(from, clip.start)) / view.zoom; // Some of it can be trimmed off
			});
			return this.place(glide, [start, end], view.toX(crossfade.isJoin ? crossfade.second.start : getMiddle(glide)), widths);
		});
		return [...between, ...inside];
	}

	// Which side of a glide on screen is under the mouse, as "left" or "right", or null for the middle
	findSide({ left, right }, x) {
		const middle = (left + right) / 2;
		if (Math.abs(x - middle) < Math.max(LEAST_MIDDLE, (right - left) / 2 - SIDE_REACH)) return null;
		return x < middle ? "left" : "right";
	}

	// The one at a point with its side, or null. It's only for when the tool is chosen. Crossfades can have shorter glides inside them, which come first
	find({ x, y }) {
		if (!this.isActive) return null;
		const found = this.shown.filter(({ from, to, top, bottom }) => x >= from && x <= to && y >= top && y <= bottom);
		const getDistance = ({ left, right }) => Math.abs(x - (left + right) / 2);
		const isInside = (a, b) => a.from >= b.from && a.to <= b.to && a.to - a.from < b.to - b.from;
		const [glide] = found.filter((glide) => !found.some((other) => isInside(other, glide))).sort((a, b) => getDistance(a) - getDistance(b));
		return glide ? { ...glide, side: this.findSide(glide, x) } : null;
	}

	isSame(a, b) {
		return Boolean(a && b) && a.clip.id === b.clip.id && a.index === b.index;
	}

	light(glide) {
		const isSame = this.isSame(this.lit, glide) && this.lit.side === glide.side;
		if (!isSame && this.lit !== glide) this.roll.view.queueDraw();
		this.lit = glide;
	}

	/* Changing them */

	// The function gets each one, and returns its new { start, end }, or null for how it was recorded. Crossfades go back to how those clips usually meet, and
	// are changed by the second function instead
	change(state, glides, getPlace, changeCrossfade) {
		const inside = glides.filter(({ crossfade }) => !crossfade);
		for (const id of new Set(inside.map(({ clip }) => clip.id))) {
			const clip = findById(state.clips, id);
			if (!clip) continue;
			const mine = inside.filter((glide) => glide.clip.id === id);
			const [{ all }] = mine;
			const wanted = new Map(mine.map((glide) => {
				const place = getPlace(glide);
				return [all[glide.index], place && { ...glide.recorded, ...place, recordedStart: glide.recorded.start, recordedEnd: glide.recorded.end }];
			}));
			const changed = applyChanges(clip.notes, planChanges(all, clip.notes, new Map(), wanted));
			if (changed) clip.notes = changed;
			else delete clip.notes;
		}
		for (const glide of glides) if (glide.crossfade) changeCrossfade(glide);
	}

	// The function returns how long each should be, or null like above
	apply(state, glides, getLength) {
		this.change(state, glides, (glide) => {
			const length = getLength(glide);
			return length === null ? null : this.resize(glide, length);
		}, (glide) => {
			const length = getLength(glide);
			if (length === null) resetCrossfade(state, glide.crossfade);
			else resizeCrossfade(state, glide.crossfade, length);
		});
	}

	// Around where it is now, as one of its sides could have been moved
	resize({ recorded, first, second, start, end }, length) {
		const resized = resizeGlide({ ...recorded, start: start, end: end }, length, first, second);
		return { start: resized.start, end: resized.end };
	}

	// How long one is as it's heard. Stretching a clip stretches the glides inside it too
	toHeard({ clip, crossfade }, length) {
		return crossfade ? length : length * getStretch(clip);
	}

	// Makes them all longer or shorter by the same time, as it's heard
	drag(glides, pixels) {
		if (glides.length === 0) {
			this.studio.setStatus("There are no glides beside those notes");
			return;
		}
		const amount = pixels * TIME_PER_PIXEL;
		const resized = new Map(glides.map((glide) => {
			const length = glide.length + amount / this.toHeard(glide, 1);
			if (glide.crossfade) return [glide, limitCrossfade(glide.crossfade, length)];
			const { start, end } = this.resize(glide, length);
			return [glide, end - start];
		}));
		this.studio.project.update((state) => this.apply(state, glides, (glide) => resized.get(glide)));
		this.showLengths(resized, amount);
	}

	// The lengths are a Map of each glide, and the amount is how much they changed in seconds
	showLengths(resized, amount) {
		const lengths = [...resized].map(([glide, length]) => formatTime(this.toHeard(glide, length)));
		const isSame = lengths.every((length) => length === lengths[0]);
		this.studio.setStatus(isSame ? `Pitch glide ${lengths[0]}` : `${count(lengths.length, "pitch glide")} (${amount < 0 ? "\u2212" : "+"}${formatTime(Math.abs(amount))})`);
	}

	// Moves the "left" or "right" side of each by some seconds on the timeline, and leaves the other where it is. Glides are backwards in reversed clips
	dragSide(glides, side, seconds) {
		const isLeft = side === "left";
		const places = new Map(glides.map((glide) => {
			const { clip, crossfade, first, second, start, end } = glide;
			const isStart = isLeft !== Boolean(!crossfade && clip.reversed);
			const time = isStart ? start : end;
			const wanted = crossfade ? time + seconds : toRecordingTime(clip, fromRecordingTime(clip, time) + seconds);
			const place = crossfade ? limitCrossfadeSide(crossfade, isStart, wanted) : moveGlideSide(glide, isStart, wanted, first, second);
			return [glide, { ...place, wanted }];
		}));
		this.studio.project.update((state) => this.change(state, glides, (glide) => {
			const { start, end } = places.get(glide);
			return { start, end };
		}, (glide) => moveCrossfadeSide(state, glide.crossfade, isLeft, places.get(glide).wanted)));
		this.showLengths(new Map([...places].map(([glide, { start, end }]) => [glide, end - start])), isLeft ? -seconds : seconds);
	}

	// Makes them instant, or puts them back if they all are already. Clips which usually don't fade get the usual length, or nothing would happen
	toggle(glides) {
		if (glides.length === 0) return;
		if (glides.every(({ length }) => length < SHORTEST)) {
			this.studio.project.change((state) => this.apply(state, glides, ({ crossfade }) => crossfade ? getUsualLength(crossfade) : null));
			this.showReset(glides);
			return;
		}
		this.studio.project.change((state) => this.apply(state, glides, () => 0));
		this.studio.setStatus(`Pitch glide ${formatTime(0)}`);
	}

	reset(glides) {
		this.studio.project.change((state) => this.apply(state, glides, () => null));
		this.showReset(glides);
	}

	showReset(glides) {
		this.studio.setStatus(`Reset ${count(glides.length, "pitch glide")}`);
	}

	/* Drawing */

	draw(context) {
		if (!this.isActive) return;
		const { drag } = this.editing;
		const held = drag ? drag.glide : this.lit;
		const scope = held ? this.getScope(held) : null;
		for (const glide of this.shown) {
			const { left, right } = glide;
			const [top, bottom] = [glide.top, glide.bottom].map(Math.round);
			const isLit = this.isSame(held, glide) || scope === "clips" || (scope === "notes" && this.isBesideSelected(glide)) || (!held && drag && drag.type === "move" && this.isBesideSelected(glide));
			const width = Math.max(1, Math.round(right - left));
			const x = Math.round(Math.min(left, (left + right - width) / 2));
			context.fillStyle = `rgba(255, 255, 255, ${isLit ? 0.3 : 0.1})`;
			context.fillRect(x, top, width, bottom - top);
			// Brackets like the ones on the edges of clips. Only the side which would move lights up, or both for the middle
			const thickness = width < LEAST_THICK ? 1 : BRACKET_WIDTH;
			const arm = Math.max(thickness, Math.min(LONGEST_ARM, Math.floor(width / 3))); // They never meet
			const side = isLit && held ? held.side : null;
			for (const [name, place] of [["left", x], ["right", x + width]]) {
				if (width === 1 && name !== (side || "left")) continue;
				context.fillStyle = `rgba(255, 255, 255, ${isLit && (!side || side === name) ? 0.9 : 0.4})`;
				drawBracket(context, place, top, bottom - top, arm, name === "left", thickness);
			}
		}
	}
}
