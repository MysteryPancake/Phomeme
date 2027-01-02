// The window for typing a sentence, which Tab opens. Enter adds it at the playhead. It lists different ways to say it, and is also where
// the text, pack or settings of an existing sentence are changed, or of any clip with a transcript

import { AlternativeList } from "./AlternativeList.js";
import { addCloseButton, getElement } from "./Page.js";
import { SentenceMaker } from "./SentenceMaker.js";
import { DraftSettings, SentenceSettings } from "./SentenceSettings.js";

export class SentenceWindow {
	constructor(mixing) {
		this.mixing = mixing;
		this.dialog = getElement("sentenceWindow");
		this.input = getElement("sentenceText");
		this.list = new AlternativeList(mixing, getElement("sentenceOptions"), {
			onChoose: (index) => this.finish(index),
			getColor: () => mixing.getNewColor()
		});
		this.draft = mixing.newSettings; // What the settings change. Existing sentences have their own until it's applied
		this.addSettings();
		this.message = this.dialog.querySelector(".message");
		// It has no alternatives while editing one, but still says if there are no recordings
		this.maker = new SentenceMaker(mixing, {
			input: this.input, list: this.list, message: this.message,
			getTyped: () => this.dialog.open ? { text: this.editing ? "" : this.input.value.trim(), sources: this.sources, settings: this.draft.changes } : null
		});
		this.button = this.dialog.querySelector("[type=submit]");
		this.editing = null; // What's being changed, from getSelected in Mixing.js, or null for a new one
		this.couldChoose = false; // If there were any recordings when it was last shown
		addCloseButton(this.dialog);
		this.dialog.addEventListener("close", () => {
			if (this.dialog.open) return; // The event is late, and it has been opened again since
			this.maker.forget();
			this.list.stop();
			// It can keep the focus for a moment after closing, which would swallow the next shortcut
			if (this.dialog.contains(document.activeElement)) document.activeElement.blur();
		});
		this.dialog.querySelector("form").addEventListener("submit", (e) => {
			e.preventDefault();
			this.finish();
		});
		this.input.addEventListener("input", () => {
			this.maker.update();
			this.showAvailable();
		});
	}

	// The focus goes back to the text box after changing one, so typing can carry on and Enter still works. Space counts as a click with no detail
	addSettings() {
		const element = getElement("sentenceWindowSettings");
		this.settings = new SentenceSettings(element, {
			getTarget: () => this.draft,
			getChoices: () => this.editing ? { choices: this.choices, index: this.pack } : this.mixing.getNewChoices(),
			onChoosePack: (choice, index) => {
				if (this.editing) this.choosePack(index);
				else this.mixing.pick(choice);
				this.input.focus();
			},
			onAddPreset: () => {
				this.dialog.close();
				this.mixing.studio.presets.window.show();
			}
		});
		element.addEventListener("click", (e) => {
			if (e.detail > 0 && e.target.type === "checkbox") this.input.focus();
		});
		element.addEventListener("pointerup", () => {
			if (document.activeElement === document.body) this.input.focus();
		});
		// These only finish typing a number, so the result can be seen before Enter adds it
		element.addEventListener("keydown", (e) => {
			if (!["Enter", "Escape"].includes(e.key) || !e.target.matches(".time")) return;
			e.preventDefault();
			this.input.focus();
		});
	}

	choosePack(index) {
		this.pack = index;
		this.settings.showPack(this.choices[index]);
		this.showAvailable();
		this.maker.update();
	}

	// New sentences use the same pack as everything else, which can change while it's open
	followPack() {
		if (!this.dialog.open || this.editing) return;
		const { choices, index } = this.mixing.getNewChoices();
		this.choices = choices;
		this.choosePack(index);
	}

	getMenuItems(target) {
		const name = this.settings.find(target);
		return name ? this.settings.getMenuItems(name) : [];
	}

	changeSettings() {
		if (!this.dialog.open) return;
		this.settings.update();
		this.maker.update();
	}

	get sources() {
		return this.choices[this.pack].keys;
	}

	// For a new one, or to change what getSelected gave. If that's only some of the words, the rest aren't shown
	async show(selected = null) {
		if (this.dialog.open) return;
		this.editing = selected;
		this.before = selected ? this.mixing.getSelectedText(selected) : "";
		this.draft = selected ? new DraftSettings(() => this.changeSettings(), this.mixing.getSelectedSettings(selected), this.mixing.getUsualSettings(selected)) : this.mixing.newSettings;
		this.settings.update();
		this.tab = this.mixing.studio.tabs.current;
		getElement("sentenceTitle").textContent = selected ? "Edit sentence" : "Add sentence";
		this.button.textContent = selected ? "Apply" : "Add";
		this.input.value = this.before;
		const { choices, index } = selected ? this.mixing.getSourceChoices(selected.sentence.sources) : this.mixing.getNewChoices();
		this.usual = index;
		this.choices = choices;
		this.choosePack(index);
		this.maker.forget();
		this.list.stop();
		this.maker.show([], "");
		this.dialog.showModal();
		this.input.focus();
		this.input.select();
		if (this.mixing.data) this.maker.update();
		else await this.maker.loadDictionary();
	}

	get isChanged() {
		return this.input.value.trim() !== this.before || this.pack !== this.usual || Object.keys(this.draft.changes).length > 0;
	}

	// Undefined if they're the same as before
	get newSources() {
		return this.pack === this.usual ? undefined : this.sources;
	}

	get canChoose() {
		return this.mixing.getRecordings(this.sources).length > 0;
	}

	// Greys out whatever does nothing without recordings. Words can still be removed from a sentence which was already made
	showAvailable() {
		const { canChoose } = this;
		const isMade = this.editing !== null;
		this.couldChoose = canChoose;
		this.input.disabled = !canChoose && !isMade;
		this.settings.setAvailable(canChoose, isMade);
		this.button.disabled = this.input.disabled || this.input.value.trim() === "";
	}

	// They can finish downloading while it's open
	checkRecordings() {
		if (!this.dialog.open) return;
		this.maker.checkRecordings();
		if (this.canChoose === this.couldChoose) return;
		this.showAvailable();
		if (!this.input.disabled) this.input.focus();
	}

	// Applies what was changed, or adds the highlighted alternative unless another was clicked
	async finish(index = null) {
		const text = this.input.value.trim();
		const canFinish = () => this.dialog.open && this.tab === this.mixing.studio.tabs.current;
		if (this.editing !== null) {
			if (!text || !(await this.mixing.prepare()) || !canFinish()) return;
			const { editing, isChanged, newSources, draft } = this;
			this.dialog.close();
			if (isChanged) this.mixing.changeText(editing, text, newSources, draft.changes);
			return;
		}
		const found = await this.maker.find(index);
		if (!found || !canFinish()) return;
		this.dialog.close();
		this.maker.add(found);
	}
}
