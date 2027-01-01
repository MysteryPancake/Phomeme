// Chooses which recordings say each word or phoneme of a sentence. It finds the cheapest way to say the whole sentence, instead of
// choosing each one by itself. Costs are:
//
// before, after: how little of what comes before and after it in its recording matches the sentence. Each match in a row makes it
//     cheaper, so a diphone or triphone is only a run of two or three, and runs can be any length
// duration: how far its length is from the wanted one. Twice and half as long are equally bad
// cuts: the same for every time it stops following on from the one before in the same recording
// similar: for using a phoneme which only sounds similar
//
// Every cost is multiplied by its setting. To add one for each unit, such as pitch, add it to getCosts. To add one for each cut, such as
// a jump in pitch, change getCut

import { isJoined, PAUSE } from "./Corpus.js";

export const DEFAULTS = { before: 100, after: 100, duration: 100, cuts: 100, usesWords: true, usesSimilar: true };
export const WEIGHTS = ["before", "after", "duration", "cuts"]; // The settings which are percentages
export const HIGHEST_WEIGHT = 1000;

const SIMILAR_COST = 4; // Compared with a cut
const MISSING_COST = 20; // So a pronunciation which can be said is always better than one which can't
const LONGEST_MATCH = 32; // Longer runs hardly change the cost
const SHORTEST = 0.005; // Seconds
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

function getCosts(unit, { settings, context, length, similarity }) {
	const { sequence, phone } = unit.recording;
	const { before, after } = context[phone.length > 0 ? "phone" : "word"];
	const ratio = Math.max(SHORTEST, unit.end - unit.start) / length;
	return settings.before / 100 / (1 + countMatches(before, sequence, unit.first, -1)) +
		settings.after / 100 / (1 + countMatches(after, sequence, unit.last, 1)) +
		settings.duration / 100 * Math.abs(Math.log2(ratio)) +
		similarity * SIMILAR_COST;
}

function getCut(before, after, settings) {
	return isJoined(before, after) ? 0 : settings.cuts / 100;
}

// Everything which could be used for a piece, as { unit, cost }
function getCandidates(corpus, piece, settings, context) {
	const { type, key } = piece;
	const exact = corpus.find(type, key);
	const keys = [[key, 0]];
	if (type === "phone" && (exact.length === 0 || settings.usesSimilar)) keys.push(...corpus.symbols.getSubstitutes(key));
	const length = corpus.getLength(type, key) ?? corpus.getLength(type, (keys.find(([other]) => corpus.find(type, other).length > 0) || [key])[0]);
	return keys.flatMap(([other, similarity]) => corpus.find(type, other).map((unit) => ({ unit: unit, cost: getCosts(unit, { settings, context, length, similarity }) })));
}

// The ends of the cheapest ways to say everything so far, as { unit, total, back, piece }. This adds one more piece to them.
// Only the cheapest matters for a cut, and only one unit can be carried on from, so there's no need to compare every pair
function addPiece(front, piece, candidates, settings, uses) {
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
	return candidates.map((candidate) => {
		const { unit } = candidate;
		const cost = candidate.cost + getReuse(unit, uses);
		const joined = ends.get(unit.recording)?.get(unit.first - 1);
		const cut = best.total + (isStart ? 0 : getCut(null, unit, settings));
		const isCarriedOn = joined && joined.total <= cut;
		return { unit: unit, total: cost + (isCarriedOn ? joined.total : cut), back: isCarriedOn ? joined : best, piece: piece };
	});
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
	for (const ways of choices) {
		const ends = ways.map((way) => way.reduce((front, { piece, candidates, settings }) => addPiece(front, piece, candidates, settings, uses), front));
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
