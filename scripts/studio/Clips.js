// Edits to the project's state. These don't know about the screen, so they can be tested alone

import { keepBoundaries, TOUCHING } from "./ClipJoins.js";
import { isStill } from "./Recordings.js";
import { renderDefaults } from "../psola/Psola.js";

export const MIN_DURATION = 0.001;
const SAME_TIME = 1e-6;
export const SILENT = -40; // The lowest volume, in decibels, means off
// There's meant to be no limit, but the browser's audio can't hold numbers much bigger than a clip and its track both at this
export const LOUDEST = 300;

export function clipEnd(clip) {
	return clip.start + clip.duration;
}

// The time of either end
export function getEdge(clip, isStart) {
	return isStart ? clip.start : clipEnd(clip);
}

// How much longer a clip is than the part of the recording it uses. Clips only have a stretch or pitch once it's changed
export function getStretch(clip) {
	return clip.stretch ?? 1;
}

// Where that part ends in the recording. It begins at clip.offset
export function getSourceEnd(clip) {
	return clip.offset + clip.duration / getStretch(clip);
}

// If a clip can't play its recording as it is. The other settings from getSound do nothing by themselves
export function isShifted(clip) {
	return clip.stretch !== undefined || clip.pitch !== undefined || clip.formants !== undefined || clip.notes !== undefined || Boolean(clip.noteEdges && clip.noteEdges.slides);
}

// A change of stretch can be rendered within a single sequence of grains.
export function soundKey(clip) {
	const { stretch, ...settings } = getSound(clip);
	return JSON.stringify([clip.group, Boolean(clip.reversed), settings]);
}

// Clips with the same soundKey can share a buffer if both timelines line up.
export function canRenderTogether(first, second) {
	if (first.tail > 0 || second.lead > 0) return false;
	const gap = first.reversed ? first.offset - getSourceEnd(second) : second.offset - getSourceEnd(first);
	return Math.abs(gap) < 1e-6 && Math.abs(clipEnd(first) - second.start) < 1e-6;
}

// The PSOLA settings of a clip, see renderDefaults in Psola.js. Clips only have those which were changed.
// The interpolation isn't here, as it's for everything. ShiftWorker.js adds the notes and slides to the pitch
export function getSound({ stretch = 1, pitch = 1, formants = 1, blend = renderDefaults.blend, window = renderDefaults.window, notes, noteEdges }) {
	return { stretch, pitch, formants, blend, window, notes, slides: noteEdges && noteEdges.slides };
}

// Which time in the recording is heard at a time in the project. Reversed clips play the same part of it, backwards
export function toRecordingTime(clip, time) {
	return clip.offset + (clip.reversed ? clipEnd(clip) - time : time - clip.start) / getStretch(clip);
}

// The opposite
export function fromRecordingTime(clip, time) {
	const distance = (time - clip.offset) * getStretch(clip);
	return clip.reversed ? clipEnd(clip) - distance : clip.start + distance;
}

// The part of a clip between two times, without moving its sound
function getPart(clip, start, end) {
	return { start: start, offset: Math.max(0, toRecordingTime(clip, clip.reversed ? end : start)), duration: end - start };
}

// What belongs to each end of a clip, instead of all of it. Anything new which does has to be here, so splitting and merging clips keep it at the right end
export const FADE_SETTINGS = { start: ["fadeIn", "fadeInMiddle", "lead"], end: ["fadeOut", "fadeOutMiddle", "tail"] };
export const END_SETTINGS = { start: [...FADE_SETTINGS.start, "joinIn"], end: [...FADE_SETTINGS.end, "joinOut"] };

// A piece which was cut from a clip only has the settings of the ends it still has
function dropFades(piece, { hasStart, hasEnd }) {
	const lost = [...(hasStart ? [] : END_SETTINGS.start), ...(hasEnd ? [] : END_SETTINGS.end)];
	for (const name of lost) delete piece[name];
	return piece;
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

export function removeGroup(state, id) {
	state.groups = state.groups.filter((group) => group.id !== id);
	state.clips = state.clips.filter((clip) => clip.group !== id);
	dropSingleLinks(state.clips);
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

// Makes every track taller or shorter by the same amount, as far as each can go
export function scaleHeights(tracks, amount) {
	for (const track of tracks) {
		const height = getHeight(track);
		if (Math.round(height * amount) !== height) setHeight(track, height * amount);
	}
}

// How much they can be scaled before none of them change any more
export function getScaleLimits(tracks) {
	const heights = tracks.map(getHeight);
	return { low: SMALLEST_TRACK / Math.max(...heights), high: TALLEST_TRACK / Math.min(...heights) };
}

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
	dropSingleLinks(state.clips);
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

// Keep the accent colour for active controls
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

// Puts each source on its own track, adding tracks if there aren't enough. Returns the new clips.
// Sources can also have a "kind" to only use one of their files, see KINDS in Recordings.js
export function placeSources(state, sources, row, time) {
	return sources.map(function(source, i) {
		while (state.tracks.length <= row + i) addTrack(state);
		const files = source.kind ? { [source.kind]: source.files[source.kind] } : source.files;
		const group = useGroup(state, { ...source, files });
		const clip = addClip(state, group, state.tracks[row + i].id, time);
		if (source.kind) clip.kind = source.kind;
		return clip;
	});
}

// A timeline link only coordinates edits. Each clip keeps its own track and mix.
export function linkedIds(state, ids) {
	const links = new Set(state.clips.filter((clip) => clip.link && ids.has(clip.id)).map((clip) => clip.link));
	if (!links.size) return ids;
	return new Set([...ids, ...state.clips.filter((clip) => links.has(clip.link)).map((clip) => clip.id)]);
}

// A clip and everything linked to it
export function getLinked(state, clip) {
	return clip.link ? state.clips.filter((other) => other.link === clip.link) : [clip];
}

export function linkClips(state, ids) {
	const selected = linkedIds(state, ids);
	const clips = state.clips.filter((clip) => selected.has(clip.id));
	if (clips.length < 2) return;
	const link = state.nextId++;
	for (const clip of clips) clip.link = link;
}

export function unlinkClips(state, ids) {
	const selected = linkedIds(state, ids);
	for (const clip of state.clips) if (selected.has(clip.id)) delete clip.link;
}

// Removing a track or splitting unequal lengths can leave a member on its own.
export function dropSingleLinks(clips) {
	const counts = new Map();
	for (const clip of clips) if (clip.link) counts.set(clip.link, (counts.get(clip.link) || 0) + 1);
	for (const clip of clips) if (counts.get(clip.link) === 1) delete clip.link;
}

// Copies and the right side of a split form new links independent of the originals.
function renewLinks(state, clips) {
	const links = new Map();
	for (const clip of clips) {
		if (!clip.link) continue;
		if (!links.has(clip.link)) links.set(clip.link, []);
		links.get(clip.link).push(clip);
	}
	for (const members of links.values()) {
		if (members.length === 1) delete members[0].link;
		else {
			const link = state.nextId++;
			for (const clip of members) clip.link = link;
		}
	}
}

export function removeClips(state, ids) {
	ids = linkedIds(state, ids);
	state.clips = state.clips.filter((clip) => !ids.has(clip.id));
}

// Moves clips by some seconds and tracks. They keep their arrangement, so the furthest one limits them all.
// Moving past the last track adds as many as it takes. Clips can begin before 0, which hides that part of them,
// but some seconds have to stay visible or they couldn't be moved back
export function moveClips(state, ids, seconds, rows, visible = 0.1) {
	ids = linkedIds(state, ids);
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

// Clips stay on the same bars and beats, so they're stretched to match
export function setTempo(state, bpm, visible = 0.1) {
	const ratio = state.bpm / bpm;
	state.bpm = bpm;
	for (const clip of state.clips) {
		const start = clip.start * ratio;
		changeStretch(clip, getStretch(clip) * ratio);
		// Like when moving them, clips which begin before 0 can't end up completely hidden
		clip.start = clip.start < 0 ? Math.max(start, Math.min(clip.start, Math.min(visible, clip.duration) - clip.duration)) : start;
	}
}

// How long a clip's contents are, including what it hides. Normally that's its recording, but images never end
export function getContentLength(state, clip) {
	return isStill(state, clip) ? Infinity : findById(state.groups, clip.group).duration;
}

// How much of that comes after the part a clip uses
function getHiddenEnd(state, clip) {
	return Math.max(0, getContentLength(state, clip) - getSourceEnd(clip));
}

// How much longer a clip could be made by trimming one of its ends, in the project's time
export function getSpare(state, clip, isStart) {
	if (isStill(state, clip)) return Infinity;
	return (isStart === Boolean(clip.reversed) ? getHiddenEnd(state, clip) : clip.offset) * getStretch(clip);
}

// Trimming reveals or hides more of the recording, without moving its sound
export function trimStart(state, clip, time) {
	const hidden = getSpare(state, clip, true);
	const start = clamp(time, Math.max(Math.min(0, clip.start), clip.start - hidden), clipEnd(clip) - MIN_DURATION);
	Object.assign(clip, getPart(clip, start, clipEnd(clip)));
}

export function trimEnd(state, clip, time) {
	const longest = clip.duration + getSpare(state, clip, false);
	const duration = clamp(Math.max(0, time) - clip.start, MIN_DURATION, longest);
	Object.assign(clip, getPart(clip, clip.start, clip.start + duration));
}

// Trim linked edges by the same distance, limited by the shortest available handle. Ripple edits can stretch them instead
export function trimLinked(state, held, time, isStart, { isRipple = false, allTracks = false, isStretching = false } = {}) {
	const members = getLinked(state, held);
	const edge = (clip) => getEdge(clip, isStart);
	const trim = isStretching ? (state, clip, time) => stretchTo(clip, time, isStart) : isStart ? trimStart : trimEnd;
	if (members.length === 1) {
		if (isRipple) rippleEdit(state, held, time, isStart, { allTracks, isStretching });
		else trim(state, held, time);
		return;
	}
	let delta = time - edge(held);
	for (const clip of members) {
		const copy = { ...clip };
		trim(state, copy, edge(clip) + delta);
		delta = edge(copy) - edge(clip);
	}
	if (isRipple && allTracks) {
		// Apply the ripple once to the other tracks. Linked clips get the same trim at their own edges.
		state.clips = state.clips.filter((clip) => clip === held || !members.includes(clip));
		rippleEdit(state, held, edge(held) + delta, isStart, { allTracks: true, isStretching });
		for (const clip of members) {
			if (clip === held) continue;
			const start = clip.start;
			trim(state, clip, edge(clip) + delta);
			clip.start = start;
			state.clips.push(clip);
		}
		return;
	}
	for (const clip of members) {
		if (isRipple) rippleEdit(state, clip, edge(clip) + delta, isStart, { isStretching });
		else trim(state, clip, edge(clip) + delta);
	}
}

// Moves one end of a clip to a time along with its sound, while the other end stays still. So the sound is hidden or revealed at the end which
// stays, as far as its recording goes. Linked clips move by the same distance
export function trimWithSound(state, held, time, isStart) {
	const members = getLinked(state, held);
	const toLonger = (distance) => isStart ? -distance : distance;
	const longer = members.reduce((longer, clip) => {
		const room = isStart ? clip.start - Math.min(0, clip.start) : Infinity; // Like trimming, this can't hide more of it before 0
		return clamp(longer, MIN_DURATION - clip.duration, Math.min(room, getSpare(state, clip, !isStart)));
	}, toLonger(time - getEdge(held, isStart)));
	for (const clip of members) {
		const { start } = clip;
		const end = clipEnd(clip);
		Object.assign(clip, isStart ? getPart(clip, start, end + longer) : getPart(clip, start - longer, end));
		clip.start = isStart ? start - longer : start;
	}
}

// Whether trimming to a time would do anything. It can also reveal more, but not from past the other end
export function canTrim(state, clip, time, isStart) {
	if (isStart ? time >= clipEnd(clip) : time <= clip.start) return false;
	const trimmed = Object.assign({}, clip);
	(isStart ? trimStart : trimEnd)(state, trimmed, time);
	return Math.abs(trimmed.duration - clip.duration) > 1e-6;
}

/* Stretching keeps the same part of the recording, and changes how long it takes. It never changes the pitch */

export const SHORTEST_STRETCH = 0.1;
export const LONGEST_STRETCH = 10;
export const WIDEST_SHIFT = 16; // Ratio of the pitch or formants, up or down. This is four octaves

// Undoing a change by hand can leave a tiny difference, which would still have to be processed
function setRatio(clip, name, value) {
	if (Math.abs(value - 1) < 1e-6) delete clip[name];
	else clip[name] = value;
}

// Clips can be given the same value, or a function which takes what each has now and returns the new one. That keeps them different
function getNew(value, before) {
	return typeof value === "function" ? value(before) : value;
}

// The start stays where it is
export function changeStretch(clip, stretch) {
	const length = clip.duration / getStretch(clip);
	setRatio(clip, "stretch", clamp(stretch, Math.max(SHORTEST_STRETCH, Math.min(1, MIN_DURATION / length)), LONGEST_STRETCH));
	clip.duration = length * getStretch(clip);
}

// Moves one end of a clip to a time, as close as its stretch can get
function stretchTo(clip, time, isStart) {
	const end = clipEnd(clip);
	changeStretch(clip, getStretch(clip) * Math.max(0, isStart ? end - time : time - clip.start) / clip.duration);
	if (isStart) clip.start = end - clip.duration;
}

// Uses another part of the recording, stretched to fill the same time on the timeline
export function setSource(clip, start, end) {
	clip.offset = start;
	setRatio(clip, "stretch", clip.duration / (end - start));
}

// Gives clips a new stretch. Those which touch, or are from the same sentence, still follow each other afterwards
export function stretchClips(state, ids, stretch) {
	ids = linkedIds(state, ids);
	const last = new Map(); // The clip before on each track, with where it used to end
	for (const clip of state.clips.filter((clip) => ids.has(clip.id)).sort((a, b) => a.start - b.start)) {
		const before = last.get(clip.track);
		last.set(clip.track, { clip: clip, end: clipEnd(clip) });
		const gap = before ? clip.start - before.end : 0;
		const isFollowing = before && (Math.abs(gap) < TOUCHING || (clip.sentence && clip.sentence === before.clip.sentence));
		if (isFollowing) clip.start = clipEnd(before.clip) + gap;
		changeStretch(clip, getNew(stretch, getStretch(clip)));
	}
}

// Stretches a clip so one end reaches a time, and the other stays still. Linked clips stretch by the same ratio from the same place
export function stretchEdge(state, held, time, isStart) {
	const members = getLinked(state, held);
	const still = getEdge(held, !isStart);
	const limits = members.map((clip) => [SHORTEST_STRETCH / getStretch(clip), LONGEST_STRETCH / getStretch(clip)]);
	// Like trimming, this can't hide more of it before 0
	const reached = isStart ? Math.max(Math.min(0, held.start), time) : time;
	const ratio = clamp((isStart ? still - reached : reached - still) / held.duration, Math.max(...limits.map(([low]) => low), MIN_DURATION / Math.min(...members.map((clip) => clip.duration))), Math.min(...limits.map(([, high]) => high)));
	for (const clip of members) {
		const start = still + (clip.start - still) * ratio;
		changeStretch(clip, getStretch(clip) * ratio);
		clip.start = start;
	}
}

// The pitch is a ratio, so 2 is an octave up
export function shiftPitch(state, ids, pitch) {
	for (const clip of state.clips) {
		if (ids.has(clip.id)) setRatio(clip, "pitch", clamp(getNew(pitch, getSound(clip).pitch), 1 / WIDEST_SHIFT, WIDEST_SHIFT));
	}
}

// Moves the resonances of the voice without changing the pitch, so 2 sounds like a throat half as long
export function shiftFormants(state, ids, formants) {
	for (const clip of state.clips) {
		if (ids.has(clip.id)) setRatio(clip, "formants", clamp(getNew(formants, getSound(clip).formants), 1 / WIDEST_SHIFT, WIDEST_SHIFT));
	}
}

// How peaks are joined, as "blend" or "window"
export function setSoundOption(state, ids, name, value) {
	for (const clip of state.clips) {
		if (!ids.has(clip.id)) continue;
		if (value === renderDefaults[name]) delete clip[name];
		else clip[name] = value;
	}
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
		clip.offset = clamp(clip.offset + (clip.reversed ? seconds : -seconds) / getStretch(clip), 0, clip.offset + getHiddenEnd(state, clip));
	}
}

// Stretches the recording inside clips, which stay where they are. One end of each keeps its sound, and the rest spreads out from there. Each stops at the
// limits of its stretch, and where speeding up would need more than its recording has. Linked clips stop together
export function stretchInside(state, ids, ratio, isStartStill) {
	const clips = state.clips.filter((clip) => ids.has(clip.id));
	const getLimits = (clip) => {
		const sourceEnd = getSourceEnd(clip);
		const isOffsetStill = isStartStill !== Boolean(clip.reversed);
		const room = isOffsetStill ? sourceEnd + getHiddenEnd(state, clip) - clip.offset : sourceEnd;
		const stretch = getStretch(clip);
		const low = Math.min(1, Math.max(SHORTEST_STRETCH / stretch, clip.duration / stretch / room));
		return { clip, sourceEnd, isOffsetStill, low: low, high: Math.max(1, LONGEST_STRETCH / stretch) };
	};
	const limits = clips.map(getLimits);
	for (const { clip, sourceEnd, isOffsetStill } of limits) {
		const together = limits.filter((other) => other.clip === clip || (clip.link && other.clip.link === clip.link));
		const used = clamp(ratio, Math.max(...together.map(({ low }) => low)), Math.min(...together.map(({ high }) => high)));
		setRatio(clip, "stretch", clamp(getStretch(clip) * used, SHORTEST_STRETCH, LONGEST_STRETCH));
		if (!isOffsetStill) clip.offset = Math.max(0, sourceEnd - clip.duration / getStretch(clip));
	}
}

export function canSplit(clip, time) {
	return time - clip.start >= MIN_DURATION && clipEnd(clip) - time >= MIN_DURATION;
}

// Returns the new right halves
export function splitClips(state, ids, time) {
	ids = linkedIds(state, ids);
	const halves = [];
	for (const clip of state.clips) {
		if (!ids.has(clip.id) || !canSplit(clip, time)) continue;
		halves.push(dropFades(Object.assign({}, clip, { id: state.nextId++ }, getPart(clip, time, clipEnd(clip))), { hasEnd: true }));
		dropFades(Object.assign(clip, getPart(clip, clip.start, time)), { hasStart: true });
	}
	const splitLinks = new Set(halves.map((clip) => clip.link).filter(Boolean));
	const right = state.clips.filter((clip) => splitLinks.has(clip.link) && clip.start >= time);
	renewLinks(state, [...halves, ...right]);
	state.clips.push(...halves);
	if (splitLinks.size) dropSingleLinks(state.clips);
	return halves;
}

// Splits clips at both ends of a range, so the parts inside can be changed by themselves. Returns those parts. "split" is for splitting sentences as well
export function detachRange(state, ids, range, split = splitClips) {
	const tracks = getRangeTracks(state, range);
	const inside = linkedIds(state, new Set(state.clips.filter((clip) => ids.has(clip.id) && tracks.includes(clip.track)).map((clip) => clip.id)));
	for (const time of [range.start, range.end]) {
		for (const half of split(state, inside, time)) inside.add(half.id);
	}
	// Splitting doesn't leave pieces which are too short, so the ends can be off by that much
	return state.clips.filter((clip) => inside.has(clip.id) && clip.start > range.start - MIN_DURATION && clipEnd(clip) < range.end + MIN_DURATION);
}

// The sentences which have all of their clips in a list. Part of a sentence can't be edited as one, so its copies are ordinary clips
function getWholeSentences(state, clips) {
	const ids = new Set(clips.map((clip) => clip.id));
	const missing = new Set(state.clips.filter((clip) => clip.sentence && !ids.has(clip.id)).map((clip) => clip.sentence));
	const used = new Set(clips.map((clip) => clip.sentence));
	return state.sentences.filter(({ id }) => used.has(id) && !missing.has(id));
}

// Copied clips get a sentence of their own, so changing it leaves the original alone
function renewSentences(state, clips, sentences) {
	const copies = new Map(sentences.map((sentence) => [sentence.id, { ...structuredClone(sentence), id: state.nextId++ }]));
	state.sentences.push(...copies.values());
	for (const clip of clips) {
		const copy = copies.get(clip.sentence);
		if (copy) {
			clip.sentence = copy.id;
		} else {
			delete clip.sentence;
			delete clip.parts;
		}
	}
}

// Puts copies in at a time, on the tracks they came from if those still exist. Returns the new clips
export function pasteClips(state, copies, time, sentences = getWholeSentences(state, copies)) {
	const usable = copies.filter((copy) => findById(state.groups, copy.group));
	if (usable.length === 0) return [];
	const first = Math.min(...usable.map((copy) => copy.start));
	if (state.tracks.length === 0) addTrack(state);
	const pasted = usable.map(function(copy) {
		const track = findById(state.tracks, copy.track) || state.tracks[0];
		return Object.assign({}, copy, { id: state.nextId++, track: track.id, start: copy.start - first + time });
	});
	keepBoundaries(pasted, state);
	renewLinks(state, pasted);
	renewSentences(state, pasted, sentences);
	state.clips.push(...pasted);
	return pasted;
}

// Remembers clips along with what they need to be pasted into any project, where the same IDs can mean other things.
// The top is the row which lands on the track they're pasted onto, normally the highest clip's
export function copyClips(state, clips, top = null) {
	const used = new Set(clips.map((clip) => clip.group));
	const rows = clips.map((clip) => state.tracks.findIndex((track) => track.id === clip.track));
	return structuredClone({
		nextId: state.nextId,
		clips: clips,
		rows: rows.map((row) => row - Math.min(top ?? Infinity, ...rows)),
		groups: state.groups.filter((group) => used.has(group.id)),
		sentences: getWholeSentences(state, clips)
	});
}

// Pastes copied clips from a row downwards, bringing their recordings. They keep their arrangement, adding tracks if
// there aren't enough. Returns the new clips
export function pasteOnRow(state, { clips, rows, groups, sentences = [] }, time, row) {
	const groupIds = new Map();
	const copies = clips.map(function(clip, i) {
		const group = useGroup(state, findById(groups, clip.group));
		groupIds.set(clip.group, group.id);
		while (state.tracks.length <= row + rows[i]) addTrack(state);
		return Object.assign({}, clip, { group: group.id, track: state.tracks[row + rows[i]].id });
	});
	return pasteClips(state, copies, time, sentences.map((sentence) => ({
		...sentence, words: sentence.words.map((word) => ({ ...word, parts: word.parts.map((part) => ({ ...part, group: groupIds.get(part.group) ?? null })) }))
	})));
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

// Ranges are { top, bottom, start, end }, where the top and bottom are rows. They can include rows with no track yet. Selected notes can be on tracks which
// aren't beside each other, so those ranges have a list of their IDs instead, as "tracks"
export function getRangeTracks(state, { top, bottom, tracks }) {
	return tracks || state.tracks.slice(top, bottom + 1).map((track) => track.id);
}

// A range reaches linked clips on other tracks without affecting their neighbours.
function rangeIds(state, range) {
	const tracks = getRangeTracks(state, range);
	return linkedIds(state, new Set(state.clips.filter((clip) => tracks.includes(clip.track) &&
		clip.start < range.end && clipEnd(clip) > range.start).map((clip) => clip.id)));
}

// Copies of the clips in a range, trimmed to fit inside it
export function getRangeClips(state, range) {
	const { start, end } = range;
	const ids = rangeIds(state, range);
	return state.clips.filter((clip) => ids.has(clip.id)).map(function(clip) {
		return dropFades(Object.assign({}, clip, getPart(clip, Math.max(start, clip.start), Math.min(end, clipEnd(clip)))), { hasStart: clip.start >= start, hasEnd: clipEnd(clip) <= end });
	}).filter((clip) => clip.duration >= MIN_DURATION);
}

// Cuts a range of time out of the clips on its tracks, leaving a gap. Nothing else moves.
// Clips only hide what was cut, so trimming can bring it back. Some clips can be kept as they are
export function cutRange(state, range, kept = []) {
	const ids = rangeIds(state, range);
	for (const clip of kept) ids.delete(clip.id);
	cutClips(state, ids, range);
}

// The same, but for clips with these IDs
export function cutClips(state, ids, { start, end }) {
	const clips = [];
	const right = [];
	for (const clip of state.clips) {
		if (!ids.has(clip.id) || clipEnd(clip) <= start || clip.start >= end) {
			clips.push(clip);
			continue;
		}
		const before = start - clip.start;
		const after = clipEnd(clip) - end;
		// Anything left entirely before 0 couldn't be reached again
		const keepsLeft = before >= MIN_DURATION && start > 0;
		if (after >= MIN_DURATION) {
			const tail = dropFades(Object.assign({}, clip, { id: keepsLeft ? state.nextId++ : clip.id }, getPart(clip, end, clipEnd(clip))), { hasEnd: true });
			clips.push(tail);
			if (tail.link) right.push(tail);
		}
		if (keepsLeft) {
			clips.push(dropFades(Object.assign(clip, getPart(clip, clip.start, start)), { hasStart: true }));
		}
	}
	const leftLinks = new Set(clips.filter((clip) => clip.link && clipEnd(clip) <= start + 1e-6).map((clip) => clip.link));
	renewLinks(state, right.filter((clip) => leftLinks.has(clip.link)));
	dropSingleLinks(clips);
	state.clips = clips;
}

// The time where a clip might have landed on others, as a list of { start, end }. That's all of it if it's new or was moved, or only what it
// gained if its length changed, as it might already overlap something at its other end
function findLanded(clip, old) {
	const [start, end] = [clip.start, clipEnd(clip)];
	if (!old || old.track !== clip.track) return [{ start, end }];
	if (Math.abs(clip.duration - old.duration) < SAME_TIME) return Math.abs(start - old.start) < SAME_TIME ? [] : [{ start, end }];
	return [{ start, end: Math.min(end, old.start) }, { start: Math.max(start, clipEnd(old)), end }].filter((span) => span.end - span.start > SAME_TIME);
}

// Cuts away what's underneath clips which were added, moved or made longer since an earlier state, on their tracks. They never cut each other.
// Like cutRange, this takes the same time from anything linked to what's cut, and trimming can bring back whatever wasn't completely covered
export function overwriteClips(state, before) {
	const old = new Map(before.clips.map((clip) => [clip.id, clip]));
	const landed = state.clips.map((clip) => ({ clip, spans: findLanded(clip, old.get(clip.id)) })).filter(({ spans }) => spans.length > 0);
	const kept = new Set(landed.map(({ clip }) => clip.id));
	for (const { clip: { track }, spans } of landed) {
		for (const span of spans) {
			// Rounding can make clips which only touch overlap slightly
			const isUnder = (clip) => clip.track === track && !kept.has(clip.id) && Math.min(span.end, clipEnd(clip)) - Math.max(span.start, clip.start) >= MIN_DURATION;
			const ids = linkedIds(state, new Set(state.clips.filter(isUnder).map((clip) => clip.id)));
			for (const id of kept) ids.delete(id);
			if (ids.size > 0) cutClips(state, ids, span);
		}
	}
}

/* Ripple edits also move later clips, to fill the space which was left or make room for more. With every track, they act
   as if the whole project was one tape: time is cut out or added everywhere, through any clips which are there. Otherwise
   only the edited tracks change, and only clips which are being edited get cut */

// Moves clips back to fill spans of time, which are { start, end }. Anything still there keeps its part of the time,
// so this never makes clips overlap
export function closeSpans(state, trackId, spans) {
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
// Some clips can be kept as they are, if they've been changed already
export function cutTime(state, spans, kept = []) {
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
			if (!kept.includes(clip) && clip.start >= end - 1e-6) clip.start = Math.max(start, clip.start - (end - start));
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
	ids = linkedIds(state, ids);
	const removed = state.clips.filter((clip) => ids.has(clip.id)).map((clip) => ({ clip: clip, start: clip.start, end: clipEnd(clip) }));
	removeClips(state, ids);
	closeRemoved(state, removed, allTracks);
}

// Deletes parts of clips, as a list of { id, start, end }, and the same time from any linked to them. Other clips which overlap them are left alone,
// unless every track ripples. Returns the clips which were cut out
export function removeParts(state, parts, isRipple = false, allTracks = false) {
	const removed = [];
	// The last first, as splitting gives whatever is after it another ID
	for (const { id, start, end } of [...parts].sort((a, b) => b.start - a.start)) {
		const clip = findById(state.clips, id);
		if (!clip) continue;
		const row = state.tracks.findIndex((track) => track.id === clip.track);
		const pieces = detachRange(state, new Set([id]), { top: row, bottom: row, start: start, end: end });
		state.clips = state.clips.filter((other) => !pieces.includes(other));
		removed.push(...pieces.map((piece) => ({ clip: piece, start: piece.start, end: clipEnd(piece) })));
	}
	dropSingleLinks(state.clips);
	if (isRipple) closeRemoved(state, removed, allTracks);
	return removed.map(({ clip }) => clip);
}

// Copies parts of clips, for pasteOnRow. They're cut out of another copy of the project, so it's always what removeParts would take
export function copyParts(state, parts) {
	const copy = structuredClone(state);
	return copyClips(copy, removeParts(copy, parts));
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
	const tracks = new Set(getRangeTracks(state, range));
	for (const clip of getRangeClips(state, range)) tracks.add(clip.track);
	cutRange(state, range);
	for (const track of tracks) {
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

// Trims, extends or stretches one end of a clip, and moves everything after it to match. Trimming the start changes
// what the clip begins with, but leaves it where it is
export function rippleEdit(state, clip, time, isStart, { allTracks = false, isStretching = false } = {}) {
	const [start, end] = [clip.start, clipEnd(clip)];
	if (isStretching) {
		stretchTo(clip, time, isStart);
	} else if (isStart) {
		const hidden = getSpare(state, clip, true);
		Object.assign(clip, getPart(clip, clamp(time, start - hidden, end - MIN_DURATION), end));
	} else {
		trimEnd(state, clip, time);
	}
	const added = clip.duration - (end - start);
	if (allTracks) {
		if (added < 0) {
			cutTime(state, [isStart ? { start: start, end: clip.start } : { start: clipEnd(clip), end: end }], [clip]);
		} else if (added > 0) {
			insertTime(state, new Set(state.tracks.map((track) => track.id)), isStart ? start : end, added, [clip]);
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
// Some clips can be kept as they are
export function insertTime(state, tracks, time, duration, kept = []) {
	const ids = linkedIds(state, new Set(state.clips.filter((clip) => !kept.includes(clip) && tracks.has(clip.track) && clipEnd(clip) > time).map((clip) => clip.id)));
	for (const half of splitClips(state, ids, time)) ids.add(half.id);
	for (const clip of state.clips) {
		if (!kept.includes(clip) && ids.has(clip.id) && clip.start > time - MIN_DURATION) clip.start += duration;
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

export function ripplePasteClips(state, copies, time, allTracks = false, sentences = undefined) {
	insertTime(state, new Set(allTracks ? state.tracks.map((track) => track.id) : copies.map((copy) => copy.track)), time, getSpan(copies));
	return pasteClips(state, copies, time, sentences);
}

// Copies the part of each clip inside a range to straight after it, including any silence at its ends. Rippling makes room for all of it. Returns the new clips
export function duplicateRange(state, range, isRipple = false, allTracks = false) {
	const copies = getRangeClips(state, range);
	if (copies.length === 0) return [];
	if (isRipple) {
		const tracks = allTracks ? state.tracks.map((track) => track.id) : [...getRangeTracks(state, range), ...copies.map((copy) => copy.track)];
		insertTime(state, new Set(tracks), range.end, range.end - range.start);
	}
	return pasteClips(state, copies, range.end + Math.min(...copies.map((copy) => copy.start)) - range.start);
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
