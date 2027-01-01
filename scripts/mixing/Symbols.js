// Converts the phoneme symbols of every aligner to the same ones, so they can be matched with each other. This is only for
// matching: transcripts keep the symbols they came with. The tables are in data/mixing/symbols.json

export const UNKNOWN = "OOV";

const ALPHABETS = {
	// "AH0" and "aa2" are both the same sound as without the number
	arpabet: (label) => label.toLowerCase().replace(/\d+$/, ""),
	sampa: (label) => label.replace(/^["%]+/, ""),
	// Stress marks, ties, aspiration and other small details
	ipa: (label) => label.normalize("NFD").replace(/[ˈˌ͜͡ʰʲʷ̩̃̚]/g, "").normalize("NFC")
};

export class Symbols {
	constructor({ silence, unknown, alphabets, substitutes }) {
		this.silence = new Set(silence);
		this.unknown = new Set(unknown);
		this.alphabets = alphabets;
		this.substitutes = substitutes;
	}

	// Labels to shared symbols, as a Map. Silence is null, and symbols which aren't in any table stay as they are, so they can
	// still match themselves. The same letter means different sounds in different alphabets, such as "S", so this has to see
	// every label of a tier to tell which alphabet it's in
	convert(labels) {
		const counts = new Map();
		for (const label of labels) {
			counts.set(label, (counts.get(label) || 0) + 1);
		}
		let best = new Map();
		let most = -1;
		for (const [name, simplify] of Object.entries(ALPHABETS)) {
			const table = this.alphabets[name];
			const find = (label) => table[label] || table[simplify(label)] || table[simplify(label).replace(/[ː:]$/, "")];
			const found = new Map([...counts.keys()].map((label) => [label, find(label)]));
			const known = [...found].reduce((total, [label, symbol]) => symbol ? total + counts.get(label) : total, 0);
			if (known > most) [best, most] = [found, known];
		}
		return new Map([...best].map(([label, symbol]) => {
			const simple = label.toLowerCase();
			return [label, this.silence.has(simple) ? null : this.unknown.has(simple) ? UNKNOWN : symbol || label];
		}));
	}

	// What to use instead of a phoneme, as [symbol, cost] with the closest first
	getSubstitutes(symbol) {
		return Object.entries(this.substitutes[symbol] || {}).sort((a, b) => a[1] - b[1]);
	}

	// Reads phonemes which were typed, such as "JH EH1 F". Returns null if any of them aren't real
	parse(text) {
		const table = this.alphabets.arpabet;
		const symbols = text.trim().split(/[\s,-]+/).filter(Boolean).map((part) => table[ALPHABETS.arpabet(part)]);
		return symbols.length > 0 && symbols.every(Boolean) ? symbols : null;
	}
}
