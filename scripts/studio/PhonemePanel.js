// The Phonemes panel, which lists every phoneme that can be typed in a sentence, a word with each, and which ones the recordings have

import { getElement } from "./Page.js";

// The letters which make the sound are in brackets
export const EXAMPLES = {
	Vowels: {
		AA: "f[a]ther", AE: "c[a]t", AH: "c[u]p", AO: "s[aw]", AW: "c[ow]", AY: "m[y]", EH: "r[e]d", ER: "b[ir]d", EY: "d[ay]", IH: "s[i]t", IY: "s[ee]", OW: "g[o]",
		OY: "b[oy]", UH: "b[oo]k", UW: "t[oo]"
	},
	Consonants: {
		B: "[b]ed", CH: "[ch]in", D: "[d]og", DH: "[th]is", F: "[f]ish", G: "[g]o", HH: "[h]at", JH: "[j]am", K: "[c]at", L: "[l]eg", M: "[m]an", N: "[n]o", NG: "si[ng]",
		P: "[p]en", R: "[r]ed", S: "[s]ee", SH: "[sh]oe", T: "[t]en", TH: "[th]in", V: "[v]an", W: "[w]et", Y: "[y]es", Z: "[z]oo", ZH: "mea[s]ure"
	}
};

export class PhonemePanel {
	constructor(mixing) {
		this.mixing = mixing;
		this.element = getElement("phonemePanel");
		this.rows = new Map(); // From phonemes to { row, status }
		this.corpus = null; // What the rows were last compared to
		const columns = document.createElement("div");
		columns.className = "columns";
		columns.append(...Object.entries(EXAMPLES).map(([title, examples]) => this.createList(title, examples)));
		this.element.append(columns);
		mixing.studio.docking.onRender(() => this.update());
	}

	createList(title, examples) {
		const column = document.createElement("section");
		const heading = document.createElement("h3");
		heading.textContent = title;
		const list = document.createElement("ul");
		list.setAttribute("aria-label", title);
		for (const [symbol, example] of Object.entries(examples)) {
			const row = document.createElement("li");
			const name = document.createElement("b");
			name.textContent = symbol;
			const word = document.createElement("span");
			const [before, sound, after] = example.split(/[[\]]/);
			const letters = document.createElement("mark");
			letters.textContent = sound;
			word.append(before, letters, after);
			const status = document.createElement("span");
			status.className = "detail";
			row.append(name, word, status);
			list.append(row);
			this.rows.set(symbol, { row, status });
		}
		column.append(heading, list);
		return column;
	}

	get isShown() {
		return this.element.getClientRects().length > 0;
	}

	// Compares them to whatever the Sentence panel uses. Finding that is too slow to do constantly while something is dragged
	update() {
		const { mixing } = this;
		const { tabs, project } = mixing.studio;
		if (!this.isShown || project.isChanging) return;
		let corpus = null;
		if (mixing.getRecordings().length > 0) {
			if (!mixing.data) {
				if (!mixing.loading) mixing.prepare(true); // The Sentence panel updates this once it has loaded
				return;
			}
			const { choices, index } = tabs.hasSession && !tabs.isFile ? mixing.panel.getChoices() : mixing.getSourceChoices(null);
			if (mixing.getRecordings(choices[index].keys).length > 0) corpus = mixing.getVoices(choices[index].keys).corpus;
		}
		if (corpus === this.corpus) return;
		this.corpus = corpus;
		const isMissing = (symbol) => corpus !== null && corpus.find("phone", symbol).length === 0;
		for (const [symbol, { row, status }] of this.rows) {
			const [closest] = isMissing(symbol) ? corpus.symbols.getSubstitutes(symbol).filter(([other]) => !isMissing(other)) : [];
			row.classList.toggle("missing", isMissing(symbol));
			status.classList.toggle("warning", isMissing(symbol));
			status.textContent = !isMissing(symbol) ? "" : closest ? `Uses ${closest[0]}` : "Missing";
			row.title = isMissing(symbol) ? `The recordings don't have ${symbol}` : "";
		}
	}
}
