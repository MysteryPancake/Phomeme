// Edits to the project's state. These don't know about the screen, so they can be tested alone

export const MIN_DURATION = 0.001;
export const SILENT = -40; // The bottom of the volume sliders, in decibels, means off

export function clipEnd(clip) {
	return clip.start + clip.duration;
}

// Which time in the recording is heard at a time in the project. Reversed clips play the same part of it, backwards
export function toRecordingTime(clip, time) {
	return clip.offset + (clip.reversed ? clipEnd(clip) - time : time - clip.start);
}

// The opposite
export function fromRecordingTime(clip, time) {
	return clip.reversed ? clipEnd(clip) - (time - clip.offset) : clip.start + (time - clip.offset);
}

// The part of a clip between two times, without moving its sound
function getPart(clip, start, end) {
	return { start: start, offset: Math.max(0, toRecordingTime(clip, clip.reversed ? end : start)), duration: end - start };
}

// Where the last clip ends
export function getEnd(state) {
	return state.clips.reduce((end, clip) => Math.max(end, clipEnd(clip)), 0);
}

// The volume and panning of something inside a clip, along with the clip's own. If either is off, so is the result
export function combineMix(clip, { volume, pan }) {
	return { volume: Math.min(clip.volume, volume) <= SILENT ? SILENT : clip.volume + volume, pan: clamp(clip.pan + pan, -100, 100) };
}

export function findById(list, id) {
	return list.find((item) => item.id === id);
}

function clamp(value, low, high) {
	return Math.max(low, Math.min(high, value));
}

export function addGroup(state, name, files, duration) {
	const group = { id: state.nextId++, name: name, files: files, duration: duration };
	state.groups.push(group);
	return group;
}

// Sessions only have groups for what they use. This finds the group with exactly these files, or adds one.
// The source is anything with { name, files, duration }, such as a group from another session
export function useGroup(state, { name, files, duration }) {
	const kinds = Object.keys(files);
	const group = state.groups.find((group) => Object.keys(group.files).length === kinds.length && kinds.every((kind) => group.files[kind] === files[kind]));
	if (!group) return addGroup(state, name, { ...files }, duration);
	group.duration = Math.max(group.duration, duration);
	return group;
}

// Which recordings a clip uses. Clips with their own layers can use several, see Layers.js
export function getClipGroups({ group, layers }) {
	return new Set(layers ? layers.flatMap((layer) => layer.pieces.map((piece) => piece.group)) : [group]);
}

// Clips linked to other recordings keep those
export function removeGroup(state, id) {
	state.groups = state.groups.filter((group) => group.id !== id);
	state.clips = state.clips.filter(function(clip) {
		if (!getClipGroups(clip).has(id)) return true;
		const layers = (clip.layers || []).map((layer) => ({ ...layer, pieces: layer.pieces.filter((piece) => piece.group !== id) })).filter((layer) => layer.pieces.length > 0);
		if (layers.length === 0) return false;
		Object.assign(clip, { layers: layers, group: layers[0].pieces[0].group });
		if (layers.length < 2) delete clip.isOpen;
		// It might have been longer than what's left
		const pieces = layers.flatMap((layer) => layer.pieces);
		const first = Math.max(clip.offset, Math.min(...pieces.map((piece) => piece.start)));
		const last = Math.min(clip.offset + clip.duration, getContentLength(state, clip));
		if (last - first < MIN_DURATION) return false;
		const [start, end] = [first, last].map((time) => fromRecordingTime(clip, time)).sort((a, b) => a - b);
		Object.assign(clip, getPart(clip, start, end));
		return true;
	});
}

export function addTrack(state) {
	const id = state.nextId++;
	// Use the colour which is on the fewest tracks
	const uses = new Array(TRACK_COLORS.length).fill(0);
	for (const track of state.tracks) {
		uses[track.color]++;
	}
	const track = { id: id, name: `Track ${state.tracks.length + 1}`, color: uses.indexOf(Math.min(...uses)), volume: 0, pan: 0, muted: false, solo: false };
	state.tracks.push(track);
	return track;
}

/* Track heights, in pixels. Tracks only have a height once they've been resized */

export const TRACK_HEIGHT = 116; // The style sheet uses the same number for the empty rows
export const SMALLEST_TRACK = 34; // Enough for its name
export const TALLEST_TRACK = 800;

export const LAYER_HEIGHT = 56; // Each layer of an open clip gets a row below it

// Without any open layers, which is how tall its clips are
export function getClipHeight(track) {
	return track && track.height || TRACK_HEIGHT;
}

export function getHeight(track) {
	return getClipHeight(track) + (track && track.openLayers || 0) * LAYER_HEIGHT;
}

export function setHeight(track, height) {
	track.height = clamp(Math.round(height - (track.openLayers || 0) * LAYER_HEIGHT), SMALLEST_TRACK, TALLEST_TRACK);
}

// Makes each track tall enough for its open clips. The project does this after every edit
export function fitOpenLayers(state) {
	for (const track of state.tracks) {
		const open = state.clips.filter((clip) => clip.isOpen && clip.track === track.id).map((clip) => (clip.layers || Object.keys(findById(state.groups, clip.group).files)).length);
		if (open.length > 0) {
			track.openLayers = Math.max(...open);
		} else {
			delete track.openLayers;
		}
	}
}

// How far down a row begins. Rows after the last track are the usual height
export function rowToY(tracks, row) {
	let y = Math.max(0, row - tracks.length) * TRACK_HEIGHT;
	for (const track of tracks.slice(0, row)) {
		y += getHeight(track);
	}
	return y;
}

export function yToRow(tracks, y) {
	let bottom = 0;
	for (let row = 0; row < tracks.length; row++) {
		bottom += getHeight(tracks[row]);
		if (y < bottom) return row;
	}
	return tracks.length + Math.floor((y - bottom) / TRACK_HEIGHT);
}

export function removeTrack(state, id) {
	state.tracks = state.tracks.filter((track) => track.id !== id);
	state.clips = state.clips.filter((clip) => clip.track !== id);
}

// For showing on clips, where there's less room
const EXTENSION = /\.([a-z0-9]{2,5}|TextGrid)$/i;

export function removeExtension(name) {
	return name.replace(EXTENSION, "");
}

// Without the dot, or empty if there isn't one
export function getExtension(name) {
	const found = name.match(EXTENSION);
	return found ? found[1] : "";
}

// Rows count from the top. Moving it past the last track adds more above it, to reach that row
export function moveTrack(state, id, row) {
	while (state.tracks.length <= row) addTrack(state);
	const track = findById(state.tracks, id);
	const others = state.tracks.filter((other) => other !== track);
	others.splice(clamp(row, 0, others.length), 0, track);
	state.tracks = others;
}

// Orange is left out, as it means active
export const TRACK_COLORS = [
	{ color: "#45c9b4", background: "#17403c", selected: "#23625b" },
	{ color: "#f277a8", background: "#4d2437", selected: "#743752" },
	{ color: "#7ba4f5", background: "#25345a", selected: "#384f86" },
	{ color: "#b3cf5b", background: "#38431c", selected: "#54642b" },
	{ color: "#b692f0", background: "#3b2d56", selected: "#584481" },
	{ color: "#e3d06a", background: "#474020", selected: "#6a6031" }
];

export function addClip(state, group, trackId, start) {
	const clip = { id: state.nextId++, group: group.id, track: trackId, start: Math.max(0, start), offset: 0, duration: group.duration, volume: 0, pan: 0 };
	state.clips.push(clip);
	return clip;
}

// One layer with a whole recording, see Layers.js
export function createLayer(kind, { id, duration }) {
	return { kind: kind, pieces: [{ group: id, start: 0, offset: 0, duration: duration }] };
}

// Puts each source on its own track, adding tracks if there aren't enough. Returns the new clips.
// Sources can also have a "kind" to only use one of their files, which is "audio" or "transcript"
export function placeSources(state, sources, row, time) {
	return sources.map(function(source, i) {
		while (state.tracks.length <= row + i) addTrack(state);
		const group = useGroup(state, source);
		const clip = addClip(state, group, state.tracks[row + i].id, time);
		if (source.kind && Object.keys(group.files).length > 1) clip.layers = [createLayer(source.kind, group)];
		return clip;
	});
}

export function removeClips(state, ids) {
	state.clips = state.clips.filter((clip) => !ids.has(clip.id));
}

// Moves clips by some seconds and tracks. They keep their arrangement, so the furthest one limits them all.
// Moving past the last track adds as many as it takes. Clips can begin before 0, which hides that part of them,
// but some seconds have to stay visible or they couldn't be moved back
export function moveClips(state, ids, seconds, rows, visible = 0.1) {
	const moving = state.clips.filter((clip) => ids.has(clip.id));
	if (moving.length === 0) return;
	const rowOf = new Map(state.tracks.map((track, i) => [track.id, i]));
	const used = moving.map((clip) => rowOf.get(clip.track));
	const earliest = Math.max(...moving.map((clip) => Math.min(visible, clip.duration) - clipEnd(clip)));
	const time = Math.max(seconds, Math.min(0, earliest));
	const down = Math.max(rows, -Math.min(...used));
	while (state.tracks.length <= Math.max(...used) + down) addTrack(state);
	for (const clip of moving) {
		clip.start += time;
		clip.track = state.tracks[rowOf.get(clip.track) + down].id;
	}
	// Later clips are drawn on top
	state.clips = state.clips.filter((clip) => !ids.has(clip.id)).concat(moving);
}

// How long a clip's contents are, including what it hides. Normally that's its recording
export function getContentLength(state, { group, layers }) {
	return layers ? Math.max(...layers.flatMap((layer) => layer.pieces.map((piece) => piece.start + piece.duration))) : findById(state.groups, group).duration;
}

// How much of that comes after the part a clip uses
function getHiddenEnd(state, clip) {
	return Math.max(0, getContentLength(state, clip) - clip.offset - clip.duration);
}

// Trimming reveals or hides more of the recording, without moving its sound
export function trimStart(state, clip, time) {
	const hidden = clip.reversed ? getHiddenEnd(state, clip) : clip.offset;
	const start = clamp(time, Math.max(Math.min(0, clip.start), clip.start - hidden), clipEnd(clip) - MIN_DURATION);
	Object.assign(clip, getPart(clip, start, clipEnd(clip)));
}

export function trimEnd(state, clip, time) {
	const longest = clip.duration + (clip.reversed ? clip.offset : getHiddenEnd(state, clip));
	const duration = clamp(Math.max(0, time) - clip.start, MIN_DURATION, longest);
	Object.assign(clip, getPart(clip, clip.start, clip.start + duration));
}

// Whether trimming to a time would do anything. It can also reveal more, but not from past the other end
export function canTrim(state, clip, time, isStart) {
	if (isStart ? time >= clipEnd(clip) : time <= clip.start) return false;
	const trimmed = Object.assign({}, clip);
	(isStart ? trimStart : trimEnd)(state, trimmed, time);
	return Math.abs(trimmed.duration - clip.duration) > 1e-6;
}

// Clips which were never reversed don't have the property
export function reverseClips(state, ids, isReversed) {
	for (const clip of state.clips) {
		if (!ids.has(clip.id)) continue;
		if (isReversed) {
			clip.reversed = true;
		} else {
			delete clip.reversed;
		}
	}
}

// Slides the recording inside clips, which stay where they are, like moving what's behind a window. Each stops at the
// ends of its own recording
export function slipClips(state, ids, seconds) {
	for (const clip of state.clips) {
		if (!ids.has(clip.id)) continue;
		clip.offset = clamp(clip.offset + (clip.reversed ? seconds : -seconds), 0, clip.offset + getHiddenEnd(state, clip));
	}
}

export function canSplit(clip, time) {
	return time - clip.start >= MIN_DURATION && clipEnd(clip) - time >= MIN_DURATION;
}

// Returns the new right halves
export function splitClips(state, ids, time) {
	const halves = [];
	for (const clip of state.clips) {
		if (!ids.has(clip.id) || !canSplit(clip, time)) continue;
		halves.push(Object.assign({}, clip, { id: state.nextId++ }, getPart(clip, time, clipEnd(clip))));
		Object.assign(clip, getPart(clip, clip.start, time));
	}
	state.clips.push(...halves);
	return halves;
}

// Splits clips at both ends of a range, so the parts inside can be moved by themselves. Returns those parts
export function detachRange(state, ids, range) {
	const tracks = getRangeTracks(state, range);
	const inside = new Set(state.clips.filter((clip) => ids.has(clip.id) && tracks.includes(clip.track)).map((clip) => clip.id));
	for (const time of [range.start, range.end]) {
		for (const half of splitClips(state, inside, time)) inside.add(half.id);
	}
	// Splitting doesn't leave pieces which are too short, so the ends can be off by that much
	return state.clips.filter((clip) => inside.has(clip.id) && clip.start > range.start - MIN_DURATION && clipEnd(clip) < range.end + MIN_DURATION);
}

// Puts copies in at a time, on the tracks they came from if those still exist. Returns the new clips
export function pasteClips(state, copies, time) {
	const usable = copies.filter((copy) => [...getClipGroups(copy)].every((id) => findById(state.groups, id)));
	if (usable.length === 0) return [];
	const first = Math.min(...usable.map((copy) => copy.start));
	if (state.tracks.length === 0) addTrack(state);
	const pasted = usable.map(function(copy) {
		const track = findById(state.tracks, copy.track) || state.tracks[0];
		return Object.assign({}, copy, { id: state.nextId++, track: track.id, start: copy.start - first + time });
	});
	state.clips.push(...pasted);
	return pasted;
}

// Remembers clips along with what they need to be pasted into any project, where the same IDs can mean other things.
// The top is the row which lands on the track they're pasted onto, normally the highest clip's
export function copyClips(state, clips, top = null) {
	const used = new Set(clips.flatMap((clip) => [...getClipGroups(clip)]));
	const rows = clips.map((clip) => state.tracks.findIndex((track) => track.id === clip.track));
	return structuredClone({
		nextId: state.nextId,
		clips: clips,
		rows: rows.map((row) => row - (top === null ? Math.min(...rows) : top)),
		groups: state.groups.filter((group) => used.has(group.id))
	});
}

// Pastes copied clips from a row downwards, bringing their recordings. They keep their arrangement, adding tracks if
// there aren't enough. Returns the new clips
export function pasteOnRow(state, { clips, rows, groups }, time, row) {
	const copies = clips.map(function(clip, i) {
		const ids = new Map([...getClipGroups(clip)].map((id) => [id, useGroup(state, findById(groups, id)).id]));
		const layers = clip.layers && clip.layers.map((layer) => ({ ...layer, pieces: layer.pieces.map((piece) => ({ ...piece, group: ids.get(piece.group) })) }));
		while (state.tracks.length <= row + rows[i]) addTrack(state);
		return Object.assign({}, clip, layers ? { layers: layers } : {}, { group: ids.get(clip.group), track: state.tracks[row + rows[i]].id });
	});
	return pasteClips(state, copies, time);
}

// The empty space at a time on a track, or null if there's a clip there or nothing after it to pull back
export function findGap(state, trackId, time) {
	let start = 0;
	let end = Infinity;
	for (const clip of state.clips) {
		if (clip.track !== trackId) continue;
		if (clip.start > time) {
			end = Math.min(end, clip.start);
		} else {
			start = Math.max(start, clipEnd(clip));
		}
	}
	// Rounding can leave a tiny space between clips which touch
	if (start > time || end === Infinity || end - start < 1e-6) return null;
	return { track: trackId, start: start, end: end };
}

// Moves everything after the gap back to fill it. Like the ripple edits below, this can cut the time out of every track
export function closeGap(state, gap, allTracks = false) {
	if (allTracks) {
		cutTime(state, [gap]);
		return;
	}
	for (const clip of state.clips) {
		if (clip.track === gap.track && clip.start >= gap.end) clip.start = gap.start + (clip.start - gap.end);
	}
}

// Ranges are { top, bottom, start, end }, where the top and bottom are rows. They can include rows with no track yet
function getRangeTracks(state, { top, bottom }) {
	return state.tracks.slice(top, bottom + 1).map((track) => track.id);
}

// Copies of the clips in a range, trimmed to fit inside it
export function getRangeClips(state, range) {
	const { start, end } = range;
	const tracks = getRangeTracks(state, range);
	return state.clips.filter((clip) => tracks.includes(clip.track)).map(function(clip) {
		return Object.assign({}, clip, getPart(clip, Math.max(start, clip.start), Math.min(end, clipEnd(clip))));
	}).filter((clip) => clip.duration >= MIN_DURATION);
}

// Cuts a range of time out of the clips on its tracks, leaving a gap. Nothing else moves.
// Clips only hide what was cut, so trimming can bring it back. One clip can be kept as it is
export function cutRange(state, range, kept = null) {
	const { start, end } = range;
	const tracks = getRangeTracks(state, range);
	const clips = [];
	for (const clip of state.clips) {
		if (clip === kept || !tracks.includes(clip.track) || clipEnd(clip) <= start || clip.start >= end) {
			clips.push(clip);
			continue;
		}
		const before = start - clip.start;
		const after = clipEnd(clip) - end;
		// Anything left entirely before 0 couldn't be reached again
		const keepsLeft = before >= MIN_DURATION && start > 0;
		if (after >= MIN_DURATION) {
			clips.push(Object.assign({}, clip, { id: keepsLeft ? state.nextId++ : clip.id }, getPart(clip, end, clipEnd(clip))));
		}
		if (keepsLeft) {
			clips.push(Object.assign(clip, getPart(clip, clip.start, start)));
		}
	}
	state.clips = clips;
}

/* Ripple edits also move later clips, to fill the space which was left or make room for more. With every track, they act
   as if the whole project was one tape: time is cut out or added everywhere, through any clips which are there. Otherwise
   only the edited tracks change, and only clips which are being edited get cut */

// Moves clips back to fill spans of time, which are { start, end }. Anything still there keeps its part of the time,
// so this never makes clips overlap
function closeSpans(state, trackId, spans) {
	const clips = state.clips.filter((clip) => clip.track === trackId);
	const edges = [...spans.map(({ start, end }) => [Math.max(0, start), end]), ...clips.map((clip) => [clip.start, clipEnd(clip)])].flat().sort((a, b) => a - b);
	const empty = [];
	for (let i = 1; i < edges.length; i++) {
		const [start, end] = [edges[i - 1], edges[i]];
		const middle = (start + end) / 2;
		const isInside = (from, to) => from <= middle && to >= middle;
		// Rounding can leave a tiny space between clips which touch
		if (end - start > 1e-6 && middle > 0 && spans.some((span) => isInside(span.start, span.end)) && !clips.some((clip) => isInside(clip.start, clipEnd(clip)))) empty.push({ start: start, end: end });
	}
	for (const clip of clips) {
		clip.start -= empty.reduce((total, { start, end }) => end <= clip.start + 1e-6 ? total + end - start : total, 0);
	}
}

// Cuts spans of time out of every track and joins what's left, like cutting pieces out of a tape. Spans are { start, end }.
// One clip can be kept as it is, if it has been trimmed already
function cutTime(state, spans, kept = null) {
	const merged = [];
	for (const { start, end } of [...spans].sort((a, b) => a.start - b.start)) {
		const last = merged[merged.length - 1];
		if (last && start <= last.end) {
			last.end = Math.max(last.end, end);
		} else {
			merged.push({ start: Math.max(0, start), end: end });
		}
	}
	// The last first, so the earlier times are still right
	for (const { start, end } of merged.reverse()) {
		cutRange(state, { top: 0, bottom: state.tracks.length - 1, start: start, end: end }, kept);
		for (const clip of state.clips) {
			// Rounding can leave clips slightly before the end
			if (clip !== kept && clip.start >= end - 1e-6) clip.start = Math.max(start, clip.start - (end - start));
		}
	}
}

// Takes clips and the parts of them which were removed
function closeRemoved(state, removed, allTracks) {
	if (allTracks) {
		cutTime(state, removed);
		return;
	}
	for (const track of new Set(removed.map(({ clip }) => clip.track))) {
		closeSpans(state, track, removed.filter(({ clip }) => clip.track === track));
	}
}

export function rippleRemoveClips(state, ids, allTracks = false) {
	const removed = state.clips.filter((clip) => ids.has(clip.id)).map((clip) => ({ clip: clip, start: clip.start, end: clipEnd(clip) }));
	removeClips(state, ids);
	closeRemoved(state, removed, allTracks);
}

// Even an empty range can be closed, if there's something after it
export function canRippleCutRange(state, range, allTracks = false) {
	const tracks = getRangeTracks(state, range);
	return state.clips.some((clip) => (allTracks || tracks.includes(clip.track)) && clipEnd(clip) > range.start);
}

// Every track in the range loses the same amount of time, so they stay lined up
export function rippleCutRange(state, range, allTracks = false) {
	if (allTracks) {
		cutTime(state, [range]);
		return;
	}
	cutRange(state, range);
	for (const track of getRangeTracks(state, range)) {
		closeSpans(state, track, [range]);
	}
}

// Trims the start or end of clips to a time inside them. Others are left alone
export function rippleTrim(state, ids, time, isStart, allTracks = false) {
	const removed = [];
	const edited = state.clips.filter((clip) => ids.has(clip.id));
	for (const clip of edited) {
		if (time <= clip.start || time >= clipEnd(clip)) continue;
		removed.push({ clip: clip, start: isStart ? clip.start : time, end: isStart ? time : clipEnd(clip) });
		// Cutting every track includes this one
		if (!allTracks) (isStart ? trimStart : trimEnd)(state, clip, time);
	}
	closeRemoved(state, removed, allTracks);
}

// Trims or extends one end of a clip, and moves everything after it to match. Trimming the start changes
// what the clip begins with, but leaves it where it is
export function rippleEdit(state, clip, time, isStart, allTracks = false) {
	const [start, end] = [clip.start, clipEnd(clip)];
	if (isStart) {
		const hidden = clip.reversed ? getHiddenEnd(state, clip) : clip.offset;
		Object.assign(clip, getPart(clip, clamp(time, start - hidden, end - MIN_DURATION), end));
	} else {
		trimEnd(state, clip, time);
	}
	const added = clip.duration - (end - start);
	if (allTracks) {
		if (added < 0) {
			cutTime(state, [isStart ? { start: start, end: clip.start } : { start: clipEnd(clip), end: end }], clip);
		} else if (added > 0) {
			insertTime(state, new Set(state.tracks.map((track) => track.id)), isStart ? start : end, added, clip);
		}
		clip.start = start;
		return;
	}
	if (added < 0) {
		closeRemoved(state, [{ clip: clip, start: isStart ? start : clipEnd(clip), end: isStart ? clip.start : end }], false);
		return;
	}
	clip.start = start;
	for (const other of state.clips) {
		if (other !== clip && other.track === clip.track && other.start > start + 1e-6) other.start += added;
	}
}

// Makes room at a time by moving everything after it later, splitting any clips which are in the way.
// One clip can be kept as it is
function insertTime(state, tracks, time, duration, kept = null) {
	const ids = new Set(state.clips.filter((clip) => clip !== kept && tracks.has(clip.track)).map((clip) => clip.id));
	splitClips(state, ids, time);
	for (const clip of state.clips) {
		if (clip !== kept && tracks.has(clip.track) && clip.start > time - MIN_DURATION) clip.start += duration;
	}
}

function getSpan(clips) {
	return Math.max(...clips.map(clipEnd)) - Math.min(...clips.map((clip) => clip.start));
}

// The same as pasteOnRow and pasteClips otherwise. Both return the new clips
export function ripplePasteOnRow(state, copied, time, row, allTracks = false) {
	if (copied.clips.length === 0) return [];
	const tracks = allTracks ? state.tracks : state.tracks.slice(row, row + Math.max(...copied.rows) + 1);
	insertTime(state, new Set(tracks.map((track) => track.id)), time, getSpan(copied.clips));
	return pasteOnRow(state, copied, time, row);
}

export function ripplePasteClips(state, copies, time, allTracks = false) {
	insertTime(state, new Set(allTracks ? state.tracks.map((track) => track.id) : copies.map((copy) => copy.track)), time, getSpan(copies));
	return pasteClips(state, copies, time);
}

// Finds the smallest move which lines up any edge with any target, or 0 if nothing is close
export function findSnap(edges, targets, reach) {
	let best = 0;
	let closest = reach;
	for (const edge of edges) {
		for (const target of targets) {
			const distance = Math.abs(target - edge);
			if (distance < closest) {
				closest = distance;
				best = target - edge;
			}
		}
	}
	return best;
}
