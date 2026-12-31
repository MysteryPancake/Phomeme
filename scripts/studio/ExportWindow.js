// The window for exporting a preset. PresetExport.js does the writing

import { count } from "./Page.js";
import { countExisting, describeRecording, isOnline, planFiles, writePreset } from "./PresetExport.js";

export class ExportWindow {
	// "ask" is the Studio's, "prepare" gets a file ready to use, and "onFinish" gets a message once it's exported
	constructor(dialog, { ask, prepare, onFinish }) {
		Object.assign(this, { dialog, ask, prepare, onFinish });
		this.rows = []; // { recording, box, input }
		this.exporting = null; // An AbortController, while it's writing
		this.fields = dialog.querySelector("fieldset");
		[this.name, this.author, this.description] = ["name", "author", "description"].map((name) => dialog.querySelector(`[name=${name}]`));
		this.list = dialog.querySelector(".presets");
		this.all = dialog.querySelector(".all");
		this.copies = dialog.querySelector(".copies");
		this.message = dialog.querySelector(".message");
		this.button = dialog.querySelector("[type=submit]");
		dialog.querySelector("form").addEventListener("submit", (e) => {
			e.preventDefault();
			this.export();
		});
		dialog.addEventListener("input", (e) => e.target !== this.all && this.update());
		this.all.addEventListener("change", () => {
			for (const { box } of this.rows) box.checked = this.all.checked && !box.disabled;
			this.update();
		});
		dialog.querySelector(".cancel").addEventListener("click", () => this.cancel());
		dialog.addEventListener("cancel", (e) => {
			e.preventDefault();
			this.cancel();
		});
	}

	// Recordings are from the library, as { link, files }. The details are { name, author, description }
	show(recordings, details) {
		for (const key of ["name", "author", "description"]) this[key].value = details[key] || "";
		this.rows = recordings.map((recording) => this.createRow(describeRecording(recording)));
		this.list.replaceChildren(...this.rows.map(({ item }) => item));
		this.list.scrollTop = 0;
		this.copies.checked = false;
		this.message.textContent = window.showDirectoryPicker ? "" : "This browser can't save to a folder. Chrome and Edge can.";
		this.update();
		this.dialog.showModal();
		this.name.focus();
	}

	createRow(recording) {
		const item = document.createElement("li");
		item.className = "recording";
		const box = document.createElement("input");
		box.type = "checkbox";
		box.checked = recording.problem === null;
		box.disabled = recording.problem !== null;
		box.setAttribute("aria-label", `Export ${recording.name}`);
		const input = document.createElement("input");
		input.type = "text";
		input.className = "link";
		input.value = recording.name;
		input.disabled = box.disabled;
		input.autocomplete = "off";
		input.setAttribute("aria-label", `Name of ${recording.name}`);
		const detail = document.createElement("span");
		detail.className = "detail";
		detail.textContent = recording.problem || recording.contents;
		item.append(box, input, detail);
		return { recording: recording, item: item, box: box, input: input };
	}

	getChosen() {
		return this.rows.filter(({ box }) => box.checked).map(({ recording, input }) => ({ ...recording, name: input.value.trim() || recording.name }));
	}

	update() {
		const chosen = this.getChosen();
		const usable = this.rows.filter(({ box }) => !box.disabled).length;
		this.all.checked = usable > 0 && chosen.length === usable;
		this.all.indeterminate = chosen.length > 0 && !this.all.checked;
		this.all.disabled = usable === 0;
		const online = chosen.flatMap(({ files }) => files).filter(isOnline).length;
		this.copies.parentElement.hidden = online === 0;
		this.copies.nextElementSibling.textContent = `Copy ${count(online, "online video")} too, instead of linking to ${online === 1 ? "it" : "them"}`;
		this.fields.disabled = this.exporting !== null;
		this.button.disabled = this.exporting !== null || chosen.length === 0 || this.name.value.trim() === "" || !window.showDirectoryPicker;
		this.button.textContent = chosen.length === 0 ? "Export..." : `Export ${count(chosen.length, "recording")}...`;
	}

	cancel() {
		if (this.exporting) this.exporting.abort();
		else this.dialog.close();
	}

	async export() {
		const recordings = this.getChosen();
		const plan = planFiles(recordings, this.copies.checked);
		const [name, author, description] = [this.name, this.author, this.description].map((input) => input.value.trim());
		this.exporting = new AbortController();
		this.message.textContent = "";
		this.update();
		try {
			const folder = await window.showDirectoryPicker({ id: "preset", mode: "readwrite" });
			const existing = await countExisting(folder, plan);
			if (existing > 0) {
				const answer = await this.ask(`${folder.name} already has ${count(existing, "file")} with the same ${existing === 1 ? "name" : "names"}. Replace ${existing === 1 ? "it" : "them"}?`, [["Replace", "replace"], ["Cancel", "cancel"]]);
				if (answer !== "replace") return;
			}
			const problems = await writePreset(folder, { name, author, description }, recordings, plan, {
				prepare: this.prepare,
				signal: this.exporting.signal,
				onProgress: (done) => {
					this.message.textContent = `Exporting ${done + 1} of ${count(plan.length, "file")}...`;
				}
			});
			const result = `Exported ${count(recordings.length, "recording")} to ${folder.name}`;
			this.onFinish(result);
			if (problems.length === 0) this.dialog.close();
			else this.message.textContent = `${[result, ...problems].join(". ")}.`;
		} catch (error) {
			// Closing the folder picker gives the same error as cancelling
			this.message.textContent = error.name === "AbortError" ? "" : `Couldn't export: ${error.message}.`;
		} finally {
			this.exporting = null;
			this.update();
		}
	}
}
