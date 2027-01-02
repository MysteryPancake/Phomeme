// Reads transcripts, which are timed labels for a recording. Every format becomes a list of tiers, like in Praat:
//
// tiers: { name, labels }, where the labels are { start, end, label } in order, with times in seconds
//
// Labels can be anything, not only words and phonemes. Only timing connects the tiers.
// Silence is a gap between labels, unless the file has its own label for it

import { rankMatches } from "./FileFinder.js";
import { readChunks } from "./WavReader.js";

const SAME_TIME = 1e-4; // Seconds. Times are often rounded

export function isTranscript(name) {
	return /\.(json|textgrid|vdat)$/i.test(name);
}

// Praat can save UTF-16, which always begins with a mark
async function readText(blob) {
	const bytes = new Uint8Array(await blob.arrayBuffer());
	const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
	return new TextDecoder(encoding).decode(bytes);
}

function isLabel({ start, end, label }) {
	return Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end >= start && typeof label === "string";
}

// For tiers from a session file, which could be damaged
export function areTiers(tiers) {
	return Array.isArray(tiers) && tiers.every((tier) => tier && typeof tier.name === "string" && Array.isArray(tier.labels) &&
		tier.labels.every((label, i) => label && isLabel(label) && (i === 0 || label.start >= tier.labels[i - 1].start)));
}

function readGentle(text) {
	let words = null;
	let tiers = null;
	try {
		({ words, tiers } = JSON.parse(text));
	} catch (error) {
		// It isn't JSON
	}
	// Those which Phomeme exported have the exact timing too
	if (Array.isArray(tiers) && areTiers(tiers)) return tiers.map(({ name, labels }) => ({ name: name, labels: labels.map(({ start, end, label }) => ({ start: start, end: end, label: label })) }));
	if (!Array.isArray(words)) throw new Error("it isn't a Gentle transcript");
	const wordTier = { name: "words", labels: [] };
	const phoneTier = { name: "phones", labels: [] };
	for (const { word, start, end, phones } of words) {
		if (!Number.isFinite(start)) continue; // Gentle couldn't find it in the audio
		wordTier.labels.push({ start: start, end: end, label: word });
		let time = start;
		for (const { phone, duration } of phones || []) {
			// The ending says where it is in the word, such as "k_B" at the beginning. The word's times already show that
			phoneTier.labels.push({ start: time, end: time + duration, label: String(phone).replace(/_[BIES]$/, "") });
			time += duration;
		}
	}
	return [wordTier, phoneTier];
}

// Gentle's phonemes only have durations, so each one lasts until the next. The first tier is the words, and the last is the
// phonemes. Those outside words are left out
function toGentleWord({ start, end, label }, phones) {
	const inside = phones.filter((phone) => phone.start > start - SAME_TIME && phone.start < end - SAME_TIME);
	const times = [start, ...inside.slice(1).map((phone) => phone.start), end];
	return {
		case: "success", word: label, alignedWord: label.toLowerCase(), start: start, end: end,
		phones: inside.map(function(phone, i) {
			const place = inside.length === 1 ? "S" : i === 0 ? "B" : i === inside.length - 1 ? "E" : "I";
			return { phone: /^[a-z]+$/.test(phone.label) ? `${phone.label}_${place}` : phone.label, duration: times[i + 1] - times[i] };
		})
	};
}

// Makes a file from tiers. It's in Gentle's format so other software can use it, including old-mixer.html, but that can't
// have gaps between phonemes or more than two tiers. So it also has the tiers themselves, which readTranscript uses instead
export function createTranscript(tiers) {
	const [words, ...others] = tiers;
	const phones = others.length > 0 ? others[others.length - 1].labels : [];
	// Session IDs refer to the original import. A standalone transcript is a new original.
	const exported = tiers.map(({ name, labels }) => ({ name, labels: labels.map(({ start, end, label }) => ({ start, end, label })) }));
	const json = { transcript: words.labels.map(({ label }) => label).join(" "), words: words.labels.map((word) => toGentleWord(word, phones)), tiers: exported };
	return new Blob([JSON.stringify(json, null, "\t")], { type: "application/json" });
}

// Praat has several layouts, but only text in quotes and numbers by themselves count in any of them.
// Everything else is there for people to read, such as "xmin =" or "intervals [1]:"
function readTextGrid(text) {
	const values = [];
	for (const [token, quoted] of text.matchAll(/"((?:[^"]|"")*)"|!.*|[^\s"]+/g)) {
		if (quoted !== undefined) {
			values.push(quoted.replace(/""/g, "\""));
		} else if (/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(token)) {
			values.push(parseFloat(token));
		}
	}
	let index = 0;
	const next = function(type) {
		const value = values[index++];
		if (typeof value !== type) throw new Error("it's damaged");
		return value;
	};
	if (!String(values[index++]).startsWith("ooTextFile") || values[index++] !== "TextGrid") throw new Error("it isn't a TextGrid");
	next("number"); // When it starts and ends
	next("number");
	const tiers = [];
	const count = index < values.length ? next("number") : 0;
	for (let i = 0; i < count; i++) {
		const isInterval = next("string") === "IntervalTier";
		const tier = { name: next("string"), labels: [] };
		next("number");
		next("number");
		const size = next("number");
		for (let j = 0; j < size; j++) {
			const start = next("number");
			const end = isInterval ? next("number") : start;
			const label = next("string").trim();
			if (label !== "") tier.labels.push({ start: start, end: end, label: label });
		}
		// The other type marks single points, which have no length to cut out
		if (isInterval) tiers.push(tier);
	}
	return tiers;
}

// FacePoser's format, from Source engine games. This follows ParseWords in the Source SDK's sentence.cpp, which splits everything
// by spaces, so the layout doesn't matter:
//
// VERSION 1.0 PLAINTEXT { text } WORDS { WORD name start end { code name start end volume ... } ... } EMPHASIS ...
function readVdat(text) {
	const tokens = text.split(/[\s\0]+/).filter(Boolean);
	if (!/^VERSION$/i.test(tokens[0])) throw new Error("it isn't a FacePoser transcript");
	// A bracket always ends the text before this, so the text can't be mistaken for it
	let index = tokens.findIndex((token, i) => /^WORDS$/i.test(token) && tokens[i + 1] === "{" && (i === 2 || tokens[i - 1] === "}")) + 2;
	if (index === 1) return [];
	const next = function() {
		if (index >= tokens.length) throw new Error("it's damaged");
		return tokens[index++];
	};
	// Times which were changed by hand can be slightly before the start, or backwards
	const readLabel = function() {
		const label = next();
		const start = Math.max(0, parseFloat(next()));
		return { start: start, end: Math.max(start, parseFloat(next())), label: label };
	};
	const words = [];
	for (let token = next(); token !== "}"; token = next()) {
		if (!/^WORD$/i.test(token)) throw new Error("it's damaged");
		const word = { ...readLabel(), phones: [] };
		if (next() !== "{") throw new Error("it's damaged");
		while (next() !== "}") { // The phoneme's code, which its name already shows
			word.phones.push(readLabel());
			next(); // The volume, which is always 1
		}
		words.push(word);
	}
	const phones = words.flatMap((word) => word.phones);
	// FacePoser can leave words behind which aren't said, without any phonemes. The times of the others often don't match their
	// phonemes, which are what the game uses, so those decide where the word is
	const said = phones.length === 0 ? words : words.filter((word) => word.phones.length > 0);
	return [
		{ name: "words", labels: said.map(({ start, end, label, phones }) => phones.length === 0 ? { start, end, label } :
			{ start: Math.min(...phones.map((phone) => phone.start)), end: Math.max(...phones.map((phone) => phone.end)), label }) },
		{ name: "phones", labels: phones }
	];
}

// The transcript inside a WAV from a Source engine game, or null if there isn't one. Throws if it's damaged
export async function readEmbedded(blob) {
	const chunk = (await readChunks(blob)).get("VDAT");
	return chunk ? checkTiers(readVdat(await readText(chunk))) : null;
}

// Returns its tiers. Throws if it can't be read, or has nothing in it
export async function readTranscript(name, blob) {
	const text = await readText(blob);
	const read = /\.json$/i.test(name) ? readGentle : /\.vdat$/i.test(name) ? readVdat : readTextGrid;
	const all = read(text);
	// Keep the empty word row when the user has only transcribed phonemes.
	if (/\.json$/i.test(name) && all[0]?.name === "words" && !all[0].labels.length && all[1]?.name === "phones" && all[1].labels.length && areTiers(all)) return all;
	const tiers = checkTiers(all);
	if (!tiers) throw new Error("it has no timed labels");
	return tiers;
}

// Puts the labels in order and leaves out empty tiers. Returns null if they all are
function checkTiers(all) {
	const tiers = all.filter((tier) => tier.labels.length > 0);
	for (const tier of tiers) {
		if (!tier.labels.every(isLabel)) throw new Error("it's damaged");
		tier.labels.sort((a, b) => a.start - b.start);
	}
	return tiers.length > 0 ? tiers : null;
}

export function getTiersEnd(tiers) {
	return tiers.reduce((end, { labels }) => labels.reduce((last, label) => Math.max(last, label.end), end), 0);
}

// How long a transcript is by itself, when there's no audio to say. The space at the end lets its last label be made longer
export function getTranscriptLength(tiers) {
	return getTiersEnd(tiers) + 1;
}

// Finds the only file with the same name as another, ignoring their types. Names like "1.wav" are common,
// so if there are several it returns null instead of guessing. Files are anything with a name
export function findRecording(name, files) {
	const matches = rankMatches(name, files.map((file) => ({ path: file.name, file: file })));
	return matches.length === 1 ? matches[0].file : null;
}

// The index of the first label which could be visible from this time onwards
export function findFirstLabel(labels, time) {
	let low = 0;
	let high = labels.length;
	while (low < high) {
		const middle = (low + high) >> 1;
		if (labels[middle].start < time) {
			low = middle + 1;
		} else {
			high = middle;
		}
	}
	return Math.max(0, low - 1); // The one before might still be going
}
