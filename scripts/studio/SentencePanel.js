// The Sentence panel, which has the text and settings of whichever words are selected on the timeline, and a list of other ways to say
// them. Sentences are made in SentenceWindow.js

import { HIGHEST_WEIGHT, WEIGHTS } from "../mixing/Search.js";
import { AlternativeList, getSoundKey, LISTEN_DELAY } from "./AlternativeList.js";
import { addNumberEditing, formatOffset } from "./NumberEditing.js";
import { getElement } from "./Page.js";
import { getPronunciations, getSettings, isSpoken, LONGEST_FADE, setPronunciation, setSentenceFade, setSentenceSettings, USUAL_SETTINGS } from "./Sentences.js";

// Settings which are numbers. The scale is from what's saved to what's shown, and the highest is what's shown
const NUMBERS = {
	...Object.fromEntries(WEIGHTS.map((name) => [name, { unit: "%", scale: 1, highest: HIGHEST_WEIGHT }])),
	fade: { unit: " ms", scale: 1000, highest: LONGEST_FADE * 1000 }
};
const TICKS = { sentenceWholeWords: "usesWords", sentenceSimilar: "usesSimilar" };
const TYPING_DELAY = 350; // Milliseconds after typing before it plays the result
const SEARCH_DELAY = 80; // Milliseconds after anything changes before it searches, as dragging changes things constantly

export class SentencePanel {
	constructor(mixing) {
		this.mixing = mixing;
		this.studio = mixing.studio;
		this.project = mixing.project;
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

	// What the selected words say. Only those which were changed are chosen again. The result plays while it's typed
	addText() {
		const input = getElement("sentenceWords");
		let timer = null;
		const isChanged = (selected, text) => Boolean(selected && text) && text !== this.mixing.getSelectedText(selected);
		const stop = () => {
			clearTimeout(timer);
			this.mixing.stopListening();
		};
		this.addTyping(input, (selected, text) => {
			if (isChanged(selected, text)) this.mixing.changeText(selected, text);
		});
		input.addEventListener("input", () => {
			stop();
			timer = setTimeout(() => {
				const selected = this.mixing.getSelected();
				const text = input.value.trim();
				if (this.mixing.data && isChanged(selected, text)) this.mixing.listen(this.mixing.previewText(selected, text));
			}, TYPING_DELAY);
		});
		input.addEventListener("blur", stop);
	}

	/* The settings */

	// What a setting is for each of the selected words
	getValues(name) {
		const { sentence, words } = this.mixing.getSelected();
		return sentence.words.filter((word, i) => isSpoken(word) && (!words || words.has(i))).map((word) => getSettings(sentence, word)[name]);
	}

	// The same for all of them, or null if they're different
	getValue(name) {
		const values = this.getValues(name);
		return values.every((value) => value === values[0]) ? values[0] : null;
	}

	// What a setting goes back to. Words go back to what the rest of the sentence has
	getDefault(name) {
		const { sentence, words } = this.mixing.getSelected();
		return words ? getSettings(sentence)[name] : USUAL_SETTINGS[name];
	}

	edit(state, id, words, name, value, voices) {
		return name === "fade" ? setSentenceFade(state, id, words, value) : setSentenceSettings(state, id, words, { [name]: value }, voices);
	}

	// Undefined resets it
	setValue(name, value) {
		const selected = this.mixing.getSelected();
		if (selected) this.mixing.changeSelected(selected, (state, id, words, voices) => this.edit(state, id, words, name, value, voices));
	}

	getNumberBox(name) {
		return getElement(`sentence${name[0].toUpperCase()}${name.slice(1)}`);
	}

	addSettings() {
		for (const [name, { scale, unit, highest }] of Object.entries(NUMBERS)) {
			let drag = null;
			const limit = (shown) => Math.max(0, Math.min(highest, Math.round(shown))) / scale;
			addNumberEditing(this.getNumberBox(name), (text) => {
				const value = parseFloat(text);
				if (Number.isFinite(value)) this.setValue(name, limit(value));
				this.update();
			}, {
				getScale: () => 1,
				step: 10,
				start: () => {
					const selected = this.mixing.getSelected();
					// Words which are different all change by the same amount
					const values = selected ? this.getValues(name).map((value) => value * scale) : [];
					const isMixed = values.some((value) => value !== values[0]);
					drag = selected && this.mixing.data ? { values: values, isMixed: isMixed, before: isMixed ? 0 : values[0], ids: selected.ids, id: selected.sentence.id, words: selected.words, voices: this.mixing.getVoices(selected.sentence.sources) } : null;
					if (!drag) return;
					this.mixing.hold(selected);
					this.project.begin();
				},
				move: (amount, isFine) => {
					if (!drag) return undefined;
					const moved = isFine ? drag.before + amount : Math.round((drag.before + amount) / 5) * 5;
					const offset = Math.round(Math.max(-Math.max(...drag.values), Math.min(highest - Math.min(...drag.values), moved)));
					const value = drag.isMixed ? (before) => limit(before * scale + offset) : limit(moved);
					this.mixing.step((state) => this.mixing.join(state, drag.ids) && this.edit(state, drag.id, drag.words, name, value, drag.voices));
					this.mixing.showHeld();
					return drag.isMixed ? formatOffset(offset, unit) : undefined;
				},
				end: () => {
					if (!drag) return;
					this.project.commit();
					this.mixing.release();
				},
				cancel: () => {
					if (!drag) return;
					this.project.cancel();
					this.mixing.release();
				}
			});
		}
		for (const [id, name] of Object.entries(TICKS)) {
			getElement(id).addEventListener("change", (e) => this.setValue(name, e.target.checked));
		}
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
			this.studio.setStatus("Type phonemes such as JH EH F", true);
			return;
		}
		this.mixing.changeSelected(selected, (state, id, words, voices) => setPronunciation(state, id, index, phones || null, voices));
	}

	/* Alternatives */

	addAlternatives() {
		this.element = getElement("sentencePanel");
		this.message = this.element.querySelector(".message");
		this.target = null; // What the list is for, from getSelected in Mixing.js. Null while it's out of date
		this.dragged = null; // What's being dragged to the timeline, as { target, option }. Dropping.js decides where it goes
		this.usable = 0; // How many recordings it could choose from
		this.search = null; // The latest one, as an object so older ones can tell they aren't
		this.list = new AlternativeList(this.mixing, getElement("sentenceAlternatives"), {
			onPoint: (option) => {
				clearTimeout(this.listenTimer);
				if (option) this.listenTimer = setTimeout(() => this.mixing.listen(option.runs), LISTEN_DELAY);
				else this.mixing.stopListening();
			},
			onChoose: (index) => {
				clearTimeout(this.listenTimer);
				if (this.target) this.mixing.useAlternative(this.target, this.list.options[index]);
			},
			getColor: () => this.mixing.getSelectedColor(),
			onDrag: (option) => this.drag(option)
		});
		// Nothing is searched while the panel is closed or behind another tab, so this is for when it's shown
		this.studio.docking.onRender = () => {
			if (!this.target) this.updateAlternatives();
		};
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
		this.target = null;
		this.search = null;
		const isShown = this.element.getClientRects().length > 0;
		if (!isShown || !this.mixing.data || getElement("sentenceSettings").hidden) {
			this.showAlternatives([], "");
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
			this.target = selected;
			this.usable = this.countRecordings();
			this.showAlternatives(options, options.length > 0 ? "" : this.mixing.explain(selected.sentence.sources));
		}, SEARCH_DELAY);
	}

	countRecordings() {
		return this.mixing.getRecordings(this.target.sentence.sources).length;
	}

	// More can be used once they're downloaded
	checkRecordings() {
		if (this.target && this.countRecordings() !== this.usable) this.updateAlternatives();
	}

	showAlternatives(options, message) {
		const describe = (options) => options.map(({ runs }) => getSoundKey(runs)).join("\n");
		// Choosing one usually gives the same list, which shouldn't interrupt whichever is under the mouse
		if (describe(options) === describe(this.list.options)) {
			this.list.refresh(options);
		} else {
			this.list.leave();
			this.list.show(options);
		}
		this.list.mark(options.findIndex(({ isCurrent }) => isCurrent));
		this.list.setBusy(false);
		this.message.textContent = message;
	}

	/* Right clicking */

	// The setting under the mouse, so its number can have a menu instead of the browser's
	findSetting(target) {
		const field = target.closest("#sentencePanel .field, #sentencePanel .tick");
		const input = field && field.querySelector("input");
		return input && (Object.keys(NUMBERS).find((name) => this.getNumberBox(name) === input) || TICKS[input.id]) || null;
	}

	getMenuItems(target) {
		const name = this.findSetting(target);
		if (!name || !this.mixing.getSelected()) return [];
		return [{ label: "Reset", disabled: this.getValue(name) === this.getDefault(name), action: () => this.setValue(name, undefined) }];
	}

	/* Showing it */

	update() {
		this.mixing.selected = null; // Changing the timing of a transcript changes it too
		// It's needed to read any clip, and this way it's usually ready before anything is selected
		if (!this.mixing.data && !this.mixing.loading && !this.studio.tabs.isFile && this.project.state.clips.some((clip) => this.mixing.canSay(clip))) this.mixing.prepare(true);
		const selected = this.studio.tabs.isFile ? null : this.mixing.getSelected();
		getElement("sentenceSettings").hidden = !selected;
		this.updateAlternatives();
		if (!selected) return;
		const text = getElement("sentenceWords");
		if (document.activeElement !== text) text.value = this.mixing.getSelectedText(selected);
		for (const [name, { unit, scale }] of Object.entries(NUMBERS)) {
			const input = this.getNumberBox(name);
			const value = this.getValue(name);
			if (document.activeElement !== input) input.value = value === null ? "" : `${Math.round(value * scale)}${unit}`;
			input.classList.toggle("changed", value !== this.getDefault(name));
		}
		for (const [id, name] of Object.entries(TICKS)) {
			getElement(id).checked = Boolean(this.getValue(name));
			getElement(id).indeterminate = this.getValue(name) === null;
		}
		const index = this.getWord(selected);
		const say = getElement("sentenceSay");
		say.parentElement.hidden = index === null;
		if (index === null || document.activeElement === say) return;
		const word = selected.sentence.words[index];
		const [part] = word.parts;
		if (part && part.type === "phone") say.value = word.parts.map(({ key }) => key).join(" ");
		else say.value = this.mixing.data ? (getPronunciations(word, this.mixing.getVoices(selected.sentence.sources))[0] || []).join(" ") : "";
		say.classList.toggle("changed", word.say !== null);
	}
}
