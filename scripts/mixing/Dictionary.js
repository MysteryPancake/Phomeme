// How words are pronounced, from the CMU Pronouncing Dictionary in data/mixing/. Words can have several pronunciations

export class Dictionary {
	// Each line is "word PHONE PHONE", and other pronunciations are "word(2)". Some end with a comment.
	// Vowels have a stress number: 1 is the most, 2 is a little and 0 is none
	constructor(text) {
		this.words = new Map(); // The phonemes of each word as text, with a line for each pronunciation. Splitting all of them up would take about 5 times more memory
		for (const line of text.split("\n")) {
			const entry = line.split("#")[0].trim();
			const space = entry.search(/\s/);
			if (space < 0) continue;
			const word = entry.slice(0, space).replace(/\(\d+\)$/, "");
			const phones = entry.slice(space).trim();
			this.words.set(word, this.words.has(word) ? `${this.words.get(word)}\n${phones}` : phones);
		}
	}

	// A list of pronunciations without stress, which is empty if it isn't a known word
	get(word) {
		// Words such as "'em" are only there with their apostrophe, which getWordKey removes
		const text = this.words.get(word) || this.words.get(`'${word}`);
		if (!text) return [];
		const found = text.split("\n").map((phones) => phones.split(/\s+/).map((phone) => phone.replace(/\d$/, "")));
		// Some only differ in their stress
		return found.filter((phones, i) => found.findIndex((other) => other.join() === phones.join()) === i);
	}
}
