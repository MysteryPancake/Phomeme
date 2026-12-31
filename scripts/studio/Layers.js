// What's linked inside a clip. Most clips have no "layers" property, which means they have everything their recording
// does. The files of a recording are its hard link, which Library.js decides. Clips which were linked or unlinked list their own layers:
//
// layers: { kind, pieces }, where the kind is one of KINDS
// pieces: { group, start, offset, duration, reversed, volume, pan }, each a part of a recording. The start is where it goes
// inside the clip's contents, and the offset is how far into the recording it begins. The rest are left out if they aren't used
//
// A clip is still a window over its contents, the same as it is over a recording: its own offset and duration say which part
// shows. So everything in Clips.js works on them without knowing about layers. Never change layers in place, as split and
// copied clips share them

import { addTrack, canSplit, clipEnd, combineMix, createLayer, findById, fitOpenLayers, fromRecordingTime, getClipGroups, MIN_DURATION, moveTrack, splitClips, toRecordingTime, trimEnd, trimStart, useGroup } from "./Clips.js";

const SAME_TIME = 1e-6; // Rounding can leave tiny gaps

// Every kind of file, in the order their layers go. A recording can have one of each
export const KINDS = ["audio", "transcript", "video"];

// One file of each recording leads the others: its length is the recording's, and clips of the whole recording stay with it
// if it's unlinked. Transcripts are last, as they don't know how long the recording is
const LEADS = ["audio", "video", "transcript"];

export function getLeadKind(files) {
	return LEADS.find((kind) => files[kind]);
}

function getGroupKinds(state, id) {
	const { files } = findById(state.groups, id);
	return KINDS.filter((kind) => files[kind]);
}

// The visible part of a piece, with times in the project. It has everything needed to use it like a simple clip
function toPart(clip, piece) {
	const from = Math.max(clip.offset, piece.start);
	const to = Math.min(clip.offset + clip.duration, piece.start + piece.duration);
	if (to - from < SAME_TIME) return null;
	const isWhole = from === clip.offset && to === clip.offset + clip.duration;
	return {
		group: piece.group,
		start: isWhole ? clip.start : clip.reversed ? clipEnd(clip) - (to - clip.offset) : clip.start + (from - clip.offset),
		offset: piece.offset + (piece.reversed ? piece.start + piece.duration - to : from - piece.start),
		duration: isWhole ? clip.duration : to - from,
		reversed: Boolean(clip.reversed) !== Boolean(piece.reversed),
		volume: piece.volume || 0,
		pan: piece.pan || 0
	};
}

// The opposite, for contents which begin at the origin
function toPiece({ group, start, offset, duration, reversed, volume, pan }, origin) {
	return { group: group, start: start - origin, offset: offset, duration: duration, ...(reversed ? { reversed: true } : {}), ...(volume ? { volume: volume } : {}), ...(pan ? { pan: pan } : {}) };
}

// Each layer as { kind, parts }
export function getLayerParts(state, clip) {
	if (!clip.layers) {
		const part = { group: clip.group, start: clip.start, offset: clip.offset, duration: clip.duration, reversed: Boolean(clip.reversed), volume: 0, pan: 0 };
		return getGroupKinds(state, clip.group).map((kind) => ({ kind: kind, parts: [part] }));
	}
	return clip.layers.map(({ pieces, ...layer }) => ({ ...layer, parts: pieces.map((piece) => toPart(clip, piece)).filter(Boolean) }));
}

// Every part which can be heard
export function getSound(state, clip) {
	return getLayerParts(state, clip).filter((layer) => layer.kind === "audio").flatMap((layer) => layer.parts);
}

// How the layers are combined into rows, as { audio, transcript }. Transcripts are drawn over the audio of the same
// recording if they can be, or any other audio which has none. Videos have nothing to draw, so they're left out
export function pairLayers(layers) {
	const rows = layers.filter((layer) => layer.kind === "audio").map((layer) => ({ audio: layer, transcript: null }));
	const getUsed = (layer) => (layer.parts || layer.pieces).map((part) => part.group);
	const others = layers.filter((layer) => layer.kind === "transcript");
	const attach = function(canUse) {
		for (const layer of [...others]) {
			const row = rows.find((row) => !row.transcript && canUse(row, layer));
			if (!row) continue;
			row.transcript = layer;
			others.splice(others.indexOf(layer), 1);
		}
	};
	attach((row, layer) => getUsed(row.audio).some((group) => getUsed(layer).includes(group)));
	attach(() => true);
	return [...rows, ...others.map((layer) => ({ audio: null, transcript: layer }))];
}

/* Changing layers. These begin by keeping only what shows, then make the clip fit around the result */

function bake(state, clip) {
	const layers = getLayerParts(state, clip);
	clip.layers = layers.map(({ parts, ...layer }) => ({ ...layer, pieces: parts.map((part) => toPiece(part, clip.start)) }));
	clip.offset = 0;
	delete clip.reversed;
}

// Takes a clip which was baked, and returns false if there's nothing left in it.
// Anything which reaches an end of the clip gets the rest of its recording back past that end, so trimming can reveal it
function fit(state, clip) {
	let layers = clip.layers.filter((layer) => layer.pieces.length > 0);
	if (layers.length === 0) {
		state.clips = state.clips.filter((other) => other !== clip);
		return false;
	}
	const pieces = layers.flatMap((layer) => layer.pieces);
	const first = Math.min(...pieces.map((piece) => piece.start));
	const length = Math.max(...pieces.map((piece) => piece.start + piece.duration)) - first;
	const change = (edit) => {
		layers = layers.map((layer) => ({ ...layer, pieces: layer.pieces.map(edit) }));
	};
	change((piece) => ({ ...piece, start: piece.start - first }));
	delete clip.reversed;
	if (pieces.every((piece) => piece.reversed)) {
		clip.reversed = true;
		change(({ reversed, ...piece }) => ({ ...piece, start: length - piece.start - piece.duration }));
	}
	const getHidden = function(piece) {
		const after = Math.max(0, findById(state.groups, piece.group).duration - piece.offset - piece.duration);
		const [before, rest] = piece.reversed ? [after, piece.offset] : [piece.offset, after];
		return [piece.start < SAME_TIME ? before : 0, piece.start + piece.duration > length - SAME_TIME ? rest : 0];
	};
	const earlier = Math.max(...layers.flatMap((layer) => layer.pieces).map((piece) => getHidden(piece)[0]));
	change(function(piece) {
		const [before, after] = getHidden(piece);
		return { ...piece, start: piece.start + earlier - before, offset: piece.offset - (piece.reversed ? after : before), duration: piece.duration + before + after };
	});
	Object.assign(clip, { group: layers[0].pieces[0].group, layers: layers, start: clip.start + first, offset: earlier, duration: length });
	if (layers.length < 2) delete clip.isOpen;
	return true;
}

// Runs an edit on the pieces of one layer, which gets them as parts with times in the project and returns the new ones
function editLayer(state, clip, index, edit) {
	const { parts } = getLayerParts(state, clip)[index];
	bake(state, clip);
	const origin = clip.start;
	clip.layers = clip.layers.map((layer, i) => i === index ? { ...layer, pieces: edit(parts).map((part) => toPiece(part, origin)) } : layer);
	return fit(state, clip);
}

// Keeps some of it after 0, or it couldn't be moved back
function limitMove(part, seconds) {
	return Math.max(seconds, Math.min(0, Math.min(0.1, part.duration) - clipEnd(part)));
}

export function moveLayerPart(state, clip, layer, index, seconds) {
	editLayer(state, clip, layer, (parts) => parts.map((part, i) => i === index ? { ...part, start: part.start + limitMove(part, seconds) } : part));
}

export function trimLayerPart(state, clip, layer, index, time, isStart) {
	editLayer(state, clip, layer, (parts) => parts.map(function(part, i) {
		if (i !== index) return part;
		const trimmed = { ...part };
		(isStart ? trimStart : trimEnd)(state, trimmed, time);
		return trimmed;
	}));
}

export function canSplitLayer(state, clip, layer, index, time) {
	return canSplit(getLayerParts(state, clip)[layer].parts[index], time);
}

export function splitLayerPart(state, clip, layer, index, time) {
	if (!canSplitLayer(state, clip, layer, index, time)) return;
	editLayer(state, clip, layer, (parts) => parts.flatMap(function(part, i) {
		if (i !== index) return [part];
		const [left, right] = [{ ...part }, { ...part }];
		trimEnd(state, left, time);
		trimStart(state, right, time);
		return [left, right];
	}));
}

export function removeLayerPart(state, clip, layer, index) {
	editLayer(state, clip, layer, (parts) => parts.filter((part, i) => i !== index));
}

/* Unlinking */

// A clip with only one kind of data, which can still be trimmed to reveal the rest of its recording
function addSingle(state, clip, kind, part, track) {
	const single = {
		id: state.nextId++, group: part.group, track: track, start: part.start, offset: part.offset, duration: part.duration,
		...combineMix(clip, part),
		...(part.reversed ? { reversed: true } : {}),
		layers: [createLayer(kind, findById(state.groups, part.group))]
	};
	state.clips.push(single);
	return single;
}

// The track below a row if nothing there is in the way, or a new one in between
function getTrackBelow(state, row, parts) {
	const below = state.tracks[row + 1];
	const isFree = below && !state.clips.some((clip) => clip.track === below.id && parts.some((part) => part.start < clipEnd(clip) - SAME_TIME && clipEnd(part) > clip.start + SAME_TIME));
	if (isFree) return below.id;
	const { id } = addTrack(state);
	moveTrack(state, id, row + 1);
	return id;
}

function getUsedLayers(state, clip) {
	return getLayerParts(state, clip).filter((layer) => layer.parts.length > 0);
}

export function canUnlink(state, clip) {
	return getUsedLayers(state, clip).length > 1;
}

// Gives each layer its own clips. The first stays on the same track, and the others go on the tracks below.
// Returns all of them
export function unlinkClips(state, ids) {
	const created = [];
	for (const clip of state.clips.filter((clip) => ids.has(clip.id) && canUnlink(state, clip))) {
		state.clips = state.clips.filter((other) => other !== clip);
		let row = state.tracks.findIndex((track) => track.id === clip.track);
		getUsedLayers(state, clip).forEach(function({ kind, parts }, i) {
			const track = i === 0 ? clip.track : getTrackBelow(state, row++, parts);
			created.push(...parts.map((part) => addSingle(state, clip, kind, part, track)));
		});
	}
	return created;
}

// Takes one part out of a clip and puts it on a row, adding tracks to reach it. Returns its new clip
export function extractLayerPart(state, clip, layer, index, seconds, row) {
	const { kind, parts } = getLayerParts(state, clip)[layer];
	const part = parts[index];
	removeLayerPart(state, clip, layer, index);
	while (state.tracks.length <= row) addTrack(state);
	return addSingle(state, clip, kind, { ...part, start: part.start + limitMove(part, seconds) }, state.tracks[row].id);
}

// Takes a whole layer out, onto the track below. Returns its new clips
export function extractLayer(state, clip, index) {
	const { kind, parts } = getLayerParts(state, clip)[index];
	const track = getTrackBelow(state, state.tracks.findIndex((track) => track.id === clip.track), parts);
	editLayer(state, clip, index, () => []);
	return parts.map((part) => addSingle(state, clip, kind, part, track));
}

// Only clips which were changed, and come from a single recording
export function canResetLink(clip) {
	return Boolean(clip.layers) && getClipGroups(clip).size === 1;
}

// Makes clips whole again, with everything their recording has. Each keeps its place and length as far as the recording
// goes, and everything lines up with its first layer
export function resetLinks(state, ids) {
	for (const clip of state.clips) {
		if (!ids.has(clip.id) || !canResetLink(clip)) continue;
		const [{ kind, parts: [part] }] = getLayerParts(state, clip).filter((layer) => layer.parts.length > 0);
		const { duration } = findById(state.groups, part.group);
		const limit = (time) => Math.max(0, Math.min(duration, time));
		const [first, last] = [clip.start, clipEnd(clip)].map((time) => limit(toRecordingTime(part, time))).sort((a, b) => a - b);
		const start = Math.min(fromRecordingTime(part, first), fromRecordingTime(part, last));
		delete clip.layers;
		delete clip.reversed;
		Object.assign(clip, { group: part.group, start: start, offset: first, duration: last - first, ...(part.reversed ? { reversed: true } : {}) });
		if (kind === "audio") Object.assign(clip, combineMix(clip, part));
	}
}

/* Hard links */

// Which clips use each file, as a Map of file IDs to Sets of clips
export function getFileUses(state) {
	const filesOf = new Map(state.groups.map((group) => [group.id, group.files]));
	const uses = new Map();
	const add = function(file, clip) {
		if (!uses.has(file)) uses.set(file, new Set());
		uses.get(file).add(clip);
	};
	for (const clip of state.clips) {
		if (clip.layers) {
			clip.layers.forEach((layer) => layer.pieces.forEach((piece) => add(filesOf.get(piece.group)[layer.kind], clip)));
		} else {
			Object.values(filesOf.get(clip.group)).forEach((file) => add(file, clip));
		}
	}
	return uses;
}

// Gives the pieces which use one file of a group a separate group with only that file
function separateFile(state, group, kind) {
	const isUsing = (layer) => layer.kind === kind && layer.pieces.some((piece) => piece.group === group.id);
	const clips = state.clips.filter((clip) => clip.layers && clip.layers.some(isUsing));
	if (clips.length === 0) return;
	const { id } = useGroup(state, { ...group, files: { [kind]: group.files[kind] } });
	for (const clip of clips) {
		clip.layers = clip.layers.map((layer) => isUsing(layer) ? { ...layer, pieces: layer.pieces.map((piece) => piece.group === group.id ? { ...piece, group: id } : piece) } : layer);
		clip.group = clip.layers[0].pieces[0].group;
	}
}

// Makes a session use the hard links as they are now. Clips of a whole recording get whatever is linked to its lead,
// and lose what isn't any more. Clips with their own layers keep them, even if they're of files which are now separate.
// "getLinked" takes a file's ID, and returns { kind: ID } for itself and everything linked to it. Returns whether any clips use
// a recording which changed, as saved sessions also say what's linked
export function followLinks(state, getLinked) {
	const changed = new Set();
	const groupsOf = new Map(state.clips.map((clip) => [clip, getClipGroups(clip)]));
	for (const group of [...state.groups]) {
		const lead = getLeadKind(group.files);
		// Placing a transcript by itself was a choice, so linking it to audio later doesn't add the audio
		const linked = getLinked(group.files[lead]);
		const files = getLeadKind(linked) === lead ? linked : { [lead]: group.files[lead] };
		const different = KINDS.filter((kind) => files[kind] !== group.files[kind]);
		if (different.length === 0) continue;
		different.filter((kind) => group.files[kind]).forEach((kind) => separateFile(state, group, kind));
		group.files = { ...files };
		changed.add(group.id);
	}
	for (const clip of state.clips) {
		if (!clip.layers && getGroupKinds(state, clip.group).length < 2) delete clip.isOpen;
	}
	if (state.tracks) fitOpenLayers(state);
	return [...groupsOf.values()].some((groups) => [...groups].some((id) => changed.has(id)));
}

/* Linking on the timeline */

function isOverlapping(first, second) {
	return first.start < clipEnd(second) - SAME_TIME && clipEnd(first) > second.start + SAME_TIME;
}

// Sorts clips into groups which overlap in time, directly or through each other
function groupOverlapping(clips) {
	const groups = [];
	for (const clip of [...clips].sort((a, b) => a.start - b.start)) {
		const last = groups[groups.length - 1];
		if (last && clip.start < last.end - SAME_TIME) {
			last.clips.push(clip);
			last.end = Math.max(last.end, clipEnd(clip));
		} else {
			groups.push({ clips: [clip], end: clipEnd(clip) });
		}
	}
	return groups.map((group) => group.clips);
}

function mergeClips(state, clips) {
	const rowOf = new Map(state.tracks.map((track, i) => [track.id, i]));
	const ordered = [...clips].sort((a, b) => rowOf.get(a.track) - rowOf.get(b.track) || a.start - b.start);
	const [top] = ordered;
	const layers = [];
	for (const clip of ordered) {
		getUsedLayers(state, clip).forEach(function({ parts, ...layer }, i) {
			const pieces = parts.map((part) => toPiece(layer.kind === "audio" ? { ...part, ...combineMix(clip, part) } : part, top.start));
			// Clips which follow each other on a track stay in one layer
			const key = `${clip.track} ${i} ${layer.kind}`;
			const same = layers.find((other) => other.key === key && !other.pieces.some((piece) => pieces.some((added) => isOverlapping(piece, added))));
			if (same) {
				same.pieces.push(...pieces);
			} else {
				layers.push({ key: key, ...layer, pieces: pieces });
			}
		});
	}
	// If everything sounds the same, the clip's own controls can show it
	const sounds = layers.filter((layer) => layer.kind === "audio").flatMap((layer) => layer.pieces);
	const [{ volume = 0, pan = 0 } = {}] = sounds;
	const isShared = sounds.every((piece) => (piece.volume || 0) === volume && (piece.pan || 0) === pan);
	const ids = new Set(clips.map((clip) => clip.id));
	state.clips = state.clips.filter((clip) => clip === top || !ids.has(clip.id));
	const drawn = pairLayers(layers).flatMap((row) => [row.audio, row.transcript].filter(Boolean));
	top.layers = [...drawn, ...layers.filter((layer) => !drawn.includes(layer))].map(({ key, ...layer }) => ({ ...layer, pieces: layer.pieces.map(function(piece) {
		if (!isShared) return piece;
		const { volume, pan, ...rest } = piece;
		return rest;
	}) }));
	Object.assign(top, { offset: 0, volume: isShared ? volume : 0, pan: isShared ? pan : 0 });
	fit(state, top);
	return top;
}

// Links clips which overlap in time. If something covers several clips on the highest track with sound, it's cut where
// they begin and end, so each gets its own piece. If nothing overlaps, everything becomes one clip. Returns the linked clips
export function linkClips(state, ids) {
	const clips = state.clips.filter((clip) => ids.has(clip.id));
	if (clips.length < 2) return [];
	const groups = groupOverlapping(clips).filter((group) => group.length > 1);
	if (groups.length === 0) return [mergeClips(state, clips)];
	return groups.flatMap(function(group) {
		const rows = state.tracks.map((track) => group.filter((clip) => clip.track === track.id));
		const hasSound = (clip) => getLayerParts(state, clip).some((layer) => layer.kind === "audio" && layer.parts.length > 0);
		const main = (rows.find((row) => row.some(hasSound)) || rows.find((row) => row.length > 0)).sort((a, b) => a.start - b.start);
		if (main.length === 1 || main.some((clip, i) => i > 0 && isOverlapping(main[i - 1], clip))) return [mergeClips(state, group)];
		const others = new Set(group.filter((clip) => !main.includes(clip)).map((clip) => clip.id));
		for (const time of main.flatMap((clip) => [clip.start, clipEnd(clip)])) {
			for (const half of splitClips(state, others, time)) others.add(half.id);
		}
		return main.map(function(clip) {
			const inside = state.clips.filter((other) => others.has(other.id) && other.start > clip.start - MIN_DURATION && clipEnd(other) < clipEnd(clip) + MIN_DURATION);
			return inside.length > 0 ? mergeClips(state, [clip, ...inside]) : clip;
		});
	});
}
