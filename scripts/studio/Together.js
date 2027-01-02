// Dragging an edge of one of several selected clips. The outer edges of the selection change all of it as if it was one big clip, and the others only change their own clip.
// With "isEvery", any of them changes the same end of every selected clip instead. Like Clips.js, this only edits the project's state

import { changeStretch, clipEnd, closeSpans, cutTime, getEdge, getLinked, getSpare, getStretch, insertTime, linkedIds, LONGEST_STRETCH, MIN_DURATION, SHORTEST_STRETCH, trimEnd, trimLinked, trimStart, trimWithSound } from "./Clips.js";
import { findNeighbour, joinedNeighbour, limitStretch, moveEdge, stretchEdges } from "./Neighbours.js";
import { TOUCHING } from "./ClipJoins.js";
import { makeRoom, trimSection } from "./Sections.js";

const SAME_TIME = 1e-6;

// One clip for each link, as the rest of it follows. The held one is first
function getLeaders(state, ids, held) {
	const links = new Set();
	return [held, ...state.clips.filter((clip) => clip !== held && ids.has(clip.id))].filter(({ link }) => {
		if (link && links.has(link)) return false;
		if (link) links.add(link);
		return true;
	});
}

// Whether dragging an edge changes more than the held clip and its links. Stretching where two of the clips touch is only
// for that line, the same as if neither was selected
function isSeveral(state, ids, held, isStart, isStretching) {
	if (getLeaders(state, ids, held).length < 2) return false;
	const beside = isStretching && findNeighbour(state, held, isStart);
	return !beside || !linkedIds(state, ids).has(beside.id);
}

// What's joined to the moving ends of some clips without being one of them, and anything linked to that which ends at the same time. It's a Map of each to the clip it's beside
function findBeside(state, clips, members, isStart) {
	const beside = new Map();
	for (const clip of clips) {
		const next = joinedNeighbour(state, clip, isStart);
		if (!next || members.has(next.id)) continue;
		for (const other of getLinked(state, next)) {
			const isSame = Math.abs(getEdge(other, !isStart) - getEdge(next, !isStart)) < SAME_TIME;
			if (isSame && !members.has(other.id) && !beside.has(other)) beside.set(other, clip);
		}
	}
	return beside;
}

// Everything which changes as one when dragging an outer edge of several selected clips, as { start, end, tracks, ids } for Sections.js. That includes any clips between them on the
// same track, or they'd run into each other. Null if it's only for the held clip
export function findGroup(state, ids, held, isStart) {
	if (getLeaders(state, ids, held).length < 2) return null;
	const members = linkedIds(state, ids);
	const chosen = state.clips.filter(({ id }) => members.has(id));
	const range = getSpan(chosen);
	if (Math.abs((isStart ? range.start : range.end) - getEdge(held, isStart)) > SAME_TIME) return null;
	const spans = new Map([...new Set(chosen.map(({ track }) => track))].map((track) => [track, getSpan(chosen.filter((clip) => clip.track === track))]));
	const isBetween = (clip) => spans.has(clip.track) && clip.start > spans.get(clip.track).start - SAME_TIME && clipEnd(clip) < spans.get(clip.track).end + SAME_TIME;
	const inside = linkedIds(state, new Set(state.clips.filter((clip) => members.has(clip.id) || isBetween(clip)).map(({ id }) => id)));
	return { ...range, ids: inside, tracks: [...new Set(state.clips.filter(({ id }) => inside.has(id)).map(({ track }) => track))] };
}

// Every edge which moves when dragging one, as { clip, isStart }, or null if it's only for the held clip. When stretching, what's joined to them makes up for it unless it's rippling
export function findEdgesTogether(state, ids, held, isStart, { isStretching = false, isRipple = false, isEvery = false } = {}) {
	if (!isEvery) {
		const group = findGroup(state, ids, held, isStart);
		if (!group) return null;
		const edge = getEdge(held, isStart);
		const ends = state.clips.filter((clip) => group.ids.has(clip.id) && Math.abs(getEdge(clip, isStart) - edge) < SAME_TIME);
		const beside = isStretching && !isRipple ? [...findBeside(state, ends, group.ids, isStart).keys()] : [];
		return [...ends.map((clip) => ({ clip: clip, isStart: isStart })), ...beside.map((clip) => ({ clip: clip, isStart: !isStart }))];
	}
	if (!isSeveral(state, ids, held, isStart, isStretching)) return null;
	const members = linkedIds(state, ids);
	const clips = state.clips.filter(({ id }) => members.has(id));
	const beside = isStretching && !isRipple ? [...findBeside(state, clips, members, isStart).keys()] : [];
	return [...clips.map((clip) => ({ clip: clip, isStart: isStart })), ...beside.map((clip) => ({ clip: clip, isStart: !isStart }))];
}

// Divides clips into lists which have to stretch in one piece: those which touch or overlap on a track, or are linked. Rippling every track is for everything at the same time
function findBlocks(clips, allTracks) {
	const blocks = new Map(); // The block of each clip
	const merge = (clip, other) => {
		const [first, second] = [blocks.get(other), blocks.get(clip)];
		if (first === second) return;
		for (const moved of second) {
			first.push(moved);
			blocks.set(moved, first);
		}
	};
	const furthest = new Map(); // The clip which ends last on each track
	const linked = new Map();
	for (const clip of [...clips].sort((a, b) => a.start - b.start)) {
		blocks.set(clip, [clip]);
		const key = allTracks ? null : clip.track;
		const last = furthest.get(key);
		if (last && clip.start < clipEnd(last) + TOUCHING) merge(clip, last);
		if (!last || clipEnd(clip) > clipEnd(last)) furthest.set(key, clip);
		if (!clip.link) continue;
		if (linked.has(clip.link)) merge(clip, linked.get(clip.link));
		else linked.set(clip.link, clip);
	}
	return [...new Set(blocks.values())];
}

function getSpan(clips) {
	return { start: Math.min(...clips.map(({ start }) => start)), end: Math.max(...clips.map(clipEnd)) };
}

// Stretches one block as far as all of it can go, including any gaps between linked clips
function stretchBlock(state, block, members, ratio, isStart, { isRipple, allTracks }) {
	const { start, end } = getSpan(block);
	const still = isStart && !isRipple ? end : start;
	let [low, high] = [0, Infinity];
	for (const clip of block) {
		low = Math.max(low, Math.min(1, Math.max(SHORTEST_STRETCH / getStretch(clip), MIN_DURATION / clip.duration)));
		high = Math.min(high, Math.max(1, LONGEST_STRETCH / getStretch(clip)));
	}
	// Like trimming, this can't hide more of it before 0
	if (isStart && !isRipple) high = Math.min(high, (end - Math.min(0, start)) / (end - start));
	ratio = Math.max(low, Math.min(high, ratio));
	// Clips on other tracks can also move at the end which is usually still
	const beside = isRipple ? [] : [isStart, !isStart].flatMap((side) => [...findBeside(state, block, members, side)]
		.map(([clip, other]) => ({ edges: [{ clip: clip, isStart: !side }], reach: getEdge(other, side) - still }))).filter(({ reach }) => Math.abs(reach) > SAME_TIME);
	for (const { edges, reach } of beside) ratio = 1 + limitStretch(edges, reach * (ratio - 1)) / reach;
	for (const { edges, reach } of beside) stretchEdges(edges, reach * (ratio - 1));
	const added = (end - start) * (ratio - 1);
	const tracks = new Set(block.map(({ track }) => track));
	if (isRipple && added > 0) makeRoom(state, tracks, end, added, { allTracks, pieces: block, outside: state.clips.filter((clip) => tracks.has(clip.track) && !block.includes(clip)) });
	for (const clip of block) {
		clip.start = still + (clip.start - still) * ratio;
		changeStretch(clip, getStretch(clip) * ratio);
	}
	if (isRipple && added < 0) {
		const span = { start: end + added, end: end };
		if (allTracks) cutTime(state, [span], block);
		else for (const track of tracks) closeSpans(state, track, [span]);
	}
}

// Every block stretches by the same ratio, until it reaches a limit. The held edge follows the time. With "isOne" it's all one block
function stretchTogether(state, ids, held, time, isStart, { isRipple, allTracks, isOne = false }) {
	const members = linkedIds(state, ids);
	const clips = state.clips.filter(({ id }) => members.has(id));
	const blocks = isOne ? [clips] : findBlocks(clips, isRipple && allTracks);
	const still = getSpan(blocks.find((block) => block.includes(held)))[isStart ? "end" : "start"];
	const ratio = Math.max(0, (time - still) / (getEdge(held, isStart) - still));
	// The last first, as rippling moves everything after each
	const order = blocks.map((block) => ({ block: block, start: getSpan(block).start })).sort((a, b) => b.start - a.start);
	for (const { block } of order) stretchBlock(state, block, members, ratio, isStart, { isRipple, allTracks });
}

// Trims clips as if the whole project was one tape, so time which several of them lose or gain at once only counts once
function trimTape(state, leaders, getDistance, isStart) {
	const trim = isStart ? trimStart : trimEnd;
	const changes = leaders.flatMap((leader) => {
		const longer = isStart ? -getDistance(leader) : getDistance(leader);
		const clips = getLinked(state, leader);
		const added = clips.reduce((added, clip) => longer > 0 ? Math.min(added, getSpare(state, clip, isStart)) : Math.max(added, Math.min(0, MIN_DURATION - clip.duration)), longer);
		return clips.map((clip) => ({ clip: clip, added: added, edge: getEdge(clip, isStart) }));
	}).filter(({ added }) => Math.abs(added) > SAME_TIME);
	const apply = ({ clip, added }) => trim(state, clip, getEdge(clip, isStart) + (isStart ? -added : added));
	if (changes.some(({ added }) => added < 0)) {
		for (const change of changes) apply(change);
		cutTime(state, changes.map(({ edge, added }) => isStart ? { start: edge, end: edge - added } : { start: edge + added, end: edge }));
		return;
	}
	// The last first, so the earlier times are still right
	changes.sort((a, b) => b.edge - a.edge);
	const tracks = new Set(state.tracks.map(({ id }) => id));
	while (changes.length > 0) {
		const { edge } = changes[0];
		const count = changes.findIndex((change) => edge - change.edge > SAME_TIME);
		const together = changes.splice(0, count < 0 ? changes.length : count);
		// Revealing the start moves the clips later first, so what's revealed begins where they did
		insertTime(state, tracks, edge, Math.max(...together.map(({ added }) => added)), isStart ? [] : together.map(({ clip }) => clip));
		for (const change of together) apply(change);
	}
}

// Moves one end of a clip to a time, and the same end of the others. Trimming moves them all by the same distance, each as far as its recording goes, and stretching
// uses the same ratio. If there's only one, or it's stretching where two of them touch, it's the same as moveEdge. Rippling also moves everything after them.
// That's with "isEvery". Without it, they change as one, or only the held clip does, see findGroup. "most" can have the most which trimming can take off a clip, by ID
export function moveEdges(state, ids, held, time, isStart, { isStretching = false, isAlone = false, isRipple = false, allTracks = false, isEvery = false, most = new Map() } = {}) {
	const group = isEvery ? null : findGroup(state, ids, held, isStart);
	if (group) {
		if (isStretching) stretchTogether(state, group.ids, held, time, isStart, { isRipple, allTracks, isOne: true });
		else trimSection(state, group, time, isStart, { isRipple, allTracks });
		return;
	}
	if (!isEvery || !isSeveral(state, ids, held, isStart, isStretching)) {
		if (isRipple) trimLinked(state, held, time, isStart, { isRipple, allTracks, isStretching });
		else moveEdge(state, held, time, isStart, { isStretching, isAlone });
		return;
	}
	if (isStretching) {
		stretchTogether(state, ids, held, time, isStart, { isRipple, allTracks });
		return;
	}
	const distance = time - getEdge(held, isStart);
	const leaders = getLeaders(state, ids, held);
	const getDistance = ({ id }) => isStart ? Math.min(distance, most.get(id) ?? Infinity) : Math.max(distance, -(most.get(id) ?? Infinity));
	if (isRipple && allTracks) trimTape(state, leaders, getDistance, isStart);
	else for (const clip of leaders) trimLinked(state, clip, getEdge(clip, isStart) + getDistance(clip), isStart, { isRipple });
}

// The same for the slip tool, which moves the sound along with the edge
export function moveEdgesWithSound(state, ids, held, time, isStart) {
	const distance = time - getEdge(held, isStart);
	for (const clip of getLeaders(state, ids, held)) trimWithSound(state, clip, getEdge(clip, isStart) + distance, isStart);
}
