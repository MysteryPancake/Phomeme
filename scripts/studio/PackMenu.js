// The button which shows which pack is used, with a menu of the others. Everything which chooses a pack has one, so they all look and work the same

import { toggleMenu } from "./Menu.js";

export class PackMenu {
	// "getChoices" gives { choices, index, guess }, from getSourceChoices or getNewChoices in Mixing.js. "onChoose" gets a different choice and its position, or null for
	// automatic. "onAddPreset" opens the window for adding more
	constructor({ getChoices, onChoose, onAddPreset }) {
		Object.assign(this, { getChoices, onChoose, onAddPreset });
		this.element = document.createElement("div");
		this.element.className = "field pack";
		this.element.title = "Which recordings it can use";
		this.button = document.createElement("button");
		Object.assign(this.button, { type: "button", className: "dropdown", ariaLabel: "Use", ariaHasPopup: "menu", ariaExpanded: "false" });
		this.button.append(document.createElement("span"));
		this.button.addEventListener("click", () => toggleMenu(this.button, this.getItems()));
		this.element.append("Use ", this.button);
	}

	// It's never greyed out, as adding a preset fixes having no recordings
	getItems() {
		const { choices, index, guess, isAutomatic = false } = this.getChoices();
		return [
			// Only new sentences can guess it
			...(guess === undefined ? [] : [{ label: `Automatic (${choices[guess].name})`, checked: isAutomatic, action: () => isAutomatic || this.onChoose(null) }, null]),
			...choices.map((choice, i) => ({ label: choice.name, checked: i === index && !isAutomatic, action: () => (i !== index || isAutomatic) && this.onChoose(choice, i) })),
			null,
			{ label: "Add preset...", action: () => this.onAddPreset() }
		];
	}

	show({ name }) {
		this.button.firstElementChild.textContent = name;
	}
}
