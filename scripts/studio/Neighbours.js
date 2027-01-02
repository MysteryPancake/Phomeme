// Clips which touch on the same track. Their shared edge moves for both, and those which carry straight on from each other can be joined.
// Like Clips.js, this only edits the project's state

import { changeStretch, clipEnd, dropSingleLinks, findById, getSourceEnd, getSpare, getStretch, linkedIds, LONGEST_STRETCH, MIN_DURATION, setSource, SHORTEST_STRETCH, splitClips, stretchEdge, trimEnd, trimLinked, trimStart } from "./Clips.js";
import { applyChanges, cropChanges, mergeEdges } from "./Notes.js";

const TOUCHING = 0.001; // Seconds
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

// The clip which touches one end of another, or null. If there are several, one which carries on is better
export function findNeighbour(state, clip, isStart) {
	const touching = state.clips.filter((other) => other !== clip && other.track === clip.track && Math.abs(getEdge(other, !isStart) - getEdge(clip, isStart)) < TOUCHING);
	return touching.find((other) => isStart ? carriesOn(other, clip) : carriesOn(clip, other)) || touching.at(-1) || null;
}

// The IDs of every clip which carries on from the one before it
export function findContinued(state) {
	const ending = new Map(); // By track and millisecond
	const toKey = (clip, step) => `${clip.track} ${step}`;
	const toStep = (time) => Math.round(time / TOUCHING);
	for (const clip of state.clips) {
		const key = toKey(clip, toStep(clipEnd(clip)));
		if (ending.has(key)) ending.get(key).push(clip);
		else ending.set(key, [clip]);
	}
	const isContinued = (clip) => [-1, 0, 1].some((step) => (ending.get(toKey(clip, toStep(clip.start) + step)) || []).some((other) => other !== clip && carriesOn(other, clip)));
	return new Set(state.clips.filter(isContinued).map((clip) => clip.id));
}

/* Shared edges */

// Every edge which moves along with one, as { clip, isStart, isNeighbour }. That's the clip it touches, and any on other tracks which are linked to either, along
// with what those touch. The held one is first
export function findSharedEdges(state, held, isStart) {
	const edges = [{ clip: held, isStart: isStart, isNeighbour: false }];
	const add = (clip, isStart, isNeighbour) => {
		if (!edges.some((edge) => edge.clip === clip)) edges.push({ clip, isStart, isNeighbour });
	};
	for (const { clip, isStart } of edges) { // This gets longer as it goes
		const neighbour = findNeighbour(state, clip, isStart);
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

// Whether a shared edge is stretched without a key, which is when there's a dotted line. Trimming those would only slide the split along, which usually can't
// be heard. The slip tool does that instead, see slideEdge
export function mustStretch(state, held, isStart) {
	const neighbour = findNeighbour(state, held, isStart);
	return neighbour !== null && (isStart ? carriesOn(neighbour, held) : carriesOn(held, neighbour));
}

// Moves one end of a clip to a time, by trimming or stretching it. Whatever it touches gets shorter or longer to match, unless it moves alone
export function moveEdge(state, held, time, isStart, { isStretching = false, isAlone = false } = {}) {
	if (isAlone || !findNeighbour(state, held, isStart)) {
		if (isStretching) stretchEdge(state, held, time, isStart);
		else trimLinked(state, held, time, isStart);
		return;
	}
	const wanted = Math.max(0, time) - getEdge(held, isStart);
	if (isStretching || mustStretch(state, held, isStart)) {
		stretchEdges(findSharedEdges(state, held, isStart), wanted);
		return;
	}
	// A whole recording has nothing more to reveal, so it's left where it is. Otherwise the clip beside it could never be made shorter
	const isStuck = ({ clip, isStart, isNeighbour }) => isNeighbour && (isStart ? wanted < 0 : wanted > 0) && getSpare(state, clip, isStart) < MIN_DURATION;
	const edges = findSharedEdges(state, held, isStart).filter((edge) => !isStuck(edge));
	const distance = limitTrim(state, edges, wanted);
	for (const { clip, isStart } of edges) (isStart ? trimStart : trimEnd)(state, clip, getEdge(clip, isStart) + distance);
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
	const edges = isTouching ? findSharedEdges(state, first, false) : [first, second].flatMap((held) => state.clips.filter((clip) => clip === held || (held.link && clip.link === held.link)).map((clip) => ({ clip: clip, isStart: held === second })));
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

// Lists of clips which could each become one, in order. Links bring in the clips on other tracks
export function findJoinable(state, ids) {
	ids = linkedIds(state, ids);
	const lists = [];
	for (const clip of state.clips.filter((clip) => ids.has(clip.id)).sort((a, b) => a.start - b.start)) {
		const list = lists.find((list) => carriesOn(list.at(-1), clip));
		if (list) list.push(clip);
		else lists.push([clip]);
	}
	return lists.filter((list) => list.length > 1);
}

// The IDs of clips which meet at a time and carry on from each other
export function findJoinableAt(state, time) {
	const starting = state.clips.filter((clip) => Math.abs(clip.start - time) < TOUCHING);
	const pairs = starting.map((second) => [state.clips.find((first) => first !== second && carriesOn(first, second)), second]).filter(([first]) => first);
	return new Set(pairs.flat().map((clip) => clip.id));
}

// Everything which was changed about the notes of clips which carry on from each other, as { notes, noteEdges }. The outer ones also keep what was trimmed off
function joinNotes(list) {
	const ordered = [...list].sort((a, b) => a.offset - b.offset);
	const parts = ordered.map((clip, i) => ({ clip: clip, edges: clip.noteEdges, start: i === 0 ? -Infinity : clip.offset, end: i === ordered.length - 1 ? Infinity : getSourceEnd(clip) }));
	return { notes: applyChanges([], parts.flatMap(({ clip, start, end }) => cropChanges(clip.notes, start, end))), noteEdges: mergeEdges(parts) };
}

// Makes one clip out of each list. Both ends stay where they are. If the clips had different settings, the longest one's are used, and the stretch is
// evened out. Returns the joined clips
export function mergeClips(state, ids) {
	const lists = findJoinable(state, ids);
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
		const kept = [[first, ["fadeIn", "fadeInMiddle", "lead"]], [last, ["fadeOut", "fadeOutMiddle", "tail"]], [list.find((clip) => clip.link) || first, ["link"]], [owner || first, ["sentence"]]];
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
