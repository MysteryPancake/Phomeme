// The controls for how a sentence is made, including which pack it uses. They're in the Sentence panel and the window for typing one. They can change a sentence in the
// session, or a DraftSettings for anything which isn't in it yet

import { HIGHEST_WEIGHT } from "../mixing/Search.js";
import { addNumberEditing, formatOffset } from "./NumberEditing.js";
import { PackMenu } from "./PackMenu.js";
import { LONGEST_FADE, USUAL_SETTINGS } from "./Sentences.js";

const WEIGHT = { unit: "%", scale: 1, highest: HIGHEST_WEIGHT };

// The scale is from what's saved to what's shown, and the highest is what's shown
const NUMBERS = {
	before: { ...WEIGHT, label: "Before", title: "How much it matters that the same sounds come before" },
	after: { ...WEIGHT, label: "After", title: "How much it matters that the same sounds come after" },
	duration: { ...WEIGHT, label: "Duration", title: "How much it matters that the length is normal" },
	cuts: { ...WEIGHT, label: "Fewer cuts", title: "How much to avoid cutting between recordings" },
	fade: { unit: " ms", scale: 1000, highest: LONGEST_FADE * 1000, label: "Fade", title: "How long clips fade into each other for" }
};
const TICKS = { usesWords: "Whole words", usesSimilar: "Similar phonemes" };

// Settings which aren't in the session, either for new sentences or until the window is applied. There's one value for each word, and new
// sentences count as a single word
export class DraftSettings {
	// "before" has the settings of each word, and "usual" is what they reset to
	constructor(onChange, before = [USUAL_SETTINGS], usual = USUAL_SETTINGS) {
		Object.assign(this, { onChange, before, usual });
		this.edits = {}; // By name. Each is a value, a function from the old value to the new one, or undefined to reset it
	}

	apply(edits, name, before) {
		if (!(name in edits)) return before;
		const edit = edits[name];
		return (typeof edit === "function" ? edit(before) : edit) ?? this.usual[name];
	}

	getValues(name) {
		return this.before.map((settings) => this.apply(this.edits, name, settings[name]));
	}

	getUsual(name) {
		return this.usual[name];
	}

	// Only those which make a difference. New sentences can save these as they are, and setSentenceText can use them for existing ones
	get changes() {
		return Object.fromEntries(Object.entries(this.edits).filter(([name]) => this.getValues(name).some((value, i) => value !== this.before[i][name])));
	}

	setValue(name, value) {
		const { edits } = this;
		this.edits = { ...edits, [name]: typeof value === "function" ? (before) => value(this.apply(edits, name, before)) : value };
		this.onChange();
	}

	startDrag(name) {
		const { edits } = this;
		const restore = () => this.edits = edits;
		return {
			step: (value) => {
				restore();
				this.setValue(name, value);
			},
			end: () => {},
			cancel: () => {
				restore();
				this.onChange();
			}
		};
	}
}

export class SentenceSettings {
	// "getTarget" gives what they change now, or null. It's a DraftSettings, or anything else with the same getValues, getUsual, setValue and startDrag.
	// The others are for the menu of packs, see PackMenu.js
	constructor(element, { getTarget, getChoices, onChoosePack, onAddPreset }) {
		this.getTarget = getTarget;
		this.packMenu = new PackMenu({ getChoices, onChoose: onChoosePack, onAddPreset });
		this.inputs = new Map(); // By the names of the settings
		element.replaceChildren(this.packMenu.element, ...Object.keys(NUMBERS).map((name) => this.createNumber(name)), ...Object.keys(TICKS).map((name) => this.createTick(name)));
	}

	showPack(choice) {
		this.packMenu.show(choice);
	}

	createNumber(name) {
		const { label, title } = NUMBERS[name];
		const field = document.createElement("label");
		field.className = "field";
		field.title = title;
		const input = document.createElement("input");
		Object.assign(input, { type: "text", className: "time", autocomplete: "off", spellcheck: false });
		field.append(label, input);
		this.inputs.set(name, input);
		this.addEditing(name, input);
		return field;
	}

	createTick(name) {
		const field = document.createElement("label");
		field.className = "tick";
		const input = document.createElement("input");
		input.type = "checkbox";
		input.addEventListener("change", () => this.setValue(name, input.checked));
		field.append(input, TICKS[name]);
		this.inputs.set(name, input);
		return field;
	}

	addEditing(name, input) {
		const { scale, unit, highest } = NUMBERS[name];
		const limit = (shown) => Math.max(0, Math.min(highest, Math.round(shown))) / scale;
		let drag = null;
		addNumberEditing(input, (text) => {
			const value = parseFloat(text);
			if (Number.isFinite(value)) this.setValue(name, limit(value));
			this.update();
		}, {
			getScale: () => 1,
			step: 10,
			start: () => {
				const target = this.getTarget();
				// Words which are different all change by the same amount
				const values = target ? target.getValues(name).map((value) => value * scale) : [];
				const isMixed = values.some((value) => value !== values[0]);
				const actions = target && target.startDrag(name);
				drag = actions && { ...actions, values: values, isMixed: isMixed, before: isMixed ? 0 : values[0] };
			},
			move: (amount, isFine) => {
				if (!drag) return undefined;
				const moved = isFine ? drag.before + amount : Math.round((drag.before + amount) / 5) * 5;
				const offset = Math.round(Math.max(-Math.max(...drag.values), Math.min(highest - Math.min(...drag.values), moved)));
				drag.step(drag.isMixed ? (before) => limit(before * scale + offset) : limit(moved));
				return drag.isMixed ? formatOffset(offset, unit) : undefined;
			},
			end: () => drag && drag.end(),
			cancel: () => drag && drag.cancel()
		});
	}

	// Undefined resets it
	setValue(name, value) {
		const target = this.getTarget();
		if (target) target.setValue(name, value);
	}

	// The same for every word, or null if they're different
	getValue(target, name) {
		const values = target.getValues(name);
		return values.every((value) => value === values[0]) ? values[0] : null;
	}

	update() {
		const target = this.getTarget();
		if (!target) return;
		for (const [name, input] of this.inputs) {
			const value = this.getValue(target, name);
			if (name in TICKS) {
				input.checked = Boolean(value);
				input.indeterminate = value === null;
				continue;
			}
			const { unit, scale } = NUMBERS[name];
			if (document.activeElement !== input) input.value = value === null ? "" : `${Math.round(value * scale)}${unit}`;
			input.classList.toggle("changed", value !== target.getUsual(name));
		}
	}

	// Without any recordings to choose from, only the fade of a sentence which was already made does anything
	setAvailable(canChoose, isMade) {
		for (const [name, input] of this.inputs) input.disabled = !canChoose && !(isMade && name === "fade");
	}

	// The name of the setting under the mouse, so its number can have a menu instead of the browser's
	find(target) {
		const field = target.closest("label");
		const found = field && [...this.inputs].find(([, input]) => field.contains(input));
		return found ? found[0] : null;
	}

	getMenuItems(name) {
		const target = this.getTarget();
		return target ? [{ label: "Reset", disabled: this.inputs.get(name).disabled || this.getValue(target, name) === target.getUsual(name), action: () => this.setValue(name, undefined) }] : [];
	}
}
