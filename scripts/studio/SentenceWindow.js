// The window for typing a sentence, which Tab opens. Enter adds it at the playhead. It lists different ways to say it, and is also where
// the text or the pack of an existing sentence is changed, or of any clip with a transcript. The result plays while it's typed

import { AlternativeList, LISTEN_DELAY } from "./AlternativeList.js";
import { addCloseButton, getElement } from "./Page.js";
import { isSpoken } from "./Sentences.js";

const LIMIT = 8; // How many ways to list
const TYPING_DELAY = 150; // Milliseconds after typing before it searches
const PLAY_DELAY = 200; // Milliseconds after searching before it plays, so it waits for a pause in the typing

export class SentenceWindow {
	constructor(mixing) {
		this.mixing = mixing;
		this.dialog = getElement("sentenceWindow");
		this.input = getElement("sentenceText");
		this.select = getElement("sentenceSources");
		this.list = new AlternativeList(mixing, getElement("sentenceOptions"), {
			onPoint: (option) => option ? this.play(option.runs, LISTEN_DELAY) : this.stop(),
			onChoose: (index) => {
				this.choose(index);
				this.finish();
			}
		});
		this.message = this.dialog.querySelector(".message");
		this.button = this.dialog.querySelector("[type=submit]");
		this.editing = null; // What's being changed, from getSelected in Mixing.js, or null for a new one
		this.options = [];
		this.chosen = 0;
		this.searched = ""; // What the options are for
		this.heard = ""; // What played last, so it only plays again if the result changes
		addCloseButton(this.dialog);
		this.dialog.addEventListener("close", () => {
			clearTimeout(this.timer);
			this.stop();
			// It can keep the focus for a moment after closing, which would swallow the next shortcut
			if (this.dialog.contains(document.activeElement)) document.activeElement.blur();
		});
		this.dialog.querySelector("form").addEventListener("submit", (e) => {
			e.preventDefault();
			this.finish();
		});
		this.input.addEventListener("input", () => {
			clearTimeout(this.timer);
			clearTimeout(this.listenTimer);
			this.timer = setTimeout(() => this.search(), TYPING_DELAY);
			this.showButton();
		});
		this.input.addEventListener("keydown", (e) => {
			const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
			if (!step || this.options.length === 0) return;
			e.preventDefault();
			this.choose((this.chosen + step + this.options.length) % this.options.length);
			this.play(this.options[this.chosen].runs, LISTEN_DELAY);
		});
		this.select.addEventListener("change", () => this.search());
		// Browsers only do this for text boxes
		this.select.addEventListener("keydown", (e) => {
			if (e.key !== "Enter") return;
			e.preventDefault();
			this.finish();
		});
	}

	get sources() {
		return this.choices[this.select.selectedIndex].keys;
	}

	// For a new one, or to change what getSelected gave. If that's only some of the words, the rest aren't shown
	async show(selected = null) {
		if (this.dialog.open) return;
		this.editing = selected;
		this.before = "";
		if (selected) {
			const { sentence, words } = selected;
			const spoken = sentence.words.filter((word, i) => isSpoken(word) && (!words || (i >= Math.min(...words) && i <= Math.max(...words))));
			this.before = words ? spoken.map(({ text }) => text).join(" ") : sentence.text;
		}
		this.tab = this.mixing.studio.tabs.current;
		getElement("sentenceTitle").textContent = selected ? "Edit sentence" : "Add sentence";
		this.button.textContent = selected ? "Apply" : "Add";
		this.input.value = this.before;
		const { choices, index } = this.mixing.getSourceChoices(selected ? selected.sentence.sources : undefined);
		this.usual = index;
		this.choices = choices;
		this.select.replaceChildren(...choices.map(({ name }) => new Option(name)));
		this.select.selectedIndex = index;
		this.showOptions([], "");
		this.heard = "";
		this.dialog.showModal();
		this.input.focus();
		this.input.select();
		if (!(await this.mixing.prepare())) this.message.textContent = "The dictionary couldn't be loaded";
		else if (!selected || this.isChanged) this.search();
	}

	get isChanged() {
		return this.input.value.trim() !== this.before || this.select.selectedIndex !== this.usual;
	}

	// Undefined if they're the same as before
	get newSources() {
		return this.select.selectedIndex === this.usual ? undefined : this.sources;
	}

	showButton() {
		this.button.disabled = this.input.value.trim() === "";
	}

	search() {
		clearTimeout(this.timer);
		if (!this.mixing.data || !this.dialog.open) return;
		const text = this.input.value;
		const ready = this.mixing.getRecordings(this.sources).length > 0;
		if (this.editing !== null || !text.trim()) {
			this.showOptions([], !ready ? this.mixing.explain(this.sources) : "");
			this.playResult(text.trim() && this.isChanged ? this.mixing.previewText(this.editing, text, this.newSources) : []);
			return;
		}
		const { options, unknown } = this.mixing.getTextAlternatives(text, this.sources, LIMIT);
		const messages = [];
		if (!ready) messages.push(this.mixing.explain(this.sources));
		else if (unknown.length > 0) messages.push(`Not in the dictionary: ${unknown.join(", ")}. Type phonemes instead, such as JH EH F`);
		else if (options.length === 0) messages.push("Nothing in the recordings can say that");
		this.showOptions(options, messages.join(""));
		this.searched = this.key;
		this.playResult(options.length > 0 ? options[0].runs : []);
	}

	get key() {
		return JSON.stringify([this.input.value, this.select.selectedIndex]);
	}

	showOptions(options, message) {
		this.options = options;
		this.searched = "";
		this.message.textContent = message;
		this.list.show(options);
		this.choose(0);
		this.showButton();
	}

	choose(index) {
		this.chosen = index;
		this.list.mark(index);
		if (this.options.length > 0) {
			const item = this.list.element.children[index];
			this.input.setAttribute("aria-activedescendant", item.id);
			item.scrollIntoView({ block: "nearest" });
		} else {
			this.input.removeAttribute("aria-activedescendant");
		}
	}

	// Runs are lists of units, see getRuns in Search.js. This always plays them, even if they were just heard
	play(runs, delay) {
		clearTimeout(this.listenTimer);
		this.listenTimer = setTimeout(() => {
			this.heard = this.describe(runs);
			this.mixing.listen(runs);
		}, delay);
	}

	describe(runs) {
		return JSON.stringify(runs.map((run) => [run[0].recording.id, run[0].start, run[run.length - 1].end]));
	}

	// For what's been typed. Adding a space or half of a word doesn't change anything, so what's playing carries on
	playResult(runs) {
		if (runs.length === 0) this.stop();
		else if (this.describe(runs) !== this.heard) this.play(runs, PLAY_DELAY);
	}

	stop() {
		clearTimeout(this.listenTimer);
		this.heard = "";
		this.mixing.stopListening();
	}

	async finish() {
		const text = this.input.value.trim();
		if (!text || !(await this.mixing.prepare()) || !this.dialog.open || this.tab !== this.mixing.studio.tabs.current) return;
		if (this.editing !== null) {
			const { editing, isChanged, newSources } = this;
			this.dialog.close();
			if (isChanged) this.mixing.changeText(editing, text, newSources);
			return;
		}
		// Enter can be pressed before it has searched for what was just typed
		if (this.searched !== this.key) this.search();
		const option = this.options[this.chosen];
		if (!option) return; // The message says why
		const { sources } = this;
		this.dialog.close();
		this.mixing.add(text, { sources: sources, chosen: option.chosen });
	}
}
