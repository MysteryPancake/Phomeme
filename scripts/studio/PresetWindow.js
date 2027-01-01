// The window for adding presets. Ticking one adds everything in it, and opening it allows picking particular recordings.
// Names come from other sites, so they're only ever added as text

import { addCloseButton } from "./Page.js";
import { describeContents, downloadIndex, findIndex, getKey, readPresets } from "./Presets.js";

export class PresetWindow {
	// The storage remembers presets the user added by link. "onAdd" gets a list of { preset, recordings }
	constructor(dialog, storage, storageKey, onAdd) {
		Object.assign(this, { dialog, storage, storageKey, onAdd });
		this.list = dialog.querySelector(".presets");
		this.builtInList = dialog.querySelector(".builtIn");
		this.customList = dialog.querySelector(".custom");
		this.none = dialog.querySelector(".none");
		this.message = dialog.querySelector(".message");
		this.link = dialog.querySelector(".link");
		this.addButton = dialog.querySelector(".add");
		this.linkButton = dialog.querySelector("[type=submit]");
		this.isChecking = false; // While a link is being downloaded
		this.builtIn = [];
		this.added = this.load();
		this.indexes = new Map(); // From a preset's link to its index, or to an error message
		this.opened = new Set(); // Links
		this.picked = new Map(); // From a preset's link to the keys of the recordings which are ticked
		this.addButton.addEventListener("click", () => this.finish());
		addCloseButton(dialog);
		dialog.querySelector("form").addEventListener("submit", (e) => {
			e.preventDefault();
			this.addLink();
		});
		this.link.addEventListener("input", () => this.updateLink());
		this.ready = this.loadBuiltIn();
	}

	get presets() {
		return [...this.builtIn, ...this.added];
	}

	async loadBuiltIn() {
		try {
			this.builtIn = readPresets(await (await fetch("presets.json")).json());
		} catch (error) {
			this.message.textContent = "Couldn't load the list of presets.";
		}
	}

	load() {
		try {
			return readPresets(JSON.parse(this.storage.getItem(this.storageKey)));
		} catch (error) {
			return []; // Damaged, or the browser doesn't allow storage
		}
	}

	save() {
		try {
			this.storage.setItem(this.storageKey, JSON.stringify(this.added));
		} catch (error) {
			// They still work until the page is closed
		}
	}

	async show() {
		this.message.textContent = this.isChecking ? "Checking..." : "";
		this.link.value = "";
		this.updateLink();
		this.picked.clear();
		this.opened.clear();
		this.update();
		this.dialog.showModal();
		this.list.focus(); // Otherwise it could be a remove button, as rows are disabled while they load
		this.list.scrollTop = 0;
		await this.ready;
		this.update();
		for (const preset of this.presets) {
			this.loadIndex(preset);
		}
	}

	async loadIndex({ url }) {
		if (this.indexes.has(url) && typeof this.indexes.get(url) !== "string") return;
		this.indexes.delete(url);
		try {
			this.indexes.set(url, await downloadIndex(url));
		} catch (error) {
			this.indexes.set(url, error.message);
		}
		this.update();
	}

	updateLink() {
		this.message.classList.toggle("busy", this.isChecking);
		this.linkButton.disabled = this.isChecking || this.link.value.trim() === "";
	}

	async addLink() {
		if (this.linkButton.disabled) return;
		this.isChecking = true;
		this.updateLink();
		this.message.textContent = "Checking...";
		try {
			await this.ready;
			const url = findIndex(this.link.value);
			const isListed = () => this.presets.some((preset) => preset.url === url);
			if (isListed()) throw new Error("it's already in the list");
			const index = await downloadIndex(url);
			if (isListed()) throw new Error("it's already in the list");
			this.added.push({ name: index.name, author: index.author, description: index.description, url: url });
			this.indexes.set(url, index);
			this.pickAll(url, true);
			this.save();
			this.link.value = "";
			this.message.textContent = index.skipped > 0 ? `${index.skipped} of its recordings can't be used.` : "";
			this.update();
			this.list.scrollTop = this.list.scrollHeight; // It's the last one
		} catch (error) {
			this.message.textContent = `Couldn't add this link: ${error.message}.`;
		}
		this.isChecking = false;
		this.updateLink();
	}

	// Anything already in the Files panel stays there
	remove(preset) {
		this.added = this.added.filter((other) => other !== preset);
		this.picked.delete(preset.url);
		this.opened.delete(preset.url);
		this.save();
		this.update();
		this.message.textContent = `Removed ${preset.name}.`;
		this.list.focus({ preventScroll: true }); // As the button which had it is gone
	}

	getRecordings(url) {
		const index = this.indexes.get(url);
		return index && index.recordings || [];
	}

	pickAll(url, isPicked) {
		this.picked.set(url, new Set(isPicked ? this.getRecordings(url).map(getKey) : []));
	}

	finish() {
		const chosen = this.presets.map((preset) => ({
			preset: preset,
			recordings: this.getRecordings(preset.url).filter((recording) => this.picked.has(preset.url) && this.picked.get(preset.url).has(getKey(recording)))
		})).filter(({ recordings }) => recordings.length > 0);
		this.dialog.close();
		this.onAdd(chosen);
	}

	getMenuItems(target) {
		const row = target.closest("[data-url]");
		const preset = row && this.added.find((preset) => preset.url === row.dataset.url);
		return preset ? [{ label: "Remove from list", action: () => this.remove(preset) }] : [];
	}

	/* Showing them */

	update() {
		// Rebuilding would lose the keyboard's place
		const focused = this.list.contains(document.activeElement) ? document.activeElement.dataset.key : null;
		const top = this.list.scrollTop;
		this.builtInList.replaceChildren(...this.builtIn.map((preset) => this.buildPreset(preset)));
		this.customList.replaceChildren(...this.added.map((preset) => this.buildPreset(preset, true)));
		this.none.hidden = this.added.length > 0;
		this.list.scrollTop = top;
		if (focused) {
			const element = [...this.list.querySelectorAll("[data-key]")].find((element) => element.dataset.key === focused);
			if (element) element.focus({ preventScroll: true });
		}
		const total = [...this.picked.values()].reduce((sum, keys) => sum + keys.size, 0);
		this.addButton.disabled = total === 0;
		this.addButton.textContent = total === 0 ? "Add" : `Add ${total} recording${total === 1 ? "" : "s"}`;
	}

	// The whole row is the checkbox's label, so clicking the name ticks it
	buildRow(key, name, detail, onTick) {
		const row = document.createElement("label");
		const box = document.createElement("input");
		box.type = "checkbox";
		box.dataset.key = key;
		box.addEventListener("change", () => {
			onTick(box.checked);
			this.update();
		});
		const text = document.createElement("span");
		text.className = "name";
		text.textContent = name;
		const end = document.createElement("span");
		end.className = "detail";
		end.textContent = detail;
		row.append(box, text, end);
		return { row, box };
	}

	buildRemoveButton(preset) {
		const button = document.createElement("button");
		button.type = "button";
		button.className = "icon remove";
		button.dataset.key = `${preset.url} remove`;
		button.title = "Remove from list";
		button.setAttribute("aria-label", `Remove ${preset.name} from list`);
		button.innerHTML = `<span class="picture close"></span>`;
		button.addEventListener("click", () => this.remove(preset));
		return button;
	}

	// Only custom presets can be removed
	buildPreset(preset, isCustom = false) {
		const { url, name, author, description } = preset;
		const item = document.createElement("li");
		item.dataset.url = url;
		const index = this.indexes.get(url);
		const recordings = this.getRecordings(url);
		const picked = this.picked.get(url) || new Set();
		const isOpen = this.opened.has(url);
		const detail = !index ? "Loading..." : typeof index === "string" ? "Unavailable" : `${recordings.length} recording${recordings.length === 1 ? "" : "s"}`;
		const { row, box } = this.buildRow(url, name, detail, (isTicked) => this.pickAll(url, isTicked));
		row.querySelector(".detail").classList.toggle("busy", !index);
		box.checked = recordings.length > 0 && picked.size === recordings.length;
		box.indeterminate = picked.size > 0 && !box.checked;
		box.disabled = recordings.length === 0;
		row.classList.toggle("unavailable", box.disabled);
		row.title = typeof index === "string" ? `Couldn't open it: ${index}` : [author && `By ${author}`, description].filter(Boolean).join("\n") || name;
		const arrow = document.createElement("button");
		arrow.type = "button";
		arrow.className = "arrow";
		arrow.dataset.key = `${url} arrow`;
		arrow.disabled = recordings.length === 0;
		arrow.setAttribute("aria-expanded", isOpen);
		arrow.setAttribute("aria-label", `Choose recordings from ${name}`);
		arrow.addEventListener("click", () => {
			if (!this.opened.delete(url)) this.opened.add(url);
			this.update();
		});
		const top = document.createElement("div");
		top.className = "preset";
		top.append(arrow, row);
		if (isCustom) top.append(this.buildRemoveButton(preset));
		item.append(top);
		if (isOpen) {
			item.append(...recordings.map((recording) => {
				const key = getKey(recording);
				const part = this.buildRow(`${url} ${key}`, recording.name, describeContents(recording), (isTicked) => {
					if (isTicked) picked.add(key);
					else picked.delete(key);
					this.picked.set(url, picked);
				});
				part.box.checked = picked.has(key);
				part.row.className = "recording";
				part.row.title = recording.name;
				return part.row;
			}));
		}
		return item;
	}
}
