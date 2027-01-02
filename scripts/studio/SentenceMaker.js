// Makes new sentences from what's typed, for the Sentence panel and the window for typing one. It searches for ways to say it, lists them with
// any message, and adds one. Anything which makes sentences should use this, so they all work the same

import { showMessage } from "./Page.js";

const TYPING_DELAY = 150; // Milliseconds after typing before it searches

export class SentenceMaker {
	// "getTyped" gives { text, sources, settings } as they are now, or null while it isn't in use. The list is an AlternativeList
	constructor(mixing, { input, list, message, getTyped }) {
		Object.assign(this, { mixing, list, message, getTyped });
		this.target = null; // What the list is for, as { text, sources, settings, corpus }. Null while it's out of date
		this.usable = 0; // How many recordings it could choose from
		list.addArrowKeys(input, () => this.target !== null);
	}

	// Enter adds the marked one, which is the first unless it's given
	show(options, message, tone, marked = options.length > 0 ? 0 : -1) {
		this.list.replace(options, marked);
		showMessage(this.message, message, tone);
	}

	forget() {
		clearTimeout(this.timer);
		this.target = null;
	}

	// Lists them again after a moment, if they would be different. The old ones stay until then
	update() {
		const typed = this.getTyped();
		if (!typed) {
			this.forget();
			return;
		}
		const { text, sources, settings } = typed;
		this.usable = this.mixing.getRecordings(sources).length;
		if (this.usable === 0 || !text) {
			this.forget();
			this.show([], this.usable === 0 ? this.mixing.explain(sources) : "", "warning");
			return;
		}
		if (!this.mixing.data) {
			this.loadDictionary();
			return;
		}
		const { target } = this;
		if (target && target.corpus === this.mixing.getVoices(sources).corpus && target.text === text && JSON.stringify(target.settings) === JSON.stringify(settings)) {
			this.list.draw(); // Its colour is from the active track
			return;
		}
		this.forget();
		this.list.setBusy(true);
		this.timer = setTimeout(() => this.search(), TYPING_DELAY);
	}

	async loadDictionary() {
		this.forget();
		this.show([], "Loading the dictionary...", "busy");
		if (await this.mixing.prepare(true)) this.update();
		else if (this.getTyped()) this.show([], "The dictionary couldn't be loaded", "error");
	}

	// More can be used once they're downloaded
	checkRecordings() {
		const typed = this.getTyped();
		if (typed && this.mixing.getRecordings(typed.sources).length !== this.usable) this.update();
	}

	search() {
		this.forget();
		const typed = this.getTyped();
		if (!typed) return;
		this.list.stop(); // What's playing could be out of date
		const { text, sources, settings } = typed;
		const { options, message, tone } = this.mixing.getTextAlternatives(text, sources, settings);
		this.target = { text: text, sources: sources, settings: settings, corpus: this.mixing.getVoices(sources).corpus };
		this.show(options, message, tone);
	}

	// What to add, as { target, option }: the marked one, or the one in this position. Null if there isn't one, and the message says why
	async find(index = null) {
		if (index !== null && !this.target) return null; // It was clicked while the list was out of date
		if (!this.getTyped()?.text || !(await this.mixing.prepare())) return null;
		const typed = this.getTyped();
		if (!typed || this.mixing.getRecordings(typed.sources).length === 0) return null;
		// Enter can be pressed before it has searched for what was just typed
		if (!this.target) this.search();
		const option = this.list.options[index ?? this.list.marked];
		return option ? { target: this.target, option: option } : null;
	}

	// At the playhead, or somewhere else. Returns whether it could
	add({ target, option }, row, start) {
		this.mixing.stopListening();
		const { text, sources, settings } = target;
		return this.mixing.add(text, { sources: sources, settings: settings, chosen: option.chosen }, row, start);
	}
}
