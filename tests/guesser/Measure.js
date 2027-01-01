// How often the guesser is right about words it never learned. First run: python tools/train-guesser.py --hide 20 tests/tmpref

import { Dictionary } from "../../scripts/mixing/Dictionary.js";
import { Guesser } from "../../scripts/mixing/Guesser.js";

const summary = document.getElementById("summary");

async function load(path) {
	const response = await fetch(new URL(path, import.meta.url));
	if (!response.ok) throw new Error(`${path} is missing. Run: python tools/train-guesser.py --hide 20 tests/tmpref`);
	return response.text();
}

// How many phonemes have to be added, removed or changed
function getDistance(a, b) {
	let row = [0, ...b.keys()].map((_, i) => i);
	a.forEach((phone, i) => {
		const next = [i + 1];
		b.forEach((other, j) => next.push(Math.min(next[j] + 1, row[j + 1] + 1, row[j] + (phone === other ? 0 : 1))));
		row = next;
	});
	return row[b.length];
}

async function measure() {
	const [words, hiddenText, spelling] = await Promise.all(["../../data/mixing/cmudict.dict", "../tmpref/hidden.txt", "../tmpref/spelling.txt"].map(load));
	const dictionary = new Dictionary(words);
	const hidden = hiddenText.trim().split("\n");
	const answers = new Map(hidden.map((word) => [word, dictionary.get(word)]));
	hidden.forEach((word) => dictionary.words.delete(word));
	const guesser = new Guesser(spelling, dictionary);
	const totals = { right: 0, wrong: 0, phones: 0 };
	const start = performance.now();
	for (const [word, known] of answers) {
		const [guess = []] = guesser.get(word);
		const distance = Math.min(...known.map((phones) => getDistance(guess, phones)));
		totals.right += distance === 0 ? 1 : 0;
		totals.wrong += distance;
		totals.phones += known[0].length;
		if (distance === 0) continue;
		const item = document.createElement("li");
		item.textContent = `${word}: ${guess.join(" ")} instead of ${known.map((phones) => phones.join(" ")).join(" or ")}`;
		document.getElementById("wrong").append(item);
	}
	const percent = (part, whole) => `${(part / whole * 100).toFixed(1)}%`;
	summary.textContent = `${percent(totals.right, hidden.length)} of ${hidden.length} words are exactly right, and ${percent(totals.wrong, totals.phones)} of phonemes are wrong. ${((performance.now() - start) / hidden.length).toFixed(1)} ms each`;
}

measure().catch((error) => summary.textContent = error.message);
