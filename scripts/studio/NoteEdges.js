// Dragging the start or end of notes on the piano roll, for the select, ripple edit and slip tools. NoteTiming.js does the edits. They change clips, so they show on the tracks too

import { BRACKET_WIDTH, drawBracket, LONGEST_ARM } from "./ClipDrawing.js";
import { clipEnd, MIN_DURATION, findById, fromRecordingTime, getEdge, getSourceEnd, toRecordingTime, WIDEST_SHIFT } from "./Clips.js";
import { carriesOn, isJoined, joinedNeighbour, slideEdge } from "./Neighbours.js";
import { findChange, getRatio, noteSpan, SHORTEST_NOTE, toNumber } from "./Notes.js";
import { slideChanges, slideNotes } from "./NoteSlides.js";
import { findSection, stretchSection, trimSection } from "./Sections.js";
import { moveEveryNote, moveNoteAlone, planStretch, stretchNote } from "./NoteTiming.js";

const EDGE_REACH = 6; // Pixels inside a note
const MOST_REACH = 1 / 4; // Of a note for that, so there's always room to drag it up and down
const SAME_TIME = 1e-6;
const SAME_EDGE = 0.0015; // Seconds. Notes on different tracks are only split exactly at peaks, so they can be off by that
const HIDDEN = 0.05; // Seconds past the end of a clip where the pitch changes after sliding it, so none of that is heard in the tiny fade there
const SEARCHED = 5; // Seconds on each side of an edge to find the pitch of before it's slid
const TOOLS = ["select", "ripple", "slip"]; // The others are for pitch
const SHORTEST_BESIDE = 0.2; // Seconds of silence or noise beside several notes which make up for stretching them, or else the next note does too
const SHARED_COLOR = "rgba(255, 255, 255, 0.75)";
const RIPPLE_COLOR = "rgba(98, 179, 255, 0.85)"; // The same as on the tracks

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

	// Which edge of a note is at a point, as { clip, note, isStart, held, time, slide, group, every }, or null. The start is whichever is on the left. "held" is when the note is in the
	// project, without what was trimmed off. "slide" is what the slip tool would do, "group" is from findGroup and "every" is from findEvery
	find({ x, y }) {
		const { view } = this.roll;
		const tool = this.studio.input.chosenTool;
		if (!TOOLS.includes(tool)) return null;
		const found = this.roll.findNote(x, y);
		if (!found) return null;
		const { clip, note } = found;
		const whole = this.getPlace(clip, noteSpan(note));
		const sections = note.sections.map((part) => this.getPlace(clip, part)).filter((part) => part.end > part.start + SAME_TIME);
		const section = sections.find((part) => x >= view.toX(part.start) && x <= view.toX(part.end));
		let held = whole;
		let internal = false;
		// The side pressed determines which section Ctrl+Shift stretches. Ignore tiny slivers at the last peak.
		if (section) {
			const width = view.toX(section.end) - view.toX(section.start);
			const reach = Math.min(EDGE_REACH, width * MOST_REACH);
			const start = Math.abs(view.toX(section.start) - x) <= reach;
			const end = Math.abs(view.toX(section.end) - x) <= reach;
			if ((start && view.toX(section.start) - view.toX(whole.start) >= 2) || (end && view.toX(whole.end) - view.toX(section.end) >= 2)) {
				held = section;
				internal = true;
			}
		}
		const [from, to] = [held.start, held.end].map((time) => view.toX(time));
		const reach = Math.min(EDGE_REACH, (to - from) * MOST_REACH);
		if (x > from + reach && x < to - reach) return null;
		const isStart = x <= from + reach;
		const clipEdge = getEdge(clip, isStart);
		const isAtEnd = !internal && Math.abs((isStart ? held.start : held.end) - clipEdge) < SAME_TIME;
		const edge = { clip, note, isStart, held, internal, time: isStart ? held.start : held.end, slide: null };
		if (tool !== "slip") {
			if (!internal) {
				const family = this.family(clip, note);
				internal = family.some((part) => part.clip !== clip && Math.abs((isStart ? part.end : part.start) - edge.time) < SAME_TIME);
				edge.internal = internal;
				if (internal && section) edge.held = section;
				if (!internal && family.length > 1) {
					edge.family = family;
					edge.held = { start: family[0].start, end: family.at(-1).end };
				}
			}
			const { editsEveryEdge } = this.studio.input;
			edge.group = edge.internal || editsEveryEdge ? null : this.findGroup(edge);
			edge.every = edge.internal || !editsEveryEdge ? null : this.findEvery(edge);
			return edge;
		}
		if (internal) {
			const source = toRecordingTime(clip, edge.time);
			const index = note.sections.findIndex((part) => Math.abs(part.start - source) < SAME_TIME);
			if (index <= 0) return null;
			const part = note.sections[index];
			edge.slide = { sound: true, at: part.at, low: note.sections[index - 1].start, high: part.end };
		} else edge.slide = this.findSlide(edge, isAtEnd, joinedNeighbour(view.project.state, clip, isStart));
		return edge.slide && edge;
	}

	// The time each selected note covers, as { clip, note, track, start, end, parts }, where the parts are from family
	getSpans() {
		return this.editing.selected.map(({ clip, note }) => {
			const parts = this.family(clip, note);
			return { clip: clip, note: note, track: clip.track, start: parts[0].start, end: parts.at(-1).end, parts: parts };
		});
	}

	// If an edge is the start or end of everything selected, and that's several notes, they change together like the selected time on the tracks. This is the time they cover
	// for Sections.js, and those which reach the edge, as { range, notes }. Null if it's only for the one note
	findGroup({ clip, note, isStart, time }) {
		if (!this.editing.isSelected(clip, note)) return null;
		const spans = this.getSpans();
		if (spans.length < 2) return null;
		const range = { start: Math.min(...spans.map(({ start }) => start)), end: Math.max(...spans.map(({ end }) => end)), tracks: [...new Set(spans.map(({ track }) => track))] };
		const name = isStart ? "start" : "end";
		if (Math.abs(range[name] - time) > SAME_EDGE) return null;
		return { range: range, notes: spans.filter((span) => Math.abs(span[name] - range[name]) <= SAME_EDGE).map(({ note }) => note) };
	}

	// With Edit every edge on, any edge of a selected note changes the same end of them all, as { spans, blocks, held } for moveEveryNote. Null if it's only for the one note.
	// Notes which touch stretch as one block, and so do those with barely any silence between them, as that couldn't make up for it
	findEvery({ clip, note, time }) {
		if (!this.editing.isSelected(clip, note)) return null;
		const spans = this.getSpans();
		if (spans.length < 2) return null;
		const blocks = [];
		for (const track of new Set(spans.map(({ track }) => track))) {
			const others = this.roll.getAllNotes({ id: track }).filter((item) => !this.editing.isSelected(item.clip, item.note)).map((item) => getMiddle(this.getPlace(item.clip, item.note)));
			for (const { start, end } of spans.filter((span) => span.track === track).sort((a, b) => a.start - b.start)) {
				const last = blocks.at(-1);
				const isBeside = last && last.track === track && start - last.end < SHORTEST_BESIDE && !others.some((time) => time > last.end && time < start);
				if (isBeside) last.end = Math.max(last.end, end);
				else blocks.push({ track, start, end });
			}
		}
		return { spans: spans, blocks: blocks, held: { track: clip.track, time: time } };
	}

	// Which of those an edge is for, as { group, every }, where both are null if it's only for its own note. The keys for stretching one note leave out the rest.
	// Stretching where two of them touch only moves that line, the same as on the tracks
	getScope({ group = null, every = null, isStart, time }, { isSingle, isStretching }) {
		if (isSingle) return { group: null, every: null };
		const name = isStart ? "start" : "end";
		const isOuter = !every || !isStretching || every.blocks.some((block) => block.track === every.held.track && Math.abs(block[name] - time) < SAME_EDGE);
		return { group: group, every: isOuter ? every : null };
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
		if (beside && beside.piece === note.piece) {
			// An edge inside a consonant can lead into a different clip on either side.
			if (all[index - 1].end < all[index].start || this.roll.isHeard(clip, beside)) return { index };
		}
		// The clip was split in the noise after the note, so its edge isn't at the same time
		return neighbour && { ...(isStart ? { first: neighbour.id, second: clip.id } : { first: clip.id, second: neighbour.id }), from: getEdge(clip, isStart) };
	}

	// When a note is heard in the project
	getPlace(clip, { start, end }) {
		const [from, to] = [start, end].map((time) => fromRecordingTime(clip, time)).sort((a, b) => a - b);
		return { start: Math.max(clip.start, from), end: Math.min(clipEnd(clip), to) };
	}

	// Timing a section can leave its own clip. Follow only joined cuts in this sound, never across two pitched clips.
	family(clip, note) {
		const span = noteSpan(note);
		const parts = [{ clip, ...this.getPlace(clip, span) }];
		if (span.start === note.start && span.end === note.end) return parts;
		for (const isStart of [true, false]) {
			let current = clip;
			while (true) {
				const time = toRecordingTime(current, getEdge(current, isStart));
				if (time <= span.start + SAME_TIME || time >= span.end - SAME_TIME || (time > note.start + SAME_TIME && time < note.end - SAME_TIME)) break;
				const next = joinedNeighbour(this.studio.project.state, current, isStart);
				if (!next || !(isStart ? carriesOn(next, current) : carriesOn(current, next)) || parts.some((part) => part.clip === next)) break;
				const part = { clip: next, ...this.getPlace(next, span) };
				if (isStart) parts.unshift(part);
				else parts.push(part);
				current = next;
			}
		}
		return parts;
	}

	// An outer drag sees whole notes. An internal drag sees separately timed sections.
	getPieces(clip, internal = false) {
		const notes = (this.roll.getFile(clip) ? this.roll.getClipNotes(clip) : []).flatMap((note) => internal && note.sections ? note.sections : [noteSpan(note)]).filter((part) => this.roll.isHeard(clip, part)).map((part) => ({ ...this.getPlace(clip, part), isNote: true })).sort((a, b) => a.start - b.start);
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

	// What the keys and the tool do to an edge, the same as on the tracks. Only stretching changes what's beside it
	getMode({ tool, keys }) {
		const isRipple = tool === "ripple" && !keys.moveAlone;
		const isStretching = Boolean(keys.stretchClip);
		return { isRipple: isRipple, isAlone: Boolean(keys.moveAlone) || isRipple || !isStretching, isStretching: isStretching, isSingle: Boolean(keys.moveAlone) && isStretching };
	}

	// Like the timeline, every update begins from how things were before
	start(drag) {
		const { state } = this.studio.project;
		const { selection } = this.roll.view;
		drag.before = { state: state, clips: selection, notes: this.editing.selection };
		drag.plan = null;
		this.moved = { time: drag.edge.time };
	}

	// How far what's beside several notes can stretch to make up for them, for stretchSection. That's up to the end of the next note, or only the sound without a pitch before it if there's enough
	findLimits(state, { range, isStart }) {
		const edge = isStart ? range.start : range.end;
		return range.tracks.flatMap((track) => {
			const clips = state.clips.filter((clip) => clip.track === track);
			const clip = clips.find((clip) => clip.start < edge - SAME_EDGE && clipEnd(clip) > edge + SAME_EDGE) || clips.find((clip) => Math.abs(getEdge(clip, isStart) - edge) < SAME_EDGE);
			if (!clip) return [];
			const { gap, absorber } = planStretch(state, clip, range, isStart, (clip) => this.getPieces(clip));
			const isEnough = gap && gap.end - gap.start >= SHORTEST_BESIDE;
			const beside = isEnough ? gap : absorber;
			if (!beside) return [];
			const time = isStart ? beside.start : beside.end;
			const split = clips.find((clip) => clip.start < time - SAME_EDGE && clipEnd(clip) > time + SAME_EDGE);
			return split ? [{ id: split.id, time: time }] : [];
		});
	}

	// Trims or stretches several notes together, along with anything between them
	applyGroup(drag, distance) {
		const { edge: { group: { range }, isStart, time }, before } = drag;
		const { isRipple, isAlone, isStretching } = this.getMode(drag);
		const settings = { isRipple, isAlone, allTracks: this.studio.input.ripplesAllTracks };
		if (isStretching && !isAlone && !drag.limits) drag.limits = this.findLimits(before.state, { range, isStart });
		distance += this.snap(drag, distance, { isRipple, isStretching, isAlone });
		const wanted = (isStart ? range.start : range.end) + distance;
		let changed = range;
		this.studio.project.update((state) => {
			if (distance === 0) return;
			if (isStretching) changed = stretchSection(state, range, wanted, isStart, { ...settings, limits: drag.limits }).range;
			else changed = trimSection(state, range, wanted, isStart, { ...settings, canSplit: true });
		});
		this.moved = { time: isRipple && isStart ? time : isStart ? changed.start : changed.end };
		this.followSelection(before);
	}

	// Trims or stretches the same end of every selected note
	applyEvery(drag, distance) {
		const { edge: { every, isStart, time }, before } = drag;
		const { isRipple, isAlone, isStretching } = this.getMode(drag);
		const { project, input } = this.studio;
		if (isStretching && !isAlone && !drag.limits) {
			drag.limits = every.blocks.flatMap(({ track, start, end }) => this.findLimits(before.state, { range: { start, end, tracks: [track] }, isStart }));
		}
		distance += this.snap(drag, distance, { isRipple, isStretching, isAlone });
		let moved = time;
		project.update((state) => {
			moved = moveEveryNote(state, every, distance, isStart, { isStretching, isRipple, allTracks: input.ripplesAllTracks, limits: isStretching && !isAlone ? drag.limits : [] });
		});
		this.moved = { time: isRipple && isStart ? time : moved };
		this.followSelection(before, isStretching ? null : this.keepTrimmed(before.notes, every.spans, isStart));
	}

	// Notes are remembered by their middles, which trimming can cut off. Then this uses the end which stayed still instead
	keepTrimmed(notes, spans, isStart) {
		const { clips } = this.studio.project.state;
		const kept = new Map(notes);
		for (const { clip, note } of spans) {
			const isHeard = (time) => clips.some((other) => other.track === clip.track && other.group === clip.group && time >= other.offset && time <= getSourceEnd(other));
			const place = this.getPlace(clip, note);
			const still = toRecordingTime(clip, isStart ? place.end - MIN_DURATION / 2 : place.start + MIN_DURATION / 2);
			kept.set(clip.id, (kept.get(clip.id) || []).map((time) => time >= note.start && time < note.end && !isHeard(time) ? still : time));
		}
		return kept;
	}

	apply(drag, distance) {
		const scope = this.getScope(drag.edge, this.getMode(drag));
		if (scope.group) {
			this.applyGroup(drag, distance);
			return;
		}
		if (scope.every) {
			this.applyEvery(drag, distance);
			return;
		}
		const { edge, before, keys } = drag;
		const { project, input } = this.studio;
		const { clip, isStart, held, slide } = edge;
		const { isRipple, isAlone, isStretching } = this.getMode(drag);
		if (!slide && !isAlone && !drag.plan) {
			drag.plan = planStretch(before.state, clip, held, isStart, (clip) => this.getPieces(clip, edge.internal));
			for (const part of edge.family || []) drag.plan.ids.add(part.clip.id);
			// The neighbour can have a separately timed tail of its own.
			const { absorber, ids } = drag.plan;
			if (absorber && !edge.internal) {
				const other = before.state.clips.find((item) => ids.has(item.id) && item.track === clip.track && item.start <= absorber.start + SAME_TIME && clipEnd(item) >= absorber.end - SAME_TIME);
				if (other && this.roll.getFile(other)) {
					const beside = this.roll.getClipNotes(other).find((note) => {
						const place = this.getPlace(other, noteSpan(note));
						return Math.abs(place.start - absorber.start) < SAME_TIME && Math.abs(place.end - absorber.end) < SAME_TIME;
					});
					if (beside) {
						const family = this.family(other, beside);
						for (const part of family) ids.add(part.clip.id);
						drag.plan.absorber = { start: family[0].start, end: family.at(-1).end };
					}
				}
			}
		}
		distance += this.snap(drag, distance, { isRipple, isStretching, isAlone });
		let time = edge.time;
		let notes = null;
		project.update((state) => {
			if (distance === 0) return;
			if (slide && slide.sound) {
				const source = toRecordingTime(clip, edge.time + distance);
				const low = Math.max(clip.offset, slide.low);
				const high = Math.min(getSourceEnd(clip), slide.high);
				const margin = Math.min(0.005, (high - low) / 3);
				const next = Math.max(low + margin, Math.min(high - margin, source));
				this.setSoundEdge(findById(state.clips, clip.id), slide.at, next, false);
				time = fromRecordingTime(clip, next);
			} else if (slide && slide.index === undefined) {
				const from = slide.from ?? edge.time;
				time = from + this.slideClips(state, slide.first, slide.second, edge.time + distance - from);
			} else if (slide) ({ time, notes } = this.slideNote(state, edge, distance, before.notes));
			else if (isAlone) time = moveNoteAlone(state, edge, distance, { isStretching, isRipple, allTracks: input.ripplesAllTracks });
			else time = stretchNote(state, drag.plan, distance);
		});
		this.moved = { time: isRipple && isStart ? edge.time : time };
		this.followSelection(before, notes);
	}

	// Returns how much further to go so the edge lines up with something, the same as on the tracks
	snap(drag, distance, { isRipple, isStretching, isAlone }) {
		const { edge, before, plan, keys } = drag;
		const { input, view } = this.studio;
		view.snapLine = null;
		if (keys.noSnap) return 0;
		const { clip, isStart, slide } = edge;
		const { group, every } = this.getScope(edge, this.getMode({ tool: drag.tool, keys }));
		const held = group ? group.range : edge.held;
		const moving = group && isStretching ? findSection(before.state, group.range) : every && isStretching ? new Set(every.spans.flatMap(({ parts }) => parts.map((part) => part.clip.id))) : new Set(slide && !slide.sound && slide.index === undefined ? [slide.first, slide.second] : plan && !isAlone ? plan.ids : [clip.id]);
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
		if (isRipple && every) targets = []; // Others before it move it too, so it wouldn't end up where it snapped
		const nearby = isStretching ? [] : input.getBoundaries(clip, true);
		const move = input.getSnap([time], targets, { nearby: nearby, origin: isRipple && isStart ? edge.time : 0, ...(slide ? {} : isStart ? { high: held.end } : { low: held.start }) });
		const line = move === 0 ? undefined : [...targets, ...nearby].find((target) => Math.abs(target - time - move) < 1e-9);
		if (line !== undefined) view.snapLine = isRipple && isStart ? edge.time : line;
		return move;
	}

	// Correct the section used for timing without moving pitch peaks or changing the audio.
	setSoundEdge(clip, at, time, gap) {
		const kept = (clip.soundEdges || []).filter((edge) => edge.at !== at || edge.gap !== gap);
		if (Math.abs(time - at) > SAME_TIME) kept.push({ at, time, gap });
		if (kept.length) clip.soundEdges = kept;
		else delete clip.soundEdges;
	}

	// Moves the edge between two notes of a clip. What crosses it takes the pitch of the note it joins, and the timing stays the same. Returns where the edge is now,
	// and which notes to select
	slideNote(state, { clip: { id }, slide: { index }, time }, distance, selection) {
		const clip = findById(state.clips, id);
		const all = this.roll.getClipNotes(clip);
		const pair = [all[index - 1], all[index]];
		const target = time + distance;
		const left = target < clip.start;
		if (pair[0].end < pair[1].start && (left || target > clipEnd(clip))) {
			const edge = left ? clip.start : clipEnd(clip);
			const source = toRecordingTime(clip, edge);
			if (source >= pair[0].end - SAME_TIME && source <= pair[1].start + SAME_TIME) {
				const other = joinedNeighbour(state, clip, left);
				const [first, second] = left ? [other, clip] : [clip, other];
				if (!other || !carriesOn(first, second)) return { time: edge, notes: selection };
				const moved = this.slideClips(state, first.id, second.id, target - edge);
				return { time: edge + moved, notes: selection };
			}
		}
		const wanted = toRecordingTime(clip, target);
		const clamp = (time) => Math.max(pair[0].end, Math.min(pair[1].start, time));
		const still = { time: fromRecordingTime(clip, clamp(wanted)), notes: selection };
		if (clamp(wanted) === wanted) {
			if (pair[1].start > pair[0].end) {
				const old = clip.soundEdges?.find((edge) => edge.gap && edge.at >= pair[0].end && edge.at <= pair[1].start);
				this.setSoundEdge(clip, old?.at ?? noteSpan(pair[0]).end, wanted, true);
			}
			return still;
		}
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

	// Only pass known unpitched audio. A missing pitch search, a hidden note or another recording
	// mustn't be mistaken for silence. A note joined across a gap can contain unpitched sound too.
	isUnpitched(clip) {
		const file = this.roll.getFile(clip);
		if (!file) return false;
		const low = clip.offset + SAME_TIME;
		const high = getSourceEnd(clip) - SAME_TIME;
		const { pieces } = this.studio.library.pitchLines.getLine(file);
		if (!pieces.some(({ start, end }) => start <= low && end >= high)) return false;
		return !this.roll.getClipNotes(clip).some((note) => note.start < high && note.end > low &&
			!note.gaps?.some(({ start, end }) => start <= low && end >= high));
	}

	// Each drag update starts from the original clips. Once the pointer passes an entire unvoiced
	// piece, slide its far edge instead. This keeps that piece and makes dragging back reversible.
	slidePair(state, first, second, wanted) {
		const left = wanted < 0;
		const target = second.start + wanted;
		const seen = new Set();
		while (isJoined(first, second) && carriesOn(first, second)) {
			const across = left ? first : second;
			const end = left ? across.start : clipEnd(across);
			if ((left ? target > end : target < end) || seen.has(across) || !this.isUnpitched(across)) break;
			seen.add(across);
			const next = joinedNeighbour(state, across, left);
			if (!next || !(left ? carriesOn(next, across) : carriesOn(across, next))) break;
			[first, second] = left ? [next, across] : [across, next];
		}
		return { first, second };
	}

	// Slides the edge between two clips, like slideEdge. If the recording continues, whatever one clip takes from the other gets the pitch of the note it joins. The tracks use this too.
	// Returns how far it went
	slideClips(state, firstId, secondId, wanted, active) {
		const [start, end] = [firstId, secondId].map((id) => findById(state.clips, id));
		if (!start || !end) return 0;
		const { first, second } = this.slidePair(state, start, end, wanted);
		if (active) Object.assign(active, { first: first.id, second: second.id });
		const passed = second.start - end.start;
		if (Math.abs(wanted - passed) < SAME_TIME) return passed;
		const isDotted = carriesOn(first, second);
		const before = new Map(state.clips.map((clip) => [clip.id, { start: clip.offset, end: getSourceEnd(clip) }]));
		const distance = passed + slideEdge(state, first.id, second.id, wanted - passed);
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
			this.studio.setStatus("Still finding the pitch of this recording", "warning");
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
		this.roll.hold(clip, [{ start, end, pitch: setting.pitch }]);
	}

	// The { shift, drift } which gives a clip the same pitch as one of its notes has where it's heard, and the pitch its box has there. It can be in a later clip, if this one only has the "s" beside it
	findSetting(state, clip, note, isLeft) {
		let owner = clip;
		const seen = new Set();
		while (!this.roll.isHeard(owner, note) && !seen.has(owner)) {
			seen.add(owner);
			const isStart = isLeft === Boolean(clip.reversed);
			const next = joinedNeighbour(state, owner, isStart);
			if (!next || !(isStart ? carriesOn(next, owner) : carriesOn(owner, next))) break;
			owner = next;
		}
		if (!this.roll.isHeard(owner, note)) owner = clip;
		const change = findChange(owner.notes, getMiddle(note)) || { shift: 1 };
		const shift = getRatio(change, note.pitch) * (owner.pitch ?? 1) / (clip.pitch ?? 1);
		return { shift: Math.max(1 / WIDEST_SHIFT, Math.min(WIDEST_SHIFT, shift)), drift: change.drift, pitch: this.roll.addShifts(owner, [note])[0].pitch };
	}

	// Searches around the edge the slip tool is over, as the piano roll could be hidden. Call this while drawing
	searchSlide() {
		const { input, library, project } = this.studio;
		const slide = input.drag ? input.drag.activeSlide || input.drag.slide : input.hover && input.findSlide(input.hover);
		if (!slide) return;
		for (const [id, isStart] of [[slide.first, false], [slide.second, true]]) {
			const clip = findById(project.state.clips, id);
			const file = clip && this.roll.getFile(clip);
			if (!file) continue;
			const edge = toRecordingTime(clip, getEdge(clip, isStart));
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
		const describe = (edge) => edge && [edge.clip.id, edge.note.index, edge.time, edge.isStart, Boolean(edge.group), Boolean(edge.every)].join();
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
		const mode = isDragging ? this.getMode(drag) : this.getMode({ tool: this.studio.input.chosenTool, keys: this.keys });
		const time = isDragging && this.moved ? this.moved.time : edge.time;
		const { group, every } = this.getScope(edge, mode);
		const size = Math.round(this.roll.noteHeight);
		const getArm = ({ start, end }) => Math.max(BRACKET_WIDTH, Math.min(LONGEST_ARM, Math.floor((view.toX(end) - view.toX(start)) / 2)));
		context.fillStyle = mode.isRipple && !edge.slide ? RIPPLE_COLOR : SHARED_COLOR;
		if (every) {
			// Each is drawn where it is now, as some can stop before others
			for (const span of this.getSpans()) {
				const now = edge.isStart ? span.start : span.end;
				const { clip } = edge.isStart ? span.parts[0] : span.parts.at(-1);
				const other = mode.isAlone ? null : this.findBeside({ clip, note: span.note, isStart: edge.isStart, time: now });
				const at = (pitch, isStart) => drawBracket(context, Math.round(view.toX(now)), Math.round(this.roll.toY(toNumber(pitch))) - size, size * 2, getArm(span), isStart);
				at(span.note.pitch, edge.isStart);
				if (other) at(other.pitch, !edge.isStart);
			}
			return;
		}
		const x = Math.round(view.toX(time));
		const arm = getArm(group ? group.range : edge.held);
		const draw = (pitch, isStart) => drawBracket(context, x, Math.round(this.roll.toY(toNumber(pitch))) - size, size * 2, arm, isStart);
		for (const pitch of new Set([edge.note, ...(group ? group.notes : [])].map(({ pitch }) => pitch))) draw(pitch, edge.isStart);
		if (mode.isAlone && !edge.slide) return;
		const beside = edge.beside === undefined ? edge.beside = this.findBeside(edge) : edge.beside;
		if (beside) draw(beside.pitch, !edge.isStart);
	}

	// The note which touches an edge, or null
	findBeside({ clip, note, isStart, time, slide, internal }) {
		if (internal) return note;
		if (slide && slide.index !== undefined) return this.roll.addShifts(clip, this.roll.getClipNotes(clip))[slide.index === note.index ? slide.index - 1 : slide.index];
		const neighbour = joinedNeighbour(this.studio.project.state, clip, isStart);
		for (const other of [clip, neighbour].filter((other) => other && this.roll.getFile(other))) {
			const notes = this.roll.addShifts(other, this.roll.getClipNotes(other)).filter((note) => this.roll.isHeard(other, note));
			const beside = notes.find((note) => {
				const place = this.getPlace(other, noteSpan(note));
				return Math.abs((isStart ? place.end : place.start) - time) < SAME_TIME * 10;
			});
			if (beside) return beside;
		}
		return null;
	}
}
