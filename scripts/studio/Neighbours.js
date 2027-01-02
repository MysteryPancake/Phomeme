// Joining clips shares their timing boundary. Merging also needs the recording to continue across it.
// Like Clips.js, this only edits the project's state

import { changeStretch, clipEnd, dropSingleLinks, findById, getSourceEnd, getStretch, linkedIds, LONGEST_STRETCH, MIN_DURATION, setSource, SHORTEST_STRETCH, splitClips, stretchEdge, trimEnd, trimLinked, trimStart } from "./Clips.js";
import { applyChanges, cropChanges, mergeEdges } from "./Notes.js";
import { hasBoundary, touches, TOUCHING } from "./ClipJoins.js";

const SAME_TIME = 1e-6;
const SLIDE_STEPS = 30; // To find how far an edge can slide. Each halves what's left

function getEdge(clip, isStart) {
	return isStart ? clip.start : clipEnd(clip);
}

// Whether the second clip begins where the first one ends, and plays what comes next in the recording. They can have different settings
export function carriesOn(first, second) {
	if (first.track !== second.track || first.group !== second.group || first.kind !== second.kind || Boolean(first.reversed) !== Boolean(second.reversed)) return false;
	const gap = first.reversed ? first.offset - getSourceEnd(second) : second.offset - getSourceEnd(first);
	return Math.abs(second.start - clipEnd(first)) < TOUCHING && Math.abs(gap) < SAME_TIME;
}

export function isJoined(first, second) {
	if (!touches(first, second)) return false;
	if (hasBoundary(first, second)) return first.joinOut > 0;
	if (first.joinOut || second.joinIn) return false;
	return Boolean(first.sentence && first.sentence === second.sentence) || carriesOn(first, second);
}

export function joinedNeighbour(state, clip, isStart) {
	const other = findNeighbour(state, clip, isStart);
	return other && (isStart ? isJoined(other, clip) : isJoined(clip, other)) ? other : null;
}

// The clip which touches one end of another, or null. If there are several, one which carries on is better
export function findNeighbour(state, clip, isStart) {
	const touching = state.clips.filter((other) => other !== clip && other.track === clip.track && Math.abs(getEdge(other, !isStart) - getEdge(clip, isStart)) < TOUCHING);
	return touching.find((other) => isStart ? hasBoundary(other, clip) : hasBoundary(clip, other)) ||
		touching.find((other) => isStart ? isJoined(other, clip) : isJoined(clip, other)) || touching.find((other) => isStart ? carriesOn(other, clip) : carriesOn(clip, other)) || touching.at(-1) || null;
}

// The IDs of clips whose left edge is dotted
export function findContinued(state) {
	const ending = new Map(); // By track and millisecond
	const toKey = (clip, step) => `${clip.track} ${step}`;
	const toStep = (time) => Math.round(time / TOUCHING);
	for (const clip of state.clips) {
		const key = toKey(clip, toStep(clipEnd(clip)));
		if (ending.has(key)) ending.get(key).push(clip);
		else ending.set(key, [clip]);
	}
	const isContinued = (clip) => [-1, 0, 1].some((step) => (ending.get(toKey(clip, toStep(clip.start) + step)) || []).some((other) => isJoined(other, clip)));
	return new Set(state.clips.filter(isContinued).map((clip) => clip.id));
}

/* Shared edges */

// Every edge which moves along with one, as { clip, isStart, isNeighbour }. That's the clip it touches, and any on other tracks which are linked to either, along
// with what those touch. The held one is first
export function findSharedEdges(state, held, isStart, sliding = false) {
	const edges = [{ clip: held, isStart: isStart, isNeighbour: false }];
	const add = (clip, isStart, isNeighbour) => {
		if (!edges.some((edge) => edge.clip === clip)) edges.push({ clip, isStart, isNeighbour });
	};
	for (const { clip, isStart } of edges) { // This gets longer as it goes
		const neighbour = sliding ? findNeighbour(state, clip, isStart) : joinedNeighbour(state, clip, isStart);
		if (neighbour) add(neighbour, !isStart, true);
		for (const other of state.clips) if (clip.link && other.link === clip.link && other.track !== held.track) add(other, isStart, false);
	}
	return edges;
}

// How far edges can be trimmed, towards a distance. It stops once any clip runs out of recording, or is as short as possible
function limitTrim(state, edges, distance) {
	return edges.reduce((distance, { clip, isStart }) => {
		const copy = { ...clip };
		(isStart ? trimStart : trimEnd)(state, copy, getEdge(clip, isStart) + distance);
		return getEdge(copy, isStart) - getEdge(clip, isStart);
	}, distance);
}

// The same for stretching them
export function limitStretch(edges, distance) {
	return edges.reduce((distance, { clip, isStart }) => {
		const shortest = Math.min(clip.duration, Math.max(MIN_DURATION, clip.duration * SHORTEST_STRETCH / getStretch(clip)));
		const longest = Math.max(clip.duration, clip.duration * LONGEST_STRETCH / getStretch(clip));
		const length = Math.max(shortest, Math.min(longest, clip.duration + (isStart ? -distance : distance)));
		return isStart ? clip.duration - length : length - clip.duration;
	}, distance);
}

// Stretches clips so the edges which are held move by the same distance, or as far as all of them can go. Returns how far that was
export function stretchEdges(edges, wanted) {
	const distance = limitStretch(edges, wanted);
	for (const { clip, isStart } of edges) {
		const end = clipEnd(clip);
		changeStretch(clip, getStretch(clip) * (clip.duration + (isStart ? -distance : distance)) / clip.duration);
		if (isStart) clip.start = end - clip.duration;
	}
	return distance;
}

// Moves one end of a clip to a time, by trimming or stretching it. Trimming never changes what's beside it, so it can leave a gap or overlap that. Stretching makes
// its joined neighbour shorter or longer to match, unless it moves alone
export function moveEdge(state, held, time, isStart, { isStretching = false, isAlone = false } = {}) {
	if (!isStretching) trimLinked(state, held, time, isStart);
	else if (isAlone || !joinedNeighbour(state, held, isStart)) stretchEdge(state, held, time, isStart);
	else stretchEdges(findSharedEdges(state, held, isStart), Math.max(0, time) - getEdge(held, isStart));
}

// Where two clips which carry on from each other with different stretches could be split instead, as the new { start, duration, offset, sourceEnd } of both. The outer
// ends stay still, so both speeds change slightly, by the same ratio. It's null if that's too fast or slow for either one
function planSlide(first, second, distance) {
	const [start, edge, end] = [first.start, second.start + distance, clipEnd(second)];
	const [before, after] = [edge - start, end - edge];
	if (before < MIN_DURATION || after < MIN_DURATION) return null;
	const [low, high] = first.reversed ? [second.offset, getSourceEnd(first)] : [first.offset, getSourceEnd(second)];
	const [slow, fast] = [before * getStretch(second), after * getStretch(first)];
	const length = (high - low) * slow / (slow + fast); // Of the recording, for the first clip
	const split = first.reversed ? high - length : low + length;
	const places = [{ start: start, duration: before, offset: first.reversed ? split : low, sourceEnd: first.reversed ? high : split }, { start: edge, duration: after, offset: first.reversed ? low : split, sourceEnd: first.reversed ? split : high }];
	const isPossible = places.every(({ duration, offset, sourceEnd }) => duration / (sourceEnd - offset) >= SHORTEST_STRETCH && duration / (sourceEnd - offset) <= LONGEST_STRETCH);
	return isPossible ? places : null;
}

// Moves where one clip changes to the next, for the slip tool. Their outer ends and the recording stay where they are. Clips which overlap keep the same
// amount of overlap. Returns how far it went
export function slideEdge(state, firstId, secondId, wanted) {
	const [first, second] = [firstId, secondId].map((id) => findById(state.clips, id));
	if (!first || !second) return 0;
	const isTouching = Math.abs(second.start - clipEnd(first)) < TOUCHING;
	const edges = isTouching ? findSharedEdges(state, first, false, true) : [first, second].flatMap((held) => state.clips.filter((clip) => clip === held || (held.link && clip.link === held.link)).map((clip) => ({ clip: clip, isStart: held === second })));
	if (!carriesOn(first, second) || Math.abs(getStretch(first) - getStretch(second)) <= SAME_TIME) {
		const distance = limitTrim(state, edges, wanted);
		for (const { clip, isStart } of edges) (isStart ? trimStart : trimEnd)(state, clip, getEdge(clip, isStart) + distance);
		return distance;
	}
	const pairs = edges.filter(({ isStart }) => !isStart).map(({ clip }) => [clip, findNeighbour(state, clip, false)]).filter(([clip, next]) => next && carriesOn(clip, next));
	const plan = (distance) => pairs.map(([clip, next]) => planSlide(clip, next, distance));
	const isPossible = (distance) => plan(distance).every(Boolean);
	let [most, tooFar] = [isPossible(wanted) ? wanted : 0, wanted];
	for (let i = 0; i < SLIDE_STEPS && most !== tooFar; i++) {
		const middle = (most + tooFar) / 2;
		if (isPossible(middle)) most = middle;
		else tooFar = middle;
	}
	if (most === 0) return 0;
	plan(most).forEach((places, i) => places.forEach(({ start, duration, offset, sourceEnd }, side) => {
		Object.assign(pairs[i][side], { start, duration });
		setSource(pairs[i][side], offset, sourceEnd);
	}));
	return most;
}

// Splits a clip around a boundary inside it, so the parts on both sides can be stretched against each other. The junction is
// { clip, start, time, end, isStart }, where the boundary is at "time" and the parts reach from "start" to "end". Returns the part after
// the boundary if it's holding the start of that, or the one before. Null if the clip isn't there any more
export function splitJunction(state, { clip, start, time, end, isStart }) {
	const ids = linkedIds(state, new Set([clip.id]));
	for (const place of [start, end, time]) {
		for (const half of splitClips(state, ids, place)) ids.add(half.id);
	}
	return state.clips.find((other) => ids.has(other.id) && other.track === clip.track && Math.abs(getEdge(other, isStart) - time) < SAME_TIME) || null;
}

/* Joining */

// J advances each boundary by one step. Only edges already dotted before the edit can merge.
export function canJoin(first, second) {
	return touches(first, second) && (!isJoined(first, second) || carriesOn(first, second));
}

// Lists of neighbouring clips, in order. Links bring in the clips on other tracks
export function findJoinable(state, ids, matches = canJoin) {
	ids = linkedIds(state, ids);
	const lists = [];
	for (const clip of state.clips.filter((clip) => ids.has(clip.id)).sort((a, b) => a.start - b.start)) {
		const list = lists.find((list) => matches(list.at(-1), clip));
		if (list) list.push(clip);
		else lists.push([clip]);
	}
	return lists.filter((list) => list.length > 1);
}

// The IDs on both sides of matching boundaries at a time
export function findJoinableAt(state, time, matches = canJoin) {
	const starting = state.clips.filter((clip) => Math.abs(clip.start - time) < TOUCHING);
	const pairs = starting.map((second) => [state.clips.find((first) => matches(first, second)), second]).filter(([first]) => first);
	return new Set(pairs.flat().map((clip) => clip.id));
}

// The split tool toggles a boundary. K only separates, J only joins or merges.
export function editBoundaries(state, ids, action) {
	const lists = findJoinable(state, ids, touches);
	const changed = new Set();
	const merge = new Map();
	for (const list of lists) {
		for (const [i, second] of list.slice(1).entries()) {
			const first = list[i];
			const joined = isJoined(first, second);
			if (action === "join" && joined) {
				if (!carriesOn(first, second)) continue;
				merge.set(second.id, first.id);
			} else {
				if (action === "separate" && !joined) continue;
				const id = hasBoundary(first, second) ? Math.abs(first.joinOut) : state.nextId++;
				first.joinOut = second.joinIn = joined ? -id : id;
			}
			changed.add(first.id);
			changed.add(second.id);
		}
	}
	if (merge.size) mergeClips(state, ids, (first, second) => merge.get(second.id) === first.id);
	return state.clips.filter((clip) => changed.has(clip.id));
}

// Everything which was changed about the notes of clips which carry on from each other, as { notes, noteEdges }. The outer ones also keep what was trimmed off
function joinNotes(list) {
	const ordered = [...list].sort((a, b) => a.offset - b.offset);
	const parts = ordered.map((clip, i) => ({ clip: clip, edges: clip.noteEdges, start: i === 0 ? -Infinity : clip.offset, end: i === ordered.length - 1 ? Infinity : getSourceEnd(clip) }));
	const soundEdges = parts.flatMap(({ clip, start, end }) => (clip.soundEdges || []).filter(({ time }) => time >= start && time < end));
	return { soundEdges: soundEdges.length ? soundEdges : undefined, notes: applyChanges([], parts.flatMap(({ clip, start, end }) => cropChanges(clip.notes, start, end))), noteEdges: mergeEdges(parts) };
}

// Makes one clip out of each list. Both ends stay where they are. If the clips had different settings, the longest one's are used, and the stretch is
// evened out. Returns the joined clips
export function mergeClips(state, ids, matches = carriesOn) {
	const lists = findJoinable(state, ids, matches);
	const merged = lists.map((list) => {
		const [first, last] = [list[0], list.at(-1)];
		const longest = list.reduce((best, clip) => clip.duration > best.duration ? clip : best);
		const owner = list.find((clip) => clip.sentence);
		const isEven = list.every((clip) => getStretch(clip) === getStretch(first));
		const clip = { ...longest, id: first.id, start: first.start, offset: first.reversed ? last.offset : first.offset, duration: clipEnd(last) - first.start };
		if (!isEven) setSource(clip, clip.offset, getSourceEnd(first.reversed ? first : last));
		for (const [name, value] of Object.entries(joinNotes(list))) {
			if (value) clip[name] = value;
			else delete clip[name];
		}
		const kept = [[first, ["fadeIn", "fadeInMiddle", "lead", "joinIn"]], [last, ["fadeOut", "fadeOutMiddle", "tail", "joinOut"]], [list.find((clip) => clip.link) || first, ["link"]], [owner || first, ["sentence"]]];
		for (const [from, names] of kept) {
			for (const name of names) {
				if (from[name] === undefined) delete clip[name];
				else clip[name] = from[name];
			}
		}
		if (owner) {
			// The parts of other sentences are read from the transcript once something changes, see readEdited in Sentences.js
			clip.parts = [...new Set(list.filter(({ sentence }) => sentence === owner.sentence).flatMap(({ parts }) => parts))];
			const sentence = findById(state.sentences, owner.sentence);
			const joined = new Set(clip.parts.slice(1));
			if (sentence) for (const part of sentence.words.flatMap(({ parts }) => parts)) if (joined.has(part.id)) part.joins = true;
		} else {
			delete clip.parts;
		}
		return clip;
	});
	const replaced = new Map(merged.map((clip) => [clip.id, clip]));
	const gone = new Set(lists.flatMap((list) => list.slice(1).map((clip) => clip.id)));
	state.clips = state.clips.filter((clip) => !gone.has(clip.id)).map((clip) => replaced.get(clip.id) || clip);
	dropSingleLinks(state.clips);
	return merged;
}
