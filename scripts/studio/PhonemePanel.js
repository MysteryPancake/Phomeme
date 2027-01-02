// The Phonemes panel, which lists every phoneme that can be typed in a sentence, a word with each, and which ones the recordings have

import { PackMenu } from "./PackMenu.js";
import { getElement } from "./Page.js";

// The letters which make the sound are in brackets
export const EXAMPLES = {
	AA: "f[a]ther", AE: "c[a]t", AH: "c[u]p", AO: "s[aw]", AW: "c[ow]", AY: "m[y]", B: "[b]ed", CH: "[ch]in", D: "[d]og", DH: "[th]is", EH: "r[e]d", ER: "b[ir]d", EY: "d[ay]",
	F: "[f]ish", G: "[g]o", HH: "[h]at", IH: "s[i]t", IY: "s[ee]", JH: "[j]am", K: "[c]at", L: "[l]eg", M: "[m]an", N: "[n]o", NG: "si[ng]", OW: "g[o]", OY: "b[oy]",
	P: "[p]en", R: "[r]ed", S: "[s]ee", SH: "[sh]oe", T: "[t]en", TH: "[th]in", UH: "b[oo]k", UW: "t[oo]", V: "[v]an", W: "[w]et", Y: "[y]es", Z: "[z]oo", ZH: "mea[s]ure"
};

export class PhonemePanel {
	constructor(mixing) {
		this.mixing = mixing;
		this.element = getElement("phonemePanel");
		this.rows = new Map(); // From phonemes to { row, status }
		this.corpus = null; // What the rows were last compared to
		// The same as the one in the Sentence panel. With a sentence selected, it's what that uses
		this.packMenu = new PackMenu({
			getChoices: () => mixing.panel.getChoices(),
			onChoose: (choice) => mixing.panel.choosePack(choice),
			onAddPreset: () => mixing.studio.presets.window.show()
		});
		this.element.prepend(this.packMenu.element);
		this.element.append(this.createList());
		mixing.studio.docking.onRender(() => this.update());
	}

	createList() {
		const list = document.createElement("ul");
		list.setAttribute("aria-label", "Phonemes");
		for (const [symbol, example] of Object.entries(EXAMPLES)) {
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
		return list;
	}

	get isShown() {
		return this.element.getClientRects().length > 0;
	}

	// Shows the pack, and compares them to it. Finding that is too slow to do constantly while something is dragged
	update() {
		const { mixing } = this;
		if (!this.isShown || mixing.project.isChanging) return;
		const { choices, index } = mixing.panel.getChoices();
		this.packMenu.show(choices[index]);
		let corpus = null;
		if (mixing.getRecordings().length > 0) {
			if (!mixing.data) {
				if (!mixing.loading) mixing.prepare(true); // The Sentence panel updates this once it has loaded
				return;
			}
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
