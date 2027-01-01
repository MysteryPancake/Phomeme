// Guesses how to say words which aren't in the dictionary, such as "yeet". Numbers are read out, and anything else is guessed from its
// spelling. What that uses is in data/mixing/spelling.txt, which tools/train-guesser.py makes and describes

import { readAmount } from "./Units.js";

const FIRST = 33; // The character code which means the most likely
const STEPS = 8; // How finely likelihoods are written down. These two and the start and end are the same in train-guesser.py
const [START, END] = ["^", "$"];
const WIDTH = 30; // How many unfinished guesses to keep after each letter
const LONGEST_WORD = 40; // Letters. Anything longer isn't a word
const CLOSE = 0.5; // How likely another guess has to be, compared with the best, to be worth offering
const VOICELESS = ["P", "T", "K", "F", "TH"];
const HISSING = ["S", "Z", "SH", "ZH", "CH", "JH"];

// What an "s" on the end of a word sounds like, from the sound before it
function getPlural(last) {
	if (HISSING.includes(last)) return ["IH", "Z"];
	return VOICELESS.includes(last) ? ["S"] : ["Z"];
}

const DIGITS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const TEENS = ["ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const SCALES = ["", "thousand", "million", "billion", "trillion"];
const ORDINALS = { one: "first", two: "second", three: "third", five: "fifth", eight: "eighth", nine: "ninth", twelve: "twelfth" };

function readSmall(number) {
	if (number >= 100) return [DIGITS[Math.floor(number / 100)], "hundred", ...(number % 100 ? readSmall(number % 100) : [])];
	if (number >= 20) return [TENS[Math.floor(number / 10)], ...(number % 10 ? [DIGITS[number % 10]] : [])];
	return [number >= 10 ? TEENS[number - 10] : DIGITS[number]];
}

function readWhole(digits, isYear) {
	const number = Number(digits);
	if (digits.length > 15 || /^0./.test(digits)) return [...digits].map((digit) => DIGITS[digit]);
	if (number === 0) return ["zero"];
	// Years such as 1999, 1905 and 2024
	if (isYear && ((number >= 1100 && number < 2000) || (number >= 2010 && number < 2100))) {
		const rest = number % 100;
		return [...readSmall(Math.floor(number / 100)), ...(rest === 0 ? ["hundred"] : rest < 10 ? ["oh", DIGITS[rest]] : readSmall(rest))];
	}
	const words = [];
	for (let scale = SCALES.length - 1; scale >= 0; scale--) {
		const part = Math.floor(number / 1000 ** scale) % 1000;
		if (part > 0) words.push(...readSmall(part), ...(scale > 0 ? [SCALES[scale]] : []));
	}
	return words;
}

const NUMBER = /(\d[\d_]*)(?:\.(\d+))?(?:(st|nd|rd|th|'?s)(?![\p{L}\d]))?(%)?|([\p{L}']+)/iuy;

// The words to say for something with a number in it, such as "21st", "1990s", "1,000", "3.5", "50%", "mp3", "$5" or "10km". Null if there
// isn't one. If "isKnown" is true for some digits, those are kept instead of becoming words
export function readNumber(text, isKnown = () => false) {
	const tidy = text.replace(/(\d),(?=\d{3}(?!\d))/g, "$1_");
	if (!/[0-9]/.test(tidy)) return null;
	const read = (digits, decimals, isYear = false, canKeep = true) => {
		const plain = digits.replaceAll("_", "");
		if (canKeep && !decimals && isKnown(plain)) return [plain];
		return [...readWhole(plain, isYear), ...(decimals ? ["point", ...[...decimals].map((digit) => DIGITS[digit])] : [])];
	};
	const words = [];
	for (let place = 0; place < tidy.length;) {
		const amount = readAmount(tidy, place, read);
		if (amount) {
			words.push(...amount.words);
			place += amount.length;
			continue;
		}
		NUMBER.lastIndex = place;
		const match = NUMBER.exec(tidy);
		if (!match) {
			place++;
			continue;
		}
		place += match[0].length;
		const [, digits, decimals, ending, percent, letters] = match;
		if (letters) {
			words.push(letters.toLowerCase().replace(/^'+|'+$/g, ""));
			continue;
		}
		words.push(...read(digits, decimals, !digits.includes("_") && !decimals && !percent, !ending));
		if (ending) {
			const last = words.pop();
			const added = ending.toLowerCase().endsWith("s") ? "s" : "th"; // Such as "90s" or "90th"
			words.push(added === "th" && ORDINALS[last] || (last.endsWith("y") ? `${last.slice(0, -1)}ie${added}` : last === "six" && added === "s" ? "sixes" : last + added));
		}
		if (percent) words.push("percent");
	}
	return words.filter(Boolean);
}

export class Guesser {
	constructor(text, dictionary) {
		this.dictionary = dictionary;
		this.guesses = new Map();
		const [units, ...lines] = text.trimEnd().split(/\r?\n/);
		this.units = new Map(); // Lists of { symbol, phones }, by letter
		let code = FIRST;
		for (const unit of units.split(" ")) {
			while (String.fromCharCode(code) === START || String.fromCharCode(code) === END || (code > 126 && code < 161)) code++;
			const [letter, phones] = unit.split(":");
			if (!this.units.has(letter)) this.units.set(letter, []);
			this.units.get(letter).push({ symbol: String.fromCharCode(code++), phones: phones ? phones.split(",") : [] });
		}
		this.runs = new Map(lines.map((line) => {
			const space = line.indexOf(" ");
			return [line.slice(0, space), line.slice(space + 1)];
		}));
		this.longest = [...this.runs.keys()].reduce((longest, context) => Math.max(longest, context.length), 0);
	}

	// A list of pronunciations without stress like the dictionary's, with the best first. It's empty if it can't be said, such as a word
	// in another alphabet
	get(word) {
		if (!this.guesses.has(word)) this.guesses.set(word, this.guess(word));
		return this.guesses.get(word);
	}

	guess(word) {
		if (word.length > LONGEST_WORD) return [];
		const said = readNumber(word);
		if (said) return this.join(said.map((part) => this.find(part)));
		// Letters with accents count as the ones without
		const plain = word.normalize("NFD").replace(/\p{M}/gu, "").replace(/\u00df/g, "ss").replace(/\u00e6/g, "ae").replace(/\u0153/g, "oe").replace(/\u00f8/g, "o");
		if (!/^[a-z][a-z']*$/.test(plain)) return [];
		if (plain !== word && this.dictionary.get(plain).length > 0) return this.dictionary.get(plain);
		// Abbreviations such as "npc" are spelled out, but not noises such as "pfft"
		if (/^[^aeiouy']{2,5}$/.test(plain) && !/(.)\1/.test(plain)) return this.join([...plain].map((letter) => this.find(letter)));
		// Other endings and joined words aren't worth taking apart, as guessing from the spelling is right more often
		const [, stem] = plain.match(/^(.+[^s'])(?:'s|s'?)$/) || [];
		const [known] = stem ? this.dictionary.get(stem) : [];
		return known ? [[...known, ...getPlural(known[known.length - 1])]] : this.guessFromSpelling(plain);
	}

	find(word) {
		const known = this.dictionary.get(word);
		return known.length > 0 ? known : this.get(word);
	}

	join(pieces) {
		return pieces.length > 0 && pieces.every((found) => found.length > 0) ? [pieces.flatMap(([phones]) => phones)] : [];
	}

	// How unlikely it is for a unit to come after others. If that was never seen, fewer of them are looked at
	getCost(context, symbol) {
		let cost = 0;
		for (;; context = context.slice(1)) {
			const run = this.runs.get(context);
			if (run) {
				for (let i = 1; i < run.length; i += 2) {
					if (run[i] === symbol) return cost + this.decode(run, i + 1);
				}
				cost += this.decode(run, 0);
			}
			if (context === "") return cost + 10;
		}
	}

	decode(run, i) {
		return (run.charCodeAt(i) - FIRST) / STEPS - 1;
	}

	guessFromSpelling(word) {
		let paths = [{ context: START, phones: [], cost: 0 }];
		for (const letter of word) {
			const next = [];
			for (const { context, phones, cost } of paths) {
				for (const unit of this.units.get(letter) || []) {
					next.push({ context: (context + unit.symbol).slice(-this.longest), phones: [...phones, ...unit.phones], cost: cost + this.getCost(context, unit.symbol) });
				}
			}
			paths = next.sort((a, b) => a.cost - b.cost).slice(0, WIDTH);
		}
		// Different letters can make the same sounds, which makes them more likely
		const chances = new Map();
		for (const { context, phones, cost } of paths) {
			if (phones.length === 0) continue;
			const key = phones.join(" ");
			chances.set(key, (chances.get(key) || 0) + Math.exp(-cost - this.getCost(context, END)));
		}
		const sorted = [...chances].sort((a, b) => b[1] - a[1]);
		return sorted.filter(([, chance]) => chance >= sorted[0][1] * CLOSE).slice(0, 2).map(([phones]) => phones.split(" "));
	}
}
