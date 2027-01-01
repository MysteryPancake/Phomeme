// Chooses which recordings say each word or phoneme of a sentence. It finds the cheapest way to say the whole sentence, instead of
// choosing each one by itself. Costs are:
//
// before, after: how little of what comes before and after it in its recording matches the sentence. Each match in a row makes it
//     cheaper, so a diphone or triphone is only a run of two or three, and runs can be any length
// duration: how far its length is from the wanted one. Twice and half as long are equally bad
// cuts: the same for every time it stops following on from the one before in the same recording
// similar: for using a phoneme which only sounds similar
//
// Every cost is multiplied by its setting. To add one for each unit, such as pitch, add it to measure and getCosts. To add one for each cut, such as
// a jump in pitch, change getCut and addPiece, which relies on knowing the most a cut can cost

import { isJoined, PAUSE } from "./Corpus.js";

export const DEFAULTS = { before: 100, after: 100, duration: 100, cuts: 100, usesWords: true, usesSimilar: true };
export const WEIGHTS = ["before", "after", "duration", "cuts"]; // The settings which are percentages
export const HIGHEST_WEIGHT = 1000;

const SIMILAR_COST = 4; // Compared with a cut
const MISSING_COST = 20; // So a pronunciation which can be said is always better than one which can't
const LONGEST_MATCH = 32; // Longer runs hardly change the cost
const SHORTEST = 0.005; // Seconds
const MOST_MEASURED = 2e6; // How many units to remember the fit of, at 10 bytes each
const REUSE_COST = 0.5; // For each phoneme an earlier alternative already used, so they aren't all nearly the same
const ENOUGH = 5; // How many alternatives to find before stopping early, if it's taking too long
const TRIES = 3; // How many searches to do for each alternative wanted, as some give the same answer
const NOTHING = "?"; // For words with no known pronunciation, as it never matches

/* The words to say are { key, pronunciations, settings, pause, held }. The pause is whether there's punctuation after it.
   Held words keep what was chosen before: { type, pieces }, where the pieces are { key, unit, isFree }. The unit is null if it isn't in the
   corpus. Free ones can still change, but only to say the same thing */

// The ways a word could be said, each as a list of pieces: { type, key, unit, isHeld }. Phonemes are only used if there's no whole word,
// unless it usesBoth
function getWays(corpus, { key, pronunciations, settings, held }, usesBoth) {
	if (held) return [held.pieces.map((piece) => ({ type: held.type, key: piece.key, unit: piece.unit, isHeld: !piece.isFree }))];
	const isWord = settings.usesWords && corpus.find("word", key).length > 0;
	return [
		...(isWord ? [[{ type: "word", key: key, unit: null, isHeld: false }]] : []),
		...(!isWord || usesBoth ? pronunciations.map((phones) => phones.map((phone) => ({ type: "phone", key: phone, unit: null, isHeld: false }))) : [])
	];
}

function getPhones({ held, pronunciations }) {
	if (held && held.type === "phone") return held.pieces.map(({ key }) => key);
	return pronunciations.length > 0 ? pronunciations[0] : [NOTHING];
}

// Everything which should come before and after a word, as phonemes and as words. Recordings without phonemes are matched by their words.
// Anything too far away to be matched is left out, as clips can have thousands of words
function getSurroundings(words, index) {
	const join = (list, getKeys) => list.flatMap((word) => word.pause ? [...getKeys(word), PAUSE] : getKeys(word));
	const describe = function(getKeys) {
		const after = [...(words[index].pause ? [PAUSE] : []), ...join(words.slice(index + 1, index + 1 + LONGEST_MATCH), getKeys)];
		return { before: [PAUSE, ...join(words.slice(Math.max(0, index - LONGEST_MATCH), index), getKeys)].reverse(), after: after[after.length - 1] === PAUSE ? after : [...after, PAUSE] };
	};
	return { phone: describe(getPhones), word: describe((word) => [word.key]) };
}

// What should be around one piece of a word
function getContext(surroundings, way, index) {
	const { phone, word } = surroundings;
	if (way[index].type === "word") return surroundings;
	const keys = way.map(({ key }) => key);
	return { phone: { before: [...keys.slice(0, index).reverse(), ...phone.before], after: [...keys.slice(index + 1), ...phone.after] }, word: word };
}

function countMatches(wanted, sequence, place, step) {
	let total = 0;
	while (total < LONGEST_MATCH && total < wanted.length && wanted[total] === sequence[place + (total + 1) * step]) total++;
	return total;
}

// How well each unit fits, before any settings. The lists are in the same order as the units
function measure(units, context, length) {
	const [before, after, duration] = [new Uint8Array(units.length), new Uint8Array(units.length), new Float64Array(units.length)];
	units.forEach((unit, i) => {
		const { sequence, phone } = unit.recording;
		const wanted = context[phone.length > 0 ? "phone" : "word"];
		before[i] = countMatches(wanted.before, sequence, unit.first, -1);
		after[i] = countMatches(wanted.after, sequence, unit.last, 1);
		duration[i] = Math.abs(Math.log2(Math.max(SHORTEST, unit.end - unit.start) / length));
	});
	return { before, after, duration };
}

// This is most of the work, and none of it changes while a weight is being dragged, so it's kept for each corpus
const measured = new WeakMap();

function getMeasured(corpus, type, key, units, context, length) {
	if (!measured.has(corpus)) measured.set(corpus, { results: new Map(), total: 0 });
	const kept = measured.get(corpus);
	const sides = [context.phone, context.word].flatMap(({ before, after }) => [before, after]);
	const name = [type, key, length, ...sides.map((side) => side.slice(0, LONGEST_MATCH).join(" "))].join("|");
	if (!kept.results.has(name)) {
		if (kept.total > MOST_MEASURED) Object.assign(kept, { results: new Map(), total: 0 });
		kept.results.set(name, measure(units, context, length));
		kept.total += units.length;
	}
	return kept.results.get(name);
}

function getCosts({ before, after, duration }, i, settings, similarity) {
	return settings.before / 100 / (1 + before[i]) +
		settings.after / 100 / (1 + after[i]) +
		settings.duration / 100 * duration[i] +
		similarity * SIMILAR_COST;
}

function getCut(settings) {
	return settings.cuts / 100;
}

// Everything which could be used for a piece, as { unit, cost }
function getCandidates(corpus, piece, settings, context) {
	const { type, key } = piece;
	const exact = corpus.find(type, key);
	const keys = [[key, 0]];
	if (type === "phone" && (exact.length === 0 || settings.usesSimilar)) keys.push(...corpus.symbols.getSubstitutes(key));
	const length = corpus.getLength(type, key) ?? corpus.getLength(type, (keys.find(([other]) => corpus.find(type, other).length > 0) || [key])[0]);
	return keys.flatMap(([other, similarity]) => {
		const units = corpus.find(type, other);
		if (units.length === 0) return [];
		const fits = getMeasured(corpus, type, other, units, context, length);
		return units.map((unit, i) => ({ unit: unit, cost: getCosts(fits, i, settings, similarity) }));
	});
}

// The ends of the cheapest ways to say everything so far, as { unit, total, back, piece }. This adds one more piece to them.
// Only the cheapest matters for a cut, and only one unit can be carried on from, so there's no need to compare every pair.
// Cutting from the cheapest is always better than carrying on from anything which costs more than it by over a whole cut, so those are left
// out. "highestCut" is the most any cut can cost
function addPiece(front, piece, candidates, settings, uses, highestCut) {
	let best = front[0];
	const ends = new Map();
	for (const end of front) {
		if (end.total < best.total) best = end;
		if (!end.unit) continue;
		if (!ends.has(end.unit.recording)) ends.set(end.unit.recording, new Map());
		const places = ends.get(end.unit.recording);
		const other = places.get(end.unit.last);
		if (!other || end.total < other.total) places.set(end.unit.last, end);
	}
	const isStart = best.back === null;
	if (candidates.length === 0) return [{ unit: null, total: best.total + (piece.isHeld ? 0 : MISSING_COST), back: best, piece: piece }];
	const cut = best.total + (isStart ? 0 : getCut(settings));
	const added = [];
	let lowest = Infinity;
	for (const candidate of candidates) {
		const { unit } = candidate;
		const cost = candidate.cost + getReuse(unit, uses);
		const joined = ends.get(unit.recording)?.get(unit.first - 1);
		const isCarriedOn = joined && joined.total <= cut;
		const total = cost + (isCarriedOn ? joined.total : cut);
		if (total > lowest + highestCut) continue;
		lowest = Math.min(lowest, total);
		added.push({ unit: unit, total: total, back: isCarriedOn ? joined : best, piece: piece });
	}
	return added.filter(({ total }) => total <= lowest + highestCut); // The first ones were added before the cheapest was known
}

// What getting the same sounds again costs, as "uses" has how many times each place in a recording was used
function getReuse({ recording, first, last }, uses) {
	const places = uses && uses.get(recording);
	if (!places) return 0;
	let total = 0;
	for (let place = first; place <= last; place++) total += places.get(place) || 0;
	return total * REUSE_COST;
}

// Searching a big voice can take seconds, so these are generators which pause after each word. Whoever runs them can let the page do
// something else, or stop. This does all of it at once
export function finish(steps) {
	let step = steps.next();
	while (!step.done) step = steps.next();
	return step.value;
}

// Everything the search can choose from, as a list of ways for each word. They're lists of { piece, candidates, settings }
function* getChoices(corpus, words, usesBoth = false) {
	const choices = [];
	for (const [i, word] of words.entries()) {
		const surroundings = word.held && !word.held.pieces.some((piece) => piece.isFree) ? null : getSurroundings(words, i);
		choices.push(getWays(corpus, word, usesBoth).map((way) => way.map((piece, j) => ({
			piece: { ...piece, word: i }, settings: word.settings,
			candidates: piece.isHeld ? (piece.unit ? [{ unit: piece.unit, cost: 0 }] : []) :
				getCandidates(corpus, piece, word.settings, getContext(surroundings, way, j))
		}))));
		yield;
	}
	return choices;
}

function* search(choices, uses = null) {
	let front = [{ unit: null, total: 0, back: null, piece: null }];
	const highestCut = choices.flat(2).reduce((highest, { settings }) => Math.max(highest, getCut(settings)), 0);
	for (const ways of choices) {
		const ends = ways.map((way) => way.reduce((front, { piece, candidates, settings }) => addPiece(front, piece, candidates, settings, uses, highestCut), front));
		if (ends.length > 0) front = ends.flat();
		yield;
	}
	const chosen = choices.map(() => []);
	const best = front.reduce((best, end) => end.total < best.total ? end : best);
	let cost = best.total;
	for (let end = best; end.back; end = end.back) {
		const { word, type, key, isHeld } = end.piece;
		if (end.unit && !isHeld) cost -= getReuse(end.unit, uses);
		chosen[word].unshift({ type: type, key: key, unit: end.unit, isHeld: isHeld, joins: isJoined(end.back.unit, end.unit) });
	}
	return { chosen: chosen, cost: cost };
}

// Chooses a unit for every piece. Returns a list for each word of { type, key, unit, isHeld, joins }, where the unit is null if nothing can
// say it, and it joins if it carries straight on from the one before. Words with no known pronunciation have an empty list
export function findBest(corpus, words) {
	return finish(search(finish(getChoices(corpus, words)))).chosen;
}

// What someone would hear, as lists of units which carry straight on from each other. Held pieces are left out
export function getRuns(chosen) {
	const runs = [];
	let last = null;
	for (const { unit, isHeld } of chosen.flat()) {
		if (unit && !isHeld) {
			if (isJoined(last, unit)) runs[runs.length - 1].push(unit);
			else runs.push([unit]);
		}
		last = isHeld ? null : unit;
	}
	return runs;
}

// The same for anything which sounds the same, as a whole word is no different from all of its phonemes in a row
export function describeRuns(runs) {
	return runs.map((run) => `${run[0].recording.id} ${run[0].first} ${run[run.length - 1].last}`).join();
}

// Different ways to say everything which isn't held, the best first, as { chosen, cost, runs }. Each search avoids what the ones before
// used, or the only difference would be one small piece. Short selections have fewer choices, so those can also use phonemes instead of whole
// words. "isLate" is whether to stop once there are enough
export function* findAlternatives(corpus, words, limit, isLate = () => false) {
	const free = words.filter(({ held }) => !held || held.pieces.some((piece) => piece.isFree)).length;
	const choices = yield* getChoices(corpus, words, free <= 3);
	const found = new Map();
	const uses = new Map();
	for (let i = 0; i < limit * TRIES && found.size < limit && !(found.size >= ENOUGH && isLate()); i++) {
		const { chosen, cost } = yield* search(choices, uses);
		const runs = getRuns(chosen);
		if (runs.length === 0) break;
		const key = describeRuns(runs);
		if (!found.has(key)) found.set(key, { chosen: chosen, cost: cost, runs: runs });
		for (const { recording, first, last } of runs.flat()) {
			if (!uses.has(recording)) uses.set(recording, new Map());
			const places = uses.get(recording);
			for (let place = first; place <= last; place++) places.set(place, (places.get(place) || 0) + 1);
		}
	}
	return [...found.values()].sort((a, b) => a.cost - b.cost);
}
