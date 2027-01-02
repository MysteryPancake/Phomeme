// The Sentence panel, which has the text, pack and settings of whichever words are selected on the timeline, and a list of other ways to say
// them. With nothing selected, it makes new sentences like SentenceWindow.js does

import { AlternativeList } from "./AlternativeList.js";
import { getElement } from "./Page.js";
import { getPronunciations, isSpoken, setPronunciation, setSentenceFade, setSentenceSettings } from "./Sentences.js";
import { SentenceMaker } from "./SentenceMaker.js";
import { SentenceSettings } from "./SentenceSettings.js";

const SEARCH_DELAY = 80; // Milliseconds after anything changes before it searches, as dragging changes things constantly

export class SentencePanel {
	constructor(mixing) {
		this.mixing = mixing;
		this.studio = mixing.studio;
		this.project = mixing.project;
		this.isNew = false; // If nothing is selected, so typing makes a new sentence
		this.typed = ""; // The text of the new one
		this.addText();
		this.addSettings();
		this.addPronunciation();
		this.addAlternatives();
	}

	// The position of the only word selected, or null
	getWord(selected) {
		if (!selected) return null;
		const { sentence, words } = selected;
		if (words) return words.size === 1 ? [...words][0] : null;
		const spoken = sentence.words.filter(isSpoken);
		return spoken.length === 1 ? sentence.words.indexOf(spoken[0]) : null;
	}

	/* Packs */

	// What can be chosen now, and the position of what is
	getChoices() {
		const selected = this.mixing.getSelected();
		return selected ? this.mixing.getSourceChoices(selected.sentence.sources) : this.mixing.getNewChoices();
	}

	// Changes the selected words to use it, or new sentences. Only those can be automatic, which is null
	choosePack(choice) {
		const selected = this.mixing.getSelected();
		if (selected) this.mixing.changeText(selected, this.mixing.getSelectedText(selected), choice.keys);
		else this.mixing.pick(choice);
	}

	showPack() {
		const { choices, index } = this.getChoices();
		this.sources = choices[index].keys;
		this.settings.showPack(choices[index]);
		this.showAvailable();
	}

	// Greys out whatever does nothing without recordings. The menu of packs stays, as it can fix that
	showAvailable() {
		const selected = this.mixing.getSelected();
		const canChoose = this.countRecordings(selected ? selected.sentence.sources : this.sources) > 0;
		const text = getElement("sentenceWords");
		// Words can still be removed from a sentence. Anything being typed is left alone until it's finished
		text.disabled = !canChoose && !selected && document.activeElement !== text;
		getElement("sentenceSay").disabled = !canChoose;
		this.settings.setAvailable(canChoose, selected !== null);
	}

	/* Typing */

	// Enter or clicking elsewhere applies what was typed to whatever was selected when it started, and Escape puts it back
	addTyping(input, apply) {
		let typing = null;
		input.addEventListener("focus", () => typing = { selected: this.mixing.getSelected(), before: input.value });
		input.addEventListener("keydown", (e) => {
			if (e.key === "Escape") input.value = typing.before;
			if (e.key === "Enter" || e.key === "Escape") input.blur();
		});
		input.addEventListener("blur", () => {
			const { selected, before } = typing;
			if (input.value !== before) apply(selected, input.value.trim());
			this.update();
		});
		// Before the press can select something else
		window.addEventListener("pointerdown", (e) => {
			if (document.activeElement === input && e.target !== input) input.blur();
		}, true);
	}

	// What the selected words say. Only those which were changed are chosen again.
	// With nothing selected it's a new sentence, which stays here until Enter adds it
	addText() {
		const input = getElement("sentenceWords");
		let isNew = false; // If it was when typing started
		input.addEventListener("focus", () => isNew = this.isNew);
		input.addEventListener("blur", () => {
			if (isNew) this.typed = input.value;
			isNew = false;
		});
		input.addEventListener("keydown", (e) => {
			if (e.key !== "Enter" || !isNew) return;
			e.stopImmediatePropagation(); // It keeps the focus if it can't be added
			this.addTyped();
		});
		const isChanged = (selected, text) => Boolean(selected && text) && text !== this.mixing.getSelectedText(selected);
		this.addTyping(input, (selected, text) => {
			if (isChanged(selected, text)) this.mixing.changeText(selected, text);
		});
		input.addEventListener("input", () => {
			if (!isNew) return;
			this.typed = input.value;
			this.updateAlternatives();
		});
		input.addEventListener("blur", () => this.list.stop());
	}

	/* The settings */

	addSettings() {
		this.settings = new SentenceSettings(getElement("sentenceTuning"), {
			getTarget: () => {
				const selected = this.mixing.getSelected();
				return selected ? this.getSelectedTarget(selected) : this.isNew ? this.mixing.newSettings : null;
			},
			getChoices: () => this.getChoices(),
			onChoosePack: (choice) => this.choosePack(choice),
			onAddPreset: () => this.studio.presets.window.show()
		});
	}

	// Changes the selected words in the session, for SentenceSettings.js
	getSelectedTarget(selected) {
		const { mixing, project } = this;
		const edit = (state, id, words, name, value, voices) => name === "fade" ? setSentenceFade(state, id, words, value) : setSentenceSettings(state, id, words, { [name]: value }, voices);
		return {
			getValues: (name) => mixing.getSelectedSettings(selected).map((settings) => settings[name]),
			getUsual: (name) => mixing.getUsualSettings(selected)[name],
			setValue: (name, value) => mixing.changeSelected(selected, (state, id, words, voices) => edit(state, id, words, name, value, voices)),
			startDrag: (name) => {
				if (!mixing.data) return null;
				const { ids, sentence, words } = selected;
				const voices = mixing.getVoices(sentence.sources);
				mixing.hold(selected);
				project.begin();
				return {
					step: (value) => {
						mixing.step((state) => mixing.join(state, ids) && edit(state, sentence.id, words, name, value, voices));
						mixing.showHeld();
					},
					end: () => {
						project.commit();
						mixing.release();
					},
					cancel: () => {
						project.cancel();
						mixing.release();
					}
				};
			}
		};
	}

	// How a word is pronounced, for when the dictionary is wrong
	addPronunciation() {
		this.addTyping(getElement("sentenceSay"), (selected, text) => this.applyPronunciation(selected, text));
	}

	applyPronunciation(selected, text) {
		const index = this.getWord(selected);
		if (index === null || !this.mixing.data) return;
		const phones = text && this.mixing.data.symbols.parse(text);
		if (phones === null) {
			this.studio.setStatus("Type phonemes such as JH EH F", "warning");
			return;
		}
		this.mixing.changeSelected(selected, (state, id, words, voices) => setPronunciation(state, id, index, phones || null, voices));
	}

	/* Alternatives */

	addAlternatives() {
		this.element = getElement("sentencePanel");
		this.found = null; // Which selected words the list is for, from getSelected in Mixing.js. Null while it's out of date
		this.dragged = null; // What's being dragged to the timeline, as { target, option }. Dropping.js decides where it goes
		this.usable = 0; // How many recordings those could choose from
		this.search = null; // The latest one, as an object so older ones can tell they aren't
		this.list = new AlternativeList(this.mixing, getElement("sentenceAlternatives"), {
			onChoose: (index) => {
				if (this.isNew) this.addTyped(index);
				else if (this.target) this.mixing.useAlternative(this.target, this.list.options[index]);
			},
			getColor: () => this.mixing.getSelectedColor(),
			onDrag: (option) => this.drag(option)
		});
		this.maker = new SentenceMaker(this.mixing, {
			input: getElement("sentenceWords"), list: this.list, message: this.element.querySelector(".message"),
			getTyped: () => this.isNew && this.isShown ? { text: this.typed.trim(), sources: this.sources, settings: this.mixing.newSettings.changes } : null
		});
		// Nothing is searched while the panel is closed or behind another tab, so this is for when it's shown
		this.studio.docking.onRender(() => {
			if (this.isShown && !getElement("sentenceSettings").hidden) this.showPack();
			if (!this.target) this.updateAlternatives();
		});
	}

	// What the list is for, or null while it's out of date
	get target() {
		return this.isNew ? this.maker.target : this.found;
	}

	get isShown() {
		return this.element.getClientRects().length > 0;
	}

	// Returns whether it can be dragged, which it can't while the list is out of date
	drag(option) {
		const wasDragged = this.dragged !== null;
		this.dragged = option && this.target ? { target: this.target, option: option } : null;
		if (this.dragged) return true;
		this.studio.dropping.setPreview([]);
		if (wasDragged) this.updateAlternatives();
		return false;
	}

	// Lists them again, after a moment. The old ones stay until then
	updateAlternatives() {
		if (this.dragged) return; // The browser wouldn't say when the drag ends if what's being dragged was replaced
		clearTimeout(this.searchTimer);
		this.search = null;
		if (this.isNew && this.isShown) {
			this.maker.update();
			return;
		}
		this.maker.forget();
		this.found = null;
		if (!this.isShown || !this.mixing.data || getElement("sentenceSettings").hidden) {
			this.maker.show([], "");
			return;
		}
		const search = {};
		this.search = search;
		this.list.setBusy(true);
		this.searchTimer = setTimeout(async () => {
			const selected = this.mixing.getSelected();
			const options = selected && await this.mixing.findAlternatives(selected, () => this.search !== search);
			if (!options) return;
			this.search = null;
			this.found = selected;
			this.usable = this.countRecordings(selected.sentence.sources);
			this.maker.show(options, options.length > 0 ? "" : this.mixing.explain(selected.sentence.sources), "warning", options.findIndex(({ isCurrent }) => isCurrent));
		}, SEARCH_DELAY);
	}

	countRecordings(sources) {
		return this.mixing.getRecordings(sources).length;
	}

	// More can be used once they're downloaded
	checkRecordings() {
		this.mixing.phonemes.update();
		if (this.isShown && !getElement("sentenceSettings").hidden && !this.project.isChanging) this.showAvailable();
		if (this.dragged) return; // It's listed again once that ends
		if (this.isNew) this.maker.checkRecordings();
		else if (this.target && this.countRecordings(this.target.sentence.sources) !== this.usable) this.updateAlternatives();
	}

	/* New sentences */

	// Adds what was typed, as the highlighted alternative unless another was clicked
	async addTyped(index) {
		const found = await this.maker.find(index);
		if (found) this.placeTyped(found);
	}

	// It's selected afterwards, so the panel changes to its settings
	placeTyped(found, row, start) {
		getElement("sentenceWords").blur();
		if (!this.maker.add(found, row, start)) return;
		this.typed = "";
		this.update();
	}

	/* Right clicking */

	getMenuItems(target) {
		const name = this.settings.find(target);
		const { docking } = this.studio;
		const items = name ? this.settings.getMenuItems(name) : [];
		return items.length > 0 ? items : [{ label: "Show phonemes", disabled: docking.isVisible("phonemes"), action: () => docking.open("phonemes") }];
	}

	/* Showing it */

	update() {
		this.mixing.selected = null; // Changing the timing of a transcript changes it too
		this.mixing.phonemes.update();
		// It's needed to read any clip, and this way it's usually ready before anything is selected
		if (!this.mixing.data && !this.mixing.loading && !this.studio.tabs.isFile && this.project.state.clips.some((clip) => this.mixing.canSay(clip))) this.mixing.prepare(true);
		const { tabs } = this.studio;
		const canEdit = tabs.hasSession && !tabs.isFile;
		const selected = canEdit ? this.mixing.getSelected() : null;
		// Clips can't be read until the dictionary loads, but that doesn't mean nothing is selected
		const isWaiting = !selected && !this.mixing.data && this.studio.selected.some((clip) => this.mixing.canSay(clip));
		const wasNew = this.isNew;
		this.isNew = canEdit && !selected && !isWaiting;
		if (this.isNew !== wasNew) {
			this.maker.forget();
			this.found = null;
		}
		getElement("sentenceSettings").hidden = !selected && !this.isNew;
		getElement("sentenceHint").hidden = canEdit;
		// Finding the packs is too slow to do constantly while something is dragged
		if ((selected || this.isNew) && this.isShown && (!this.project.isChanging || this.isNew !== wasNew)) this.showPack();
		this.updateAlternatives();
		this.settings.update();
		const text = getElement("sentenceWords");
		if (this.isNew && document.activeElement !== text) text.value = this.typed;
		const index = this.getWord(selected);
		const say = getElement("sentenceSay");
		say.parentElement.hidden = index === null;
		if (!selected) return;
		if (document.activeElement !== text) text.value = this.mixing.getSelectedText(selected);
		if (index === null || document.activeElement === say) return;
		const word = selected.sentence.words[index];
		const [part] = word.parts;
		if (part && part.type === "phone") say.value = word.parts.map(({ key }) => key).join(" ");
		else say.value = this.mixing.data ? (getPronunciations(word, this.mixing.getVoices(selected.sentence.sources))[0] || []).join(" ") : "";
		say.classList.toggle("changed", word.say !== null);
	}
}
