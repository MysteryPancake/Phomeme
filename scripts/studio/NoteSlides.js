// Slides where one note becomes the next, for the slip tool. The timing stays the same, and whatever crosses over takes the pitch of the note it joins.
// Everything is in the time of the recording. What this returns is stored in "noteEdges", see createMove in Notes.js

import { applyChanges, changeEdges, cropChanges, findChange, findGlide, getRatio, GLIDE, isSameEdge, planChanges, SHORTEST_NOTE } from "./Notes.js";

const SAME = 1e-6; // Seconds

const getMiddle = ({ start, end }) => (start + end) / 2;

// The parts of some notes which have a voice, joined where they touch. Anything between those is noise or silence
function findVoiced(notes) {
	const runs = [];
	const add = (start, end) => {
		const last = runs.at(-1);
		if (last && start - last.end < SAME) last.end = end;
		else runs.push({ start, end });
	};
	for (const { start, end, gaps = [] } of notes) {
		const ends = [...gaps.map((gap) => gap.start), end];
		[start, ...gaps.map((gap) => gap.end)].forEach((from, i) => add(from, ends[i]));
	}
	return runs;
}

// The closest place to a time where there can be an edge, as { time, isGap }, or null. Noise and silence can't be divided, so that's always the middle of it
function findPlace(runs, time, isLeft) {
	const gaps = runs.slice(1).map(({ start }, i) => getMiddle({ start: runs[i].end, end: start })); // After each run
	const toGap = (i) => gaps[i] === undefined ? null : { time: gaps[i], isGap: true };
	const index = runs.findIndex(({ end }) => time <= end);
	if (index > 0 && time < runs[index].start) return toGap(index - 1);
	const i = index < 0 ? runs.length - 1 : index;
	const { start, end } = runs[i];
	if (i > 0 && time < start + SHORTEST_NOTE / 2) return toGap(i - 1);
	if (i < gaps.length && time > end - SHORTEST_NOTE / 2) return toGap(i);
	if (end - start < SHORTEST_NOTE * 2) return isLeft ? toGap(i - 1) || toGap(i) : toGap(i) || toGap(i - 1);
	return { time: Math.max(start + SHORTEST_NOTE, Math.min(end - SHORTEST_NOTE, time)), isGap: false };
}

// Slides the edge before the note at an index to a time. Returns { noteEdges, notes, pair, sources, glides, edge }, or null if it can't: the new edges and every note,
// the two on each side of the edge, which notes they took their pitch from, where the recorded glide was and is now, and when the edge is. Usually it stays between both notes, but
// it can also pass others, which all become part of the note it came from. If it passes the last one, the pair only has one note and a null.
// "measure" gets an index and returns how the pitch goes into that note, like measureGlide, and "getNotes" divides the recording with other edges
export function slideNotes(notes, noteEdges, index, time, { measure, getNotes, canPass = false }) {
	const getEdge = (i) => getMiddle({ start: notes[i - 1].end, end: notes[i].start });
	const isLeft = time < getEdge(index);
	let [low, high] = [index, index]; // Every edge which moves
	if (canPass && isLeft) while (low > 1 && notes[low - 1].start > time - SHORTEST_NOTE) low--;
	if (canPass && !isLeft) while (high < notes.length - 1 && notes[high].end < time + SHORTEST_NOTE) high++;
	const [first, second] = [notes[low - 1], notes[high]];
	const inside = notes.slice(low - 1, high + 1);
	if (inside.some(({ piece }) => piece !== first.piece)) return null; // What's between them isn't known yet
	const isPast = canPass && (isLeft ? first.start > time - SHORTEST_NOTE : second.end < time + SHORTEST_NOTE);
	const runs = findVoiced(inside);
	const place = isPast ? { time: isLeft ? first.start : second.end } : findPlace(runs, time, isLeft);
	if (!place) return null;

	const { slides: known = [], ...others } = noteEdges || {};
	let edges = others;
	for (let i = low; i <= high; i++) edges = changeEdges(edges, getEdge(i), false);
	if (!isPast) edges = changeEdges(edges, place.time, true);
	const findPair = (all) => {
		const pairs = all.slice(1).map((note, i) => [all[i], note]).filter(([before, after]) => before.start === first.start && after.end === second.end);
		return isPast ? [all.find(({ start, end }) => start === first.start && end === second.end), null] : pairs[0] || [];
	};
	// It's always at a peak
	const [before, after] = findPair(getNotes(edges));
	if (!before) return null;
	const edge = isPast ? place.time : getMiddle({ start: before.end, end: after.start });

	// Everything which happens at an edge moves along with it
	let kept = known;
	const moving = [];
	for (let i = low; i <= high; i++) {
		const from = getEdge(i);
		const mine = kept.filter((slide) => isSameEdge(slide.edge, from));
		kept = kept.filter((slide) => !mine.includes(slide));
		if (mine.length > 0) {
			moving.push(...mine);
			continue;
		}
		const isTouching = notes[i - 1].end === notes[i].start;
		const { start, end } = isTouching ? measure(i) : { start: from, end: from };
		moving.push({ start, end, recordedStart: start, recordedEnd: end, from: notes[i - 1].pitch, to: notes[i].pitch, edge: from, recordedEdge: from });
	}
	const run = runs.find(({ start, end }) => edge > start && edge < end);
	// Beside the end of a clip it has to be instant, or some of it would be heard
	const isInstant = canPass || place.isGap || !run;
	const moved = moving.map((slide) => {
		const { recordedStart, recordedEnd, recordedEdge } = slide;
		if (Math.abs(edge - recordedEdge) < SAME) return { ...slide, start: recordedStart, end: recordedEnd, edge: recordedEdge };
		if (isInstant) return { ...slide, start: edge, end: edge, edge: edge };
		const [left, right] = recordedEnd > recordedStart ? [recordedEdge - recordedStart, recordedEnd - recordedEdge] : [GLIDE / 2, GLIDE / 2];
		const [earliest, latest] = [Math.max(run.start, getMiddle(before)), Math.min(run.end, getMiddle(after))];
		const fit = (time) => Math.max(earliest, Math.min(latest, time));
		return { ...slide, start: fit(edge - left), end: fit(edge + right), edge: edge };
	});
	const slides = [...kept, ...moved.filter((slide) => slide.edge !== slide.recordedEdge)];
	const { cuts = [], joins = [] } = edges || {};
	const wanted = cuts.length + joins.length + slides.length === 0 ? undefined : { cuts, joins, ...(slides.length > 0 ? { slides } : {}) };
	const all = getNotes(wanted);
	return { noteEdges: wanted, notes: all, pair: findPair(all), sources: [first, second], glides: [moving[0], moved[0]], edge: edge };
}

// The changes to notes after sliding, from what slideNotes returned. Both notes keep the shift and drift they had, unless they're given as a list
export function slideChanges(changes, { notes, pair, sources, glides: [before, after] }, settings = []) {
	const wanted = new Map();
	pair.forEach((note, i) => {
		if (!note) return;
		const change = findChange(changes, getMiddle(sources[i])) || { shift: 1 };
		wanted.set(note, settings[i] || { shift: getRatio(change, sources[i].pitch), drift: change.drift });
	});
	if (!changes && [...wanted.values()].every(({ shift, drift = 1 }) => shift === 1 && drift === 1)) return undefined;
	const [first, second] = pair;
	const glides = new Map();
	const stored = second && findGlide(changes, before.edge);
	if (stored) {
		const distance = after.edge - before.edge;
		glides.set(second, { ...stored, start: stored.start + distance, end: stored.end + distance, recordedStart: after.start, recordedEnd: after.end });
	}
	const planned = planChanges(notes, changes, wanted, glides);
	// Noise between them could have belonged to one of them before
	const left = second && second.start > first.end ? [...cropChanges(changes, -Infinity, first.end), ...cropChanges(changes, second.start, Infinity)] : changes;
	return applyChanges(left, planned);
}
