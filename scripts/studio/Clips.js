// Edits to the project's state. These don't know about the screen, so they can be tested alone

export const MIN_DURATION = 0.001;

export function clipEnd(clip) {
	return clip.start + clip.duration;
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

// Trimming reveals or hides more of the recording, without moving its sound
export function trimStart(state, clip, time) {
	const start = clamp(time, Math.max(Math.min(0, clip.start), clip.start - clip.offset), clipEnd(clip) - MIN_DURATION);
	clip.offset = Math.max(0, clip.offset + start - clip.start);
	clip.duration = clipEnd(clip) - start;
	clip.start = start;
}

export function trimEnd(state, clip, time) {
	const longest = findById(state.groups, clip.group).duration - clip.offset;
	clip.duration = clamp(Math.max(0, time) - clip.start, MIN_DURATION, longest);
}

// Returns the new right halves
export function splitClips(state, ids, time) {
	const halves = [];
	for (const clip of state.clips) {
		if (!ids.has(clip.id) || time - clip.start < MIN_DURATION || clipEnd(clip) - time < MIN_DURATION) continue;
		const left = time - clip.start;
		halves.push(Object.assign({}, clip, { id: state.nextId++, start: time, offset: clip.offset + left, duration: clip.duration - left }));
		clip.duration = left;
	}
	state.clips.push(...halves);
	return halves;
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

// Remembers clips along with what they need to be pasted into another project, where the same IDs mean other things
export function copyClips(state, clips) {
	const used = new Set(clips.map((clip) => clip.group));
	return structuredClone({
		clips: clips,
		groups: state.groups.filter((group) => used.has(group.id)),
		tracks: state.tracks.map((track) => track.id)
	});
}

// Pastes clips from another project, bringing their recordings. They keep their rows if there are enough tracks,
// and otherwise begin on the last one, adding tracks to keep their arrangement
export function pasteFromElsewhere(state, { clips, groups, tracks }, time) {
	if (clips.length === 0) return [];
	const rowOf = (clip) => Math.max(0, tracks.indexOf(clip.track));
	const highest = Math.min(...clips.map(rowOf));
	const up = Math.max(0, highest - Math.max(0, state.tracks.length - 1));
	const copies = clips.map(function(clip) {
		const group = useFile(state, findById(groups, clip.group));
		const row = rowOf(clip) - up;
		while (state.tracks.length <= row) addTrack(state);
		return Object.assign({}, clip, { group: group.id, track: state.tracks[row].id });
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
