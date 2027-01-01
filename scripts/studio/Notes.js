// Divides the pitch of a voice into notes, for the piano roll. They start as words, then divide again wherever the pitch settles somewhere new.
// Everything is in the time of the recording, and pitches are frequencies. Note numbers are only for finding rows, where A4 is 69 and each semitone is 1

const LONGEST_PERIOD = 1.7; // How many periods apart two peaks can be before there's noise or silence between them
const SETTLED_TIME = 0.08; // Seconds the pitch has to stay in one place
const SETTLED_RANGE = 1; // Semitones it can wander by while it does
const SMALLEST_STEP = 1; // Semitones between two places, or they're the same note
const SHORTEST_NOTE = 0.03; // Seconds. Anything shorter joins the note it touches
const SAME_EDGE = 0.014; // Seconds between two times which mean the same edge. Under half of the shortest note, so it's never unclear which
const FEWEST_PERIODS = 3; // Or it's probably not a voice
const GLIDE = 0.04; // Seconds to move between two notes which touch, if they were shifted differently
export const WIDEST_DRIFT = 4; // Times as far as it was recorded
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

// The closest peak to a time
function findClosest(times, time, from, last) {
	let closest = from;
	for (let i = from + 1; i <= last; i++) if (Math.abs(times[i] - time) < Math.abs(times[closest] - time)) closest = i;
	return closest;
}

// Divides the pitch into notes, as { start, end, pitch }, which is the middle one. The boundaries are where words start and end, in order.
// The edges are where the user split or joined notes, see changeEdges. Notes joined across noise or silence also have "gaps", a list of { start, end }
export function findNotes(times, pitches, boundaries = [], { cuts: wanted = [], joins = [] } = {}) {
	const numbers = Array.from(pitches, toNumber);
	const notes = [];
	let next = 0; // Boundary
	for (let from = 0, to; from < times.length; from = to) {
		to = from + 1;
		while (to < times.length && times[to] - times[to - 1] < LONGEST_PERIOD / Math.min(pitches[to - 1], pitches[to])) to++;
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
	return notes.map(({ first, last, ...note }) => ({ ...note, pitch: getMiddlePitch(pitches.slice(first, last + 1)) }));
}

// What's between notes, such as an "s", as { start, end, pitch }. It has no pitch, so it gets the one of the closest note, and "middle" is a time inside that
export function findUnpitched(notes, start, end) {
	const gaps = [];
	const add = (from, to, note) => {
		if (to > from) gaps.push({ start: from, end: to, pitch: note.pitch, middle: (note.start + note.end) / 2 });
	};
	if (notes.length === 0) return gaps;
	add(start, notes[0].start, notes[0]);
	for (let i = 1; i < notes.length; i++) {
		const middle = (notes[i - 1].end + notes[i].start) / 2;
		add(notes[i - 1].end, middle, notes[i - 1]);
		add(middle, notes[i].start, notes[i]);
	}
	add(notes[notes.length - 1].end, end, notes[notes.length - 1]);
	return gaps;
}

/* Where the user split and joined notes. A clip stores this as { cuts, joins }, which are lists of times in the recording. Joins take away an edge which would be
there otherwise */

// Splits or joins at a time. Returns undefined if there's nothing left to store
export function changeEdges({ cuts = [], joins = [] } = {}, time, isCut) {
	const [same, opposite] = isCut ? [cuts, joins] : [joins, cuts];
	const kept = opposite.filter((other) => !isSameEdge(other, time));
	const added = kept.length < opposite.length ? same : [...same.filter((other) => !isSameEdge(other, time)), time].sort((a, b) => a - b);
	if (kept.length + added.length === 0) return undefined;
	return isCut ? { cuts: added, joins: kept } : { cuts: kept, joins: added };
}

// For clips which become one. Each is given as { edges, start, end }
export function mergeEdges(list) {
	const [cuts, joins] = ["cuts", "joins"].map((name) => list.flatMap(({ edges, start, end }) => edges ? edges[name].filter((time) => time >= start && time < end) : []).sort((a, b) => a - b));
	return cuts.length + joins.length > 0 ? { cuts, joins } : undefined;
}

export function areEdges(edges) {
	return [edges.cuts, edges.joins].every((list) => Array.isArray(list) && list.every((time) => Number.isFinite(time) && time >= 0)) && edges.cuts.length + edges.joins.length > 0;
}

/* Changes to notes. A clip only stores those which were changed, as a list of { start, end, shift } in order. The shift is a ratio, and the times are in the recording,
so it doesn't matter if the clip is trimmed, stretched or reversed. Lists are never edited, only replaced, as clips which were split share theirs.
Notes with another drift also have { drift, center }. The center is the pitch of the note in the recording, and the drift is how far the voice strays from it: 1 is how it
was recorded, 0 is flat and 2 is twice as far */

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

// Returns a function which gives how much to multiply the pitch by, from the time and the pitch in the recording. Notes which touch glide into each other
// around where they meet
export function createShift(changes = []) {
	return function(time, pitch) {
		const index = findIndex(changes, time);
		const change = changes[index];
		if (!change) return 1;
		for (const [first, second] of [[changes[index - 1], change], [change, changes[index + 1]]]) {
			if (!first || !second || second.start - first.end > SAME) continue;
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
	return changes.map((change) => ({ ...change, start: Math.max(start, change.start), end: Math.min(end, change.end) })).filter((change) => change.end - change.start > SAME);
}

// Puts some changes on top of others. Returns undefined if nothing is different from the recording any more
export function applyChanges(changes, added) {
	let result = changes || [];
	for (const { start, end } of added) result = [...cropChanges(result, -Infinity, start), ...cropChanges(result, end, Infinity)];
	const joined = [];
	for (const change of [...result, ...added].sort((a, b) => a.start - b.start)) {
		const last = joined[joined.length - 1];
		const isSame = last && change.start - last.end < SAME && Math.abs(change.shift - last.shift) < SAME && change.drift === last.drift && change.center === last.center;
		if (isSame) joined[joined.length - 1] = { ...last, end: change.end };
		else joined.push(change);
	}
	// Notes which didn't change are only kept beside those which did, so there's something to glide to
	const isMoved = (change) => change !== undefined && (Math.abs(change.shift - 1) > SAME || change.drift !== undefined);
	const isTouching = (a, b) => a !== undefined && b !== undefined && b.start - a.end < SAME;
	const kept = joined.filter((change, i) => isMoved(change) || (isMoved(joined[i - 1]) && isTouching(joined[i - 1], change)) || (isMoved(joined[i + 1]) && isTouching(change, joined[i + 1])));
	return kept.length > 0 ? kept : undefined;
}

// What to apply so some notes have another shift or drift, given as a Map of notes to { shift, drift }. The notes are all of those in the recording, in order
export function planChanges(notes, changes, wanted) {
	return notes.flatMap((note, i) => {
		const isBeside = [notes[i - 1], notes[i + 1]].some((other) => wanted.has(other) && (other.end === note.start || other.start === note.end));
		if (!wanted.has(note) && !isBeside) return [];
		const place = { start: note.start, end: note.end };
		if (!wanted.has(note)) return [{ shift: 1, ...findChange(changes, (note.start + note.end) / 2), ...place }];
		const { shift, drift = 1 } = wanted.get(note);
		return [{ ...place, shift: shift, ...(Math.abs(drift - 1) > SAME ? { drift: drift, center: note.pitch } : {}) }];
	});
}

// Changes which were loaded from a file
export function areChanges(changes, highest) {
	return Array.isArray(changes) && changes.length > 0 && changes.every(({ start, end, shift, drift, center }, i) => [start, end, shift].every(Number.isFinite) && start >= 0 && end > start &&
		(drift === undefined ? center === undefined : Number.isFinite(drift) && drift >= 0 && drift <= WIDEST_DRIFT && Number.isFinite(center) && center > 0) &&
		shift >= 1 / highest && shift <= highest && (i === 0 || start >= changes[i - 1].end - SAME));
}
