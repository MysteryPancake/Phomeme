// Changing when notes start and end on the piano roll. A clip only has one stretch, so this splits it around the notes and edits the pieces like any other clips.
// Like Clips.js, this only edits the project's state. NoteEdges.js decides which edge is under the mouse

import { canSplit, changeStretch, clipEnd, getEdge, getStretch, linkedIds, LONGEST_STRETCH, MIN_DURATION, SHORTEST_STRETCH, splitClips, trimLinked } from "./Clips.js";
import { joinedNeighbour, limitStretch, moveEdge, stretchEdges } from "./Neighbours.js";
import { moveEdges } from "./Together.js";

const SAME_TIME = MIN_DURATION * 1.5; // Splitting doesn't leave pieces shorter than that, so edges can be off by it

// What changes when the edge of a note is stretched, as { ids, track, isStart, held, gap, absorber }. The held note gets longer or shorter. The gap is everything without a
// pitch beside it, such as an "s" or silence, which is one piece. It gets shorter or longer to match, so what's past it stays still. Once it can't any further, the
// absorber does, which is the next note. Both can be null. They're all { start, end } in the project.
// The function gives everything inside a clip, in order, as { start, end, isNote }
export function planStretch(state, clip, held, isStart, getPieces) {
	const ids = new Set([clip.id]);
	const gaps = [];
	let absorber = null;
	const isPast = (piece) => isStart ? piece.end <= held.start + SAME_TIME : piece.start >= held.end - SAME_TIME;
	let pieces = getPieces(clip).filter(isPast);
	while (clip && !absorber) {
		for (const piece of isStart ? [...pieces].reverse() : pieces) {
			if (piece.isNote) {
				absorber = piece;
				break;
			}
			gaps.push(piece);
		}
		if (absorber) break;
		clip = joinedNeighbour(state, clip, isStart);
		if (!clip || ids.has(clip.id)) break;
		ids.add(clip.id);
		pieces = getPieces(clip);
	}
	return {
		ids: ids, track: state.clips.find(({ id }) => ids.has(id)).track, isStart: isStart, held: held, absorber: absorber,
		gap: gaps.length > 0 ? { start: Math.min(...gaps.map(({ start }) => start)), end: Math.max(...gaps.map(({ end }) => end)) } : null
	};
}

// Splits clips at several times. Returns the IDs of every piece
function splitAt(state, ids, times) {
	const pieces = linkedIds(state, ids);
	for (const time of times) {
		for (const half of splitClips(state, pieces, time)) pieces.add(half.id);
	}
	return pieces;
}

// Everything linked to some clips on other tracks changes with them
function addLinked(state, clips) {
	const links = new Set(clips.map(({ link }) => link).filter(Boolean));
	return state.clips.filter((clip) => clips.includes(clip) || (links.has(clip.link) && !clips.some(({ track }) => track === clip.track)));
}

// A note can already span several joined clips after an internal stretch. Scale all their durations
// and positions around the fixed end, keeping each section's share of the total.
function resize(parts, span, isStart, wanted, apply = true) {
	const edges = parts.map((clip) => ({ clip, isStart }));
	if (parts.length < 2 || new Set(parts.map((clip) => clip.track)).size === parts.length) {
		return apply ? stretchEdges(edges, wanted) : limitStretch(edges, wanted);
	}
	const length = span.end - span.start;
	const anchor = isStart ? span.end : span.start;
	const direction = isStart ? -1 : 1;
	let ratio = 1 + direction * wanted / length;
	for (const clip of parts) {
		const lower = Math.min(1, Math.max(MIN_DURATION / clip.duration, SHORTEST_STRETCH / getStretch(clip)));
		ratio = Math.max(lower, Math.min(ratio, Math.max(1, LONGEST_STRETCH / getStretch(clip))));
	}
	if (apply) for (const clip of parts) {
		clip.start = anchor + (clip.start - anchor) * ratio;
		changeStretch(clip, getStretch(clip) * ratio);
	}
	return direction * length * (ratio - 1);
}

// Moves the edge from planStretch. Returns where it is now
export function stretchNote(state, { ids, track, isStart, held, gap, absorber }, wanted) {
	const split = (place) => {
		ids = splitAt(state, ids, [place.start, place.end]);
	};
	const find = (place) => addLinked(state, state.clips.filter((clip) => ids.has(clip.id) && clip.track === track && clip.start >= place.start - SAME_TIME && clipEnd(clip) <= place.end + SAME_TIME));
	split(held);
	if (gap) split(gap);
	const notes = find(held);
	const sounds = gap ? find(gap) : [];
	const outwards = isStart ? -1 : 1;
	const growth = resize(notes, held, isStart, wanted, false) * outwards; // How much longer the note gets

	// The gap makes up for as much of that as it can
	const length = gap ? gap.end - gap.start : 0;
	const shortest = Math.max(0, ...sounds.map((clip) => Math.min(1, Math.max(SHORTEST_STRETCH / getStretch(clip), MIN_DURATION / clip.duration))));
	const longest = Math.min(LONGEST_STRETCH, ...sounds.map((clip) => Math.max(1, LONGEST_STRETCH / getStretch(clip))));
	const taken = Math.max(length * (1 - longest), Math.min(length * (1 - shortest), growth));

	// The next note does the rest. Without one, the end of the clip moves, but not to before 0
	let rest = Math.abs(growth - taken) < 1e-9 ? 0 : (growth - taken) * outwards;
	if (rest !== 0 && absorber) {
		split(absorber);
		rest = resize(find(absorber), absorber, !isStart, rest);
	} else if (isStart) {
		rest = Math.max(rest, Math.min(0, -(gap || held).start));
	}
	const distance = taken * outwards + rest;
	resize(notes, held, isStart, distance);
	const edge = (isStart ? held.start : held.end) + distance;
	const ratio = gap ? (length - taken) / length : 1;
	for (const clip of sounds) {
		clip.start = isStart ? edge - (gap.end - clip.start) * ratio : edge + (clip.start - gap.start) * ratio;
		if (ratio !== 1) changeStretch(clip, getStretch(clip) * ratio);
	}
	return edge;
}

// Trims or stretches a note without changing what's beside it. Trimming stops before the note disappears, unless it's the end of the clip, which can carry on into the next
// note like on the tracks. The ripple edit tool also moves everything after it. Returns where the edge is now
export function moveNoteAlone(state, { clip, held, isStart, family }, distance, { isStretching = false, isRipple = false, allTracks = false } = {}) {
	const edge = isStart ? held.start : held.end;
	if (distance === 0) return edge; // Or it would still be split
	if (family && isStretching && !isRipple) {
		const ids = new Set(family.map((part) => part.clip.id));
		return stretchNote(state, { ids, track: clip.track, held, isStart }, distance);
	}
	if (!isStretching && canSplit(clip, edge)) {
		const furthest = Math.max(0, held.end - held.start - MIN_DURATION);
		distance = isStart ? Math.min(furthest, distance) : Math.max(-furthest, distance);
	}
	const pieces = splitAt(state, new Set([clip.id]), isStretching ? [held.start, held.end] : [edge]);
	const piece = state.clips.find((other) => pieces.has(other.id) && other.track === clip.track && Math.abs(getEdge(other, isStart) - edge) < SAME_TIME);
	if (!piece) return edge;
	if (isRipple) trimLinked(state, piece, edge + distance, isStart, { isRipple, allTracks, isStretching });
	else moveEdge(state, piece, edge + distance, isStart, { isStretching, isAlone: true });
	return getEdge(piece, isStart);
}

// Moves the same end of several notes, by splitting them out and changing their clips like moveEdges does on the tracks. The held edge is { track, time }. Trimming moves each by the same
// distance, and stops before its note disappears. Stretching uses the same ratio for each block, which are { track, start, end }, and "limits" are where what makes up for
// that ends, as { id, time }. The spans are from getSpans in NoteEdges.js. Returns where the held edge is now
export function moveEveryNote(state, { spans, blocks, held }, distance, isStart, { isStretching = false, isRipple = false, allTracks = false, limits = [] } = {}) {
	const side = isStart ? "start" : "end";
	if (distance === 0) return held.time;
	const cut = (clip, time) => {
		const ids = state.clips.filter((other) => other.track === clip.track && other.group === clip.group && canSplit(other, time)).map(({ id }) => id);
		if (ids.length > 0) splitClips(state, new Set(ids), time);
	};
	const isAt = (clip, track, time) => clip.track === track && Math.abs(getEdge(clip, isStart) - time) < SAME_TIME;
	const places = limits.map(({ id, time }) => ({ clip: state.clips.find((clip) => clip.id === id), time: time })); // Before splitting gives parts of them to other clips
	for (const { parts } of spans) {
		for (const { clip } of isStretching ? parts : []) {
			for (const { track, start, end } of blocks) if (track === clip.track) for (const time of [start, end]) cut(clip, time);
		}
		const part = isStart ? parts[0] : parts.at(-1);
		if (!isStretching) cut(part.clip, part[side]);
	}
	for (const { clip, time } of places) cut(clip, time);
	const ids = new Set();
	const most = new Map();
	if (isStretching) {
		for (const clip of state.clips) {
			if (blocks.some(({ track, start, end }) => clip.track === track && clip.start > start - SAME_TIME && clipEnd(clip) < end + SAME_TIME)) ids.add(clip.id);
		}
	} else {
		for (const { track, start, end, parts } of spans) {
			const { group } = (isStart ? parts[0] : parts.at(-1)).clip;
			const piece = state.clips.find((clip) => clip.group === group && isAt(clip, track, isStart ? start : end));
			if (!piece) continue;
			ids.add(piece.id);
			most.set(piece.id, Math.max(0, end - start - MIN_DURATION));
		}
	}
	const piece = state.clips.find((clip) => ids.has(clip.id) && isAt(clip, held.track, held.time));
	if (!piece) return held.time;
	moveEdges(state, ids, piece, getEdge(piece, isStart) + distance, isStart, { isStretching, isRipple, allTracks, isEvery: true, most });
	return getEdge(piece, isStart);
}
