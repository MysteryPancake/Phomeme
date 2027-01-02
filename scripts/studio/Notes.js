// Divides the pitch of a voice into notes, for the piano roll. They start as words, then divide again wherever the pitch settles somewhere new.
// Everything is in the time of the recording, and pitches are frequencies. Note numbers are only for finding rows, where A4 is 69 and each semitone is 1

import { findFirst } from "./PitchLines.js";

const LONGEST_PERIOD = 1.7; // How many periods apart two peaks can be before there's noise or silence between them
const SETTLED_TIME = 0.08; // Seconds the pitch has to stay in one place
const SETTLED_RANGE = 1; // Semitones it can wander by while it does
const SMALLEST_STEP = 1; // Semitones between two places, or they're the same note
export const SHORTEST_NOTE = 0.03; // Seconds. Anything shorter joins the note it touches
const SAME_EDGE = 0.014; // Seconds between two times which mean the same edge. Under half of the shortest note, so it's never unclear which
const FEWEST_PERIODS = 3; // Or it's probably not a voice
export const GLIDE = 0.04; // Seconds to move between two notes which touch, if they were shifted differently
const SMALLEST_GLIDE = 0.5; // Semitones between two notes, or how long it takes to get there can't be measured
const [SHORTEST_GLIDE, GLIDE_GROWTH, GLIDE_PLACES] = [0.01, 1.3, 24]; // Seconds, how much longer each length to try is, and how many places to try it
const MOST_PEAKS = 60; // To compare with each of those
const [FIRST_NUDGE, LAST_NUDGE, NUDGES] = [0.008, 0.0003, 3]; // Seconds, and how many times to try each size
const GLIDE_REACH = 0.15; // Seconds to look on each side of the edge
export const WIDEST_DRIFT = 10; // Times as far as it was recorded, either way up
const SAME = 1e-6; // Seconds or ratio, for rounding errors

export function toNumber(frequency) {
	return 69 + 12 * Math.log2(frequency / 440);
}

export function toFrequency(number) {
	return 440 * Math.pow(2, (number - 69) / 12);
}

export function getMedian(values) {
	const sorted = Float64Array.from(values).sort();
	const middle = sorted.length >> 1;
	return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

// The pitch a note is at for half of its time. High pitches have more peaks, so counting those would make glides too high
function getMiddlePitch(pitches) {
	const sorted = Float64Array.from(pitches).sort();
	const half = sorted.reduce((total, pitch) => total + 1 / pitch, 0) / 2;
	let time = 0;
	return sorted.find((pitch) => (time += 1 / pitch) >= half) ?? sorted[sorted.length - 1];
}

// The same for only some of a note, between two times. If there are no peaks there, it's the closest one's
export function getPitchBetween(times, pitches, slides, start, end) {
	let [first, last] = [findFirst(times, start), findFirst(times, end)];
	if (first === last) {
		if (first === times.length || (first > 0 && start - times[first - 1] < times[first] - end)) first--;
		last = first + 1;
	}
	return getMiddlePitch(movePitches(times.slice(first, last), pitches.slice(first, last), slides));
}

// Where the pitch stays still, as a list of { first, last } peaks. A slow glide never leaves, so it's all one place
function findSettled(times, numbers, from, to) {
	const places = [];
	const [lowest, highest] = [[], []]; // Peaks which could be the lowest and highest from here on, in order
	let end = from; // After the last peak which is close enough to this one
	for (let i = from; i < to; i++) {
		while (end < to) {
			const number = numbers[end];
			const low = lowest.length > 0 ? Math.min(number, numbers[lowest[0]]) : number;
			const high = highest.length > 0 ? Math.max(number, numbers[highest[0]]) : number;
			if (high - low > SETTLED_RANGE) break;
			while (lowest.length > 0 && numbers[lowest[lowest.length - 1]] >= number) lowest.pop();
			while (highest.length > 0 && numbers[highest[highest.length - 1]] <= number) highest.pop();
			lowest.push(end);
			highest.push(end);
			end++;
		}
		if (times[end - 1] - times[i] >= SETTLED_TIME) {
			const before = places[places.length - 1];
			if (before && i <= before.last) before.last = end - 1;
			else places.push({ first: i, last: end - 1 });
		}
		if (lowest[0] === i) lowest.shift();
		if (highest[0] === i) highest.shift();
	}
	return places;
}

// The peaks where the pitch moves from one settled place to another
function findSteps(times, numbers, from, to) {
	const steps = [];
	let before = null;
	for (const { first, last } of findSettled(times, numbers, from, to)) {
		const number = getMedian(numbers.slice(first, last + 1));
		if (before && Math.abs(number - before.number) >= SMALLEST_STEP) {
			// Halfway there, instead of where either one starts
			let step = before.last + 1;
			while (step < first && Math.abs(numbers[step] - before.number) < Math.abs(numbers[step] - number)) step++;
			steps.push(step);
		}
		before = { last: last, number: number };
	}
	return steps;
}

export function isSameEdge(a, b) {
	return Math.abs(a - b) < SAME_EDGE;
}

// If the voice carries on from the peak before, without noise or silence between them
function hasVoiceBefore(times, pitches, i) {
	return i > 0 && i < times.length && times[i] - times[i - 1] < LONGEST_PERIOD / Math.min(pitches[i - 1], pitches[i]);
}

// If there's voice on both sides of a peak. The window around any other peak also has some of the noise beside it, such as an "s"
export function isInsideVoice(times, pitches, i) {
	return hasVoiceBefore(times, pitches, i) && hasVoiceBefore(times, pitches, i + 1);
}

// The closest peak to a time
function findClosest(times, time, from, last) {
	let closest = from;
	for (let i = from + 1; i <= last; i++) if (Math.abs(times[i] - time) < Math.abs(times[closest] - time)) closest = i;
	return closest;
}

// Divides the pitch into notes, as { start, end, pitch }, which is the middle one. The boundaries are where words start and end, in order.
// The edges are where the user split, joined or slid notes, see changeEdges. Sliding only changes the pitch of notes, not where they're divided. Notes joined across noise or silence also have "gaps", a list of { start, end }
export function findNotes(times, pitches, boundaries = [], { cuts: wanted = [], joins = [], slides } = {}) {
	const numbers = Array.from(pitches, toNumber);
	const notes = [];
	let next = 0; // Boundary
	for (let from = 0, to; from < times.length; from = to) {
		to = from + 1;
		while (hasVoiceBefore(times, pitches, to)) to++;
		if (to - from < FEWEST_PERIODS) continue;
		const cuts = new Set(findSteps(times, numbers, from, to));
		while (next < boundaries.length && boundaries[next] <= times[from]) next++;
		for (let i = from; next < boundaries.length && boundaries[next] < times[to - 1]; next++) {
			while (times[i] < boundaries[next]) i++;
			cuts.add(i);
		}
		// Notes which touch share a peak, so there's no gap between them
		const places = [from];
		for (const cut of [...cuts].sort((a, b) => a - b)) {
			if (times[cut] - times[places[places.length - 1]] >= SHORTEST_NOTE) places.push(cut);
		}
		if (places.length > 1 && times[to - 1] - times[places[places.length - 1]] < SHORTEST_NOTE) places.pop();
		const edges = places.filter((place, i) => i === 0 || !joins.some((time) => isSameEdge(time, times[place])));
		for (const time of wanted) {
			const cut = findClosest(times, time, from, to - 1);
			if ([...edges, to - 1].every((edge) => Math.abs(times[cut] - times[edge]) >= SHORTEST_NOTE)) edges.push(cut);
		}
		edges.sort((a, b) => a - b).forEach((first, i) => {
			const last = i + 1 < edges.length ? edges[i + 1] : to - 1;
			const before = notes[notes.length - 1];
			if (i === 0 && before && joins.some((time) => time > before.end && time < times[first])) {
				before.gaps = [...(before.gaps || []), { start: before.end, end: times[first] }];
				before.last = last;
			} else {
				notes.push({ first: first, last: last });
			}
			const note = notes[notes.length - 1];
			Object.assign(note, { start: times[note.first], end: times[last] });
		});
	}
	const moved = movePitches(times, pitches, slides);
	return notes.map(({ first, last, ...note }) => ({ ...note, pitch: getMiddlePitch(moved.slice(first, last + 1)) }));
}

// The time of the peak where a note would be split, or null if it's too close to either end. This is the same as adding a cut in findNotes, but quick enough to follow the
// mouse. Anywhere in the noise between joined notes takes them apart again
export function findCutTime(times, { start, end, gaps = [] }, time) {
	if (time <= start || time >= end) return null;
	const gap = gaps.find((gap) => time > gap.start && time < gap.end);
	if (gap) return (gap.start + gap.end) / 2;
	let [low, high] = [0, times.length - 1];
	while (low < high) {
		const middle = (low + high) >> 1;
		if (times[middle] < time) low = middle + 1;
		else high = middle;
	}
	const place = low > 0 && time - times[low - 1] < times[low] - time ? times[low - 1] : times[low];
	const edges = [start, end, ...gaps.flatMap((gap) => [gap.start, gap.end])];
	return edges.every((edge) => Math.abs(place - edge) >= SHORTEST_NOTE) ? place : null;
}

// What's between notes, such as an "s", as { start, end, pitch }. It has no pitch, so it gets the one of the closest note, and "middle" is a time inside that
export function findUnpitched(notes, start, end, labels = [], silence = [], corrections = [], bursts = []) {
	const gaps = [];
	// Leave the middle of a long recorded pause on the track. Copying a word shouldn't take seconds of silence with it.
	const pauses = silence.filter((part) => part.end - part.start > 1);
	let pause = 0;
	const add = (from, to, note) => {
		while (pause < pauses.length && pauses[pause].end <= from) pause++;
		for (let i = pause; i < pauses.length && pauses[i].start < to; i++) {
			const part = pauses[i];
			if (to <= note.start) from = Math.max(from, part.end - 0.25);
			else to = Math.min(to, part.start + 0.25);
		}
		if (to > from) gaps.push({ start: from, end: to, pitch: note.pitch, middle: (note.start + note.end) / 2 });
	};
	if (!notes.length) return gaps;
	// Favour the ends of words, then the longest pause, then the middle of the gap.
	let word = 0;
	let quiet = 0;
	let burst = 0;
	const divide = (from, to) => {
		while (word < labels.length && labels[word].end < from) word++;
		while (quiet < silence.length && silence[quiet].end <= from) quiet++;
		let left = from;
		let right = to;
		for (let i = word; i < labels.length && labels[i].start <= to; i++) {
			const label = labels[i];
			if (label.start <= from && label.end <= to) left = label.end;
			if (label.start >= from && label.end >= to) right = label.start;
		}
		if (left > from && right === to) right = left;
		if (right < to && left === from) left = right;
		let middle = (left + right) / 2;
		let longest = 0.02;
		for (let i = quiet; i < silence.length && silence[i].start < right; i++) {
			const a = Math.max(left, silence[i].start);
			const b = Math.min(right, silence[i].end);
			if (b - a > longest) {
				middle = (a + b) / 2;
				longest = b - a;
			}
		}
		// Keep the release of a "t" and its following noise together with the vowel.
		// Don't reach back through a pause to take a consonant from the previous word.
		// The last pitch period can overlap the attack by a few milliseconds.
		let earliest = Math.max(from - 0.01, to - 0.15);
		for (let i = quiet; i < silence.length && silence[i].start < to; i++) {
			const part = silence[i];
			if (Math.min(to, part.end) - part.start >= 0.03) earliest = Math.max(earliest, part.end);
		}
		while (burst < bursts.length && bursts[burst] < earliest) burst++;
		return bursts[burst] < middle ? Math.max(from, bursts[burst]) : middle;
	};
	add(start, notes[0].start, notes[0]);
	for (let i = 1; i < notes.length; i++) {
		const before = notes[i - 1];
		if (before.end >= notes[i].start) continue;
		const chosen = corrections.find((edge) => edge.gap && edge.at >= before.end && edge.at <= notes[i].start);
		const middle = chosen ? Math.max(before.end, Math.min(notes[i].start, chosen.time)) : divide(before.end, notes[i].start);
		add(before.end, middle, before);
		add(middle, notes[i].start, notes[i]);
	}
	add(notes.at(-1).end, end, notes.at(-1));
	return gaps;
}

// Timing includes the attached sound. All pitch calculations still use start and end.
export function noteSpan(note) {
	return { start: note.outerStart ?? note.start, end: note.outerEnd ?? note.end };
}

// A gap may include both a consonant and a pause. Keep substantial pauses separately adjustable.
export function attachSounds(notes, sounds, silence = [], corrections = []) {
	const owners = new Map(notes.map((note) => [(note.start + note.end) / 2, note]));
	for (const sound of sounds) {
		const note = owners.get(sound.middle);
		if (sound.end <= note.start) note.outerStart = sound.start;
		else note.outerEnd = sound.end;
	}
	let i = 0;
	for (const note of notes) {
		const { start, end } = noteSpan(note);
		const parts = [];
		const add = (a, b, striped) => {
			if (b > a) parts.push({ start: a, end: b, striped });
		};
		const unvoiced = (a, b) => {
			while (i < silence.length && silence[i].end <= a) i++;
			for (let j = i; j < silence.length && silence[j].start < b; j++) {
				const from = Math.max(a, silence[j].start);
				const to = Math.min(b, silence[j].end);
				if (to - from < SHORTEST_NOTE) continue;
				if (from - a >= SHORTEST_NOTE) {
					add(a, from, true);
					a = from;
				}
				if (b - to >= SHORTEST_NOTE) {
					add(a, to, true);
					a = to;
				}
			}
			add(a, b, true);
		};
		unvoiced(start, note.start);
		let position = note.start;
		for (const gap of note.gaps || []) {
			add(position, gap.start, false);
			unvoiced(gap.start, gap.end);
			position = gap.end;
		}
		add(position, note.end, false);
		unvoiced(note.end, end);
		for (let j = 1; j < parts.length; j++) {
			const part = parts[j];
			part.at = part.start;
			const chosen = corrections.find((edge) => !edge.gap && Math.abs(edge.at - part.at) < 1e-6);
			if (chosen && chosen.time > parts[j - 1].start && chosen.time < part.end) parts[j - 1].end = part.start = chosen.time;
		}
		note.sections = parts;
	}
}

/* Where the user split and joined notes. A clip stores this as { cuts, joins }, which are lists of times in the recording. Joins take away an edge which would be
there otherwise. If any were moved with the slip tool it also has "slides", see createMove */

// Splits or joins at a time. Returns undefined if there's nothing left to store
export function changeEdges({ cuts = [], joins = [], slides } = {}, time, isCut) {
	const [same, opposite] = isCut ? [cuts, joins] : [joins, cuts];
	const kept = opposite.filter((other) => !isSameEdge(other, time));
	const added = kept.length < opposite.length ? same : [...same.filter((other) => !isSameEdge(other, time)), time].sort((a, b) => a - b);
	if (kept.length + added.length === 0 && !slides) return undefined;
	return { ...(isCut ? { cuts: added, joins: kept } : { cuts: kept, joins: added }), ...(slides ? { slides } : {}) };
}

// For clips which become one. Each is given as { edges, start, end }
export function mergeEdges(list) {
	let [cuts, joins] = ["cuts", "joins"].map((name) => list.flatMap(({ edges, start, end }) => edges ? edges[name].filter((time) => time >= start && time < end) : []).sort((a, b) => a - b));
	// Each clip only keeps what its slides do inside it, unless they all have the same one
	const slides = [];
	const shared = new Set();
	const has = ({ edges }, key) => Boolean(edges && edges.slides) && edges.slides.some((slide) => JSON.stringify(slide) === key);
	for (const { edges, start, end } of list) {
		for (const slide of edges && edges.slides || []) {
			const key = JSON.stringify(slide);
			if (list.every((part) => has(part, key))) {
				if (!shared.has(key)) slides.push(slide);
				shared.add(key);
				continue;
			}
			const names = ["start", "end", "recordedStart", "recordedEnd", "edge", "recordedEdge"];
			const cropped = { ...slide, ...Object.fromEntries(names.map((name) => [name, Math.max(start, Math.min(end, slide[name]))])) };
			if (cropped.edge === cropped.recordedEdge) continue;
			slides.push(cropped);
			if (cropped.edge !== slide.edge && !cuts.some((time) => isSameEdge(time, cropped.edge))) cuts = [...cuts, cropped.edge].sort((a, b) => a - b);
		}
	}
	return cuts.length + joins.length + slides.length > 0 ? { cuts, joins, ...(slides.length > 0 ? { slides } : {}) } : undefined;
}

export function areEdges({ cuts, joins, slides = [] }) {
	return [cuts, joins].every((list) => Array.isArray(list) && list.every((time) => Number.isFinite(time) && time >= 0)) && cuts.length + joins.length + slides.length > 0 &&
		Array.isArray(slides) && slides.every((slide) => slide !== null && typeof slide === "object" && isGlide(slide) && [slide.edge, slide.recordedEdge].every((time) => Number.isFinite(time) && time >= 0));
}

// Where the slip tool slid the edge between two notes, the change from one pitch to the other happens at another time. Each slide is like a glide, as { start, end,
// recordedStart, recordedEnd, from, to, edge, recordedEdge }, where the edges are between the notes. Returns a function which gives how much to multiply the recorded pitch by at a time.
// It comes before every other change, as if it was recorded like that
export function createMove(slides = []) {
	return (time) => slides.reduce((ratio, { start, end, recordedStart, recordedEnd, from, to }) => {
		const progress = getProgress(time, start, end) - getProgress(time, recordedStart, recordedEnd);
		return progress === 0 ? ratio : ratio * Math.pow(to / from, progress);
	}, 1);
}

// The pitch at each peak after sliding
export function movePitches(times, pitches, slides) {
	if (!slides) return pitches;
	const getMove = createMove(slides);
	return pitches.map((pitch, i) => pitch * getMove(times[i]));
}

/* Changes to notes. A clip only stores those which were changed, as a list of { start, end, shift } in order. The shift is a ratio, and the times are in the recording,
so it doesn't matter if the clip is trimmed, stretched or reversed. Lists are never edited, only replaced, as clips which were split share theirs.
Notes with another drift also have { drift, center }. The center is the pitch of the note in the recording, and the drift is how far the voice strays from it: 1 is how it
was recorded, 0 is flat and 2 is twice as far. Below 0 is upside down, so -1 falls wherever the recording rises.
If the pitch takes another time to get there from the note before, they also have a "glide", as { start, end, recordedStart, recordedEnd, from, to }. That's when it happens now, when it does in
the recording, and the pitch of both notes in the recording. None of it goes past the middle of either note, so two glides never overlap */

// What was changed at a time, or undefined
export function findChange(changes = [], time) {
	return changes[findIndex(changes, time)];
}

function findIndex(changes, time) {
	let [low, high] = [0, changes.length]; // The last change which starts before the time is right before "low"
	while (low < high) {
		const middle = (low + high) >> 1;
		if (changes[middle].start <= time) low = middle + 1;
		else high = middle;
	}
	return low > 0 && time < changes[low - 1].end + SAME ? low - 1 : -1; // The last peak of a voice is right at the end
}

// How much a change multiplies a pitch by
export function getRatio({ shift, drift = 1, center }, pitch) {
	return drift === 1 ? shift : shift * Math.pow(pitch / center, drift - 1);
}

// How much of a glide has happened by a time. They can be instant
function getProgress(time, start, end) {
	if (time <= start) return 0;
	if (time >= end) return 1;
	const progress = (time - start) / (end - start);
	return progress * progress * (3 - 2 * progress);
}

// How long the pitch takes to get from one note to the next in the recording, as { start, end, from, to }. This tries many, and returns the closest
export function measureGlide(times, pitches, first, second) {
	const [from, to] = [first.pitch, second.pitch];
	const edge = second.start;
	const middles = [first, second].map(({ start, end }) => (start + end) / 2);
	const [earliest, latest] = [Math.max(middles[0], edge - GLIDE_REACH), Math.min(middles[1], edge + GLIDE_REACH)];
	const fallback = Math.min(GLIDE, edge - earliest, latest - edge) / 2;
	let best = { start: edge - fallback, end: edge + fallback };
	const size = toNumber(to) - toNumber(from);
	if (Math.abs(size) >= SMALLEST_GLIDE) {
		let peaks = [];
		for (let i = 0; i < times.length; i++) if (times[i] >= earliest && times[i] <= latest) peaks.push([times[i], (toNumber(pitches[i]) - toNumber(from)) / size]);
		const step = Math.ceil(peaks.length / MOST_PEAKS);
		peaks = peaks.filter((peak, i) => i % step === 0);
		let least = Infinity;
		const attempt = (start, end) => {
			if (start < earliest || end > latest || start > end) return;
			let error = 0;
			for (const [time, place] of peaks) {
				const miss = place - getProgress(time, start, end);
				error += miss * miss;
			}
			if (error < least) [least, best] = [error, { start, end }];
		};
		for (let length = SHORTEST_GLIDE; length <= latest - earliest; length *= GLIDE_GROWTH) {
			for (let i = 0; i <= GLIDE_PLACES; i++) {
				const start = earliest + (latest - earliest - length) * i / GLIDE_PLACES;
				attempt(start, start + length);
			}
		}
		// Then closer to the best one, as being slightly off would leave a bump in longer glides
		for (let size = FIRST_NUDGE; size > LAST_NUDGE; size /= 2) {
			for (let i = 0; i < NUDGES; i++) {
				const { start, end } = best;
				for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) attempt(start + a * size, end + b * size);
			}
		}
	}
	return { ...best, from: from, to: to };
}

// Makes a glide take another time, from what measureGlide returned. It stays around the same place, until it reaches the middle of either note
export function resizeGlide({ start: recordedStart, end: recordedEnd, from, to }, length, first, second) {
	const [earliest, latest] = [first, second].map(({ start, end }) => (start + end) / 2);
	length = Math.max(0, Math.min(latest - earliest, length));
	const start = Math.max(earliest, Math.min(latest - length, (recordedStart + recordedEnd - length) / 2));
	return { start: start, end: start + length, recordedStart, recordedEnd, from, to };
}

// Moves the start or end of a glide to a time, and returns both. It can't pass the other one or the middle of its note
export function moveGlideSide({ start, end }, isStart, time, first, second) {
	const [earliest, latest] = [first, second].map((note) => (note.start + note.end) / 2);
	return isStart ? { start: Math.max(Math.min(earliest, start), Math.min(end, time)), end: end } : { start: start, end: Math.min(Math.max(latest, end), Math.max(start, time)) };
}

// Notes can be split after the glide was made, which moves their middles
function fitGlide(glide, first, second) {
	const [earliest, latest] = [first, second].map(({ start, end }) => (start + end) / 2);
	const fit = (time) => Math.max(earliest, Math.min(latest, time));
	return { ...glide, start: fit(glide.start), end: fit(glide.end), recordedStart: fit(glide.recordedStart), recordedEnd: fit(glide.recordedEnd) };
}

// The glide into a note which starts at a time, or undefined if it wasn't changed
export function findGlide(changes = [], start) {
	const change = changes.find((change) => change.glide && isSameEdge(change.start, start));
	return change && change.glide;
}

// Takes away what the recording did between two notes, and does it over another time instead. Anything else the voice does on the way there is kept
function glideBetween(first, second, time, pitch) {
	const { start, end, recordedStart, recordedEnd, from, to } = second.glide;
	const progress = getProgress(time, start, end);
	const moved = Math.pow(to / from, progress - getProgress(time, recordedStart, recordedEnd));
	const [before, after] = [first, second].map((change) => getRatio(change, pitch * moved));
	return moved * before * Math.pow(after / before, progress);
}

// Returns a function which gives how much to multiply the pitch by, from the time and the pitch in the recording. Notes which touch glide into each other
// around where they meet
export function createShift(changes = []) {
	return function(time, pitch) {
		const index = findIndex(changes, time);
		const change = changes[index];
		if (!change) return 1;
		for (const [first, second] of [[changes[index - 1], change], [change, changes[index + 1]]]) {
			if (!first || !second || second.start - first.end > SAME) continue;
			if (second.glide) {
				const { start, end, recordedStart, recordedEnd } = second.glide;
				if (time >= Math.min(start, recordedStart, second.start) && time <= Math.max(end, recordedEnd, second.start)) return glideBetween(first, second, time, pitch);
				continue;
			}
			const reach = Math.min(GLIDE, first.end - first.start, second.end - second.start) / 2;
			const progress = (time - second.start + reach) / (reach * 2);
			if (progress <= 0 || progress >= 1) continue;
			const [before, after] = [first, second].map((change) => getRatio(change, pitch));
			return before * Math.pow(after / before, progress * progress * (3 - 2 * progress));
		}
		return getRatio(change, pitch);
	};
}

// Keeps what's between two times
export function cropChanges(changes = [], start, end) {
	return changes.map(({ glide, ...change }) => {
		const isWhole = change.start >= start - SAME; // Or it no longer has the edge it's for
		return { ...change, start: Math.max(start, change.start), end: Math.min(end, change.end), ...(glide && isWhole ? { glide } : {}) };
	}).filter((change) => change.end - change.start > SAME);
}

// Puts some changes on top of others. Returns undefined if nothing is different from the recording any more
export function applyChanges(changes, added) {
	let result = changes || [];
	for (const { start, end } of added) result = [...cropChanges(result, -Infinity, start), ...cropChanges(result, end, Infinity)];
	const joined = [];
	for (const change of [...result, ...added].sort((a, b) => a.start - b.start)) {
		const last = joined[joined.length - 1];
		const isSame = last && !change.glide && change.start - last.end < SAME && Math.abs(change.shift - last.shift) < SAME && change.drift === last.drift && change.center === last.center;
		if (isSame) joined[joined.length - 1] = { ...last, end: change.end };
		else joined.push(change);
	}
	// Notes which didn't change are only kept beside those which did, so there's something to glide to
	const isMoved = (change) => change !== undefined && (Math.abs(change.shift - 1) > SAME || change.drift !== undefined || change.glide !== undefined);
	const isTouching = (a, b) => a !== undefined && b !== undefined && b.start - a.end < SAME;
	const kept = joined.filter((change, i) => isMoved(change) || (isMoved(joined[i - 1]) && isTouching(joined[i - 1], change)) || (isMoved(joined[i + 1]) && isTouching(change, joined[i + 1])));
	return kept.length > 0 ? kept : undefined;
}

// What to apply so some notes have another shift or drift, given as a Map of notes to { shift, drift }. The notes are all of those in the recording, in order.
// They can also have a center for the drift, if it isn't the pitch of the whole note. The glides are a Map too, of the second note to what resizeGlide returned, or null for how it was recorded. The others stay how they are
export function planChanges(notes, changes, wanted, glides = new Map()) {
	const isChanged = (note) => wanted.has(note) || glides.has(note);
	return notes.flatMap((note, i) => {
		const isBeside = [notes[i - 1], notes[i + 1]].some((other) => other && isChanged(other) && (other.end === note.start || other.start === note.end));
		if (!isChanged(note) && !isBeside) return [];
		const before = notes[i - 1];
		const glide = before && before.end === note.start ? (glides.has(note) ? glides.get(note) : findGlide(changes, note.start)) : null;
		const place = { start: note.start, end: note.end, ...(glide ? { glide: fitGlide(glide, before, note) } : {}) };
		if (!wanted.has(note)) {
			const { glide: last, ...change } = findChange(changes, (note.start + note.end) / 2) || {}; // Which could be for an edge before this one
			return [{ shift: 1, ...change, ...place }];
		}
		const { shift, drift = 1, center = note.pitch } = wanted.get(note);
		return [{ ...place, shift: shift, ...(Math.abs(drift - 1) > SAME ? { drift: drift, center: center } : {}) }];
	});
}

function isGlide({ start, end, recordedStart, recordedEnd, from, to }) {
	return [start, end, recordedStart, recordedEnd, from, to].every(Number.isFinite) && start >= 0 && end >= start && recordedStart >= 0 && recordedEnd >= recordedStart && from > 0 && to > 0;
}

// Changes which were loaded from a file
export function areChanges(changes, highest) {
	return Array.isArray(changes) && changes.length > 0 && changes.every(({ start, end, shift, drift, center, glide }, i) => [start, end, shift].every(Number.isFinite) && start >= 0 && end > start &&
		(drift === undefined ? center === undefined : Number.isFinite(drift) && Math.abs(drift) <= WIDEST_DRIFT && Number.isFinite(center) && center > 0) && (glide === undefined || (glide !== null && isGlide(glide))) &&
		shift >= 1 / highest && shift <= highest && (i === 0 || start >= changes[i - 1].end - SAME));
}
