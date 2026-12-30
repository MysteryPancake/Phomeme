// Edits to the project's state. These don't know about the screen, so they can be tested alone

export const MIN_DURATION = 0.001;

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

export function findById(list, id) {
	return list.find((item) => item.id === id);
}

function clamp(value, low, high) {
	return Math.max(low, Math.min(high, value));
}

export function addGroup(state, name, audio, duration) {
	const group = { id: state.nextId++, name: name, audio: audio, duration: duration };
	state.groups.push(group);
	return group;
}

// Sessions only have groups for the files they use. This finds a file's group, or adds one.
// Files are { name, audio, duration }, where the audio is its ID in the library
function useFile(state, { name, audio, duration }) {
	return state.groups.find((group) => group.audio === audio) || addGroup(state, name, audio, duration);
}

export function removeGroup(state, id) {
	state.groups = state.groups.filter((group) => group.id !== id);
	state.clips = state.clips.filter((clip) => clip.group !== id);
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

export function getHeight(track) {
	return track && track.height || TRACK_HEIGHT;
}

export function setHeight(track, height) {
	track.height = clamp(Math.round(height), SMALLEST_TRACK, TALLEST_TRACK);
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
export function removeExtension(name) {
	return name.replace(/\.[a-z0-9]{2,5}$/i, "");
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

// Puts each file on its own track, adding tracks if there aren't enough. Returns the new clips
export function placeFiles(state, files, row, time) {
	return files.map(function(file, i) {
		while (state.tracks.length <= row + i) addTrack(state);
		return addClip(state, useFile(state, file), state.tracks[row + i].id, time);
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

// How much of the recording comes after the part a clip uses
function getHiddenEnd(state, clip) {
	return Math.max(0, findById(state.groups, clip.group).duration - clip.offset - clip.duration);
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

// Returns the new right halves
export function splitClips(state, ids, time) {
	const halves = [];
	for (const clip of state.clips) {
		if (!ids.has(clip.id) || time - clip.start < MIN_DURATION || clipEnd(clip) - time < MIN_DURATION) continue;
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
	const usable = copies.filter((copy) => findById(state.groups, copy.group));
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
	const used = new Set(clips.map((clip) => clip.group));
	const rows = clips.map((clip) => state.tracks.findIndex((track) => track.id === clip.track));
	return structuredClone({
		clips: clips,
		rows: rows.map((row) => row - (top === null ? Math.min(...rows) : top)),
		groups: state.groups.filter((group) => used.has(group.id))
	});
}

// Pastes copied clips from a row downwards, bringing their recordings. They keep their arrangement, adding tracks if
// there aren't enough. Returns the new clips
export function pasteOnRow(state, { clips, rows, groups }, time, row) {
	const copies = clips.map(function(clip, i) {
		const group = useFile(state, findById(groups, clip.group));
		while (state.tracks.length <= row + rows[i]) addTrack(state);
		return Object.assign({}, clip, { group: group.id, track: state.tracks[row + rows[i]].id });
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

// Moves everything after the gap back to fill it. Other tracks stay where they are
export function closeGap(state, gap) {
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
// Clips only hide what was cut, so trimming can bring it back
export function cutRange(state, range) {
	const { start, end } = range;
	const tracks = getRangeTracks(state, range);
	const clips = [];
	for (const clip of state.clips) {
		if (!tracks.includes(clip.track) || clipEnd(clip) <= start || clip.start >= end) {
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

/* Ripple edits also move later clips on the same tracks, to fill the space which was left or make room for more */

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

// Takes clips and the parts of them which were removed
function closeRemoved(state, removed) {
	for (const track of new Set(removed.map(({ clip }) => clip.track))) {
		closeSpans(state, track, removed.filter(({ clip }) => clip.track === track));
	}
}

export function rippleRemoveClips(state, ids) {
	const removed = state.clips.filter((clip) => ids.has(clip.id)).map((clip) => ({ clip: clip, start: clip.start, end: clipEnd(clip) }));
	removeClips(state, ids);
	closeRemoved(state, removed);
}

// Every track in the range loses the same amount of time, so they stay lined up
export function rippleCutRange(state, range) {
	cutRange(state, range);
	for (const track of getRangeTracks(state, range)) {
		closeSpans(state, track, [range]);
	}
}

// Trims the start or end of clips to a time inside them. Others are left alone
export function rippleTrim(state, ids, time, isStart) {
	const removed = [];
	for (const clip of state.clips) {
		if (!ids.has(clip.id) || time <= clip.start || time >= clipEnd(clip)) continue;
		removed.push({ clip: clip, start: isStart ? clip.start : time, end: isStart ? time : clipEnd(clip) });
		(isStart ? trimStart : trimEnd)(state, clip, time);
	}
	closeRemoved(state, removed);
}

// Makes room at a time by moving everything after it later, splitting any clips which are in the way
function insertTime(state, tracks, time, duration) {
	const ids = new Set(state.clips.filter((clip) => tracks.has(clip.track)).map((clip) => clip.id));
	splitClips(state, ids, time);
	for (const clip of state.clips) {
		if (tracks.has(clip.track) && clip.start > time - MIN_DURATION) clip.start += duration;
	}
}

function getSpan(clips) {
	return Math.max(...clips.map(clipEnd)) - Math.min(...clips.map((clip) => clip.start));
}

// The same as pasteOnRow and pasteClips otherwise. Both return the new clips
export function ripplePasteOnRow(state, copied, time, row) {
	if (copied.clips.length === 0) return [];
	const tracks = state.tracks.slice(row, row + Math.max(...copied.rows) + 1);
	insertTime(state, new Set(tracks.map((track) => track.id)), time, getSpan(copied.clips));
	return pasteOnRow(state, copied, time, row);
}

export function ripplePasteClips(state, copies, time) {
	insertTime(state, new Set(copies.map((copy) => copy.track)), time, getSpan(copies));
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
