// Reads transcripts, which are timed labels for a recording. Every format becomes a list of tiers, like in Praat:
//
// tiers: { name, labels }, where the labels are { start, end, label } in order, with times in seconds
//
// Labels can be anything, not only words and phonemes. Nothing links the tiers except their times.
// Silence is a gap between labels, unless the file has its own label for it

import { rankMatches } from "./FileFinder.js";

export function isTranscript(name) {
	return /\.(json|textgrid)$/i.test(name);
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
	try {
		words = JSON.parse(text).words;
	} catch (error) {
		// It isn't JSON
	}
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

// Returns its tiers. Throws if it can't be read, or has nothing in it
export async function readTranscript(name, blob) {
	const text = await readText(blob);
	const tiers = (/\.json$/i.test(name) ? readGentle(text) : readTextGrid(text)).filter((tier) => tier.labels.length > 0);
	if (tiers.length === 0) throw new Error("it has no timed labels");
	for (const tier of tiers) {
		if (!tier.labels.every(isLabel)) throw new Error("it's damaged");
		tier.labels.sort((a, b) => a.start - b.start);
	}
	return tiers;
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
