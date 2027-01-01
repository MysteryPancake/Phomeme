// The Preferences window

import { COMMANDS, getCommand } from "./Commands.js";
import { MOUSE } from "./MouseBindings.js";
import { showMenu, toggleMenu } from "./Menu.js";
import { addCloseButton } from "./Page.js";
import { listenForKeys } from "./Shortcuts.js";

export class Preferences {
	constructor(dialog, shortcuts, recordingSettings, playbackSettings) {
		this.dialog = dialog;
		this.shortcuts = shortcuts;
		this.recordingSettings = recordingSettings;
		this.playbackSettings = playbackSettings;
		this.playbackQuality = dialog.querySelector("#playbackQuality");
		this.softensCuts = dialog.querySelector("#softensCuts");
		this.inputDevice = dialog.querySelector("#inputDevice");
		this.playsOthers = dialog.querySelector("#playsOthers");
		this.tabs = [...dialog.querySelectorAll('[role="tab"]')];
		this.lists = { keyboardTab: dialog.querySelector("#shortcutList"), mouseTab: dialog.querySelector("#mouseShortcutList") };
		this.list = null;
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
		this.showPlayback();
		this.dialog.showModal();
		this.dialog.querySelector('[aria-selected="true"]').focus();
	}

	selectTab(tab) {
		this.stopWaiting();
		this.message.textContent = "";
		for (const button of this.tabs) {
			const selected = button === tab;
			button.setAttribute("aria-selected", selected);
			button.tabIndex = selected ? 0 : -1;
			this.dialog.querySelector("#" + button.getAttribute("aria-controls")).hidden = !selected;
		}
		this.list = this.lists[tab.id] || null;
		this.show();
		tab.focus();
	}

	get bindings() {
		return this.list === this.lists.mouseTab ? MOUSE : COMMANDS;
	}

	addListeners() {
		const dialog = this.dialog;
		this.tabs.forEach((tab, index) => {
			tab.addEventListener("click", () => this.selectTab(tab));
			tab.addEventListener("keydown", (e) => {
				const count = this.tabs.length;
				const targets = { ArrowLeft: (index + count - 1) % count, ArrowRight: (index + 1) % count, Home: 0, End: count - 1 };
				if (!(e.key in targets)) return;
				e.preventDefault();
				this.selectTab(this.tabs[targets[e.key]]);
			});
		});
		addCloseButton(dialog);
		this.resetButton.addEventListener("click", () => {
			this.stopWaiting();
			this.shortcuts.resetAll(this.bindings);
			this.message.textContent = "";
			this.show();
		});
		this.playbackQuality.addEventListener("click", () => toggleMenu(this.playbackQuality, this.playbackSettings.getMenuItems()));
		this.softensCuts.addEventListener("change", () => this.playbackSettings.setSoftensCuts(this.softensCuts.checked));
		this.inputDevice.addEventListener("click", async () => {
			this.message.textContent = "";
			try {
				const items = await this.recordingSettings.getDeviceItems(true);
				const box = this.inputDevice.getBoundingClientRect();
				if (this.isOpen && !this.list) showMenu(box.left, box.bottom, items);
			} catch (error) {
				if (this.isOpen && !this.list) this.message.textContent = `Couldn't find input devices: ${error.message}`;
			}
		});
		this.playsOthers.addEventListener("change", () => this.recordingSettings.set("playsOthers", this.playsOthers.checked));
		this.recordingSettings.onChange(() => this.showRecording());
		// Pressing outside the window closes it. Only the dialog itself is there, as everything else is inside its form
		dialog.addEventListener("pointerdown", (e) => {
			if (this.waiting && !e.target.closest(".waiting, .noKeys")) {
				this.stopWaiting();
				this.show();
			} else if (e.target === dialog) {
				dialog.close();
			}
		});
		dialog.addEventListener("close", () => this.stopWaiting());
		// Before anything else gets them, as any key could be chosen
		listenForKeys((e, keys) => {
			if (!this.waiting) return;
			e.preventDefault();
			e.stopPropagation();
			if (keys && !e.repeat) this.setKeys(keys);
		}, (e, keys) => {
			if (!this.waiting) return false;
			e.preventDefault();
			e.stopPropagation();
			this.list.querySelector(".waiting").textContent = keys;
			return true;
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

	showPlayback() {
		this.playbackQuality.firstElementChild.textContent = this.playbackSettings.label;
		this.softensCuts.checked = this.playbackSettings.softensCuts;
	}

	stopWaiting() {
		this.waiting = null;
	}

	startWaiting(id, index) {
		this.waiting = { id: id, index: index };
		this.message.textContent = MOUSE.some((item) => item.id === id) ? "Press the keys only. The mouse action stays the same." : "";
		this.show();
	}

	setKeys(keys) {
		const { id, index } = this.waiting;
		this.stopWaiting();
		this.message.textContent = "";
		// Escape always cancels, and Tab always moves between controls
		if (keys === "Tab") this.message.textContent = "Tab can't be chosen, as it moves between controls";
		if (keys !== "Escape" && keys !== "Tab") {
			const other = this.shortcuts.find(keys, id);
			const list = [...this.shortcuts.get(id)];
			list[index] = keys;
			this.shortcuts.set(id, list);
			if (other && other !== id) this.message.textContent = `${keys || "No keys"} was moved here from "${(getCommand(other) || MOUSE.find((item) => item.id === other)).label}"`;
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
		this.resetButton.hidden = !this.list;
		if (!this.list) return;
		this.resetButton.textContent = this.list === this.lists.mouseTab ? "Reset mouse shortcuts" : "Reset keyboard shortcuts";
		this.resetButton.disabled = !this.bindings.some(({ id }) => this.shortcuts.isChanged(id));
		const groups = new Map();
		for (const command of this.bindings) {
			groups.set(command.group, [...(groups.get(command.group) || []), command]);
		}
		this.list.replaceChildren(...[...groups].flatMap(([name, commands]) => {
			const heading = document.createElement("h3");
			heading.textContent = name;
			return [heading, ...commands.map((command) => this.createRow(command))];
		}));
	}

	createRow({ id, label, gesture, alone }) {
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
		current.forEach((text, i) => keys.append(this.createKey(id, i, text || "No keys", isWaiting(i))));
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
		if (alone && this.waiting && this.waiting.id === id && !current.includes("")) {
			const none = document.createElement("button");
			none.className = "noKeys";
			none.textContent = "No keys";
			none.title = alone;
			none.addEventListener("click", () => this.setKeys(""));
			keys.append(none);
		}
		if (gesture) {
			const suffix = document.createElement("span");
			suffix.className = "gesture";
			suffix.textContent = gesture;
			keys.append(suffix);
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
				...(alone && !current.includes("") ? [
					{ label: alone, action: () => this.change(() => this.shortcuts.set(id, [...current, ""])) }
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
