// The Preferences window

import { COMMANDS, getCommand } from "./Commands.js";
import { showMenu } from "./Menu.js";
import { readKeys } from "./Shortcuts.js";

export class Preferences {
	constructor(dialog, shortcuts, recordingSettings) {
		this.dialog = dialog;
		this.shortcuts = shortcuts;
		this.recordingSettings = recordingSettings;
		this.inputDevice = dialog.querySelector("#inputDevice");
		this.playsOthers = dialog.querySelector("#playsOthers");
		this.list = dialog.querySelector("#shortcutList");
		this.message = dialog.querySelector("#shortcutMessage");
		this.resetButton = dialog.querySelector("#resetShortcuts");
		this.waiting = null; // While waiting for keys: { id, index }, where the index is which one gets replaced
		this.addListeners();
	}

	get isOpen() {
		return this.dialog.open;
	}

	open() {
		if (this.isOpen) return;
		this.stopWaiting();
		this.message.textContent = "";
		this.show();
		this.showRecording();
		this.dialog.showModal();
		this.list.parentElement.scrollTop = 0;
	}

	addListeners() {
		const dialog = this.dialog;
		dialog.querySelector("#closePreferences").addEventListener("click", () => dialog.close());
		this.resetButton.addEventListener("click", () => {
			this.stopWaiting();
			this.shortcuts.resetAll();
			this.message.textContent = "";
			this.show();
		});
		this.inputDevice.addEventListener("click", async () => {
			this.message.textContent = "";
			try {
				const items = await this.recordingSettings.getDeviceItems(true);
				const box = this.inputDevice.getBoundingClientRect();
				if (this.isOpen) showMenu(box.left, box.bottom, items);
			} catch (error) {
				this.message.textContent = `Couldn't find input devices: ${error.message}`;
			}
		});
		this.playsOthers.addEventListener("change", () => this.recordingSettings.set("playsOthers", this.playsOthers.checked));
		this.recordingSettings.onChange(() => this.showRecording());
		// Pressing outside the window closes it. Only the dialog itself is there, as everything else is inside its form
		dialog.addEventListener("pointerdown", (e) => {
			if (this.waiting && !e.target.closest(".waiting")) {
				this.stopWaiting();
				this.show();
			} else if (e.target === dialog) {
				dialog.close();
			}
		});
		dialog.addEventListener("close", () => this.stopWaiting());
		// Before anything else gets them, as any key could be chosen
		window.addEventListener("keydown", (e) => {
			if (!this.waiting) return;
			e.preventDefault();
			e.stopPropagation();
			const keys = readKeys(e);
			if (keys && !e.repeat) this.setKeys(keys);
		}, true);
		window.addEventListener("blur", () => {
			if (!this.waiting) return;
			this.stopWaiting();
			this.show();
		});
	}

	showRecording() {
		this.inputDevice.firstElementChild.textContent = this.recordingSettings.device.label;
		this.playsOthers.checked = this.recordingSettings.playsOthers;
	}

	stopWaiting() {
		this.waiting = null;
	}

	startWaiting(id, index) {
		this.waiting = { id: id, index: index };
		this.message.textContent = "";
		this.show();
	}

	setKeys(keys) {
		const { id, index } = this.waiting;
		this.stopWaiting();
		this.message.textContent = "";
		// Escape always cancels, and Tab always moves between controls
		if (keys === "Tab") this.message.textContent = "Tab can't be used, as it moves between controls";
		if (keys !== "Escape" && keys !== "Tab") {
			const other = this.shortcuts.find(keys);
			const list = [...this.shortcuts.get(id)];
			list[index] = keys;
			this.shortcuts.set(id, list);
			if (other && other !== id) this.message.textContent = `${keys} was moved here from "${getCommand(other).label}"`;
		}
		this.show();
		this.list.querySelector(`[data-id="${id}"] button`).focus();
	}

	change(edit) {
		this.stopWaiting();
		this.message.textContent = "";
		edit();
		this.show();
	}

	show() {
		this.resetButton.disabled = !this.shortcuts.isAnyChanged;
		const groups = new Map();
		for (const command of COMMANDS) {
			groups.set(command.group, [...(groups.get(command.group) || []), command]);
		}
		this.list.replaceChildren(...[...groups].flatMap(([name, commands]) => {
			const heading = document.createElement("h3");
			heading.textContent = name;
			return [heading, ...commands.map((command) => this.createRow(command))];
		}));
	}

	createRow({ id, label }) {
		const row = document.createElement("div");
		row.className = "shortcutRow";
		row.dataset.id = id;
		row.classList.toggle("changed", this.shortcuts.isChanged(id));
		const name = document.createElement("span");
		name.textContent = label;
		const keys = document.createElement("div");
		keys.className = "group";
		const current = this.shortcuts.get(id);
		const isWaiting = (index) => this.waiting && this.waiting.id === id && this.waiting.index === index;
		current.forEach((text, i) => keys.append(this.createKey(id, i, text, isWaiting(i))));
		if (isWaiting(current.length)) {
			keys.append(this.createKey(id, current.length, "", true));
		} else {
			const add = document.createElement("button");
			add.className = "icon";
			add.innerHTML = `<span class="picture add"></span>`;
			add.title = "Add a shortcut";
			add.setAttribute("aria-label", `Add a shortcut for ${label}`);
			add.addEventListener("click", () => this.startWaiting(id, current.length));
			keys.append(add);
		}
		row.append(name, keys);
		row.addEventListener("contextmenu", (e) => {
			e.preventDefault();
			e.stopPropagation();
			if (this.waiting) return;
			const button = e.target.closest(".key");
			const index = button ? [...keys.children].indexOf(button) : -1;
			showMenu(e.clientX, e.clientY, [
				...(button ? [
					{ label: "Change", action: () => this.startWaiting(id, index) },
					{ label: "Remove", action: () => this.change(() => this.shortcuts.set(id, current.filter((text, i) => i !== index))) }
				] : []),
				{ label: "Add a shortcut", action: () => this.startWaiting(id, current.length) },
				null,
				{ label: "Reset to default", disabled: !this.shortcuts.isChanged(id), action: () => this.change(() => this.shortcuts.reset(id)) }
			]);
		});
		return row;
	}

	createKey(id, index, text, isWaiting) {
		const button = document.createElement("button");
		button.className = isWaiting ? "key waiting" : "key";
		button.textContent = isWaiting ? "Press keys..." : text;
		button.title = "Right click to remove";
		button.addEventListener("click", () => {
			if (!isWaiting) this.startWaiting(id, index);
		});
		return button;
	}
}
