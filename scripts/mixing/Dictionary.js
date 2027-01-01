// How words are pronounced, from the CMU Pronouncing Dictionary in data/mixing/. Words can have several pronunciations

export class Dictionary {
	// Each line is "word PHONE PHONE", and other pronunciations are "word(2)". Some end with a comment.
	// Vowels have a stress number: 1 is the most, 2 is a little and 0 is none
	constructor(text) {
		this.words = new Map();
		for (const line of text.split("\n")) {
			const [name, ...phones] = line.split("#")[0].trim().split(/\s+/);
			if (phones.length === 0) continue;
			const word = name.replace(/\(\d+\)$/, "");
			if (!this.words.has(word)) this.words.set(word, []);
			this.words.get(word).push(phones);
		}
	}

	// A list of pronunciations without stress, which is empty if it isn't a known word
	get(word) {
		// Words such as "'em" are only there with their apostrophe, which getWordKey removes
		const found = (this.words.get(word) || this.words.get(`'${word}`) || []).map((phones) => phones.map((phone) => phone.replace(/\d$/, "")));
		// Some only differ in their stress
		return found.filter((phones, i) => found.findIndex((other) => other.join() === phones.join()) === i);
	}
}
