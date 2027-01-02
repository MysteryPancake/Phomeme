// What clips say, and changing it. Any clip with a transcript is a sentence, whether it was typed or imported. It's only written down
// once something changes, by joinClips. From then on it stays in the project, and every clip remembers which parts of the sentence it says.
// Like Clips.js, this only edits the project's state
//
// sentences: { id, text, sources, settings, nextPart, words }. The sources are which transcripts it can use, from getTranscriptKey in
//     Library.js, or null for all of them
//     The settings are from Search.js, and "fade" is how many seconds its clips fade into each other for. That's left out until it's changed
// words: { text, key, pause, say, settings, parts, cut }. The settings are only those which are different from the sentence's. "say" is the
//     phonemes typed by the user, or null to look them up. "cut" is only on pieces of words, see splitSentence
// parts: { id, type, key, said, group, start, end, joins, isLocked }, which are whole words or single phonemes. The times are in the
//     recording, and the group is null if nothing could say it. "said" is different from the key if it only sounds similar. It joins if it
//     carries straight on from the part before, so they share a clip. Locked ones were chosen by the user
// Anything else in a clip is a "sound", such as a pause, music, or half of a word. Those are words with no key and one part, whose type is
// "sound". They're never searched for, but they keep their place, so changing one word leaves the rest of a recording alone
// clips: those from a sentence also have { sentence, parts }, with the IDs of its parts
//
// Nothing records when the user edits a clip by hand. Instead, clips which don't match their parts any more were edited. joinClips makes
// the sentence match them again, and anything which skips that keeps those clips as they are

import { hasBoundary, touches, TOUCHING } from "./ClipJoins.js";
import { getWordKey, LONGEST_JOIN } from "../mixing/Corpus.js";
import { readNumber } from "../mixing/Guesser.js";
import { DEFAULTS, describeRuns, findAlternatives, findBest, finish, getRuns } from "../mixing/Search.js";
import { UNKNOWN } from "../mixing/Symbols.js";
import { getSymbols, splitPieces } from "../mixing/Units.js";
import { clipEnd, FADE_SETTINGS, findById, fromRecordingTime, getSourceEnd, getStretch, linkedIds, MIN_DURATION, splitClips, toRecordingTime, useGroup } from "./Clips.js";

export const LONGEST_FADE = 1; // Seconds
// What sentences have until they're changed. Fading for longer would let in more of the sounds which were beside the clips
export const USUAL_SETTINGS = { ...DEFAULTS, fade: 0.03 };
const SAME_TIME = 1e-6;
const SMALLEST_GAP = 0.0015; // Seconds. Parts of a recording this close have nothing between them

function isSameTime(a, b) {
	return Math.abs(a - b) < SAME_TIME;
}

/* Reading sentences */

// Anything which looks like a phoneme instead of a word is one: capitals such as HH, or other letters which aren't in the dictionary
function readPhoneme(text, { corpus, dictionary }) {
	const symbol = text.replace(/[^A-Za-z0-9]/g, "");
	const phones = /^[A-Za-z]{1,2}[0-2]?$/.test(symbol) ? corpus.symbols.parse(symbol) : null;
	if (!phones || phones.length !== 1) return null;
	const isWord = dictionary.get(symbol.toLowerCase()).length > 0 || corpus.find("word", symbol.toLowerCase()).length > 0;
	return symbol === symbol.toUpperCase() || !isWord ? phones[0] : null;
}

// Punctuation counts as a pause, so words which are said before one in the recordings fit better. Numbers become words, unless a transcript
// has them as they are. Its symbols have to match, as the key for "$5" is only "5"
function readWords(text, voices) {
	const words = [];
	const isRecorded = (piece) => {
		const found = voices.corpus.find("word", getWordKey(piece));
		return found.length > 0 && found.every(({ label }) => getSymbols(label) === getSymbols(piece));
	};
	for (const piece of splitPieces(text)) {
		const phone = readPhoneme(piece, voices);
		const key = phone || getWordKey(piece); // Words are never capitals, so they can't be confused
		const pause = /[.,!?;:\u2026]["')\]\u201d\u2019]*$/.test(piece);
		const number = !phone && !isRecorded(piece) && readNumber(piece, isRecorded);
		if (number) number.forEach((word, i) => words.push({ text: word, key: word, pause: pause && i === number.length - 1, say: null, settings: {}, parts: [] }));
		else if (key) words.push({ text: piece, key: key, pause: pause, say: phone && [phone], settings: {}, parts: [] });
		else if (pause && words.length > 0) words[words.length - 1].pause = true;
	}
	return words;
}

// Sounds can't be said, so they aren't shown or searched for
export function isSpoken(word) {
	return word.key !== "";
}

function getText(words) {
	return words.filter(isSpoken).map(({ text }) => text).join(" ");
}

// What to call a sentence. This is its text, without any words whose sound was cut off or deleted
export function getTitle(state, sentence) {
	const spans = getPartSpans(state, sentence);
	const isHeard = ({ id, group, start, end }) => group === null || (spans.has(id) && spans.get(id).end - spans.get(id).start > (end - start) / 2);
	const heard = sentence.words.filter((word) => word.parts.length === 0 || word.parts.some(isHeard));
	return heard.length === sentence.words.length ? sentence.text : getText(heard);
}

export function getSentenceClips(state, id) {
	return state.clips.filter((clip) => clip.sentence === id).sort((a, b) => a.start - b.start);
}

// Leave out the word for what the whole sentence has
export function getSettings(sentence, word = {}) {
	return { ...USUAL_SETTINGS, ...sentence.settings, ...word.settings };
}

// How long clips in the same sentence fade into each other for, as a function of two which touch. Words with their own fade use it on both sides.
// Where two of those meet, it's the second's
export function readFades(state) {
	const sentences = new Map(state.sentences.map((sentence) => {
		const own = sentence.words.filter(({ settings }) => settings.fade !== undefined).flatMap(({ parts, settings }) => parts.map(({ id }) => [id, settings.fade]));
		return [sentence.id, { usual: getSettings(sentence).fade, own: new Map(own) }];
	}));
	const getOwn = (clip, isStart) => sentences.get(clip.sentence)?.own.get(clip.parts.at(isStart === Boolean(clip.reversed) ? -1 : 0));
	return (first, second) => {
		const { usual } = sentences.get(second.sentence) || { usual: USUAL_SETTINGS.fade };
		return getOwn(second, true) ?? getOwn(first, false) ?? usual;
	};
}

// The same for alternatives, as how long each run fades into the next one for. Without a sentence, it's the default
export function getRunFades(runs, chosen, sentence = null) {
	// Which word each unit is in, as pauses have no pieces. The runs have all of the same ones in order, see getRuns
	const words = chosen.flatMap((pieces, i) => (pieces || []).filter(({ unit, isHeld }) => unit && !isHeld).map(() => sentence && sentence.words[i]));
	const usual = sentence ? getSettings(sentence).fade : USUAL_SETTINGS.fade;
	const getOwn = (word) => word ? word.settings.fade : undefined;
	let next = 0;
	return runs.slice(0, -1).map((run) => {
		next += run.length;
		return getOwn(words[next]) ?? getOwn(words[next - 1]) ?? usual;
	});
}

// "missing" if some of it couldn't be said, "similar" if it only sounds like it, or "found"
export function getWordStatus({ parts }) {
	if (parts.length === 0 || parts.some((part) => part.group === null)) return "missing";
	return parts.some((part) => part.said !== part.key) ? "similar" : "found";
}

// Where each part is on the timeline, as a Map of IDs to { start, end, track }. Parts with no clip are left out
export function getPartSpans(state, sentence) {
	const parts = new Map(sentence.words.flatMap((word) => word.parts).map((part) => [part.id, part]));
	const spans = new Map();
	for (const clip of getSentenceClips(state, sentence.id)) {
		for (const id of clip.parts) {
			const part = parts.get(id);
			if (!part) continue;
			const [first, last] = [part.start, part.end].map((time) => fromRecordingTime(clip, time)).sort((a, b) => a - b);
			const start = Math.max(clip.start, first);
			const end = Math.min(clipEnd(clip), last);
			if (end <= start) continue;
			const other = spans.get(id);
			spans.set(id, other ? { ...other, start: Math.min(start, other.start), end: Math.max(end, other.end) } : { start: start, end: end, track: clip.track });
		}
	}
	return spans;
}

/* What the user has done to the clips */

// If a clip still plays exactly what its parts say
export function isMatching(clip, parts) {
	const [first, last] = [parts.get(clip.parts[0]), parts.get(clip.parts[clip.parts.length - 1])];
	return Boolean(first && last) && !clip.reversed && isSameTime(clip.offset, first.start) && isSameTime(getSourceEnd(clip), last.end);
}

// By their IDs
export function getParts(sentence) {
	return new Map(sentence.words.flatMap((word) => word.parts).map((part) => [part.id, part]));
}

// The clips as they are now. "edited" has the IDs of parts whose clips were changed by hand, or deleted. "gaps" are how long the silence is
// before each clip, by its first part. "replaced" is filled in later, from the IDs of new parts to { id, isSamePlace } for the part whose
// volume it takes over. If it's in the same place, it also keeps the gap before it
function readLayout(state, sentence) {
	const clips = getSentenceClips(state, sentence.id);
	const parts = getParts(sentence);
	const uses = new Map([...parts.keys()].map((id) => [id, []]));
	for (const clip of clips) clip.parts.forEach((id) => uses.has(id) && uses.get(id).push(clip));
	const edited = new Set();
	for (const clip of clips) {
		if (!isMatching(clip, parts) || clip.track !== clips[0].track || !clip.parts.every((id) => uses.has(id) && uses.get(id).length === 1)) clip.parts.forEach((id) => edited.add(id));
	}
	for (const [id, { group }] of parts) {
		if (uses.get(id).length === 0 && findById(state.groups, group)) edited.add(id);
	}
	const gaps = new Map();
	clips.forEach((clip, i) => {
		if (!gaps.has(clip.parts[0])) gaps.set(clip.parts[0], i === 0 ? 0 : clip.start - clipEnd(clips[i - 1]));
	});
	return { clips: clips, uses: uses, edited: edited, gaps: gaps, replaced: new Map() };
}

// Every clip which shares parts with a clip, and all of their parts. Splitting a clip leaves several with the same ones
function getBlock({ clips }, id) {
	const ids = new Set([id]);
	let found = [];
	for (let size = 0; size !== ids.size;) {
		size = ids.size;
		found = clips.filter((clip) => clip.parts.some((part) => ids.has(part)));
		found.forEach((clip) => clip.parts.forEach((part) => ids.add(part)));
	}
	return { clips: found, ids: ids };
}

// Forgets what was done by hand to these parts, and any others sharing a clip with them. They get new IDs, so the old clips don't count any
// more. The layout remembers which clips they had, for their volume and where they were
function release(sentence, layout, ids) {
	const released = new Set([...ids].filter((id) => layout.edited.has(id)).flatMap((id) => [...getBlock(layout, id).ids]));
	for (const part of sentence.words.flatMap((word) => word.parts)) {
		if (released.has(part.id)) renew(sentence, layout, part);
	}
}

function replace(layout, id, old, isSamePlace) {
	const earlier = layout.replaced.get(old) || { id: old, isSamePlace: true };
	layout.replaced.set(id, { id: earlier.id, isSamePlace: isSamePlace && earlier.isSamePlace });
}

function renew(sentence, layout, part) {
	const old = part.id;
	part.id = sentence.nextPart++;
	replace(layout, part.id, old, true);
}

/* Choosing recordings. "voices" is { corpus, dictionary, guesser, getSource(id) }, where the source of a recording is what
   useGroup needs */

// If nothing knows how to say a word, so its pronunciation is only a guess. Whole words from a recording don't need one
export function isGuessed(word, { corpus, dictionary, guesser }) {
	return isSpoken(word) && !word.say && dictionary.get(word.key).length === 0 && corpus.find("word", word.key).length === 0 && guesser.get(word.key).length > 0;
}

// Such as "Guessed: yeet (Y IY T)"
export function describeGuesses(words) {
	return `Guessed: ${[...new Set(words.map(({ key, pronunciations }) => `${key} (${pronunciations.map((phones) => phones.join(" ")).join(" or ")})`))].join(", ")}`;
}

// A list of every way to say a word
export function getPronunciations(word, { corpus, dictionary, guesser }) {
	if (word.say) return [word.say];
	const all = [...dictionary.get(word.key), ...corpus.getPronunciations(word.key)];
	if (all.length === 0) return guesser.get(word.key);
	return all.filter((phones, i) => all.findIndex((other) => other.join() === phones.join()) === i);
}

// What the search needs to know about a word, see Search.js. Parts are held unless the word is being chosen again
function describeWord(state, sentence, word, edited, isChanging, voices) {
	const isEdited = word.parts.some((part) => edited.has(part.id));
	const isHeld = !isChanging || isEdited;
	const held = isHeld || word.parts.some((part) => part.isLocked) ? {
		type: word.parts.length > 0 ? word.parts[0].type : "phone",
		pieces: word.parts.map((part) => {
			const group = findById(state.groups, part.group);
			return { key: part.key, unit: group ? voices.corpus.locate(group.files.transcript, part.type, part.start, part.end) : null, isFree: !isHeld && !part.isLocked };
		})
	} : null;
	return { key: word.key, pronunciations: getPronunciations(word, voices), settings: getSettings(sentence, word), pause: word.pause, held: held };
}

function fillPart(state, part, unit, { getSource }) {
	if (!unit) return Object.assign(part, { said: part.key, group: null, start: 0, end: 0 });
	const source = getSource(unit.recording.id);
	const end = Math.min(unit.end, source.duration);
	return Object.assign(part, { said: unit.key, group: useGroup(state, source).id, start: Math.min(unit.start, end - MIN_DURATION), end: end });
}

// The search only knows about spoken words, so this puts what it found beside the words they're for
function spread(words, found) {
	let next = 0;
	return words.map((word) => isSpoken(word) ? found[next++] : null);
}

function choose(state, sentence, layout, changed, voices, chosen = null) {
	chosen ??= spread(sentence.words, findBest(voices.corpus, sentence.words.flatMap((word, i) => isSpoken(word) ? [describeWord(state, sentence, word, layout.edited, changed.has(i), voices)] : [])));
	let isAfterChange = false;
	sentence.words.forEach((word, i) => {
		if (!isSpoken(word)) return;
		const old = word.parts;
		const wasChanged = isAfterChange;
		isAfterChange = changed.has(i);
		word.parts = chosen[i].map((piece, j) => {
			const before = old[j];
			if (piece.isHeld) {
				// It can't be looked up if its recording isn't being used any more, but then nothing about it has changed
				if (piece.unit || (j === 0 && wasChanged)) before.joins = piece.joins;
				return before;
			}
			const part = fillPart(state, { id: 0, type: piece.type, key: piece.key, joins: piece.joins, isLocked: false }, piece.unit, voices);
			// Clips can start or end very slightly beside a label
			const isSame = before && ["type", "key", "said", "group"].every((name) => before[name] === part[name]) && ["start", "end"].every((name) => Math.abs(before[name] - part[name]) < SMALLEST_GAP);
			if (isSame) Object.assign(part, { start: before.start, end: before.end });
			part.id = isSame ? before.id : sentence.nextPart++;
			if (!isSame) delete word.cut; // It isn't a piece of the old word any more
			const replaced = before || old[0];
			if (!isSame && replaced) replace(layout, part.id, replaced.id, Boolean(before));
			return part;
		});
	});
	joinSounds(sentence);
}

// If one part is straight after another in the same recording
function isTouching(before, after) {
	return before.group !== null && before.group === after.group && Math.abs(before.end - after.start) < SMALLEST_GAP;
}

// Sounds stay where they are, unless the words beside them carry straight on from each other somewhere else now
function joinSounds(sentence) {
	const { words } = sentence;
	const find = (i, step) => {
		for (i += step; words[i]; i += step) if (words[i].parts.length > 0) return words[i].parts[step < 0 ? words[i].parts.length - 1 : 0];
		return null;
	};
	sentence.words = words.filter((word, i) => {
		if (isSpoken(word)) return true;
		const [before, after, sound] = [find(i, -1), find(i, 1), word.parts[0]];
		return !before || !after || before.type === "sound" || after.type === "sound" || !after.joins || (isTouching(before, sound) && isTouching(sound, after));
	});
	sentence.words.flatMap((word) => word.parts).forEach((part, i, parts) => {
		const before = parts[i - 1];
		const isBesideSound = part.type === "sound" || (before && before.type === "sound");
		part.joins = Boolean(before) && (isTouching(before, part) || (!isBesideSound && part.joins));
	});
}

/* Placing clips */

// Puts the clips where they belong. Each stays as far after the one before as it was, so anything after a longer or shorter part moves
function place(state, sentence, layout, start, track) {
	const placed = [];
	let end = start;
	let run = null; // The parts of the clip being put together
	const getOld = (part) => layout.replaced.get(part.id) || { id: part.id, isSamePlace: true };
	const find = (part) => layout.uses.get(getOld(part).id)?.[0];
	// Clips which were separate stay separate, even if one carries on from the other
	const isApart = (before, part) => {
		const [a, b] = [before, part].map(({ id }) => layout.uses.get(id)?.[0]);
		if (a && b && a !== b) return true;
		const left = find(before);
		const right = find(part);
		return left && right && left !== right && hasBoundary(left, right);
	};
	const getGap = (part) => getOld(part).isSamePlace && layout.gaps.get(getOld(part).id) || 0;
	const add = (clip, gap) => {
		clip.start = end + gap;
		end = clipEnd(clip);
		placed.push(clip);
	};
	const finishRun = () => {
		if (!run) return;
		const ids = run.map((part) => part.id);
		const [first, last] = [run[0], run[run.length - 1]];
		const same = layout.clips.find((clip) => clip.parts.join() === ids.join());
		const old = find(first) || { volume: 0, pan: 0 };
		const { volume, pan } = old;
		const kept = Object.fromEntries(["stretch", "pitch", "formants", "blend", "window", "link"].filter((name) => old[name] !== undefined).map((name) => [name, old[name]]));
		if (old.group === first.group) for (const name of ["notes", "noteEdges", "soundEdges"]) if (old[name]) kept[name] = old[name]; // They're at times in the recording
		// Fades belong to the ends, so they only stay if the same part is still there
		const ending = find(last);
		const fades = [
			...(old.parts && old.parts[0] === getOld(first).id ? FADE_SETTINGS.start.map((name) => [name, old[name]]) : []),
			...(ending && ending.parts[ending.parts.length - 1] === getOld(last).id ? FADE_SETTINGS.end.map((name) => [name, ending[name]]) : [])
		];
		for (const [name, value] of fades) if (value !== undefined) kept[name] = value;
		add(same || { id: state.nextId++, group: first.group, track: track, start: 0, offset: first.start, duration: (last.end - first.start) * getStretch(old), volume: volume, pan: pan, sentence: sentence.id, parts: ids, ...kept }, getGap(first));
		run = null;
	};
	for (const part of sentence.words.flatMap((word) => word.parts)) {
		if (layout.edited.has(part.id)) {
			finishRun();
			// These stay exactly as they were, along with any others sharing their parts
			const block = getBlock(layout, part.id).clips.filter((clip) => !placed.includes(clip));
			const starts = block.map((clip) => clip.start);
			block.forEach((clip, i) => add(clip, i === 0 ? getGap(part) : starts[i] - starts[0] + block[0].start - end));
		} else if (!findById(state.groups, part.group)) {
			finishRun();
		} else {
			// A gap the user made stays, even if the recording carries on
			if (!part.joins || !run || run[0].group !== part.group || !isSameTime(getGap(part), 0) || isApart(run[run.length - 1], part)) finishRun();
			if (run) run.push(part);
			else run = [part];
		}
	}
	finishRun();
	// A replacement may turn one word into several phonemes. Only its outermost clips inherit the old boundary.
	for (const old of layout.clips) {
		if ((!old.joinIn && !old.joinOut) || placed.includes(old)) continue;
		const first = placed.find((clip) => getOld({ id: clip.parts[0] }).id === old.parts[0]);
		const last = placed.findLast((clip) => getOld({ id: clip.parts.at(-1) }).id === old.parts.at(-1));
		if (old.joinIn && first) first.joinIn = old.joinIn;
		if (old.joinOut && last) last.joinOut = old.joinOut;
	}
	state.clips = [...state.clips.filter((clip) => clip.sentence !== sentence.id), ...placed];
	return placed.length > 0;
}

function update(state, sentence, changed, voices, layout) {
	const [first] = layout.clips;
	const followers = getFollowers(state, sentence, layout.clips);
	const end = getLastEnd(layout.clips, first.track); // Placing the clips moves them
	choose(state, sentence, layout, changed, voices);
	if (!place(state, sentence, layout, first.start, first.track)) return false;
	const seconds = getLastEnd(getSentenceClips(state, sentence.id), first.track) - end;
	for (const clip of state.clips) if (followers.has(clip.id)) clip.start += seconds;
	return true;
}

function getLastEnd(clips, track) {
	return Math.max(...clips.filter((clip) => clip.track === track).map(clipEnd));
}

// The clips which touch the end of a sentence, and those which touch them, and so on. They move along if its length changes
function getFollowers(state, sentence, clips) {
	const [{ track }] = clips;
	const others = state.clips.filter((clip) => clip.sentence !== sentence.id && clip.track === track).sort((a, b) => a.start - b.start);
	const found = new Set();
	let end = getLastEnd(clips, track);
	for (const clip of others) {
		if (Math.abs(clip.start - end) >= TOUCHING) continue;
		found.add(clip.id);
		end = clipEnd(clip);
	}
	const own = new Set(getSentenceClips(state, sentence.id).map((clip) => clip.id));
	return new Set([...linkedIds(state, found)].filter((id) => !own.has(id)));
}

function prepare(state, id) {
	const sentence = findById(state.sentences, id);
	return { sentence: sentence, layout: readLayout(state, sentence) };
}

/* Reading clips. "read" gets the ID of a group, and returns { recording, key, symbols } for its transcript, or null if it can't be used.
   The recording is from a corpus */

function createSound(group, start, end) {
	return { text: "", key: "", pause: false, say: null, settings: {}, parts: [{ type: "sound", key: "", said: "", group: group, start: start, end: end }] };
}

// Everything between two times in a recording, as words. Anything which is mostly cut off is only a sound, but phonemes still count
function readRange(source, group, from, to) {
	if (!source) return [createSound(group, from, to)];
	const { recording, symbols } = source;
	const isInside = ({ start, end }) => Math.min(end, to) - Math.max(start, from) > (end - start) / 2;
	const words = recording.word.filter(isInside);
	let next = 0;
	const phones = recording.phone.filter((phone) => {
		if (phone.key === UNKNOWN || !isInside(phone)) return false;
		while (next < words.length && words[next].last < phone.first) next++;
		return next === words.length || phone.first < words[next].first;
	});
	const found = [];
	let end = from;
	for (const unit of [...words, ...phones].sort((a, b) => a.start - b.start)) {
		const part = { type: unit.type, key: unit.key, said: unit.key, group: group, start: Math.max(unit.start, end), end: Math.min(unit.end, to) };
		if (part.end - part.start < SMALLEST_GAP) continue;
		const before = found[found.length - 1];
		if (part.start - end >= SMALLEST_GAP) {
			if (before && part.start - end > LONGEST_JOIN) before.pause = true;
			found.push(createSound(group, end, part.start));
		} else if (!before) {
			part.start = from;
		}
		const isPhone = unit.type === "phone";
		const label = unit.label.trim();
		// Short words in capitals would look like phonemes
		const text = isPhone ? unit.key : symbols.parse(label) ? label.toLowerCase() : label;
		found.push({ text: text, key: unit.key, pause: /[.,!?;:\u2026]["')\]\u201d\u2019]*$/.test(text), say: isPhone ? [unit.key] : null, settings: {}, parts: [part] });
		end = part.end;
	}
	if (to - end >= SMALLEST_GAP || found.length === 0) found.push(createSound(group, end, to));
	else found[found.length - 1].parts[0].end = to;
	return found;
}

// What a clip from a sentence says after being edited by hand, as { word, part }. The word is the same object for parts of the same one
function readEdited(clip, owners, read) {
	const [from, to] = [clip.offset, getSourceEnd(clip)];
	const found = [];
	const add = (start, end) => readRange(read(clip.group), clip.group, start, end).forEach((word) => found.push({ word: word, part: word.parts[0] }));
	let last = from;
	for (const { word, part } of clip.parts.map((id) => owners.get(id)).filter(Boolean)) {
		const start = Math.max(part.start, last);
		const end = Math.min(part.end, to);
		if (end - start < SMALLEST_GAP || end - start <= (part.end - part.start) / 2) continue;
		if (start - last >= SMALLEST_GAP) add(last, start);
		found.push({ word: word, part: { ...part, start: start - last < SMALLEST_GAP ? last : start, end: end } });
		last = end;
	}
	if (to - last >= SMALLEST_GAP || found.length === 0) add(last, to);
	else found[found.length - 1].part.end = to;
	return found;
}

// If the clips of a sentence were moved around, cut or trimmed since it was written down
function isChangedByHand(state, sentence) {
	const { clips, uses } = readLayout(state, sentence);
	const parts = getParts(sentence);
	const isCut = (clip) => !clip.reversed && (!isMatching(clip, parts) || clip.parts.some((id) => !uses.has(id) || uses.get(id).length > 1));
	const used = [...parts.values()].filter(({ group }) => findById(state.groups, group)).map(({ id }) => id);
	return clips.some(isCut) || (!clips.some((clip) => clip.reversed) && clips.flatMap((clip) => clip.parts).join() !== used.join());
}

// Makes some clips into one sentence, so what they say can be changed. Nothing sounds different. It includes the rest of any sentence they're
// from, but only clips which touch each other. Returns the sentence, or null if none of them have anything to say
export function joinClips(state, ids, read) {
	const all = new Map();
	for (const clip of state.clips) {
		if (!ids.has(clip.id)) continue;
		if (clip.sentence) all.set(clip.sentence, { old: findById(state.sentences, clip.sentence), clips: getSentenceClips(state, clip.sentence) });
		else if (!clip.kind && !clip.reversed && read(clip.group)) all.set(clip, { old: null, clips: [clip] });
	}
	const pieces = [];
	for (const piece of [...all.values()].sort((a, b) => a.clips[0].start - b.clips[0].start)) {
		const last = pieces.length > 0 && pieces[pieces.length - 1].clips.at(-1);
		if (!last || touches(last, piece.clips[0])) pieces.push(piece);
	}
	if (pieces.length === 0) return null;
	const base = (pieces.find(({ old }) => old) || {}).old;
	if (pieces.length === 1 && base && !isChangedByHand(state, base)) return base;
	const sentence = { id: base ? base.id : state.nextId++, text: "", sources: [], settings: { ...(base ? base.settings : DEFAULTS) }, nextPart: 1, words: [] };
	const texts = [];
	for (const { old, clips } of pieces) {
		const first = sentence.words.length;
		const sources = old ? old.sources : [read(clips[0].group).key];
		sentence.sources = joinSources(sentence.sources, sources);
		// Settings which were for all of it are only for its own words now
		const settings = old ? getOwnSettings(old, sentence) : {};
		const owners = new Map((old ? old.words : []).flatMap((word) => word.parts.map((part) => [part.id, { word, part }])));
		const waiting = old ? [...old.words] : []; // To keep words which nothing could say
		const parts = old && getParts(old);
		const uses = old && readLayout(state, old).uses;
		let current = null;
		const add = (word, list = []) => {
			sentence.words.push({ ...word, settings: { ...settings, ...word.settings }, parts: list });
			current = word;
		};
		const addMissing = (word) => {
			const place = word ? waiting.indexOf(word) : waiting.length;
			if (place < 0) return;
			waiting.splice(0, place).filter(({ parts }) => parts.every(({ group }) => group === null)).forEach((other) => add(other, other.parts.map((part) => ({ ...part, id: sentence.nextPart++ }))));
		};
		for (const clip of clips) {
			const isWhole = old && (clip.reversed || (isMatching(clip, parts) && clip.parts.every((id) => uses.get(id)?.length === 1)));
			const found = !old ? readRange(read(clip.group), clip.group, clip.offset, getSourceEnd(clip)).map((word) => ({ word: word, part: word.parts[0] })) :
				isWhole ? clip.parts.map((id) => owners.get(id)).filter(Boolean) : readEdited(clip, owners, read);
			clip.sentence = sentence.id;
			clip.parts = found.map(({ word, part }, i) => {
				if (word !== current) {
					addMissing(word);
					add(word);
				}
				const copy = { isLocked: false, ...part, id: sentence.nextPart++, joins: i > 0 };
				sentence.words[sentence.words.length - 1].parts.push(copy);
				return copy.id;
			});
		}
		addMissing(null);
		const text = getText(sentence.words.slice(first));
		texts.push(old && text === getText(old.words) ? old.text : text);
	}
	sentence.text = texts.filter(Boolean).join(" ");
	const replaced = new Set(pieces.map(({ old }) => old));
	state.sentences = [...state.sentences.filter((other) => !replaced.has(other)), sentence];
	return sentence;
}

/* Cutting sentences apart, and putting them back together. Cutting a clip into "ma" and "ny" leaves pieces of a word, which have "cut" until something
   else is chosen for them. It's the same number for all of its pieces, and negative for those which aren't the word any more */

function createPiece(part, settings, cut) {
	const isSound = part.type === "sound";
	return { text: part.key, key: part.key, pause: false, say: isSound ? null : [part.key], settings: isSound ? {} : { ...settings }, parts: [part], cut: -cut };
}

// Gives both sides of a time their own sentence, so each can be moved and changed by itself. Nothing sounds different. Clips across the time stay on the left
export function splitSentence(state, id, time) {
	const sentence = findById(state.sentences, id);
	if (!sentence) return;
	const sides = [[], []];
	for (const clip of getSentenceClips(state, id)) sides[clip.start > time - SMALLEST_GAP ? 1 : 0].push(clip);
	if (sides.some((clips) => clips.length === 0)) return;
	// The part of the recording which one side plays, or null
	const getHeard = (part, clips) => {
		const ranges = clips.filter((clip) => clip.parts.includes(part.id)).map((clip) => ({ start: Math.max(part.start, clip.offset), end: Math.min(part.end, getSourceEnd(clip)) })).filter(({ start, end }) => end - start >= SMALLEST_GAP);
		return ranges.length > 0 ? { start: Math.min(...ranges.map(({ start }) => start)), end: Math.max(...ranges.map(({ end }) => end)) } : null;
	};
	const lists = [[], []];
	let side = 0; // Anything which can't be heard stays with what's before it
	for (const word of sentence.words) {
		const pieces = [[], []];
		for (const part of word.parts) {
			const heard = sides.map((clips) => getHeard(part, clips));
			if (heard[0] && heard[1]) {
				const half = (part.end - part.start) / 2;
				heard.forEach((range, i) => {
					const length = range.end - range.start;
					const isMost = i === 0 ? length > half - SAME_TIME : length > half + SAME_TIME;
					pieces[i].push({ ...part, ...range, ...(isMost ? {} : { type: "sound", key: "", said: "", isLocked: false }) });
				});
				side = 1;
			} else {
				if (heard[0] || heard[1]) side = heard[0] ? 0 : 1;
				pieces[side].push(part);
			}
		}
		const real = pieces.map((parts) => parts.filter(({ type }) => type !== "sound"));
		if (word.parts.length === 0) {
			lists[side].push(word);
		} else if (pieces.some((parts) => parts.length === 0) || !isSpoken(word) || real.every((parts) => parts.length === word.parts.length)) {
			pieces.forEach((parts, i) => parts.length > 0 && lists[i].push({ ...word, settings: { ...word.settings }, parts: parts }));
		} else {
			// Whichever side has the most of it is still the word, and the other only has phonemes or sounds
			const [left, right] = real.map((parts) => parts.reduce((total, { start, end }) => total + end - start, 0));
			const cut = Math.abs(word.cut || state.nextId++);
			pieces.forEach((parts, i) => {
				const isWord = i === (right > left ? 1 : 0);
				for (const part of parts) {
					if (!isWord || part.type === "sound") lists[i].push(createPiece(part, word.settings, cut));
					else if (part === real[i][0]) lists[i].push({ ...word, settings: { ...word.settings }, parts: real[i], cut: cut });
				}
			});
		}
	}
	const text = getText(sentence.words);
	const other = { ...structuredClone({ ...sentence, words: [] }), id: state.nextId++ };
	state.sentences.push(other);
	[sentence, other].forEach((own, i) => {
		own.words = lists[i];
		const ids = new Set(own.words.flatMap(({ parts }) => parts).map((part) => part.id));
		for (const clip of sides[i]) {
			clip.sentence = own.id;
			clip.parts = clip.parts.filter((id) => ids.has(id));
			if (clip.parts.length > 0) continue;
			// It was trimmed away from everything it used to say
			const sound = createSound(clip.group, clip.offset, getSourceEnd(clip));
			Object.assign(sound.parts[0], { id: own.nextPart++, joins: false, isLocked: false });
			own.words.push(sound);
			clip.parts = [sound.parts[0].id];
		}
		if (getText(own.words) !== text) own.text = getText(own.words);
	});
	const [first] = other.words.flatMap(({ parts }) => parts);
	if (first) first.joins = false;
}

// Like splitClips, but for when the user asks for it. Sentences are split too, while other edits only split clips to change part of one
export function splitAt(state, ids, time) {
	const halves = splitClips(state, ids, time);
	for (const half of halves) if (half.sentence) splitSentence(state, half.sentence, half.start);
	return halves;
}

// What a sentence has which is different from another, so its words can keep it when they move there
function getOwnSettings(from, to) {
	const usual = getSettings(to);
	return Object.fromEntries(Object.entries(getSettings(from)).filter(([name, value]) => value !== usual[name]));
}

// Puts the two sides of a cut back together, if it was inside a sound or word
function joinCut(before, after, replacePart) {
	const [last, first] = [before.at(-1), after[0]];
	const isSameCut = (a, b) => Boolean(a && b && a.cut && b.cut && Math.abs(a.cut) === Math.abs(b.cut));
	const areSounds = last && first && !isSpoken(last) && !isSpoken(first) && last.cut === first.cut;
	if ((areSounds || isSameCut(last, first)) && !(isSpoken(last) && isSpoken(first))) {
		const [left, right] = [last.parts.at(-1), first.parts[0]];
		if (left && right && isTouching(left, right)) {
			if (isSpoken(last) || areSounds) {
				left.end = right.end;
				replacePart(right.id, left.id);
				after.shift();
			} else {
				right.start = left.start;
				replacePart(left.id, right.id);
				before.pop();
			}
		}
	}
	const cut = before.at(-1);
	if (!isSameCut(cut, after[0])) return;
	const isPiece = (word) => isSpoken(word) && isSameCut(word, cut);
	const from = before.findLastIndex((word) => !isPiece(word)) + 1;
	const to = after.findIndex((word) => !isPiece(word));
	const pieces = [...before.slice(from), ...after.slice(0, to < 0 ? after.length : to)];
	const words = pieces.filter((word) => word.cut > 0);
	if (words.length !== 1) return;
	before.splice(from, before.length, { ...words[0], parts: pieces.flatMap(({ parts }) => parts) });
	after.splice(0, to < 0 ? after.length : to);
}

// Makes the sentences of two clips into one, for when they're joined. Everything chosen for both is kept
export function combineSentences(state, first, second) {
	if (!first.sentence || !second.sentence || first.sentence === second.sentence) return;
	// Reversed clips say the end of it first
	const clips = first.reversed && second.reversed ? [second, first] : [first, second];
	const [sentence, other] = clips.map((clip) => findById(state.sentences, clip.sentence));
	if (!sentence || !other) return;
	const shift = sentence.nextPart;
	const settings = getOwnSettings(other, sentence);
	for (const word of other.words) {
		word.settings = { ...settings, ...word.settings };
		for (const part of word.parts) part.id += shift;
	}
	for (const clip of getSentenceClips(state, other.id)) {
		clip.sentence = sentence.id;
		clip.parts = clip.parts.map((id) => id + shift);
	}
	sentence.nextPart += other.nextPart;
	sentence.sources = joinSources(sentence.sources, other.sources);
	const isUnchanged = [sentence, other].map(({ words }) => words.length).join();
	joinCut(sentence.words, other.words, (from, to) => {
		for (const clip of getSentenceClips(state, sentence.id)) clip.parts = [...new Set(clip.parts.map((id) => id === from ? to : id))];
	});
	const isSame = isUnchanged === [sentence, other].map(({ words }) => words.length).join();
	sentence.text = isSame ? [sentence.text, other.text].filter(Boolean).join(" ") : getText([...sentence.words, ...other.words]);
	sentence.words.push(...other.words);
	state.sentences = state.sentences.filter((found) => found !== other);
}

/* Edits. Those which choose recordings return whether there's anything left to hear. If not, they should be cancelled */

// The options are { sources, settings, chosen }. The last is from getTextAlternatives, and has to be for the same text
export function addSentence(state, text, trackId, start, voices, { sources = null, settings = {}, chosen = null } = {}) {
	return createSentence(state, { text: text.trim(), sources: sources, settings: { ...DEFAULTS, ...settings }, words: readWords(text, voices) }, trackId, start, voices, chosen);
}

function createSentence(state, details, trackId, start, voices, chosen) {
	const sentence = { id: state.nextId++, nextPart: 1, ...details };
	state.sentences.push(sentence);
	const layout = readLayout(state, sentence);
	choose(state, sentence, layout, new Set(sentence.words.keys()), voices, chosen);
	return place(state, sentence, layout, start, trackId) ? sentence : null;
}

// Which words are in both, as pairs of positions. This is the longest list which is in the same order in both
function matchWords(before, after) {
	// Comparing every word with every other is slow for long recordings, but most edits only change a few
	const shortest = Math.min(before.length, after.length);
	let same = 0;
	while (same < shortest && before[same].key === after[same].key) same++;
	let sameEnd = 0;
	while (sameEnd < shortest - same && before[before.length - 1 - sameEnd].key === after[after.length - 1 - sameEnd].key) sameEnd++;
	const pairs = new Map();
	for (let i = 0; i < same; i++) pairs.set(i, i);
	for (const [i, old] of matchMiddle(before.slice(same, before.length - sameEnd), after.slice(same, after.length - sameEnd))) pairs.set(i + same, old + same);
	for (let i = sameEnd; i > 0; i--) pairs.set(after.length - i, before.length - i);
	return pairs;
}

function matchMiddle(before, after) {
	const lengths = Array.from({ length: before.length + 1 }, () => new Array(after.length + 1).fill(0));
	for (let i = before.length - 1; i >= 0; i--) {
		for (let j = after.length - 1; j >= 0; j--) {
			lengths[i][j] = before[i].key === after[j].key ? lengths[i + 1][j + 1] + 1 : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
		}
	}
	const pairs = new Map();
	for (let i = 0, j = 0; i < before.length && j < after.length;) {
		if (before[i].key === after[j].key) pairs.set(j++, i++);
		else if (lengths[i + 1][j] >= lengths[i][j + 1]) i++;
		else j++;
	}
	return pairs;
}

// Only words which weren't there before are chosen. The options are { indexes, sources, settings }. The text only replaces the words from the first
// to the last of the indexes, or all of them if it's null. If there are sources, all of those words are chosen again from them. Returns the
// first and last words which are different, or false. Settings are changed for all of those words too, like in setSentenceSettings, which chooses them again
export function setSentenceText(state, id, text, voices, { indexes = null, sources, settings = {} } = {}) {
	const { sentence, layout } = prepare(state, id);
	const isSwitching = sources !== undefined;
	const [from, to] = indexes ? [Math.min(...indexes), Math.max(...indexes) + 1] : [0, sentence.words.length];
	const before = sentence.words.slice(from, to);
	const spoken = before.filter(isSpoken);
	const typed = readWords(text, voices);
	const pairs = matchWords(spoken, typed);
	const words = typed.map((word, i) => pairs.has(i) ? { ...spoken[pairs.get(i)], text: word.text, pause: word.pause } : word);
	const isTuning = Object.keys(settings).some((name) => name !== "fade"); // Fades don't affect what's chosen
	const isKept = (word, i) => pairs.has(i) && !isSwitching && !isTuning;
	// Sounds stay after the word they were after. Those at either end always stay
	const places = new Map([...pairs].map(([i, old]) => [spoken[old], words[i]]));
	const [leading, trailing, following] = [[], [], new Map(words.map((word) => [word, []]))];
	before.forEach((word, i) => {
		if (isSpoken(word)) return;
		const last = before.slice(0, i).reverse().find(isSpoken);
		const next = before.slice(i + 1).find(isSpoken);
		const { start, end } = word.parts[0];
		if (isSwitching) {
			// It's from the old recordings, so only its silence stays
			if (last && places.has(next) && end - start > LONGEST_JOIN && places.get(next).parts.length > 0) layout.gaps.set(places.get(next).parts[0].id, end - start);
		} else if (!last) leading.push(word);
		else if (!next) trailing.push(word);
		else if (places.has(last)) following.get(places.get(last)).push(word);
	});
	const middle = [...leading, ...words.flatMap((word) => [word, ...following.get(word)]), ...trailing];
	sentence.words = [...sentence.words.slice(0, from), ...middle, ...sentence.words.slice(to)];
	sentence.text = indexes ? getText(sentence.words) : text.trim();
	const replaced = indexes && new Set(words.map((word) => sentence.words.indexOf(word)));
	for (const [name, value] of Object.entries(settings)) changeSetting(sentence, replaced, name, value);
	const changed = new Set();
	// Alternatives the user chose stay if only the settings are different, unless they're all that would change
	const isUnlocking = isSwitching || indexes !== null || words.every((word) => word.parts.every((part) => part.isLocked));
	words.forEach((word, i) => {
		if (isKept(word, i)) return;
		if (isUnlocking) for (const part of word.parts) part.isLocked = false;
		changed.add(sentence.words.indexOf(word));
	});
	if (isSwitching) sentence.sources = indexes ? joinSources(sentence.sources, sources) : sources;
	// An edited clip can have several words in it. If one of them has gone, the rest can't use that clip any more
	const kept = new Set(sentence.words.flatMap((word) => word.parts.map((part) => part.id)));
	release(sentence, layout, [...kept].filter((id) => layout.edited.has(id) && (isSwitching || [...getBlock(layout, id).ids].some((other) => !kept.has(other)))));
	// Deleting words changes the ones on each side of them
	let [first, last] = [0, words.length - 1];
	while (first <= last && isKept(words[first], first) && pairs.get(first) === first) first++;
	while (last >= first && isKept(words[last], last) && pairs.get(last) === spoken.length - words.length + last) last--;
	const find = (i) => words.length > 0 ? words[Math.max(0, Math.min(words.length - 1, i))] : sentence.words[from];
	const ends = [find(first), find(last)];
	return update(state, sentence, changed, voices, layout) && { first: sentence.words.indexOf(ends[0]), last: sentence.words.indexOf(ends[1]) };
}

// Null is everything
function joinSources(a, b) {
	return a === null || b === null ? null : [...new Set([...a, ...b])];
}

// Changes a setting for some words, or for the whole sentence if it's null. The value can be a function which takes what each has now and
// returns the new one, which keeps them different. Undefined resets it
function changeSetting(sentence, indexes, name, value) {
	const getNew = typeof value === "function" ? value : () => value;
	const before = getSettings(sentence)[name];
	if (indexes === null) {
		const whole = getNew(before) ?? DEFAULTS[name];
		if (whole === undefined) delete sentence.settings[name];
		else sentence.settings[name] = whole;
	}
	const usual = getSettings(sentence)[name];
	sentence.words.forEach((word, i) => {
		if (indexes !== null && !indexes.has(i)) return;
		const own = getNew(word.settings[name] ?? before);
		if (own === undefined || own === usual) delete word.settings[name];
		else word.settings[name] = own;
	});
}

// Changes settings for some words, or for the whole sentence if it's null. See changeSetting for the values. Alternatives the user chose stay
// if there's anything else to change, but not if they're what was selected
export function setSentenceSettings(state, id, indexes, settings, voices) {
	const { sentence, layout } = prepare(state, id);
	for (const [name, value] of Object.entries(settings)) changeSetting(sentence, indexes, name, value);
	const changed = indexes || new Set(sentence.words.keys());
	const parts = sentence.words.filter((word, i) => changed.has(i) && isSpoken(word)).flatMap((word) => word.parts);
	if (indexes || parts.every((part) => part.isLocked)) parts.forEach((part) => part.isLocked = false);
	return update(state, sentence, changed, voices, layout);
}

// The same for how many seconds their clips fade for. That doesn't affect which recordings are used, so nothing is chosen again
export function setSentenceFade(state, id, indexes, fade) {
	changeSetting(findById(state.sentences, id), indexes, "fade", fade);
	return true;
}

// The phonemes are a list of shared symbols, or null to look them up again
export function setPronunciation(state, id, index, phones, voices) {
	const { sentence, layout } = prepare(state, id);
	const word = sentence.words[index];
	word.say = phones;
	// Whole words could be said any way, so this has to use phonemes
	if (phones) word.settings.usesWords = false;
	else delete word.settings.usesWords;
	return resetParts(state, sentence, new Set([index]), voices, layout);
}

// Undoes anything done by hand to some words, and chooses them again
export function resetWords(state, id, indexes, voices) {
	const { sentence, layout } = prepare(state, id);
	return resetParts(state, sentence, indexes, voices, layout);
}

function resetParts(state, sentence, indexes, voices, layout) {
	const words = sentence.words.filter((word, i) => indexes.has(i));
	release(sentence, layout, words.flatMap((word) => word.parts.map((part) => part.id)));
	for (const part of words.flatMap((word) => word.parts)) part.isLocked = false;
	return update(state, sentence, indexes, voices, layout);
}

export function canResetWords(state, sentence, indexes) {
	const { edited } = readLayout(state, sentence);
	return sentence.words.some((word, i) => indexes.has(i) && word.parts.some((part) => part.isLocked || edited.has(part.id)));
}

/* Alternatives for part of a sentence */

// Which parts a range of time touches, or if that's null, those in some clips. Touching any of a word is enough for all of it, unless it's the
// only one, as that's how to choose some of its phonemes. This is a Map of the positions of words to Maps of the positions of
// their parts. Those are to null, or to the start and end in the recording if only some of a whole word is selected
export function getSelection(state, sentence, range, clipIds) {
	const clips = getSentenceClips(state, sentence.id);
	const ids = new Set(clips.filter((clip) => clipIds.has(clip.id)).flatMap((clip) => clip.parts));
	const spans = getPartSpans(state, sentence);
	const all = sentence.words.flatMap((word, i) => !isSpoken(word) ? [] : word.parts.map((part, j) => ({ part: part, word: i, place: j, span: spans.get(part.id) }))).filter(({ span }) => span);
	const getOverlap = ({ span }) => Math.min(span.end, range.end) - Math.max(span.start, range.start);
	let found = all.filter((item) => range ? getOverlap(item) >= MIN_DURATION : ids.has(item.part.id));
	const touched = new Set(found.map(({ word }) => word));
	if (range && touched.size > 1) found = all.filter(({ word }) => touched.has(word));
	const selection = new Map();
	for (const { word, place } of found) {
		if (!selection.has(word)) selection.set(word, new Map());
		selection.get(word).set(place, null);
	}
	const [only] = found;
	if (range && found.length === 1 && only.part.type === "word") {
		const clip = clips.find((clip) => clip.parts.includes(only.part.id) && clip.start < range.end && clipEnd(clip) > range.start);
		selection.get(only.word).set(only.place, [range.start, range.end].map((time) => toRecordingTime(clip, time)).sort((a, b) => a - b));
	}
	return selection;
}

// For the search, with everything which isn't selected held. "before" is the same with everything held
function describeSelection(state, sentence, selection, voices) {
	const before = [];
	const words = sentence.words.flatMap((word, i) => {
		if (!isSpoken(word)) return [];
		const described = describeWord(state, sentence, word, new Set(), false, voices);
		const parts = selection.get(i);
		if (!parts) return described;
		let { type, pieces } = described.held;
		let isFree = (piece, j) => parts.has(j);
		const times = parts.get(0);
		if (times && pieces[0].unit) {
			const { recording, first, last } = pieces[0].unit;
			const phones = recording.phone.filter((phone) => phone.first >= first && phone.last <= last);
			const isInside = ({ unit }) => Math.min(unit.end, times[1]) - Math.max(unit.start, times[0]) >= MIN_DURATION;
			const split = phones.map((phone) => ({ key: phone.key, unit: phone }));
			if (split.some(isInside) && !split.every(isInside)) {
				type = "phone";
				pieces = split;
				isFree = isInside;
			}
		}
		before.push(pieces.map((piece, j) => ({ unit: piece.unit, isHeld: !isFree(piece, j) })));
		// Nothing has to stay the same if all of it is selected
		return { ...described, held: pieces.every(isFree) ? null : { type: type, pieces: pieces.map((piece, j) => ({ ...piece, isFree: isFree(piece, j) })) } };
	});
	return { words: words, before: before };
}

// Other ways to say whatever is selected, together. Each is { selection, chosen, cost, runs, fades, isCurrent }, with the best first. Nothing else
// in the sentence changes, but what's beside the selection still counts. This is a generator, like findAlternatives
export function* getAlternatives(state, sentence, selection, voices, limit, isLate) {
	const { words, before } = describeSelection(state, sentence, selection, voices);
	const current = describeRuns(getRuns(before));
	const options = yield* findAlternatives(voices.corpus, words, limit, isLate);
	return options.map((option) => {
		const chosen = spread(sentence.words, option.chosen);
		return { ...option, chosen: chosen, fades: getRunFades(option.runs, chosen, sentence), selection: selection, isCurrent: describeRuns(option.runs) === current };
	});
}

// Uses an alternative, and keeps it from then on
export function applyAlternative(state, id, { selection, chosen }, voices) {
	const { sentence, layout } = prepare(state, id);
	release(sentence, layout, [...selection.keys()].flatMap((i) => sentence.words[i].parts.map((part) => part.id)));
	for (const i of selection.keys()) {
		const word = sentence.words[i];
		const old = word.parts;
		word.parts = chosen[i].map((piece, j) => {
			const before = old[j];
			if (piece.isHeld && before && before.type === piece.type) return before;
			const part = fillPart(state, { id: sentence.nextPart++, type: piece.type, key: piece.key, joins: piece.joins, isLocked: true }, piece.unit, voices);
			if (old.length > 0) replace(layout, part.id, (before || old[0]).id, Boolean(before));
			return part;
		});
	}
	return update(state, sentence, new Set(), voices, layout);
}

// Makes a separate sentence which only has what an alternative is for, and keeps it like applyAlternative does. The original sentence can be
// from a copy of the state, and isn't changed
export function addAlternative(state, original, { selection, chosen }, trackId, start, voices) {
	const words = [];
	const found = [];
	let last = null; // The piece before, which a clip can only carry on from if it's here too
	original.words.forEach((word, i) => {
		if (!isSpoken(word)) return;
		const pieces = chosen[i].map((piece) => {
			const joins = piece.joins && last !== null && !last.isHeld;
			last = piece;
			return { ...piece, joins: joins };
		});
		if (!selection.has(i)) return;
		const { text, key, pause, say } = word;
		const settings = { ...word.settings };
		if (!pieces.some((piece) => piece.isHeld)) {
			words.push({ text, key, pause, say, settings, parts: [] });
			found.push(pieces);
			return;
		}
		// Only part of the word, which is the same as typing those phonemes
		for (const piece of pieces.filter((piece) => !piece.isHeld)) {
			words.push({ text: piece.key, key: piece.key, pause: false, say: [piece.key], settings: { ...settings }, parts: [] });
			found.push([piece]);
		}
	});
	const isWhole = original.words.every((word, i) => !isSpoken(word) || (selection.has(i) && !chosen[i].some((piece) => piece.isHeld)));
	const { sources, settings } = original;
	const sentence = createSentence(state, { text: isWhole ? original.text : getText(words), sources: sources && [...sources], settings: { ...settings }, words: words }, trackId, start, voices, found);
	if (sentence) sentence.words.flatMap((word) => word.parts).forEach((part) => part.isLocked = true);
	return sentence;
}

// Ways to say something which isn't a sentence yet, like getAlternatives. "unknown" has the words which can't be said,
// and "guessed" has { key, pronunciations } for those which were guessed. The settings are those it would have, for addSentence
export function getTextAlternatives(text, voices, limit, settings = {}) {
	const typed = readWords(text, voices);
	const sentence = { settings: settings, words: typed };
	const words = typed.map((word) => ({ key: word.key, pronunciations: getPronunciations(word, voices), settings: getSettings(sentence, word), pause: word.pause, held: null }));
	const unknown = words.filter(({ key, pronunciations }) => pronunciations.length === 0 && voices.corpus.find("word", key).length === 0).map(({ key }) => key);
	const options = words.length > 0 ? finish(findAlternatives(voices.corpus, words, limit)) : [];
	return { options: options.map((option) => ({ ...option, fades: getRunFades(option.runs, option.chosen, sentence) })), unknown: [...new Set(unknown)], guessed: words.filter((word, i) => isGuessed(typed[i], voices)) };
}

// Makes each clip a sentence of its own
export function separateClips(state, id) {
	state.sentences = state.sentences.filter((sentence) => sentence.id !== id);
	for (const clip of state.clips) {
		if (clip.sentence !== id) continue;
		delete clip.sentence;
		delete clip.parts;
	}
}

// Sentences stay after their clips are deleted, like groups, but there's no need to save those
export function getUsedSentences(state) {
	const used = new Set(state.clips.map((clip) => clip.sentence));
	return state.sentences.filter((sentence) => used.has(sentence.id));
}
