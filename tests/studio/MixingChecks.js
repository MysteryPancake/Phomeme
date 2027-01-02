// Checks for mixing: symbols, the dictionary, choosing recordings and editing sentences

import { editBoundaries, isJoined } from "../../scripts/studio/Neighbours.js";
import { Corpus, getWordKey } from "../../scripts/mixing/Corpus.js";
import { Dictionary } from "../../scripts/mixing/Dictionary.js";
import { Guesser, readNumber } from "../../scripts/mixing/Guesser.js";
import { DEFAULTS, findAlternatives, findBest, finish } from "../../scripts/mixing/Search.js";
import { Symbols } from "../../scripts/mixing/Symbols.js";
import { addGroup, addTrack, clipEnd, copyClips, cutRange, detachRange, getSourceEnd, moveClips, pasteClips, pasteOnRow, removeClips, setTempo, splitClips, trimEnd, useGroup } from "../../scripts/studio/Clips.js";
import { getSoundKey } from "../../scripts/studio/AlternativeList.js";
import { ClipStrip } from "../../scripts/studio/ClipStrip.js";
import { findFades } from "../../scripts/studio/Crossfades.js";
import { scheduleClips } from "../../scripts/studio/Engine.js";
import { Previews } from "../../scripts/studio/Previews.js";
import { Snippets } from "../../scripts/studio/Snippets.js";
import { EXAMPLES } from "../../scripts/studio/PhonemePanel.js";
import { createWav } from "../../scripts/studio/Wav.js";
import { getTranscriptKey, Library } from "../../scripts/studio/Library.js";
import { Mixing } from "../../scripts/studio/Mixing.js";
import { createState } from "../../scripts/studio/Project.js";
import { createProjectFile, readProjectFile } from "../../scripts/studio/ProjectFile.js";
import { followTiming } from "../../scripts/studio/ClipTiming.js";
import { moveBoundary } from "../../scripts/studio/Labels.js";
import { addAlternative, addSentence, applyAlternative, canResetWords, describeGuesses, getAlternatives, getPartSpans, getSelection, getSentenceClips, getTextAlternatives, getTitle, getWordStatus, getRunFades, isSpoken, joinClips, resetWords, separateClips, setPronunciation, setSentenceFade, splitAt, setSentenceSettings, setSentenceText } from "../../scripts/studio/Sentences.js";
import { readTranscript } from "../../scripts/studio/Transcripts.js";

const LENGTH = 0.1; // Seconds for each phoneme

// Words are written as "my:M,AY". A "|" is a second of silence. Lengths can be changed with "my:M,AY*2"
function createTiers(text) {
	const tiers = [{ name: "words", labels: [] }, { name: "phones", labels: [] }];
	let time = 1;
	for (const piece of text.split(" ")) {
		if (piece === "|") {
			time += 1;
			continue;
		}
		const [word, rest] = piece.split(":");
		const [phones, scale = 1] = rest.split("*");
		const start = time;
		for (const phone of phones.split(",")) {
			tiers[1].labels.push({ start: time, end: time + LENGTH * scale, label: phone.toLowerCase() });
			time += LENGTH * scale;
		}
		tiers[0].labels.push({ start: start, end: time, label: word });
	}
	return tiers;
}

const DICTIONARY = new Dictionary("my M AY1\ndog D AO1 G\nis IH1 Z\nnamed N EY1 M D\njeff JH EH1 F\nbob B AA1 B\nthe DH AH0\nthe(2) DH AH1\nthe(3) DH IY0 # a comment");
const GUESSER = { get: (word) => word === "bodge" ? [["B", "AA", "JH"]] : [] };

function near(a, b) {
	return Math.abs(a - b) < 1e-6;
}

export async function checkMixing(check) {
	const symbols = new Symbols(await (await fetch(new URL("../../data/mixing/symbols.json", import.meta.url))).json());
	await checkSymbols(check, symbols);
	checkSearch(check, symbols);
	checkSentences(check, symbols);
	checkClips(check, symbols);
	checkCuts(check, symbols);
	checkSources(check);
	await checkStrips(check);
	await checkPreviewFades(check);
	await checkSaving(check, symbols);
	await checkFiles(check, symbols);
}

// Alternatives are drawn and played from pieces of recordings, which don't have to stay decoded
async function checkStrips(check) {
	const context = new OfflineAudioContext(1, 1, 44100);
	const library = new Library(context);
	// The first second is silent, and the next is loud
	const samples = Float32Array.from({ length: 88200 }, (_, i) => i < 44100 ? 0 : Math.sin(i / 20) * 0.9);
	const audio = library.add("audio", "a.wav", { blob: await createWav([samples], 44100, false), duration: 2 });
	const transcript = library.addTranscript("a.json", [{ name: "words", labels: [{ start: 0, end: 1, label: "quiet" }, { start: 1, end: 2, label: "loud" }] }, { name: "phones", labels: [{ start: 0, end: 1, label: "k" }, { start: 1, end: 2, label: "l" }] }]);
	library.group([audio, transcript]);
	let decoded = 0;
	const decode = library.decode.bind(library);
	library.decode = (blob) => {
		decoded++;
		return decode(blob);
	};
	const snippets = new Snippets(library);
	const [quiet, loud] = await Promise.all([snippets.get(audio, 0.25, 0.5), snippets.get(audio, 1.25, 1.75)]);
	const isSame = [...loud.buffer.getChannelData(0)].every((value, i) => Math.abs(value - samples[loud.first + i]) < 1e-3);
	check("Pieces of a recording are cut without keeping all of it", decoded === 1 && audio.buffer === null && isSame && quiet.peaks.high < 1e-3 && loud.first / 44100 <= 1.25 && (loud.first + loud.buffer.length) / 44100 >= 1.75);
	check("Pieces are remembered", await snippets.get(audio, 0.25, 0.5) === quiet && decoded === 1);
	const small = new Snippets(library, 1);
	await small.get(audio, 0.25, 0.5);
	const last = await small.get(audio, 1.25, 1.75);
	check("Old pieces are forgotten", small.find(audio, 0.25, 0.5) === null && small.find(audio, 1.25, 1.75) === last);
	audio.duration = 9;
	check("A recording with the wrong length isn't used", await new Snippets(library).get(audio, 0, 1) === null);
	audio.duration = 2;

	const canvas = document.createElement("canvas");
	canvas.style.cssText = "position: fixed; left: 0; top: 0; width: 300px; height: 72px";
	document.body.append(canvas);
	const timeline = { library, showsPitch: false, showsWindows: false };
	const runs = [[{ recording: { id: transcript.id }, start: 1.25, end: 1.75 }], [{ recording: { id: transcript.id }, start: 0.25, end: 0.5 }]];
	const strip = new ClipStrip(timeline, canvas, new Previews(library).create({ runs }));
	check("Only what hasn't been decoded is missing", strip.getMissing().length === 2);
	const getColors = () => [150, 290].map((x) => {
		const color = canvas.getContext("2d").getImageData(Math.round(x * canvas.width / 300), Math.round(17 * canvas.height / 72), 1, 1).data.slice(0, 3);
		return Math.max(...color) - Math.min(...color) < 15 ? "grey" : "coloured";
	}).join();
	strip.draw(0, false);
	const waiting = getColors();
	strip.preview.pieces[0].snippet = snippets.find(audio, 1.25, 1.75);
	strip.draw(0, false);
	const half = getColors();
	strip.isBroken = () => true;
	strip.draw(0, false);
	const broken = getColors();
	check("Each piece is grey until its sound is ready, unless it can't be", waiting === "grey,grey" && half === "coloured,grey" && broken === "coloured,coloured", [waiting, half, broken].join(" / "));
	strip.isBroken = () => false;
	await strip.preview.load();
	strip.draw(0, false);
	const ratio = canvas.width / 300;
	const pixels = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
	const read = (x, y) => [...pixels.slice((Math.round(y * ratio) * canvas.width + Math.round(x * ratio)) * 4).slice(0, 4)];
	const isWave = (x, y) => read(x, y)[1] > 170;
	// The loud one is twice as long, so it's the first two thirds
	check("Alternatives fill the whole width, in the order they play", strip.getMissing().length === 0 && [2, 100, 198].every((x) => isWave(x, 24)) && [203, 250, 297].every((x) => !isWave(x, 24) && read(x, 24)[3] === 255), [2, 198, 203, 297].map((x) => read(x, 24).join(" ")).join(" / "));
	canvas.remove();
	check("The same sounds have the same key", getSoundKey({ runs }) === getSoundKey({ runs: [[{ ...runs[0][0], end: 1.5 }, { ...runs[0][0], start: 1.5 }], runs[1]] }) && getSoundKey({ runs }) !== getSoundKey({ runs: [...runs].reverse() }));
	check("Different fades have different keys", getSoundKey({ runs, fades: [0.03] }) !== getSoundKey({ runs, fades: [0.1] }));
}

// Alternatives fade the same way as the sentences they become
async function checkPreviewFades(check) {
	const rate = 44100;
	const library = new Library(new OfflineAudioContext(1, 1, rate));
	// A buzz whose pitch rises, so each place sounds different and has peaks to line up
	let phase = 0;
	const samples = Float32Array.from({ length: rate * 3 }, (_, i) => {
		phase += (100 + i / rate * 20) / rate;
		return Array.from({ length: 12 }, (_, j) => Math.cos(phase * (j + 1) * Math.PI * 2)).reduce((a, b) => a + b) / 15;
	});
	const audio = library.add("audio", "a.wav", { blob: await createWav([samples], rate, false), duration: 3 });
	const transcript = library.addTranscript("a.json", [{ name: "words", labels: [{ start: 0, end: 3, label: "buzz" }] }, { name: "phones", labels: [{ start: 0, end: 3, label: "z" }] }]);
	library.group([audio, transcript]);
	const recording = { id: transcript.id };
	const runs = [[{ recording, start: 2, end: 2.4 }], [{ recording, start: 0.5, end: 0.9 }], [{ recording, start: 1.2, end: 1.5 }]];
	const previews = new Previews(library);
	const preview = previews.create({ runs, fades: [0.03, 0.1] });
	await preview.load();
	const { state, pieces } = preview;
	const spans = (state) => findFades(state).map(({ start, end }) => `${start.toFixed(3)}-${end.toFixed(3)}`).join();
	const sounding = preview.getSounding();
	check("Alternatives fade for as long as their sentence would", spans(state) === "0.385-0.415,0.750-0.850" && spans(sounding) === spans(state), spans(state));
	check("Alternatives are cut if fading is turned off", previews.create({ runs, fades: [0, 0] }).fades.length === 0);
	check("The peaks beside the fades are known", audio.buffer === null && pieces.every(({ snippet }) => snippet.marks.length > 10));
	const render = async (state, library) => {
		const context = new OfflineAudioContext(1, Math.round(1.1 * rate), rate);
		scheduleClips(context, state, library, 0, 0);
		return (await context.startRendering()).getChannelData(0);
	};
	const heard = await render(sounding, previews.sounds);
	const halves = sounding.clips.map((clip) => ({ ...clip, sentence: undefined }));
	const cut = await render({ ...sounding, clips: halves }, previews.sounds);
	audio.buffer = await library.decode(audio.blob);
	await library.crossfades.prepare(state, new AbortController().signal);
	const expected = await render(state, library);
	const getDifference = (a, b) => a.reduce((most, value, i) => Math.max(most, Math.abs(value - b[i])), 0);
	const [difference, unfaded] = [getDifference(heard, expected), getDifference(cut, expected)];
	check("Alternatives sound the same as on the timeline", difference < 0.02 && unfaded > 0.1, `${difference.toFixed(4)}, or ${unfaded.toFixed(4)} without fades`);
	audio.buffer = null;
	const canvas = document.createElement("canvas");
	canvas.style.cssText = "position: fixed; left: 0; top: 0; width: 600px; height: 72px";
	document.body.append(canvas);
	const draw = (fades) => {
		const drawn = previews.create({ runs, fades });
		drawn.pieces.forEach((piece, i) => piece.snippet = pieces[i].snippet);
		new ClipStrip({ library, showsPitch: false, showsWindows: false }, canvas, drawn).draw(0, false);
		const { data } = canvas.getContext("2d").getImageData(Math.round(canvas.width * 0.69), 0, Math.round(canvas.width * 0.07), canvas.height);
		let white = 0;
		for (let i = 0; i < data.length; i += 4) white += Math.min(data[i], data[i + 1], data[i + 2]) > 200;
		return white;
	};
	const [faded, plain] = [draw([0.03, 0.1]), draw([0.03, 0])];
	canvas.remove();
	check("The fades of alternatives are drawn", faded > plain + 50, `${faded} and ${plain} white pixels`);
	const { pieces: joined } = previews.create({ runs: [[{ recording, start: 1, end: 1.2 }], [{ recording, start: 1.2, end: 1.5 }]], fades: [0.03] });
	check("Pieces which carry straight on don't fade", joined.length === 1 && joined[0].end === 1.5);
	const unit = (start) => ({ recording, start, end: start + 0.1 });
	const [a, b, c, d] = [0, 1, 2, 0.5].map(unit);
	const chosen = [[{ unit: a }], [{ unit: b }, { unit: c, isHeld: true }], [{ unit: d }]];
	const word = (fade) => ({ settings: fade === undefined ? {} : { fade } });
	const read = (...fades) => getRunFades([[a], [b], [d]], chosen, { settings: { fade: 0.05 }, words: fades.map(word) }).join();
	check("Words with their own fade use it on both sides of alternatives", read(undefined, 0.2, undefined) === "0.2,0.2" && read(undefined, 0.2, 0.1) === "0.2,0.1" && read(undefined, undefined, undefined) === "0.05,0.05" && getRunFades([[a], [b], [d]], chosen).join() === "0.03,0.03");
}

async function checkSymbols(check, symbols) {
	const convert = (text) => [...symbols.convert(text.split(" ")).values()].join(" ");
	const same = ["sh iy s eh d dh ah sil", "SH IY1 S EH1 D DH AH0 sil", "S i: s e d D @ <p:>", "ʃ iː s ɛ d ð ə sil"].map(convert);
	check("Every alphabet becomes the same symbols", same.every((text) => text === "SH IY S EH D DH AH "), same.join(" / "));
	check("Unknown symbols stay as they are", convert("sh iy !!") === "SH IY !!");
	check("Typed phonemes are checked", symbols.parse("jh eh1 F").join() === "JH,EH,F" && symbols.parse("JH XX") === null && symbols.parse("") === null);
	const all = Object.keys(symbols.substitutes);
	check("Every phoneme has substitutes, and they're all real", all.length === 39 && all.every((symbol) => symbols.getSubstitutes(symbol).length > 1 && symbols.getSubstitutes(symbol).every(([other]) => all.includes(other) && other !== symbol)));
	const examples = Object.entries(EXAMPLES);
	const dictionary = new Dictionary(await (await fetch(new URL("../../data/mixing/cmudict.dict", import.meta.url))).text());
	const wrong = examples.filter(([symbol, word]) => !dictionary.get(word.replace(/[[\]]/g, "")).some((phones) => phones.includes(symbol)));
	check("The Phonemes panel has every phoneme, in words which use them", examples.length === all.length && all.every((symbol) => examples.some(([other]) => other === symbol)) && wrong.length === 0, wrong.join(" "));
	check("The dictionary has every different pronunciation", DICTIONARY.get("the").map((phones) => phones.join(" ")).join() === "DH AH,DH IY" && DICTIONARY.get("nothing").length === 0);
	check("Words are compared without punctuation", ["\u201cDog\u2019s,\u201d", "'cause", "(Jeff)", "..."].map(getWordKey).join() === "dog's,cause,jeff,");
}

function checkSearch(check, symbols) {
	const search = (recordings, text, settings = {}) => {
		const corpus = new Corpus(recordings.map((recording, i) => ({ id: `r${i}`, tiers: createTiers(recording) })), symbols);
		const words = text.split(" ").map((word) => ({ key: word.replace(",", ""), pronunciations: DICTIONARY.get(word.replace(",", "")), settings: { ...DEFAULTS, ...settings }, pause: word.includes(","), held: null }));
		return findBest(corpus, words).map((pieces) => pieces.map(({ type, unit, joins }) => unit ? `${joins ? "+" : ""}${unit.recording.id}:${type === "word" ? unit.key : unit.label}@${unit.start.toFixed(1)}` : "none").join(" ")).join(" | ");
	};
	const whole = "my:M,AY dog:D,AO,G is:IH,Z";
	check("Whole words are used first, and runs stay together", search(["is:IH,Z my:M,AY | dog:D,AO,G", whole], "my dog is") === "r1:my@1.0 | +r1:dog@1.2 | +r1:is@1.5");
	check("Words which aren't there are made from phonemes", search(["jet:JH,EH,T off:AO,F"], "jeff") === "r0:jh@1.0 +r0:eh@1.1 r0:f@1.4");
	check("Whole words can be turned off", search([whole], "dog", { usesWords: false }) === "r0:d@1.2 +r0:ao@1.3 +r0:g@1.4");
	// Three cuts cost more than one length which is wrong, until cuts matter less
	const slow = ["my:M,AY*1.5 dog:D,AO,G*1.5 is:IH,Z*1.5", "my:M,AY | my:M,AY", "dog:D,AO,G | dog:D,AO,G", "is:IH,Z | is:IH,Z"];
	check("Long runs are worth some of the wrong length", /^r0\S+ \| \+r0\S+ \| \+r0\S+$/.test(search(slow, "my dog is")), search(slow, "my dog is"));
	const exact = search(slow, "my dog is", { before: 0, after: 0, cuts: 10 });
	check("Duration can matter more than runs", !exact.includes("r0") && !exact.includes("+"), exact);
	// The first "is" follows "dog", the second comes before "named", and the third does both
	const sides = ["dog:D,AO,G is:IH,Z bob:B,AA,B | bob:B,AA,B is:IH,Z named:N,EY,M,D | big:B,IH,G is:IH,Z new:N,UW"];
	check("Matches before and after have their own weights", search(sides, "dog is named", { after: 0, cuts: 0, duration: 0 }).includes("| +r0:is@1.3 |") && search(sides, "dog is named", { before: 0, cuts: 0, duration: 0 }).includes("| r0:is@3.1 |"));
	check("Punctuation prefers words before a pause", search(["dog:D,AO,G is:IH,Z dog:D,AO,G | is:IH,Z"], "dog, is", { before: 0, cuts: 0 }).startsWith("r0:dog@1.5"));
	check("Similar phonemes are used when one is missing", search(["pop:P,AA,P"], "bob") === "r0:p@1.0 +r0:aa@1.1 +r0:p@1.2");
	const corpus = new Corpus([{ id: "r0", tiers: createTiers("bob:B,AA,B pop:P,AA,P | bob:B,AA,B | bob:B,AA,B | bob:B,AA,B | bob:B,AA,B | bob:B,AA,B") }], symbols);
	const say = (settings, isLate) => finish(findAlternatives(corpus, [{ key: "B", pronunciations: [["B"]], settings: { ...DEFAULTS, ...settings }, pause: false, held: null }], 50, isLate)).map(({ runs }) => runs[0][0].key);
	check("Alternatives only sound similar if that's allowed", say({}).includes("P") && say({ usesSimilar: false }).every((key) => key === "B"), say({}).join());
	check("Searching for alternatives stops early if it's late", say({}, () => true).length === 5 && say({}).length > 5);
	check("The pronunciation which fits best is used", search(["thee:DH,IY"], "the") === "r0:dh@1.0 +r0:iy@1.1");
	// A word which can't be said doesn't affect the others, but its expensive cuts mean nearly everything is kept while searching
	let seed = 1;
	const random = (limit) => (seed = seed * 16807 % 2147483647) % limit;
	const known = ["my:M,AY", "dog:D,AO,G", "is:IH,Z", "named:N,EY,M,D", "jeff:JH,EH,F", "bob:B,AA,B", "pop:P,AA,P", "|"];
	const differences = Array.from({ length: 40 }, (_, i) => {
		const recordings = Array.from({ length: 3 }, () => Array.from({ length: 12 }, () => known[random(known.length)]).map((word) => word === "|" ? word : `${word}*${1 + random(4) / 2}`).join(" "));
		const corpus = new Corpus(recordings.map((recording, j) => ({ id: `r${j}`, tiers: createTiers(recording) })), symbols);
		const settings = { ...DEFAULTS, after: 0, cuts: [100, 30, 250][i % 3], usesWords: i % 2 === 0 };
		const words = Array.from({ length: 6 }, () => ["my", "dog", "is", "named", "jeff", "bob"][random(6)]).map((key) => ({ key: key, pronunciations: DICTIONARY.get(key), settings: settings, pause: false, held: null }));
		const last = { key: "xyz", pronunciations: [["XYZ"]], settings: { ...settings, cuts: 1e6 }, pause: false, held: null };
		const describe = (chosen) => chosen.slice(0, words.length).flat().map(({ unit }) => unit && `${unit.recording.id} ${unit.type} ${unit.start}`).join();
		return describe(findBest(corpus, words)) !== describe(findBest(corpus, [...words, last]));
	}).filter(Boolean).length;
	check("Leaving out what can't be cheapest doesn't change what's chosen", differences === 0, differences);
	// Each search of the same corpus remembers what the ones before worked out, which a new one can't
	const createSlow = () => new Corpus(slow.map((recording, i) => ({ id: `r${i}`, tiers: createTiers(recording) })), symbols);
	const reused = createSlow();
	const weights = [{}, { before: 0, after: 0, cuts: 10 }, { duration: 0 }, { duration: 500, cuts: 0 }, { usesWords: false }, { usesWords: false, usesSimilar: false }, {}];
	const describeAll = (corpus, settings) => finish(findAlternatives(corpus, ["my", "dog", "is"].map((key) => ({ key: key, pronunciations: DICTIONARY.get(key), settings: { ...DEFAULTS, ...settings }, pause: false, held: null })), 10)).map(({ cost, runs }) => `${cost} ${runs.map((run) => `${run[0].recording.id}@${run[0].start}`).join()}`).join("|");
	check("Changing weights gives the same results as starting again", weights.every((settings) => describeAll(reused, settings) === describeAll(createSlow(), settings)));
	check("Nothing is used for what can't be said", search(["my:M,AY"], "my xyz dog").startsWith("r0:my@1.0 |  | "));
}

// A project with some recordings, and what Sentences.js needs to use them
function createVoices(symbols, recordings) {
	const sources = new Map(recordings.map((text, i) => [`words${i}`, { name: `Voice ${i}`, files: { audio: `audio${i}`, transcript: `words${i}` }, duration: 30 }]));
	const corpus = new Corpus(recordings.map((text, i) => ({ id: `words${i}`, tiers: createTiers(text) })), symbols);
	return { corpus: corpus, dictionary: DICTIONARY, guesser: GUESSER, getSource: (id) => sources.get(id) };
}

function checkSentences(check, symbols) {
	const voices = createVoices(symbols, ["my:M,AY dog:D,AO,G is:IH,Z | named:N,EY,M,D jeff:JH,EH,F", "dog:D,AO,G*2 | is:IH,Z*2 | named:N,EY,M,D*2 | bob:B,AA,B"]);
	const create = function(text = "my dog is named jeff") {
		const state = createState();
		addTrack(state);
		addTrack(state);
		const sentence = addSentence(state, text, state.tracks[0].id, 5, voices);
		return { state, sentence };
	};
	const describe = (state, sentence) => getSentenceClips(state, sentence.id).map((clip) => `${clip.start.toFixed(1)}-${clipEnd(clip).toFixed(1)}`).join(" ");
	const isTidy = (state, sentence) => getSentenceClips(state, sentence.id).every((clip, i, clips) => i === 0 || near(clip.start, clipEnd(clips[i - 1])));

	const getKept = (state, sentence) => [...sentence.words.keys()].filter((i) => canResetWords(state, sentence, new Set([i]))).join();

	let { state, sentence } = create();
	check("A run is one clip", describe(state, sentence) === "5.0-5.7 5.7-6.4", describe(state, sentence));
	check("Nothing is added if nothing can be said", addSentence(createState(), "xyz", 1, 0, voices) === null);

	const separate = create();
	const pair = getSentenceClips(separate.state, separate.sentence.id);
	editBoundaries(separate.state, new Set(pair.map(({ id }) => id)), "separate", { keepsSentences: true });
	setSentenceSettings(separate.state, separate.sentence.id, new Set([1]), { usesWords: false }, voices);
	const rebuilt = getSentenceClips(separate.state, separate.sentence.id);
	const edge = rebuilt.findIndex((clip) => clip.joinIn < 0);
	check("Remixing a sentence preserves a manual separation", edge > 0 && rebuilt[edge - 1].joinOut === rebuilt[edge].joinIn && !isJoined(rebuilt[edge - 1], rebuilt[edge]));

	// Correcting the timing of a recording which a sentence uses
	const timed = create();
	const first = getSentenceClips(timed.state, timed.sentence.id)[0];
	const spots = describe(timed.state, timed.sentence);
	const untimed = JSON.stringify(timed.state);
	const { recording } = voices.corpus.find("word", "my")[0];
	const imported = createTiers("my:M,AY dog:D,AO,G is:IH,Z | named:N,EY,M,D jeff:JH,EH,F");
	const partEnds = () => timed.sentence.words.flatMap((word) => word.parts).filter((part) => part.group === first.group).map((part) => part.end);
	const oldEnd = getSourceEnd(first);
	const corrected = moveBoundary(imported, oldEnd, oldEnd + 0.05).tiers;
	check("Correcting a label moves the parts of a sentence and keeps its clips in place", followTiming(timed.state, recording.id, imported, corrected) && near(getSourceEnd(first), oldEnd + 0.05) && partEnds().some((end) => near(end, oldEnd + 0.05)) && first.stretch < 1 && describe(timed.state, timed.sentence) === spots, `${oldEnd} to ${getSourceEnd(first)}`);
	followTiming(timed.state, recording.id, corrected, imported);
	check("Undoing it puts the sentence back", near(getSourceEnd(first), oldEnd) && first.stretch === undefined && describe(timed.state, timed.sentence) === spots && JSON.parse(untimed).clips.length === timed.state.clips.length);

	// Changing some words
	setSentenceSettings(state, sentence.id, new Set([1, 2, 3]), { usesWords: false, duration: 0, cuts: 500 }, voices);
	const phones = sentence.words.map((word) => word.parts[0].type).join();
	check("Only the chosen words change, and the rest stays joined up", phones === "word,phone,phone,phone,word" && isTidy(state, sentence) && near(getSentenceClips(state, sentence.id)[0].start, 5), phones);
	setSentenceSettings(state, sentence.id, null, { usesWords: true }, voices);
	check("Changing the whole sentence replaces settings for its words", sentence.words.every((word) => word.parts[0].type === "word" && !("usesWords" in word.settings)) && sentence.words[1].settings.cuts === 500);
	const relative = structuredClone(state);
	const [copy] = relative.sentences;
	const usualCuts = copy.settings.cuts;
	const getCuts = () => copy.words.map((word) => word.settings.cuts ?? copy.settings.cuts).join();
	setSentenceSettings(relative, copy.id, new Set([0, 1]), { cuts: (before) => before + 20 }, voices);
	const raisedCuts = getCuts();
	setSentenceSettings(relative, copy.id, null, { cuts: (before) => before - 20 }, voices);
	check("Words with different settings can change by the same amount", raisedCuts === [usualCuts + 20, 520, 500, 500, usualCuts].join() && getCuts() === [usualCuts, 500, 480, 480, usualCuts - 20].join(), `${raisedCuts} / ${getCuts()}`);
	setSentenceFade(relative, copy.id, new Set([1]), 0.1);
	setSentenceFade(relative, copy.id, null, (before) => before + 0.01);
	check("So can their fades", near(copy.settings.fade, 0.04) && near(copy.words[1].settings.fade, 0.11) && copy.words[0].settings.fade === undefined);

	// Fades don't choose anything again
	const unfaded = JSON.stringify(state);
	const withoutFades = () => JSON.stringify(state, (key, value) => key === "fade" ? undefined : value);
	setSentenceFade(state, sentence.id, new Set([1]), 0.1);
	check("Changing the fade of a word changes nothing else", sentence.words[1].settings.fade === 0.1 && sentence.settings.fade === undefined && withoutFades() === unfaded);
	setSentenceFade(state, sentence.id, null, 0.05);
	check("Changing the fade of a sentence replaces its words", sentence.settings.fade === 0.05 && sentence.words.every(({ settings }) => settings.fade === undefined));
	setSentenceFade(state, sentence.id, new Set([1]), 0.05);
	setSentenceFade(state, sentence.id, null, undefined);
	check("Resetting the fade leaves nothing to save", JSON.stringify(state) === unfaded);

	// Moving and editing by hand
	({ state, sentence } = create());
	const other = addGroup(state, "Other", { audio: "x" }, 5);
	state.clips.push({ id: state.nextId++, group: other.id, track: state.tracks[1].id, start: 6, offset: 0, duration: 1, volume: 0, pan: 0 });
	let clips = getSentenceClips(state, sentence.id);
	clips[1].volume = -6;
	moveClips(state, new Set([clips[1].id]), 0.5, 0);
	setSentenceText(state, sentence.id, "my dog is named bob", voices);
	clips = getSentenceClips(state, sentence.id);
	check("Editing the text keeps the other words, their gaps and their volume", near(clips[0].start, 5) && near(clips[1].start, 6.2) && clips[1].volume === -6 && sentence.words[4].parts[0].key === "bob" && state.clips.some((clip) => clip.group === other.id && clip.start === 6), describe(state, sentence));
	setSentenceText(state, sentence.id, "my dog", voices);
	check("Deleting words shortens it", describe(state, sentence) === "5.0-5.5", describe(state, sentence));

	({ state, sentence } = create());
	clips = getSentenceClips(state, sentence.id);
	trimEnd(state, clips[1], 6);
	const trimmed = { ...clips[1] };
	setSentenceSettings(state, sentence.id, null, { usesWords: false }, voices);
	clips = getSentenceClips(state, sentence.id);
	const kept = clips[clips.length - 1];
	check("Clips trimmed by hand stay when the rest changes", kept.id === trimmed.id && near(kept.duration, trimmed.duration) && sentence.words[0].parts[0].type === "phone" && isTidy(state, sentence) && getKept(state, sentence) === "3,4", describe(state, sentence));
	check("Edited words can be reset", canResetWords(state, sentence, new Set([4])) && !canResetWords(state, sentence, new Set([0])));
	resetWords(state, sentence.id, new Set([3, 4]), voices);
	check("Resetting words chooses them again", getKept(state, sentence) === "" && sentence.words[4].parts[0].type === "phone" && isTidy(state, sentence));

	({ state, sentence } = create());
	splitClips(state, new Set([getSentenceClips(state, sentence.id)[0].id]), 5.3);
	setSentenceText(state, sentence.id, "my dog is named bob", voices);
	check("Split clips stay split", describe(state, sentence).startsWith("5.0-5.3 5.3-5.7 "), describe(state, sentence));
	setSentenceText(state, sentence.id, "my is named bob", voices);
	check("Deleting a word from a split clip doesn't leave its sound behind", isTidy(state, sentence) && getSentenceClips(state, sentence.id).reduce((total, clip) => total + clip.duration, 0) < 2, describe(state, sentence));

	({ state, sentence } = create());
	cutRange(state, { top: 0, bottom: 0, start: 5.2, end: 5.5 });
	setSentenceSettings(state, sentence.id, new Set([4]), { usesWords: false }, voices);
	check("Parts which were cut out don't come back", describe(state, sentence).startsWith("5.0-5.2 5.5-5.7"), describe(state, sentence));
	({ state, sentence } = create());
	removeClips(state, new Set([getSentenceClips(state, sentence.id)[1].id]));
	setSentenceSettings(state, sentence.id, null, { cuts: 50 }, voices);
	check("Deleted clips don't come back", getSentenceClips(state, sentence.id).length === 1);

	// Choosing by hand
	({ state, sentence } = create());
	const all = new Set(state.clips.map((clip) => clip.id));
	const select = (start, end) => getSelection(state, sentence, { start, end }, all);
	const list = (selection) => finish(getAlternatives(state, sentence, selection, voices, 10));
	const describeRuns = ({ runs }) => runs.map((run) => `${run[0].recording.id}:${run.map((unit) => unit.key).join(" ")}`).join(" | ");
	let options = list(select(5, 5.5));
	check("Alternatives are for everything selected, together", options[0].isCurrent && describeRuns(options[0]) === "words0:my dog" && options.every(({ chosen }) => chosen[0].length > 0 && chosen[1].length > 0 && chosen[2].every((piece) => piece.isHeld)) && options.some((option) => describeRuns(option) === "words0:my | words1:dog"), options.map(describeRuns).join(" / "));
	check("Alternatives are all different", new Set(options.map(describeRuns)).size === options.length);
	options = list(select(5.2, 5.5));
	const slow = options.find(({ runs }) => runs.length === 1 && runs[0][0].type === "word" && runs[0][0].recording.id === "words1");
	applyAlternative(state, sentence.id, slow, voices);
	check("Using an alternative moves the rest along", near(getPartSpans(state, sentence).get(sentence.words[2].parts[0].id).start, 5.8) && isTidy(state, sentence), describe(state, sentence));
	setSentenceSettings(state, sentence.id, null, { usesWords: false }, voices);
	check("Alternatives stay when the rest changes", sentence.words[1].parts.length === 1 && near(sentence.words[1].parts[0].end - sentence.words[1].parts[0].start, 0.6) && isTidy(state, sentence) && sentence.words[0].parts.length === 2);
	setSentenceSettings(state, sentence.id, new Set([1]), { cuts: 50 }, voices);
	check("Changing the settings of an alternative chooses it again", sentence.words[1].parts.length === 3);
	// The middle phoneme of "dog", while it's still one clip
	({ state, sentence } = create());
	const showWords = (...range) => [...select(...range).keys()].join();
	check("Touching any of a word selects it", [showWords(5.15, 5.25), showWords(5.18, 5.52), showWords(5.68, 5.72), showWords(5.2, 5.5)].join(" ") === "0,1 0,1,2 2,3 1", [showWords(5.15, 5.25), showWords(5.18, 5.52), showWords(5.68, 5.72), showWords(5.2, 5.5)].join(" "));
	const inPhonemes = create();
	setSentenceSettings(inPhonemes.state, inPhonemes.sentence.id, null, { usesWords: false }, voices);
	const showParts = (start, end) => [...getSelection(inPhonemes.state, inPhonemes.sentence, { start, end }, new Set())].map(([word, parts]) => `${word}:${[...parts.keys()].join("")}`).join(" ");
	check("Words made of phonemes are the same, unless it's only inside one", `${showParts(5.45, 5.55)}, ${showParts(5.35, 5.45)}` === "1:012 2:01, 1:12", `${showParts(5.45, 5.55)}, ${showParts(5.35, 5.45)}`);
	const phoneme = getSelection(state, sentence, { start: 5.31, end: 5.39 }, new Set());
	options = list(phoneme);
	check("One phoneme of a whole word has its own alternatives", options.length > 1 && options.every(({ chosen }) => chosen[1].map((piece) => piece.isHeld).join() === "true,false,true"), options.map(describeRuns).join(" / "));
	applyAlternative(state, sentence.id, options.find((option) => describeRuns(option) === "words1:AO"), voices);
	check("The rest of its word stays the same", sentence.words[1].parts.map((part) => part.key).join() === "D,AO,G" && near(sentence.words[1].parts[1].end - sentence.words[1].parts[1].start, 0.2) && near(sentence.words[1].parts[0].start, 1.2) && isTidy(state, sentence), describe(state, sentence));
	// Dropped somewhere else, which leaves the original alone
	const drop = (selection, option) => {
		const before = JSON.stringify([state.clips, state.sentences]);
		const added = addAlternative(state, sentence, option, state.tracks[1].id, 20, voices);
		const clips = getSentenceClips(state, added.id);
		const length = option.runs.reduce((total, run) => total + run[run.length - 1].end - run[0].start, 0);
		return {
			added, isRight: JSON.stringify([state.clips.filter((clip) => clip.sentence !== added.id), state.sentences.filter((other) => other !== added)]) === before && isTidy(state, added) && near(clips[0].start, 20) &&
				clips.every((clip) => clip.track === state.tracks[1].id) && near(clipEnd(clips[clips.length - 1]), 20 + length) && clips.length === option.runs.length && clips.every((clip, i) => near(clip.offset, option.runs[i][0].start)) && added.words.flatMap(({ parts }) => parts).every(({ isLocked }) => isLocked)
		};
	};
	({ state, sentence } = create());
	const some = new Map([[0, new Map([[0, null]])], [1, new Map([[0, null]])]]);
	const dropped = list(some).map((option) => drop(some, option));
	check("An alternative can be its own sentence, which sounds the same", dropped.length > 1 && dropped.every(({ isRight, added }) => isRight && added.text === "my dog"), dropped.map(({ isRight, added }) => `${added.text} ${isRight}`).join());
	const apart = new Map([[0, new Map([[0, null]])], [2, new Map([[0, null]])]]);
	check("Its words can have others between them", list(apart).every((option) => drop(apart, option).isRight));
	const middle = getSelection(state, sentence, { start: 5.31, end: 5.39 }, new Set());
	const phone = drop(middle, list(middle)[0]);
	check("So can part of a word", phone.isRight && phone.added.text === "AO" && phone.added.words.length === 1 && phone.added.words[0].say.join() === "AO", JSON.stringify(phone.added.words));
	const typed = getTextAlternatives("bob blah HH", voices, 5);
	check("Typed text has alternatives before it's added", typed.options.length > 0 && typed.unknown.join() === "blah" && typed.guessed.length === 0);
	const guess = getTextAlternatives("bob bodge", voices, 5);
	check("Words which aren't in the dictionary are guessed", guess.unknown.length === 0 && guess.options[0].chosen[1].map((piece) => piece.unit.key).join() === "B,AA,JH" && describeGuesses(guess.guessed) === "Guessed: bodge (B AA JH)", describeGuesses(guess.guessed));
	const numbers = create("my 21, dog");
	// Something has to be found for a sentence to be made, so they all start with "dog"
	const read = (text, recorded = voices) => {
		const { state } = create();
		return addSentence(state, `dog ${text}`, state.tracks[1].id, 0, recorded).words.slice(1).map(({ key, pause }) => key + (pause ? "," : "")).join(" ");
	};
	check("Typed numbers become words", numbers.sentence.words.map(({ key, pause }) => key + (pause ? "," : "")).join(" ") === "my twenty one, dog" && numbers.sentence.text === "my 21, dog");
	const amounts = {
		"my 10 km, dog": "my ten kilometers, dog", "$5 million!": "five million dollars,", "5 in": "five in", "5-10 km": "five ten kilometers", "100 km/h": "one hundred kilometers per hour", "5 $10": "five ten dollars",
		"20 \u20ac (10 kg)": "twenty euros ten kilograms", "my/dog well-known": "my dog well known", "5 M AY": "five M AY", "5 minutes": "five minutes", "10, km": "ten, km"
	};
	const misread = Object.keys(amounts).filter((text) => read(text) !== amounts[text]);
	check("Money and units can have spaces inside", misread.length === 0, misread.map((text) => `${text}: ${read(text)}`).join(" / "));
	const digits = createVoices(symbols, ["10:T,EH,N dog:D,AO,G"]);
	const money = createVoices(symbols, ["$5:F,AY,V,D,AA,L,ER,Z dog:D,AO,G"]);
	check("Numbers stay as they are in transcripts", read("10 10km $10", digits) === "10 10 kilometers 10 dollars", read("10 10km $10", digits));
	check("Symbols in transcripts have to match", read("$5 5", money) === "5 five", read("$5 5", money));
	const single = create("AO");
	check("A single phoneme can be typed", single.sentence.words[0].parts.map((part) => `${part.type} ${part.said}`).join() === "phone AO" && getSentenceClips(single.state, single.sentence.id).length === 1);
	const option = getTextAlternatives("my dog", voices, 5).options[1];
	const added = addSentence(single.state, "my dog", single.state.tracks[1].id, 0, voices, { chosen: option.chosen });
	const tuned = getTextAlternatives("my dog", voices, 5, { usesWords: false, fade: 0.2 });
	check("Settings change them too", tuned.options.length > 0 && tuned.options.every(({ chosen }) => chosen.flat().every(({ type }) => type === "phone")) && tuned.options.flatMap(({ fades }) => fades).every((fade) => fade === 0.2));
	const own = addSentence(single.state, "my dog", single.state.tracks[1].id, 20, voices, { chosen: tuned.options[0].chosen, settings: { usesWords: false, fade: 0.2 } });
	check("The sentence keeps those settings", own.settings.usesWords === false && own.settings.fade === 0.2 && own.words.flatMap(({ parts }) => parts).every(({ type }) => type === "phone"));
	setSentenceText(single.state, own.id, "my dog is", voices, { settings: { usesWords: true, cuts: 300 } });
	check("Text and settings can change together", own.text === "my dog is" && own.settings.cuts === 300 && own.settings.fade === 0.2 && own.words.every(({ parts }) => parts.length === 1 && parts[0].type === "word"), JSON.stringify(own.words));
	setSentenceText(single.state, own.id, "dog", voices, { indexes: new Set([1]), settings: { usesWords: false } });
	check("So can those of some words", own.settings.usesWords === true && own.words.map(({ settings }) => settings.usesWords).join() === ",false,", JSON.stringify(own.words.map(({ settings }) => settings)));
	check("Any of them can be added", added.words.flatMap((word) => word.parts).map((part) => part.start).join() === option.chosen.flat().map((piece) => piece.unit.start).join());

	({ state, sentence } = create());
	setPronunciation(state, sentence.id, 0, ["B", "AA", "B"], voices);
	check("A word can be given other phonemes", sentence.words[0].parts.map((part) => part.said).join() === "B,AA,B" && getWordStatus(sentence.words[0]) === "found");
	setPronunciation(state, sentence.id, 0, null, voices);
	check("Words know if they only sound similar", getWordStatus(addSentence(state, "the", state.tracks[1].id, 0, voices).words[0]) !== "found");

	({ state, sentence } = create());
	setTempo(state, 60);
	setPronunciation(state, sentence.id, 0, ["B", "AA", "B"], voices);
	const stretched = getSentenceClips(state, sentence.id);
	check("Changing a word keeps the stretch of the sentence", isTidy(state, sentence) && stretched.every((clip) => near(clip.stretch, 2)), stretched.map((clip) => clip.stretch).join());

	// Everywhere else
	({ state, sentence } = create());
	const spans = getPartSpans(state, sentence);
	check("Words know where they are", near(spans.get(sentence.words[1].parts[0].id).start, 5.2) && near(spans.get(sentence.words[4].parts[0].id).end, 6.4));
	setTempo(state, 240);
	check("The tempo moves and stretches a sentence as a whole", isTidy(state, sentence) && getSentenceClips(state, sentence.id).every((clip) => near(clip.stretch, 0.5)) && near(getSentenceClips(state, sentence.id)[0].start, 2.5));
	const pasted = pasteClips(state, structuredClone(getSentenceClips(state, sentence.id)), 20);
	check("Copies are separate sentences", state.sentences.length === 2 && pasted.every((clip) => clip.sentence === state.sentences[1].id) && setSentenceText(state, pasted[0].sentence, "jeff", voices) && getSentenceClips(state, sentence.id).length === 2);
	const [part] = pasteClips(state, structuredClone(getSentenceClips(state, sentence.id).slice(0, 1)), 30);
	check("Copies of part of a sentence are ordinary clips", part.sentence === undefined && part.parts === undefined);
	const elsewhere = createState();
	useGroup(elsewhere, { name: "First", files: { audio: "z" }, duration: 3 });
	pasteOnRow(elsewhere, copyClips(state, getSentenceClips(state, sentence.id)), 0, 0);
	check("Sentences can be pasted into other sessions", setSentenceText(elsewhere, elsewhere.sentences[0].id, "my dog is named bob", voices) && isTidy(elsewhere, elsewhere.sentences[0]) && elsewhere.clips.every((clip) => elsewhere.groups.some((group) => group.id === clip.group)));
	separateClips(state, sentence.id);
	check("The clips of a sentence can be separated", state.sentences.every((other) => other.id !== sentence.id) && !state.clips.some((clip) => clip.sentence === sentence.id));
}

// Cutting sentences into several, and joining them again
function checkCuts(check, symbols) {
	const voices = createVoices(symbols, ["my:M,AY dog:D,AO,G is:IH,Z | named:N,EY,M,D jeff:JH,EH,F"]);
	const create = function(settings = {}) {
		const state = createState();
		addTrack(state);
		addSentence(state, "my dog is, named jeff", state.tracks[0].id, 5, voices, { settings });
		return state;
	};
	const everything = ({ clips }) => new Set(clips.map(({ id }) => id));
	const cut = (state, time) => splitAt(state, everything(state), time);
	const join = (state) => editBoundaries(state, everything(state), "join");
	const inOrder = (state) => [...state.clips].sort((a, b) => a.start - b.start);
	const find = (state, clip) => state.sentences.find(({ id }) => id === clip.sentence);
	const describe = (state) => [...new Set(inOrder(state).map(({ sentence }) => sentence))].map((id) => getTitle(state, state.sentences.find((sentence) => sentence.id === id))).join(" | ");
	const heard = (state) => inOrder(state).map(({ start, offset, duration }) => [start, offset, duration].map((value) => value.toFixed(3)).join()).join(" ");
	const isSound = (state) => state.sentences.every(({ words, nextPart }) => {
		const ids = words.flatMap(({ parts }) => parts.map(({ id }) => id));
		return new Set(ids).size === ids.length && ids.every((id) => id < nextPart);
	}) && state.clips.every((clip) => clip.parts.length > 0 && clip.parts.every((id) => find(state, clip).words.some(({ parts }) => parts.some((part) => part.id === id))));

	let state = create();
	const before = heard(state);
	cut(state, 5.2);
	cut(state, 6.1);
	check("Cutting a sentence makes several", describe(state) === "my | dog is, named | jeff" && state.sentences.length === 3 && isSound(state), describe(state));
	const separately = heard(state);
	const middle = inOrder(state)[1].sentence;
	moveClips(state, new Set(getSentenceClips(state, middle).map(({ id }) => id)), 10, 0);
	check("Each part moves by itself", getSentenceClips(state, middle).length === 2 && describe(state) === "my | jeff | dog is, named", describe(state));
	check("Parts can be changed without the others", setSentenceText(state, middle, "dog is jeff", voices) && describe(state) === "my | jeff | dog is jeff", describe(state));

	state = create();
	const pieces = detachRange(state, everything(state), { top: 0, bottom: 0, start: 5.2, end: 6.1 }, splitAt);
	check("Splitting at the selection's ends makes the same parts", describe(state) === "my | dog is, named | jeff" && heard(state) === separately && isSound(state) && pieces.every(({ sentence }) => sentence === inOrder(state)[1].sentence), describe(state));

	state = create({ fade: 0.1 });
	state.sentences[0].words[3].settings = { before: 50 };
	state.sentences[0].words[3].parts[0].isLocked = true;
	cut(state, 5.2);
	cut(state, 6.1);
	check("Parts keep the settings of the sentence", state.sentences.every(({ settings }) => settings.fade === 0.1));
	inOrder(state).at(-1).pitch = 2;
	const fades = () => findFades(state).map(({ start, end }) => (end - start).toFixed(3)).join();
	check("Parts which carry on keep the same fade", fades() === "0.100,0.100", fades());
	delete inOrder(state).at(-1).pitch;
	join(state);
	check("Joining the parts puts the sentence back", describe(state) === "my dog is, named jeff" && state.sentences.length === 1 && heard(state) === before && isSound(state), `${describe(state)} ${heard(state)}`);
	const [{ words }] = state.sentences;
	check("Joining keeps what was chosen", words[3].settings.before === 50 && words[3].parts[0].isLocked && words.length === 5);

	// Inside a word
	for (const [time, title] of [[5.25, "my | dog is, named jeff"], [5.45, "my dog | is, named jeff"]]) {
		state = create();
		cut(state, time);
		check(`Words belong to the side with most of them, at ${time}`, describe(state) === title && isSound(state), describe(state));
		const saved = JSON.stringify(state);
		joinClips(state, new Set([inOrder(state)[0].id]), () => null);
		joinClips(state, new Set([inOrder(state)[1].id]), () => null);
		check("Nothing else has to change afterwards", JSON.stringify(state) === saved);
		join(state);
		check("Joining puts the word back", heard(state) === before && describe(state) === "my dog is, named jeff" && state.sentences[0].words.length === 5 && isSound(state), describe(state));
	}
	for (const time of [5.8, 5.84, 5.93, 6]) {
		state = create({ usesWords: false });
		const whole = heard(state);
		cut(state, time);
		const parts = describe(state);
		check(`Only one side of a word is the word, at ${time}`, parts.split("named").length === 2 && parts.includes(" | ") && isSound(state), parts);
		join(state);
		check("Joining puts its phonemes back", heard(state) === whole && describe(state) === "my dog is, named jeff" && state.sentences[0].words[3].parts.length === 4 && isSound(state), describe(state));
	}
	state = create({ usesWords: false });
	for (const time of [5.8, 5.9, 6]) cut(state, time);
	join(state);
	check("Words which were cut several times go back together", describe(state) === "my dog is, named jeff" && state.sentences[0].words.length === 5 && isSound(state), describe(state));

	// Between clips from different places
	state = create();
	const pair = heard(state);
	editBoundaries(state, everything(state), "separate");
	check("Separating clips splits their sentence", describe(state) === "my dog is, | named jeff" && heard(state) === pair, describe(state));
	join(state);
	check("Joining them makes one sentence", describe(state) === "my dog is, named jeff" && isJoined(...inOrder(state)) && isSound(state), describe(state));
	splitClips(state, everything(state), 5.2);
	check("Other edits which split clips keep the sentence", state.sentences.length === 1);
}

// Clips which were imported instead of typed. This one starts with a second of music, and has a pause in the middle
function checkClips(check, symbols) {
	const voices = createVoices(symbols, ["my:M,AY dog:D,AO,G is:IH,Z | named:N,EY,M,D jeff:JH,EH,F", "dog:D,AO,G*2 | is:IH,Z*2 | bob:B,AA,B"]);
	const create = function() {
		const state = createState();
		addTrack(state);
		const group = useGroup(state, voices.getSource("words0"));
		const add = (start, offset, duration) => {
			const clip = { id: state.nextId++, group: group.id, track: state.tracks[0].id, start: start, offset: offset, duration: duration, volume: -3, pan: 0 };
			state.clips.push(clip);
			return clip;
		};
		const read = (id) => {
			const { files } = state.groups.find((group) => group.id === id);
			return { recording: voices.corpus.recordings.get(files.transcript), key: files.transcript, symbols: symbols };
		};
		const join = (...clips) => joinClips(state, new Set(clips.map(({ id }) => id)), read);
		return { state, add, join };
	};
	// What's heard, as the start of each clip and the part of the recording it plays
	const describe = (state) => [...state.clips].sort((a, b) => a.start - b.start).map(({ start, offset, duration }) => `${start.toFixed(1)}:${offset.toFixed(1)}-${(offset + duration).toFixed(1)}`).join(" ");
	const swap = (state, sentence, start, end, find) => {
		const option = finish(getAlternatives(state, sentence, getSelection(state, sentence, { start, end }, new Set()), voices, 10)).find(({ runs }) => find(runs));
		return applyAlternative(state, sentence.id, option, voices);
	};
	const isSlow = (runs) => runs.length === 1 && runs[0][0].recording.id === "words1" && runs[0][0].type === "word";

	let { state, add, join } = create();
	let clip = add(10, 0, 4);
	const next = add(14, 20, 1);
	const later = add(16, 20, 1);
	let sentence = join(clip);
	check("An imported clip is a sentence", sentence.text === "my dog is named jeff" && describe(state) === "10.0:0.0-4.0 14.0:20.0-21.0 16.0:20.0-21.0" && sentence.sources.join() === "words0", sentence.text);
	setSentenceSettings(state, sentence.id, null, {}, voices);
	check("Nothing in it changes until something has to", state.clips.length === 3 && describe(state).startsWith("10.0:0.0-4.0 "), describe(state));
	swap(state, sentence, 11.2, 11.5, isSlow);
	check("Swapping a word keeps everything else, and moves touching clips along", describe(state) === "10.0:0.0-1.2 11.2:1.0-1.6 11.8:1.5-4.0 14.3:20.0-21.0 16.0:20.0-21.0", describe(state));
	check("The pieces keep the clip's volume", state.clips.every(({ volume }) => volume === -3) && near(next.start, 14.3) && near(later.start, 16));
	resetWords(state, sentence.id, new Set([...sentence.words.keys()].filter((i) => sentence.words[i].key === "dog")), voices);
	check("Resetting it puts the clip back", describe(state) === "10.0:0.0-4.0 14.0:20.0-21.0 16.0:20.0-21.0", describe(state));
	swap(state, sentence, 11.5, 11.7, isSlow);
	check("Words beside a pause leave it there", describe(state).startsWith("10.0:0.0-1.5 11.5:2.6-3.0 11.9:1.7-4.0 "), describe(state));

	// Trimming by hand afterwards
	const last = getSentenceClips(state, sentence.id)[2];
	trimEnd(state, last, last.start + 1.4);
	sentence = join(last);
	check("Trimming a sentence changes what it says", sentence.text === "my dog is named" && getTitle(state, sentence) === "my dog is named", sentence.text);
	const before = describe(state);
	swap(state, sentence, 11.2, 11.5, isSlow);
	check("What was trimmed doesn't come back", describe(state).split(" ").length === before.split(" ").length + 1 && describe(state).includes(":1.7-3.1 "), `${before} / ${describe(state)}`);

	// Half of a word, and clips which touch
	({ state, add, join } = create());
	clip = add(0, 1.3, 0.4);
	check("Cut words are read as phonemes", join(clip).text === "AO G is" || join(clip).text === "dog is", join(clip).text);
	({ state, add, join } = create());
	const halves = [add(0, 1, 0.5), add(0.5, 1.5, 1.6)];
	sentence = join(...halves);
	check("Touching clips are one sentence, but stay separate", sentence.text === "my dog is named" && setSentenceSettings(state, sentence.id, null, { cuts: 50 }, voices) && describe(state) === "0.0:1.0-1.5 0.5:1.5-3.1", describe(state));
	({ state, add, join } = create());
	check("Others aren't joined", join(add(0, 1, 0.5), add(2, 1.5, 0.2)).text === "my dog");

	// Changing the text
	({ state, add, join } = create());
	sentence = join(add(10, 0, 4));
	const named = sentence.words.findIndex(({ key }) => key === "named");
	setSentenceText(state, sentence.id, "is", voices, { indexes: new Set([named]) });
	check("Part of the text can be replaced", sentence.text === "my dog is is jeff" && /^10.0:0.0-2.7 12.7:\S+ \S+:3.1-4.0$/.test(describe(state)), `${sentence.text} ${describe(state)}`);
	({ state, add, join } = create());
	sentence = join(add(10, 0, 4));
	setSentenceText(state, sentence.id, "my dog named jeff", voices);
	check("Deleting a word keeps the rest and the music", describe(state) === "10.0:0.0-1.5 11.5:2.7-4.0", describe(state));
	({ state, add, join } = create());
	sentence = join(add(10, 0, 4));
	const other = { ...voices, corpus: new Corpus([{ id: "words1", tiers: createTiers("dog:D,AO,G*2 | is:IH,Z*2 | bob:B,AA,B") }], symbols) };
	setSentenceText(state, sentence.id, "dog is", other, { sources: ["words1"] });
	check("Another pack replaces all of it", sentence.sources.join() === "words1" && describe(state) === "10.0:1.0-1.6 10.6:2.6-3.0", describe(state));

	// Editing can remove the pause between two words, which changes the positions of the rest
	({ state, add, join } = create());
	sentence = join(add(10, 0, 4));
	const mixing = { hold: Mixing.prototype.hold, getHeldWords: Mixing.prototype.getHeldWords };
	const find = (...keys) => new Set(keys.map((key) => sentence.words.findIndex((word) => word.key === key)));
	mixing.hold({ sentence: sentence, words: find("is", "named") });
	const count = sentence.words.length;
	sentence.words = sentence.words.filter((word, i) => isSpoken(word) || i === 0 || i === count - 1);
	check("The same words stay selected when a pause goes", sentence.words.length < count && [...mixing.getHeldWords(sentence)].join() === [...find("is", "named")].join());
	mixing.hold({ sentence: sentence, words: null });
	check("All of them stay selected too", mixing.getHeldWords(sentence) === null);

	({ state, add, join } = create());
	sentence = join(add(10, 0, 4));
	setSentenceText(state, sentence.id, "my dog dog is is named jeff jeff", voices);
	check("Repeated words are only added once", sentence.words.filter(isSpoken).map(({ key }) => key).join(" ") === "my dog dog is is named jeff jeff" && new Set(sentence.words.flatMap((word) => word.parts.map(({ id }) => id))).size === sentence.words.flatMap((word) => word.parts).length);
}

// Two voices can have transcripts with the same name
function checkSources(check) {
	const library = new Library(null);
	const [first, second] = ["my:M,AY", "dog:D,AO,G"].map((text, i) => {
		const audio = library.add("audio", `${i}.wav`, { isListed: true });
		const transcript = Object.assign(library.addTranscript("words.json", createTiers(text)), { isListed: true });
		library.group([audio, transcript]);
		return transcript;
	});
	const mixing = { library: library, getRecordings: Mixing.prototype.getRecordings };
	const find = (key) => mixing.getRecordings([key]).map(({ transcript }) => transcript.id).join();
	const key = getTranscriptKey(first);
	check("Transcripts with the same name aren't mixed up", find(key) === first.id && find(getTranscriptKey(second)) === second.id, key);
	first.tiers = createTiers("bob:B,AA,B");
	check("They're still found after changing their timing, or importing them again", find(key) === first.id && getTranscriptKey({ path: "words.json", importedTiers: createTiers("my:M,AY") }) === key);
	const link = "https://example.com/words.json";
	check("Transcripts from presets are found by their link", getTranscriptKey({ path: link, importedTiers: [] }) === link);
}

async function checkSaving(check, symbols) {
	const voices = createVoices(symbols, ["my:M,AY dog:D,AO,G is:IH,Z"]);
	const state = createState();
	addTrack(state);
	addSentence(state, "my dog", state.tracks[0].id, 1, voices);
	const unused = addSentence(state, "is", state.tracks[0].id, 5, voices);
	removeClips(state, new Set(getSentenceClips(state, unused.id).map((clip) => clip.id)));
	const tiers = createTiers("my:M,AY dog:D,AO,G is:IH,Z");
	const library = { get: (id) => id === "audio0" ? { kind: "audio", name: "a.wav", path: "a.wav", duration: 30 } : { kind: "transcript", name: "a.json", path: "a.json", duration: 3, tiers: tiers, importedTiers: tiers } };
	const saved = await readProjectFile(createProjectFile(state, library));
	check("Sentences are saved, without those which have no clips", JSON.stringify(saved.state.sentences) === JSON.stringify(state.sentences.slice(0, 1)) && saved.state.clips[0].sentence === state.sentences[0].id);
	const sentence = saved.state.sentences[0];
	check("Saved sentences can still be changed", setSentenceText(saved.state, sentence.id, "my dog is", { ...voices, getSource: () => ({ name: "a", files: saved.state.groups[0].files, duration: 30 }) }) && getSentenceClips(saved.state, sentence.id).length === 1);
	const clip = { id: state.nextId++, group: state.groups[0].id, track: state.tracks[0].id, start: 10, offset: 0, duration: 2.5, volume: 0, pan: 0 };
	state.clips.push(clip);
	const imported = joinClips(state, new Set([clip.id]), () => ({ recording: voices.corpus.recordings.get("words0"), key: "a.json", symbols: symbols }));
	const reopened = await readProjectFile(createProjectFile(state, library));
	check("Imported clips which were changed are saved too", imported.words.some((word) => !isSpoken(word)) && JSON.stringify(reopened.state.sentences.find(({ id }) => id === imported.id)) === JSON.stringify(imported));
	setSentenceFade(state, state.sentences[0].id, null, 0.1);
	check("Fades are saved", (await readProjectFile(createProjectFile(state, library))).state.sentences[0].settings.fade === 0.1);
	state.sentences[0].settings.cuts = "lots";
	const error = await readProjectFile(createProjectFile(state, library)).catch((error) => error);
	check("Damaged sentences are refused", error instanceof Error);
}

// The real dictionary and a real transcript
async function checkFiles(check, symbols) {
	const dictionary = new Dictionary(await (await fetch(new URL("../../data/mixing/cmudict.dict", import.meta.url))).text());
	check("The whole dictionary only uses known phonemes", dictionary.words.size > 125000 && [...dictionary.words.keys()].every((word) => dictionary.get(word).flat().every((phone) => phone in symbols.substitutes)), dictionary.words.size);
	const guesser = new Guesser(await (await fetch(new URL("../../data/mixing/spelling.txt", import.meta.url))).text(), dictionary);
	const guess = (words) => words.split(" ").map((word) => guesser.get(word).map((phones) => phones.join(" ")).join("/")).join(", ");
	check("Words are guessed from their spelling", guess("yeet doomscrolling vlogger") === "Y IY T, D UW M S K R OW L IH NG, V L AA G ER", guess("yeet doomscrolling vlogger"));
	check("Plurals and abbreviations use the words they're from", dictionary.get("quiz's").length === 0 && guess("quiz's npc") === "K W IH Z IH Z, EH N P IY S IY", guess("quiz's npc"));
	check("Accents are ignored, and other alphabets can't be said", guess("b\u00e9yonc\u00e9") === guess("beyonce") && guess("\u043f\u0440\u0438\u0432\u0435\u0442") === "" && guesser.get("").length === 0);
	check("Every letter can be guessed", [..."abcdefghijklmnopqrstuvwxyz"].every((letter) => guesser.guessFromSpelling(`${letter}${letter}ozk`).every((phones) => phones.length > 1 && phones.every((phone) => phone in symbols.substitutes))));
	const numbers = { "0": "zero", "15": "fifteen", "342": "three hundred forty two", "1,000,001": "one million one", "1999": "nineteen ninety nine", "1905": "nineteen oh five", "2000": "two thousand", "2024": "twenty twenty four", "007": "zero zero seven", "3.5": "three point five", "50%": "fifty percent", "21st": "twenty first", "20th": "twentieth", "1990s": "nineteen nineties", "mp3": "mp three", "3:30pm": "three thirty pm", "(42)!": "forty two" };
	Object.assign(numbers, {
		"$5": "five dollars", "$1": "one dollar", "$5.99": "five dollars and ninety nine cents", "$1.01": "one dollar and one cent", "$5.00": "five dollars", "$.50": "fifty cents", "$1,999": "one thousand nine hundred ninety nine dollars", "$1999": "one thousand nine hundred ninety nine dollars",
		"$1.5 million": "one point five million dollars", "$5k": "five thousand dollars", "$2bn": "two billion dollars", "\u00a30.01": "one penny", "\u00a32.50": "two pounds and fifty pence", "20\u20ac": "twenty euros", "\u00a5500": "five hundred yen", "50\u00a2": "fifty cents", "($5)!": "five dollars",
		"10km": "ten kilometers", "10KM": "ten kilometers", "1km": "one kilometer", "2.5 kg": "two point five kilograms", "1,500m": "one thousand five hundred meters", "2000m": "two thousand meters", "6ft": "six feet", "1in": "one inch", "100km/h": "one hundred kilometers per hour", "1mph": "one mile per hour",
		"20\u00b0C": "twenty degrees celsius", "90\u00b0": "ninety degrees", "5m2": "five square meters", "1ft\u00b3": "one cubic foot", "5MB": "five megabytes", "5Mb": "five megabits", "44.1kHz": "forty four point one kilohertz",
		"5M": "five m", "5G": "five g", "4K": "four k", "3D": "three d", "5pm": "five pm", "10kmx": "ten kmx"
	});
	const wrong = Object.keys(numbers).filter((text) => readNumber(text).join(" ") !== numbers[text]);
	check("Numbers are read out", wrong.length === 0 && readNumber("dog") === null, wrong.map((text) => `${text}: ${readNumber(text).join(" ")}`).join(", "));
	const load = async (name) => readTranscript(name, await (await fetch(new URL(`../formats/${name}`, import.meta.url))).blob());
	const gentle = new Corpus([{ id: "a", tiers: await load("gentle/rosen.json") }], symbols);
	const maus = new Corpus([{ id: "a", tiers: await load("textgrid/rosen-long.TextGrid") }], symbols);
	// The TextGrid was made from a table which had the vowel in an Australian "last" as the one Americans say there, so those two count as the same
	const list = (corpus) => corpus.recordings.get("a").phone.map(({ key }) => key === "AE" ? "AA" : key).join(" ");
	check("Different aligners match each other", gentle.recordings.get("a").phone.length === 270 && list(gentle) === list(maus), list(maus).slice(0, 60));
}
