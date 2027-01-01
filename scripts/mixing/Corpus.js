// Everything which can be said with some recordings: where each word and phoneme is, and what's around it

import { UNKNOWN } from "./Symbols.js";

export const PAUSE = "#"; // Stands for silence between phonemes, so sounds beside it can be matched too
export const LONGEST_JOIN = 0.25; // Seconds of silence between labels before it counts as a pause
const SAME_TIME = 0.0015; // Seconds. Clips which are cut this close to a label still count as all of it
const SHORTEST = 0.005; // Seconds. Some aligners give labels no length

// Words are matched without punctuation or capitals. Quotes and apostrophes only count in the middle of them
export function getWordKey(text) {
	return text.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[^\p{L}\p{N}']/gu, "").replace(/^'+|'+$/g, "");
}

// One recording. The source is { id, tiers }, where the first tier is words and the last is phonemes. Results are kept, as tiers never
// change in place
const readings = new WeakMap();

function readTiers(tiers, symbols) {
	if (!readings.has(tiers)) readings.set(tiers, createReading(tiers, symbols));
	return readings.get(tiers);
}

function createReading(tiers, symbols) {
	const words = tiers[0].labels.map(({ start, end, label }) => ({ start, end, label, key: getWordKey(label) })).filter((word) => word.key && word.end > word.start);
	const labels = tiers.length > 1 ? tiers[tiers.length - 1].labels : [];
	const converted = symbols.convert(labels.map(({ label }) => label));
	const phones = labels.map(({ start, end, label }) => ({ start, end, label, key: converted.get(label) })).filter((phone) => phone.key !== null && phone.end > phone.start);
	// Everything in order with pauses between. Words are only used if there are no phonemes
	const items = phones.length > 0 ? phones : words;
	const sequence = [PAUSE];
	items.forEach((item, i) => {
		if (i > 0 && item.start - items[i - 1].end > LONGEST_JOIN) sequence.push(PAUSE);
		item.place = sequence.length;
		sequence.push(item.key);
	});
	sequence.push(PAUSE);
	if (phones.length > 0) {
		let first = 0;
		for (const word of words) {
			while (first < phones.length && (phones[first].start + phones[first].end) / 2 < word.start) first++;
			let last = first;
			while (last < phones.length && (phones[last].start + phones[last].end) / 2 <= word.end) last++;
			word.phones = phones.slice(first, last);
		}
	}
	return { words, phones, sequence };
}

function getMedian(values) {
	const sorted = [...values].sort((a, b) => a - b);
	const middle = (sorted.length - 1) / 2;
	return (sorted[Math.floor(middle)] + sorted[Math.ceil(middle)]) / 2;
}

export class Corpus {
	// Recordings are { id, tiers }
	constructor(recordings, symbols) {
		this.symbols = symbols;
		this.units = { word: new Map(), phone: new Map() };
		this.recordings = new Map();
		this.lengths = new Map();
		this.pronunciations = new Map();
		for (const { id, tiers } of recordings) {
			if (tiers.length === 0) continue;
			const reading = readTiers(tiers, symbols);
			const recording = { id: id, sequence: reading.sequence, word: [], phone: [] };
			this.recordings.set(id, recording);
			for (const phone of reading.phones) {
				this.add(recording, "phone", phone, phone.place, phone.place);
			}
			for (const word of reading.words) {
				const inside = word.phones || [word];
				// Without phonemes inside there's no way to know what's around it
				if (inside.length > 0) this.add(recording, "word", word, inside[0].place, inside[inside.length - 1].place);
			}
		}
	}

	// The first and last are places in the recording's sequence, which are the same for a phoneme
	add(recording, type, { start, end, label, key }, first, last) {
		const unit = { type: type, recording: recording, key: key, label: label, start: start, end: end, first: first, last: last };
		recording[type].push(unit);
		if (key === UNKNOWN) return;
		if (!this.units[type].has(key)) this.units[type].set(key, []);
		this.units[type].get(key).push(unit);
	}

	// Every place a word or phoneme is said
	find(type, key) {
		return this.units[type].get(key) || [];
	}

	// How long something usually is. Typed text has no timing, so this is what to aim for
	getLength(type, key) {
		const name = `${type} ${key}`;
		if (!this.lengths.has(name)) {
			const units = this.find(type, key);
			this.lengths.set(name, units.length > 0 ? Math.max(SHORTEST, getMedian(units.map(({ start, end }) => end - start))) : null);
		}
		return this.lengths.get(name);
	}

	// How the recordings themselves pronounce a word, most often first, for those which aren't in the dictionary
	getPronunciations(key) {
		if (!this.pronunciations.has(key)) this.pronunciations.set(key, this.countPronunciations(key));
		return this.pronunciations.get(key);
	}

	countPronunciations(key) {
		const counts = new Map();
		for (const { recording, first, last } of this.find("word", key)) {
			const phones = recording.sequence.slice(first, last + 1).filter((symbol) => symbol !== PAUSE);
			if (phones.length === 0 || phones.includes(UNKNOWN) || recording.phone.length === 0) continue;
			counts.set(phones.join(" "), (counts.get(phones.join(" ")) || 0) + 1);
		}
		return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([phones]) => phones.split(" "));
	}

	// The unit at a time, to recognise what was chosen earlier. Null if the recording isn't here any more or its timing has changed
	locate(id, type, start, end) {
		const recording = this.recordings.get(id);
		if (!recording) return null;
		const units = recording[type];
		let [low, high] = [0, units.length]; // They're in order, and there can be thousands
		while (low < high) {
			const middle = (low + high) >> 1;
			if (units[middle].start <= start - SAME_TIME) low = middle + 1;
			else high = middle;
		}
		for (let i = low; i < units.length && units[i].start < start + SAME_TIME; i++) {
			if (Math.abs(units[i].end - end) < SAME_TIME) return units[i];
		}
		return null;
	}
}

// If one unit carries straight on from another in the same recording, so there's no cut between them
export function isJoined(before, after) {
	return Boolean(before && after) && before.recording === after.recording && after.first === before.last + 1;
}
