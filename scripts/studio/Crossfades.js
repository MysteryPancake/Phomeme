// Fades between clips which overlap on the same track, and between those which touch in a sentence. Where both have a voice, their peaks are lined up first, see scripts/psola/Joins.js.
// The sound of each fade is made when it's played or drawn, and remembered

import { clipEnd, canRenderTogether, getStretch, getSpare, soundKey, MIN_DURATION, SILENT, toRecordingTime, trimLinked } from "./Clips.js";
import { touches } from "./ClipJoins.js";
import { hasJoinedEnds } from "./Neighbours.js";
import { findReach, LOWEST_PITCH, PitchLines } from "./PitchLines.js";
import { recall } from "./Remembered.js";
import { readFades, USUAL_SETTINGS } from "./Sentences.js";
import { findRuns } from "./Shifter.js";
import { alignVoices } from "../psola/Joins.js";

export const MARGIN = 0.05; // Seconds to read on both sides of a fade, which is as far as the grains on its edges reach
const SHORTEST = 0.001; // Seconds for a fade to be worth having
const SOFTENED = 0.003; // Seconds to fade the ends of clips for. Long enough to stop them popping, but too short to hear
const NEARBY = 0.5; // Seconds beside a fade which should be searched for peaks before it's dragged there
const AHEAD = 2; // Seconds to search once they haven't been
export const USUAL_MATCH = 0.4; // How alike two clips are, before they've been lined up. This sets the shape of their fade, see getGains
const LIMIT = 256 * 1024 * 1024; // Bytes of fades to remember

// If the second clip carries straight on from the first, so there's nothing to hide
function isSameSound(first, second) {
	return canRenderTogether(first, second) && soundKey(first) === soundKey(second);
}

// Clips which touch can only fade by using some of the recording they hide. "lead" is how much earlier than its start the second clip is heard, and
// "tail" is how much later than its end the first one is. Until the user changes them, joined clips have the same amount of each, and others have none.
// getFade is from readFades in Sentences.js. It has no length if they're cut, and it's null if there's nothing to hide
function findJoin(state, first, second, getFade) {
	if (isSameSound(first, second)) return null;
	const [tailSpare, leadSpare] = [getSpare(state, first, false), getSpare(state, second, true)];
	// They can be from different sentences, if one was split where its recording carries on
	const fade = first.sentence && second.sentence ? getFade(first, second) : USUAL_SETTINGS.fade;
	const usual = hasJoinedEnds(first, second) ? Math.min(fade / 2, first.duration / 2, second.duration / 2, tailSpare, leadSpare) : 0;
	const lead = Math.min(second.lead ?? usual, leadSpare, first.duration);
	const tail = Math.min(first.tail ?? usual, tailSpare, second.duration);
	return { first: first, second: second, start: second.start - lead, end: second.start + tail, isJoin: true };
}

// Clips which fade in or out by themselves, wherever they don't fade into another one
function findOwnFades(clips, edges) {
	const fades = [];
	for (const clip of clips) {
		const { before, after } = edges.get(clip.id) || {};
		let start = before ? before.end : clip.start;
		const end = after ? after.start : clipEnd(clip);
		if (!before && clip.fadeIn) {
			const fade = { first: null, second: clip, start: start, end: Math.min(end, start + clip.fadeIn), ...(clip.fadeInMiddle === undefined ? {} : { middle: clip.fadeInMiddle }) };
			if (fade.end - fade.start >= SHORTEST) fades.push(fade);
			start = Math.max(start, fade.end);
		}
		if (!after && clip.fadeOut) {
			const fade = { first: clip, second: null, start: Math.max(start, end - clip.fadeOut), end: end, ...(clip.fadeOutMiddle === undefined ? {} : { middle: clip.fadeOutMiddle }) };
			if (fade.end - fade.start >= SHORTEST) fades.push(fade);
		}
	}
	return fades;
}

// Every fade between two clips, and the cuts where others touch. Cuts are like joins which are too short to hear
function findMeetings(state) {
	const groups = new Map(state.groups.map((group) => [group.id, group.files.audio]));
	const clips = state.clips.filter((clip) => groups.get(clip.group) && (!clip.kind || clip.kind === "audio") && clip.volume > SILENT);
	const getFade = readFades(state);
	const last = new Map(); // By track, as { clip, fade }. The fade is how that clip began
	const [fades, cuts] = [[], []];
	for (const clip of clips.sort((a, b) => a.start - b.start || b.duration - a.duration)) {
		const before = last.get(clip.track);
		if (before && clipEnd(clip) <= clipEnd(before.clip)) continue;
		let fade = before && touches(before.clip, clip) ? findJoin(state, before.clip, clip, getFade) : before && clip.start < clipEnd(before.clip) ? { first: before.clip, second: clip, start: clip.start, end: clipEnd(before.clip) } : null;
		if (fade && fade.isJoin && fade.end - fade.start < SHORTEST) {
			cuts.push(fade);
			fade = null;
		}
		if (fade) {
			const { fade: earlier } = before;
			if (earlier && earlier.end > fade.start) earlier.end = fade.start = (earlier.end + fade.start) / 2;
			if (clip.fadeInMiddle !== undefined) fade.middle = clip.fadeInMiddle;
			fades.push(fade);
		}
		last.set(clip.track, { clip: clip, fade: fade });
	}
	return { clips, fades, cuts };
}

// Every fade, as { first, second, start, end, isJoin }, which are two clips and times in the project. Joins reach past the ends of their clips. Silent clips don't fade others.
// A clip which is completely inside another one just plays on top of it, as there's nothing to fade to. Only two clips ever fade at once,
// so if three overlap, the time they share is split between the two fades.
// A clip can also fade in or out by itself, which only has the second or the first. "middle" is the volume halfway through, if the user chose it.
// For two clips it's the volume of the second
export function findFades(state) {
	return recall(state, findAllFades);
}

function findAllFades(state) {
	const { clips, fades } = findMeetings(state);
	return [...fades, ...findOwnFades(clips, findEdges(fades))];
}

// Makes an edit to some clips which would change how long they usually fade into others for, such as taking them out of a sentence, without changing how they sound
export function keepFades(state, clips, edit) {
	const ids = new Set(clips.map(({ id }) => id));
	const find = () => {
		const { fades, cuts } = findMeetings(state);
		return [...fades, ...cuts].filter(({ first, second, isJoin }) => isJoin && (ids.has(first.id) || ids.has(second.id)));
	};
	const describe = (joins) => joins.map(({ first, second, start, end }) => [first.id, second.id, start, end].join()).sort().join(" ");
	const before = find();
	edit();
	if (describe(find()) === describe(before)) return;
	for (const { first, second, start, end } of before) {
		first.tail = Math.max(0, end - second.start);
		second.lead = Math.max(0, second.start - start);
	}
}

// How each clip begins and ends, as { before, after } by clip ID. Both are fades, and those which just begin or end don't have them
export function findEdges(fades) {
	const edges = new Map();
	const add = (clip, name, fade) => edges.set(clip.id, { ...edges.get(clip.id), [name]: fade });
	for (const fade of fades) {
		if (fade.first) add(fade.first, "after", fade);
		if (fade.second) add(fade.second, "before", fade);
	}
	return edges;
}

/* Softened ends. Starting or stopping in the middle of a sound pops, so the ends of clips get a tiny fade which isn't shown */

// Which ends of clips need softening, as { start, end } by clip ID. That includes the real start and end of a recording, as those can be in the middle of a sound too.
// Ends which already fade don't need it. Clips which carry straight on from each other don't either, so splitting one changes nothing until a piece is moved or changed
export function findPops(state, edges) {
	const groups = new Map(state.groups.map((group) => [group.id, group]));
	const getPlace = (clip, time) => `${clip.track} ${time}`;
	const toSteps = (time) => Math.round(time * 1000);
	const starting = new Map(); // By track and millisecond
	for (const clip of state.clips) {
		const place = getPlace(clip, toSteps(clip.start));
		if (starting.has(place)) starting.get(place).push(clip);
		else starting.set(place, [clip]);
	}
	const [isCarrying, isCarried] = [new Set(), new Set()];
	for (const clip of state.clips) {
		const end = clipEnd(clip);
		const nearby = [-1, 0, 1].flatMap((step) => starting.get(getPlace(clip, toSteps(end) + step)) || []);
		const next = nearby.find((next) => next !== clip && Math.abs(next.start - end) < 1e-6 && next.volume === clip.volume && next.pan === clip.pan && isSameSound(clip, next));
		if (!next) continue;
		isCarrying.add(clip.id);
		isCarried.add(next.id);
	}
	return new Map(state.clips.filter((clip) => groups.has(clip.group)).map((clip) => {
		const { before, after } = edges.get(clip.id) || {};
		return [clip.id, {
			start: !before && !isCarried.has(clip.id),
			end: !after && !isCarrying.has(clip.id)
		}];
	}));
}

// How many samples to soften each end of a clip for. Short clips use up to half of their length for each end
export function getSoftened(length, rate) {
	return Math.min(Math.round(SOFTENED * rate), Math.floor(length / 2));
}

// Some of a sound from getClipSound which fades in or out
export function softenEnd({ buffer, isBackwards }, position, length, isStart) {
	const softened = new AudioBuffer({ numberOfChannels: buffer.numberOfChannels, length: length, sampleRate: buffer.sampleRate });
	crop(buffer, position, length, isBackwards).forEach((samples, channel) => {
		for (let i = 0; i < length; i++) samples[i] *= getFall((isStart ? length - i - 0.5 : i + 0.5) / length, 0.5);
		softened.copyToChannel(samples, channel);
	});
	return softened;
}

// When a clip can be heard, as { start, end }, which is slightly longer than the clip if it has joins
export function getReach(clip, edges) {
	const { before, after } = edges.get(clip.id) || {};
	return { start: before && before.isJoin ? before.start : clip.start, end: after && after.isJoin ? after.end : clipEnd(clip) };
}

// A curve from 1 to 0 which is at the middle halfway through. An even one is S-shaped. Higher ones get flatter before halfway and steeper after it, until the
// first half is completely flat, like in FL Studio. Lower ones are the same upside down. There's never a corner where the halves meet
function getFall(progress, middle) {
	if (middle < 0.5) return 1 - getFall(1 - progress, 1 - middle);
	const angle = (progress < 0.5 ? progress : progress - 0.5) * Math.PI;
	if (progress < 0.5) return 1 - (1 - middle) * (1 - Math.cos(angle));
	const late = (middle * 2 - 1) / middle; // How much of the second half waits before falling, which makes the slopes match
	return middle * ((1 - late) * (1 - Math.sin(angle)) + late * Math.cos(angle));
}

// The volumes of both sides of a fade, where progress goes from 0 to 1. The match is how alike two clips are, from 0 to 1, or null if only one clip is fading.
// The middle is how loud it is halfway through. With two clips that's the second, and the first makes up the rest, so the total never gets louder or quieter.
// The same sound gets volumes which add up to 1, and unrelated ones get powers which do
export function getGains(progress, middle, match = null) {
	const limited = Math.max(0, Math.min(1, progress));
	if (match === null) return [getFall(limited, middle), getFall(1 - limited, middle)];
	const second = getMix(limited, middle, match);
	const first = 1 - second;
	const level = Math.sqrt(first * first + second * second + 2 * match * first * second);
	return [first / level, second / level];
}

// How much of the mix is the second clip, from 0 to 1. The pitch of two voices follows this, see createFade
export function getMix(progress, middle, match) {
	return getFall(1 - Math.max(0, Math.min(1, progress)), getShare(middle, match));
}

// How much of the mix the second clip has to be halfway through for its volume to end up at the middle, which undoes the level above
function getShare(middle, match) {
	if (middle <= 0) return 0;
	const ratio = Math.sqrt(Math.max(0, match * match - 1 + 1 / (middle * middle))) - match; // The first clip compared to the second
	return 1 / (1 + Math.max(0, ratio));
}

// The middle where two sounds are equally loud, without changing the total. The same sound would get louder in the middle of
// an equal power fade, and unrelated ones would get quieter if the volumes added up to 1.
// It's from "Signal-Matched Power-Complementary Cross-Fading and Dry-Wet Mixing" by Fink, Holters and Zolzer
export function getNaturalMiddle(match) {
	if (match === null) return 0.5; // A clip fading by itself
	return 1 / Math.sqrt(2 + 2 * match);
}

/* Changing fades. The start of a clip has the corner where it finishes fading in, and the end has the one where it starts fading out */

export const LOWEST_MIDDLE = 0;
export const HIGHEST_MIDDLE = 1;

// Some clips fade unless they have a length of 0, so that's kept
function setLength(clip, name, length, isUsual = false) {
	if (length < SHORTEST && !isUsual) delete clip[name];
	else clip[name] = length < SHORTEST ? 0 : length;
}

// Moves a corner to a time. Where clips overlap it's also the edge of the other clip, so that's trimmed. Where they touch, more or less of what the other
// clip hides is used instead. Otherwise the clip fades by itself
export function moveFade(state, id, isStart, time) {
	const clip = state.clips.find((clip) => clip.id === id);
	const { before, after } = findEdges(findFades(state)).get(id) || {};
	const fade = isStart ? before : after;
	const other = fade && (isStart ? fade.first : fade.second);
	if (other && !fade.isJoin) {
		const limited = isStart ? Math.max(clip.start, Math.min(clipEnd(clip) - MIN_DURATION, time)) : Math.min(clipEnd(clip), Math.max(clip.start + MIN_DURATION, time));
		trimLinked(state, other, limited, !isStart);
		return;
	}
	const beside = other || state.clips.find((next) => next.volume > SILENT && (isStart ? touches(next, clip) : touches(clip, next)));
	const canJoin = beside && getSpare(state, beside, !isStart) >= SHORTEST &&
		(getStretch(clip) !== getStretch(beside) || !isSameSound(...(isStart ? [beside, clip] : [clip, beside])));
	const length = Math.min(clip.duration, Math.max(0, isStart ? time - clip.start : clipEnd(clip) - time));
	if (other || canJoin) setLength(beside, isStart ? "tail" : "lead", length, hasJoinedEnds(...(isStart ? [beside, clip] : [clip, beside])));
	else setLength(clip, isStart ? "fadeIn" : "fadeOut", length);
}

// Puts a corner back to where it is by itself
export function resetFade(state, id, isStart) {
	const clip = state.clips.find((clip) => clip.id === id);
	const { before, after } = findEdges(findFades(state)).get(id) || {};
	const fade = isStart ? before : after;
	if (!fade) return;
	const other = isStart ? fade.first : fade.second;
	if (other) delete other[isStart ? "tail" : "lead"];
	else delete clip[isStart ? "fadeIn" : "fadeOut"];
}

// How loud it is halfway through, which is the second clip if there are two. Leave it out to choose by how alike the clips are
export function setFadeMiddle(state, id, isStart, middle) {
	const { before, after } = findEdges(findFades(state)).get(id) || {};
	const fade = isStart ? before : after;
	if (!fade) return;
	// A fade between two clips belongs to the second
	const [clip, name] = fade.second ? [fade.second, "fadeInMiddle"] : [fade.first, "fadeOutMiddle"];
	if (middle === undefined) delete clip[name];
	else clip[name] = Math.max(LOWEST_MIDDLE, Math.min(HIGHEST_MIDDLE, middle));
}

// Where the corners at one end of some clips are, as a Map of their IDs to times
export function getCorners(state, ids, isStart) {
	const edges = findEdges(findFades(state));
	return new Map(state.clips.filter(({ id }) => ids.has(id)).map((clip) => {
		const { before, after } = edges.get(clip.id) || {};
		return [clip.id, isStart ? (before ? before.end : clip.start) : after ? after.start : clipEnd(clip)];
	}));
}

// Moves the same corner of several clips by the same distance, in seconds. The corners are where they were before, from getCorners
export function moveFades(state, corners, isStart, seconds) {
	for (const [id, time] of corners) {
		if (state.clips.some((clip) => clip.id === id)) moveFade(state, id, isStart, time + seconds);
	}
}

/* Changing how long two clips fade into each other for, without choosing a corner */

// Everywhere two clips fade into each other or could, as fades which also have how far they can reach, as { earliest, latest }. Those which are cut have no length.
// They can't reach into the fades on the other sides of their clips
export function findCrossfades(state) {
	const { fades, cuts } = findMeetings(state);
	const edges = findEdges(fades);
	return [...fades, ...cuts].map((fade) => {
		const { first, second, start, end, isJoin } = fade;
		const { before } = edges.get(first.id) || {};
		const { after } = edges.get(second.id) || {};
		const shortest = isJoin ? 0 : MIN_DURATION; // Trimming has to leave something of each clip
		const earliest = Math.max(first.start + shortest, second.start - getSpare(state, second, true), before ? before.end : 0);
		const latest = Math.min(clipEnd(second) - shortest, clipEnd(first) + getSpare(state, first, false), after ? after.start : Infinity);
		return { ...fade, earliest: Math.min(start, earliest), latest: Math.max(end, latest) };
	}).filter(({ earliest, latest }) => latest - earliest >= SHORTEST);
}

// The closest length a crossfade can have. Anything too short to hear is a cut
export function limitCrossfade({ earliest, latest }, length) {
	return length < SHORTEST ? 0 : Math.min(latest - earliest, length);
}

// The same crossfade in another state, as changing one beside it can change its limits
function findAgain(state, { first: { id }, second: { id: nextId } }) {
	return findCrossfades(state).find(({ first, second }) => first.id === id && second.id === nextId);
}

// It stays around the same place until either side can't go further. Clips which overlap are trimmed, and if they stop overlapping they meet in the middle. Those which
// touch stay where they are, and use more or less of what they hide, like in moveFade. The crossfade is from findCrossfades, and can be from an earlier state
export function resizeCrossfade(state, crossfade, length) {
	const fade = findAgain(state, crossfade);
	if (!fade) return;
	const { first, second, earliest, latest, isJoin } = fade;
	length = limitCrossfade(fade, length);
	let start = Math.max(earliest, Math.min(latest - length, (fade.start + fade.end - length) / 2));
	if (isJoin) start = Math.max(second.start - length, Math.min(second.start, start)); // Joins always have the edge inside them
	placeCrossfade(state, fade, start, start + length);
}

// Where a crossfade goes if its start or end is moved to a time and the other stays, as { start, end }
export function limitCrossfadeSide({ second, start, end, earliest, latest, isJoin }, isStart, time) {
	if (isStart) {
		const last = isJoin ? second.start : end;
		const moved = Math.max(earliest, Math.min(last, time));
		return { start: end - moved < SHORTEST ? last : moved, end: end };
	}
	const first = isJoin ? second.start : start;
	const moved = Math.min(latest, Math.max(first, time));
	return { start: start, end: moved - start < SHORTEST ? first : moved };
}

// Moves the start or end of a crossfade to a time, or as close as it can go. The crossfade can be from an earlier state, like in resizeCrossfade
export function moveCrossfadeSide(state, crossfade, isStart, time) {
	const fade = findAgain(state, crossfade);
	if (!fade) return;
	const { start, end } = limitCrossfadeSide(fade, isStart, time);
	placeCrossfade(state, fade, start, end);
}

// Makes a crossfade start and end at times within its limits. Clips which overlap are trimmed to there
function placeCrossfade(state, { first: { id }, second: { id: nextId }, isJoin }, start, end) {
	const [first, second] = [id, nextId].map((id) => state.clips.find((clip) => clip.id === id));
	if (!first || !second) return;
	if (!isJoin) {
		trimLinked(state, first, end, false);
		trimLinked(state, second, start, true);
		if (end > start) return;
	}
	const isUsual = hasJoinedEnds(first, second);
	setLength(first, "tail", isJoin ? end - second.start : 0, isUsual);
	setLength(second, "lead", isJoin ? second.start - start : 0, isUsual);
}

// Clips which touch go back to how they usually meet. There's nothing to go back to where they overlap
export function resetCrossfade(state, { first, second }) {
	const [before, after] = [first, second].map(({ id }) => state.clips.find((clip) => clip.id === id));
	if (before) delete before.tail;
	if (after) delete after.lead;
}

// How long clips which were cut should fade for, or null if they go back to how they usually meet
export function getUsualLength({ first, second }) {
	return hasJoinedEnds(first, second) ? null : USUAL_SETTINGS.fade;
}

// Moves the middle of several fades by the same amount. The middles are where they were, by the IDs of clips
export function moveFadeMiddles(state, middles, isStart, amount) {
	for (const [id, middle] of middles) setFadeMiddle(state, id, isStart, middle + amount);
}

// The middle counts the most, as that's where both are heard
function findMatch(first, second) {
	const { length } = first[0];
	const mix = (channels, i) => channels.reduce((total, samples) => total + samples[i], 0) / channels.length;
	let [both, firstPower, secondPower] = [0, 0, 0];
	for (let i = 0; i < length; i++) {
		const weight = (i + 0.5) * (length - i - 0.5);
		const [a, b] = [mix(first, i), mix(second, i)];
		both += weight * a * b;
		firstPower += weight * a * a;
		secondPower += weight * b * b;
	}
	return firstPower > 0 && secondPower > 0 ? Math.max(0, Math.min(1, both / Math.sqrt(firstPower * secondPower))) : 0;
}

// Browsers can't play backwards, so reversed clips need a reversed copy of what they play. They're remembered by recording, as lists of { first, last, reversed }.
// Those used longest ago are first, and they're forgotten along with the recording
const reversedParts = new WeakMap();

// Some of a recording backwards, as { buffer, position }, where the position counts from the end of the recording and is changed to be in the new buffer.
// Anything outside the recording is left out, so the position can be negative. Null if that's all of it
export function getReversed(buffer, position, length) {
	const first = Math.max(0, position);
	const last = Math.min(buffer.length, position + length);
	if (last <= first) return null;
	const parts = reversedParts.get(buffer) || [];
	const index = parts.findIndex((part) => part.first <= first && part.last >= last);
	let part;
	if (index >= 0) {
		[part] = parts.splice(index, 1);
	} else {
		const { numberOfChannels, sampleRate } = buffer;
		part = { first, last, reversed: new AudioBuffer({ numberOfChannels, length: last - first, sampleRate }) };
		cropReversed(buffer, first, last - first).forEach((samples, i) => part.reversed.copyToChannel(samples, i));
	}
	parts.push(part);
	// Never more than the recording itself
	let total = parts.reduce((total, { first, last }) => total + last - first, 0);
	while (total > buffer.length && parts.length > 1) {
		const old = parts.shift();
		total -= old.last - old.first;
	}
	reversedParts.set(buffer, parts);
	return { buffer: part.reversed, position: position - part.first };
}

// How many bytes the reversed parts of a recording take
export function getReversedSize(buffer) {
	return (reversedParts.get(buffer) || []).reduce((total, { reversed }) => total + reversed.length * reversed.numberOfChannels * 4, 0);
}

// What a clip plays, as { buffer, position, isBackwards }. The position is the sample in the buffer which is heard when the clip begins. If it's backwards,
// it counts from the end of the buffer, which still has to be turned around by crop or getReversed.
// Null if the file is missing, or its sound isn't ready yet. The run is from findRuns, if it has one
export function getClipSound(clip, run, buffer, rate) {
	if (!buffer) return null;
	const start = Math.round(clip.start * rate);
	// Shifted clips are already backwards if they should be, and only have to find their place in the run
	if (run) return { buffer: buffer, position: start - Math.round(run.at * rate) };
	// Rounding the difference means both halves of a split clip round the same way, so they join perfectly.
	// Reversed clips count from the end of the recording instead, and theirs is the sum which splitting doesn't change
	if (clip.reversed) return { buffer: buffer, isBackwards: true, position: start + Math.round(buffer.duration * rate) - Math.round((clip.offset + clipEnd(clip)) * rate) };
	return { buffer: buffer, position: Math.max(0, start + Math.round((clip.offset - clip.start) * rate)) };
}

// Which parts of their recordings a fade uses, which stays the same if both clips move together
function describePlace({ first, second, start, end }) {
	return JSON.stringify([first, second].map((clip) => clip && [clip.id, clip.group, ...[start, end].map((time) => toRecordingTime(clip, time).toFixed(6))]));
}

export class Crossfades {
	constructor(library, voices) {
		this.library = library;
		this.onReady = () => {}; // Called whenever more peaks have been found
		this.lines = new PitchLines(voices); // The peaks of clips which play their recording. Shifted ones already know theirs
		this.lines.onReady = () => this.continue();
		this.state = null;
		this.settled = null; // Where the fades were before whatever is being dragged, or null if nothing is
		this.places = new Set(); // Where they were after the last finished change
		this.exporting = new Set(); // States which are waiting for their peaks
		this.waiting = []; // What to call after each piece
		this.made = new Map(); // Finished fades by key. Those used longest ago are first
		this.matches = new Map(); // How alike the clips of each fade were last time, by their IDs. Only rough fades use these, so the real ones are always the same
		this.numbers = new WeakMap(); // For telling buffers and detection settings apart
		this.lastNumber = 0;
	}

	getNumber(object) {
		if (!object) return 0;
		if (!this.numbers.has(object)) this.numbers.set(object, ++this.lastNumber);
		return this.numbers.get(object);
	}

	getFile(state, clip) {
		return this.library.get(state.groups.find((group) => group.id === clip.group).files.audio);
	}

	// Where the peaks are in a clip's sound between two of its samples, or null if they haven't all been found
	getMarks(state, clip, run, { buffer }, from, to) {
		if (run) return (this.library.shifter.getMarks(buffer) || []).filter((mark) => mark >= from && mark < to);
		const { sampleRate, length } = buffer;
		const flip = (sample) => clip.reversed ? length - 1 - sample : sample;
		const [start, end] = [flip(from), flip(to)].sort((a, b) => a - b).map((sample) => Math.max(0, Math.min(length, sample)) / sampleRate);
		const count = this.lines.wanted.length;
		const found = this.lines.find(this.getFile(state, clip), start, end);
		if (this.lines.wanted.length > count) return null;
		return [...new Set(found.flatMap(({ times }) => times))].map((time) => flip(time * sampleRate)).filter((mark) => mark >= from && mark < to).sort((a, b) => a - b);
	}

	// How far the windows around those go, or null if they only depend on the peaks
	getReaches(run, { buffer }, from, to) {
		const { shifter } = this.library;
		const reaches = run && shifter.getReaches(buffer);
		if (!reaches) return null;
		const marks = shifter.getMarks(buffer);
		return reaches.filter((_, i) => marks[i] >= from && marks[i] < to);
	}

	// If every peak a fade needs has been found. It can still be played before then, but they won't be lined up
	isKnown(state, { first, second, start, end }, runs) {
		if (!first || !second) return true; // There's nothing to line up with
		return [first, second].every((clip) => {
			const file = this.getFile(state, clip);
			if (runs.has(clip.id) || !file || !file.buffer) return true;
			const rate = file.buffer.sampleRate;
			const sound = getClipSound(clip, null, file.buffer, rate);
			const [from, to] = [start - clip.start - MARGIN, end - clip.start + MARGIN].map((time) => sound.position + Math.round(time * rate));
			return this.getMarks(state, clip, null, sound, from, to) !== null;
		});
	}

	countReady(state) {
		const runs = findRuns(state);
		return findFades(state).filter((fade) => this.isKnown(state, fade, runs)).length;
	}

	isReady(state) {
		return this.countReady(state) === findFades(state).length;
	}

	// Call this after anything changes, including while dragging
	update(state, isChanging = false) {
		this.state = state;
		if (!isChanging) this.places = new Set(findFades(state).map(describePlace));
		this.settled = isChanging ? this.places : null;
		this.search();
	}

	// Asks for the peaks a fade could be dragged to next, so they're usually known before it gets there
	lookAhead(state) {
		const runs = findRuns(state);
		for (const fade of findFades(state)) {
			if (!fade.first || !fade.second || this.settled.has(describePlace(fade))) continue;
			for (const clip of [fade.first, fade.second]) {
				const file = this.getFile(state, clip);
				if (runs.has(clip.id) || !file || !file.buffer) continue;
				const [from, to] = [fade.start, fade.end].map((time) => toRecordingTime(clip, time)).sort((a, b) => a - b);
				const { wanted } = this.lines;
				const count = wanted.length;
				this.lines.find(file, from - NEARBY, to + NEARBY);
				if (wanted.length === count) continue;
				wanted.length = count;
				this.lines.find(file, from - AHEAD, to + AHEAD);
			}
		}
	}

	search() {
		this.lines.begin();
		for (const state of [...this.exporting, this.state]) {
			if (state) this.countReady(state); // This asks for whatever is missing
		}
		if (this.settled) this.lookAhead(this.state);
		this.lines.search();
	}

	continue() {
		for (const resolve of this.waiting.splice(0)) resolve();
		this.search();
		this.onReady();
	}

	// Waits until every peak has been found, for exporting
	async prepare(state, signal) {
		this.exporting.add(state);
		try {
			while (!this.isReady(state)) {
				signal.throwIfAborted();
				const finished = new Promise((resolve) => this.waiting.push(resolve));
				this.search();
				await finished;
			}
		} finally {
			this.exporting.delete(state);
		}
	}

	// The sound of both clips during a fade, as { from, to, match, sounds, marks, reaches }. The times are samples in the project. The sounds are buffers which begin
	// there and already have the fade in their volume, and the marks are their peaks, with reaches for how far the PSOLA windows around them go. The match is for getGains. The clips are what getClipSound returns for each, or null for silence.
	// Rough ones are faster, for drawing while dragging. They're only made if the real one hasn't been
	make(state, { first, second, start, end, middle }, runs, clips, rate, interpolation, isRough = false) {
		const [from, to] = [Math.round(start * rate), Math.round(end * rate)];
		if (to <= from) return null;
		const margin = Math.ceil(MARGIN * rate);
		const sides = [first, second].map((clip, i) => {
			if (!clips[i]) return null;
			const position = clips[i].position + from - Math.round(clip.start * rate);
			const run = runs.get(clip.id);
			const marks = this.getMarks(state, clip, run, clips[i], position - margin, position + to - from + margin);
			return { ...clips[i], position: position, marks: marks, reaches: this.getReaches(run, clips[i], position - margin, position + to - from + margin), key: [this.getNumber(clips[i].buffer), Boolean(clips[i].isBackwards), position, run ? "" : this.getNumber(this.getFile(state, clip).detection), marks !== null] };
		});
		const exact = JSON.stringify([sides.map((side) => side && side.key), to - from, rate, interpolation, middle]);
		const key = isRough && !this.made.has(exact) ? `rough ${exact}` : exact;
		let fade = this.made.get(key);
		this.made.delete(key);
		const isNew = !fade;
		if (isNew) {
			const pair = first && second && `${first.id} ${second.id}`;
			fade = createFade(sides, to - from, margin, rate, interpolation, middle, isRough, this.matches.get(pair));
			if (pair) this.matches.set(pair, fade.match);
		}
		this.made.set(key, fade);
		if (isNew) this.trim();
		return { ...fade, from: from, to: to };
	}

	trim() {
		let total = 0;
		for (const [key, { sounds }] of [...this.made].reverse()) {
			for (const sound of sounds) total += sound ? sound.length * sound.numberOfChannels * 4 : 0;
			if (total > LIMIT) this.made.delete(key);
		}
	}
}

// The same as crop, but the start counts from the end of the buffer
function cropReversed(buffer, start, length) {
	return crop(buffer, buffer.length - start - length, length).map((samples) => samples.reverse());
}

// Some of a buffer, with silence where there isn't any
function crop(buffer, start, length, isBackwards = false) {
	if (isBackwards) return cropReversed(buffer, start, length);
	return Array.from({ length: buffer.numberOfChannels }, (_, i) => {
		const samples = new Float32Array(length);
		const first = Math.max(0, start);
		if (first < Math.min(buffer.length, start + length)) samples.set(buffer.getChannelData(i).subarray(first, Math.max(first, start + length)), first - start);
		return samples;
	});
}

// How far the windows go around the peaks of a voice, after they were lined up. Formants and pitch can make them narrower than the space between the peaks.
// Each peak which was moved uses the closest one it could have come from
function moveReaches(marks, original, reaches, rate) {
	const longest = rate / LOWEST_PITCH;
	return marks.map((mark, i) => {
		const space = findReach(marks, i, longest);
		if (!reaches || reaches.length === 0) return space;
		const closest = original.reduce((best, other, j) => Math.abs(other - mark) < Math.abs(original[best] - mark) ? j : best, 0);
		return space ? reaches[closest].map((reach, side) => Math.min(reach, space[side])) : reaches[closest];
	});
}

// The pitch glides along with the volumes. If the user chose the middle those depend on how alike the clips are, which isn't known until they're lined up. So they're
// lined up again once it is, except for rough ones, which guess it from last time
function createFade(sides, length, margin, rate, interpolation, chosen, isRough, lastMatch = USUAL_MATCH) {
	const original = sides.map((side) => side && {
		channels: crop(side.buffer, side.position - margin, length + margin * 2, side.isBackwards),
		marks: (side.marks || []).map((mark) => mark - side.position + margin)
	});
	const canAlign = original.every(Boolean) && sides.every(({ marks }) => marks !== null);
	const settings = isRough ? { interpolation: "linear" } : { interpolation };
	const align = (match) => canAlign && alignVoices(...original, margin, margin + length, { ...settings, getMix: (position) => getMix((position - margin) / length, chosen ?? getNaturalMiddle(match), match) }) || original;
	const getInside = (voices) => voices.map((voice) => voice && voice.channels.map((samples) => samples.subarray(margin, margin + length)));
	const compare = (inside) => inside.every(Boolean) ? findMatch(...inside) : null;
	let voices = align(isRough ? lastMatch : USUAL_MATCH);
	if (canAlign && !isRough && chosen !== undefined) voices = align(compare(getInside(voices)));
	const inside = getInside(voices);
	const match = compare(inside);
	const middle = chosen ?? getNaturalMiddle(match);
	const gains = inside.map(() => new Float32Array(length));
	for (let i = 0; i < length; i++) [gains[0][i], gains[1][i]] = getGains((i + 0.5) / length, middle, match);
	const sounds = inside.map((channels, side) => {
		if (!channels) return null;
		const buffer = new AudioBuffer({ numberOfChannels: channels.length, length: length, sampleRate: rate });
		channels.forEach((samples, i) => buffer.copyToChannel(samples.map((value, j) => value * gains[side][j]), i));
		return buffer;
	});
	const isInside = (mark) => mark >= margin && mark < margin + length;
	// Those of reversed clips are backwards until they're lined up
	const moved = voices.map((voice, i) => {
		if (!voice) return null;
		const marks = [...voice.marks].sort((a, b) => a - b);
		const reaches = moveReaches(marks, original[i].marks, sides[i].reaches, rate);
		return { marks: marks.filter(isInside).map((mark) => mark - margin), reaches: reaches.filter((_, j) => isInside(marks[j])) };
	});
	return { match: match, sounds: sounds, marks: moved.map((voice) => voice && voice.marks), reaches: moved.map((voice) => voice && voice.reaches) };
}
