// Dragging an end of the selected time, or of several selected notes, which trims or stretches everything in it as if it was one big clip.
// Like Clips.js, this only edits the project's state. Ranges are { top, bottom, start, end }, where the top and bottom are rows, or see getRangeTracks

import { changeStretch, clipEnd, closeSpans, cutClips, cutTime, detachRange, findById, getRangeTracks, getSpare, getStretch, insertTime, linkedIds, LONGEST_STRETCH, MIN_DURATION, SHORTEST_STRETCH, splitClips, trimLinked } from "./Clips.js";
import { joinedNeighbour, limitStretch, stretchEdges } from "./Neighbours.js";

const SAME_TIME = 1e-6;
const SHORTEST_SECTION = MIN_DURATION * 2;
const END_SETTINGS = { true: ["fadeIn", "fadeInMiddle", "lead", "joinIn"], false: ["fadeOut", "fadeOutMiddle", "tail", "joinOut"] }; // By whether it's the start

function getEdge(clip, isStart) {
	return isStart ? clip.start : clipEnd(clip);
}

function isAt(clip, isStart, time) {
	return Math.abs(getEdge(clip, isStart) - time) < SAME_TIME;
}

function isAcross(clip, time) {
	return clip.start < time - SAME_TIME && clipEnd(clip) > time + SAME_TIME;
}

// Sorts out the clips a range covers, as { ids, outside }. If a clip ends exactly where the range does, others on its track which carry on past there
// only fade into it, so they're outside. Otherwise clips which carry on are included, and get split there
function divide(state, range) {
	const tracks = new Set(getRangeTracks(state, range));
	const clips = state.clips.filter((clip) => tracks.has(clip.track) && Math.min(clipEnd(clip), range.end) - Math.max(clip.start, range.start) >= MIN_DURATION);
	const isOutside = (clip) => [true, false].some((isStart) => {
		const time = getEdge({ start: range.start, duration: range.end - range.start }, isStart);
		return isAcross(clip, time) && clips.some((other) => other.track === clip.track && isAt(other, isStart, time));
	});
	const outside = clips.filter(isOutside);
	return { ids: new Set(clips.filter((clip) => !outside.includes(clip)).map(({ id }) => id)), outside: outside };
}

export function findSection(state, range) {
	return divide(state, range).ids;
}

// The clips which carry on past one end of a range, and would be split there
export function findCrossing(state, range, isStart) {
	const ids = findSection(state, range);
	return state.clips.filter((clip) => ids.has(clip.id) && isAcross(clip, isStart ? range.start : range.end));
}

// Every edge which moves when dragging an end of a range, as { clip, isStart }. Clips which would be split there are given as the parts on both sides
export function findSectionEdges(state, range, isStart, { isStretching = false, isAlone = false } = {}) {
	const ids = findSection(state, range);
	const time = isStart ? range.start : range.end;
	const edges = [];
	for (const clip of state.clips.filter(({ id }) => ids.has(id))) {
		if (isAt(clip, isStart, time)) {
			edges.push({ clip: clip, isStart: isStart });
			const other = isStretching && !isAlone && joinedNeighbour(state, clip, isStart);
			if (other) edges.push({ clip: other, isStart: !isStart });
		} else if (isStretching && isAcross(clip, time)) {
			const sides = [{ track: clip.track, start: clip.start, duration: time - clip.start }, { track: clip.track, start: time, duration: clipEnd(clip) - time }];
			if (isStart) sides.reverse();
			edges.push({ clip: sides[0], isStart: isStart });
			if (!isAlone) edges.push({ clip: sides[1], isStart: !isStart });
		}
	}
	return edges;
}

// Makes room after one end of a range. Clips which fade across there stay whole, unless every track is being cut like a tape. Those which fade in from before the range stay where they are
export function makeRoom(state, tracks, time, added, { isStart = false, allTracks, pieces = [], outside }) {
	const fading = allTracks ? [] : outside.filter((clip) => isAcross(clip, time));
	const ids = linkedIds(state, new Set(fading.map(({ id }) => id)));
	const whole = state.clips.filter((clip) => ids.has(clip.id) && !pieces.includes(clip));
	insertTime(state, allTracks ? new Set(state.tracks.map(({ id }) => id)) : tracks, time, added, [...pieces, ...whole]);
	if (!isStart) for (const clip of whole) clip.start += added;
}

// Hides everything between the old end and the new one, or reveals more of the clips which end exactly there, each as far as its recording goes.
// With "canSplit", so do clips which carry on past there, which get split. The ripple edit tool also moves everything after it. Returns the new range
export function trimSection(state, range, time, isStart, { isRipple = false, allTracks = false, canSplit = false } = {}) {
	const edge = isStart ? range.start : range.end;
	if (canSplit && (isStart ? time < edge : time > edge)) splitClips(state, new Set(findCrossing(state, range, isStart).map(({ id }) => id)), edge);
	const { ids, outside } = divide(state, range);
	const tracks = new Set(getRangeTracks(state, range));
	const shortened = (length) => isStart && !isRipple ? { ...range, start: range.end - length } : { ...range, end: range.start + length };
	const length = range.end - range.start;
	const added = Math.max(SHORTEST_SECTION - length, isStart ? edge - time : time - edge);
	if (added < 0) {
		const span = isStart ? { start: edge, end: edge - added } : { start: edge + added, end: edge };
		const cut = linkedIds(state, ids);
		// Cutting drops the fades from that end, but trimming a clip keeps them
		const isTrimmed = (clip) => cut.has(clip.id) && getEdge(clip, isStart) >= span.start - SAME_TIME && getEdge(clip, isStart) <= span.end + SAME_TIME;
		const kept = state.clips.filter(isTrimmed).map((clip) => [clip.id, END_SETTINGS[isStart].filter((name) => clip[name] !== undefined).map((name) => [name, clip[name]])]);
		if (isRipple && allTracks) {
			cutTime(state, [span]);
		} else {
			for (const clip of state.clips) if (cut.has(clip.id)) tracks.add(clip.track);
			cutClips(state, cut, span);
			if (isRipple) for (const track of tracks) closeSpans(state, track, [span]);
		}
		for (const [id, settings] of kept) Object.assign(findById(state.clips, id) || {}, Object.fromEntries(settings));
		return shortened(length + added);
	}
	// Linked clips are trimmed together, so each link only counts once
	const links = new Set();
	const held = state.clips.filter((clip) => {
		if (!ids.has(clip.id) || !isAt(clip, isStart, edge) || links.has(clip.link)) return false;
		if (clip.link) links.add(clip.link);
		return true;
	});
	if (held.length === 0 || added === 0) return range;
	if (!isRipple) {
		for (const clip of held) trimLinked(state, clip, isStart ? edge - added : edge + added, isStart);
		const edges = held.map((clip) => getEdge(clip, isStart));
		return isStart ? { ...range, start: Math.max(0, Math.min(...edges)) } : { ...range, end: Math.max(...edges) };
	}
	const getRoom = (clip) => Math.min(...state.clips.filter((other) => other === clip || (clip.link && other.link === clip.link)).map((other) => getSpare(state, other, isStart)));
	const rooms = held.map((clip) => Math.min(added, getRoom(clip)));
	const most = Math.max(...rooms);
	if (most <= 0) return range;
	// Revealing the start moves the clips later first, so what's revealed begins where they did
	makeRoom(state, tracks, edge, most, { isStart, allTracks, outside, pieces: isStart ? [] : state.clips.filter((clip) => isAt(clip, false, edge) && ids.has(clip.id)) });
	held.forEach((clip, i) => trimLinked(state, clip, getEdge(clip, isStart) + (isStart ? -rooms[i] : rooms[i]), isStart));
	return { ...range, end: range.end + most };
}

// Stretches everything in a range by the same ratio, including the gaps, until any clip can't go further. The other end stays still, and so does what's outside,
// unless a clip carries on past the end. Then the next part of it makes up for the change. That reaches up to a time in "limits", which are { id, time }, or to its end.
// With "isAlone" nothing does, and the ripple edit tool moves everything after it instead. Returns { range, before }, which has the clips after splitting but before stretching
export function stretchSection(state, range, time, isStart, { isAlone = false, isRipple = false, allTracks = false, limits = [] } = {}) {
	const edge = isStart ? range.start : range.end;
	const { ids, outside } = divide(state, range);
	const isSharing = !isAlone && !isRipple;
	if (isSharing) {
		for (const limit of limits) {
			const halves = splitClips(state, new Set([limit.id]), limit.time);
			if (ids.has(limit.id)) for (const half of halves) ids.add(half.id);
		}
	}
	// Splitting at 0:00 would leave a piece which can't be reached
	const pieces = detachRange(state, ids, { ...range, start: range.start > 0 ? range.start : -Infinity });
	const before = { clips: state.clips.map((clip) => ({ ...clip })) };
	const length = range.end - range.start;
	// Revealing more before 0:00 isn't possible, but rippling leaves the start where it is
	const wanted = isStart ? edge - (isRipple ? time : Math.max(0, time)) : time - edge;
	let ratio = Math.max(SHORTEST_SECTION / length, 1 + wanted / length);
	for (const clip of pieces) {
		const lowest = Math.min(1, Math.max(SHORTEST_STRETCH / getStretch(clip), MIN_DURATION / clip.duration));
		ratio = Math.max(lowest, Math.min(ratio, Math.max(1, LONGEST_STRETCH / getStretch(clip))));
	}
	let added = length * (ratio - 1);
	if (isSharing) {
		const beside = new Set(pieces.filter((clip) => isAt(clip, isStart, edge)).map((clip) => joinedNeighbour(state, clip, isStart)).filter((clip) => clip && !pieces.includes(clip)));
		const shared = linkedIds(state, new Set([...beside].map(({ id }) => id)));
		const edges = state.clips.filter((clip) => beside.has(clip) || (shared.has(clip.id) && !pieces.includes(clip) && isAt(clip, !isStart, edge))).map((clip) => ({ clip: clip, isStart: !isStart }));
		const distance = limitStretch(edges, isStart ? -added : added);
		stretchEdges(edges, distance);
		added = isStart ? -distance : distance;
		ratio = 1 + added / length;
	}
	const tracks = new Set([...getRangeTracks(state, range), ...pieces.map(({ track }) => track)]);
	if (isRipple && added > 0) makeRoom(state, tracks, range.end, added, { allTracks, pieces, outside });
	const still = isStart && !isRipple ? range.end : range.start;
	for (const clip of pieces) {
		clip.start = still + (clip.start - still) * ratio;
		changeStretch(clip, getStretch(clip) * ratio);
	}
	if (isRipple && added < 0) {
		const span = { start: range.end + added, end: range.end };
		if (allTracks) cutTime(state, [span], pieces);
		else for (const track of tracks) closeSpans(state, track, [span]);
	}
	return { range: isStart && !isRipple ? { ...range, start: range.start - added } : { ...range, end: range.end + added }, before: before };
}
