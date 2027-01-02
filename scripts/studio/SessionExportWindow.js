// The window for exporting a session to other audio software, which is shared by every format. SessionExport.js does the work

import { audition } from "./Audition.js";
import { isShifted } from "./Clips.js";
import { addCloseButton, count, getElement, showMessage } from "./Page.js";
import { reaper } from "./Reaper.js";
import { buildExport, exportDefaults, getExportFiles, hasSession, writeSession } from "./SessionExport.js";
import { browserStorage, loadSetting, saveSetting } from "./Storage.js";

const STORAGE_KEY = "phomeme-export";
const FORMATS = [audition, reaper]; // In the order they're listed

export class SessionExportWindow {
	constructor(studio) {
		this.studio = studio;
		this.dialog = getElement("exportSession");
		this.software = getElement("sessionSoftware");
		this.software.append(...FORMATS.map(({ id, name, extension }) => new Option(`${name} (${extension})`, id)));
		this.depth = getElement("sessionDepth");
		this.message = this.dialog.querySelector(".message");
		this.button = this.dialog.querySelector("[type=submit]");
		this.exporting = null; // An AbortController, while it's writing
		this.boxes = Object.fromEntries(Object.keys(exportDefaults).map((name) => [name, this.dialog.querySelector(`[name=${name}]`)]));
		const saved = loadSetting(STORAGE_KEY, browserStorage) || {};
		this.software.value = (FORMATS.find(({ id }) => id === saved.software) || FORMATS[0]).id;
		for (const [name, usual] of Object.entries(exportDefaults)) this.boxes[name].checked = typeof saved[name] === "boolean" ? saved[name] : usual;
		this.depth.value = saved.depth === "16" ? "16" : "32";
		this.dialog.addEventListener("change", () => {
			saveSetting(STORAGE_KEY, { ...this.options, software: this.software.value, depth: this.depth.value }, browserStorage);
			this.update();
		});
		this.dialog.querySelector("form").addEventListener("submit", (e) => {
			e.preventDefault();
			this.export();
		});
		const cancel = (e) => {
			e.preventDefault();
			if (this.exporting) this.exporting.abort();
			else this.dialog.close();
		};
		addCloseButton(this.dialog, cancel);
		this.dialog.addEventListener("cancel", cancel);
	}

	get format() {
		return FORMATS.find(({ id }) => id === this.software.value);
	}

	get options() {
		return Object.fromEntries(Object.entries(this.boxes).map(([name, box]) => [name, box.checked]));
	}

	show() {
		if (!this.studio.audioExport.available) {
			this.studio.setStatus(this.studio.recording.isOn ? "Stop recording before exporting" : "There's no audio to export", "warning");
			return;
		}
		this.update();
		this.dialog.showModal();
	}

	// Says why it can't be exported, or what would be lost
	update() {
		const { project: { state }, library } = this.studio;
		const { pitch, stretch, bakes } = this.options;
		const { name, pitchHint, needsBaking, getWarning } = this.format;
		this.boxes.pitch.parentElement.title = pitchHint;
		this.boxes.bakes.parentElement.title = `Puts Phomeme's own pitch and stretch into the audio files, with notes and formants. It sounds the same as here, but ${name} can't undo it. Otherwise ${name} does them itself, so they can be changed there`;
		const isBusy = this.exporting !== null;
		let problem = window.showDirectoryPicker ? "" : "This browser can't save to a folder. Use Chrome or Edge";
		try {
			getExportFiles(state, library);
		} catch (error) {
			problem = problem || error.message;
		}
		for (const box of [...Object.values(this.boxes), this.software, this.depth]) box.disabled = isBusy;
		this.boxes.bakes.disabled = isBusy || !(pitch || stretch) || !state.clips.some(isShifted);
		this.button.disabled = isBusy || problem !== "";
		if (isBusy) return;
		const lost = pitch && !bakes ? state.clips.filter(needsBaking).length : 0;
		showMessage(this.message, problem || (lost > 0 ? getWarning(count(lost, "clip")) : ""), "warning");
	}

	async export() {
		if (this.exporting || this.button.disabled) return;
		const { project: { state }, tabs, library, files, context, view } = this.studio;
		const { name } = tabs.current;
		const { options } = this;
		this.exporting = new AbortController();
		const { signal } = this.exporting;
		let problem = "";
		this.update();
		try {
			const folder = await window.showDirectoryPicker({ id: this.format.id, mode: "readwrite" });
			for (const file of getExportFiles(state, library)) {
				signal.throwIfAborted();
				if (file.buffer) continue;
				showMessage(this.message, `Loading ${file.name}...`, "busy");
				if (!await files.prepare(file) || !file.buffer) throw new Error(`${file.name} couldn't be loaded`);
			}
			showMessage(this.message, "Preparing clips...", "busy");
			const session = await buildExport(this.format, state, library, { name, rate: context.sampleRate, options, getTitle: (clip) => view.getTitle(clip), signal });
			const sessionName = await this.write(folder, name, session, signal);
			if (sessionName === null) return;
			this.studio.setStatus(`Exported ${sessionName} to ${folder.name}`);
			this.dialog.close();
		} catch (error) {
			if (signal.aborted) this.dialog.close();
			else if (error.name !== "AbortError") problem = `Couldn't export: ${error.message}`; // Closing the folder picker gives an AbortError
		} finally {
			this.exporting = null;
			this.update();
			if (problem) showMessage(this.message, problem, "error");
		}
	}

	// Returns null if the user didn't want to replace the last one
	async write(folder, name, session, signal) {
		if (await hasSession(this.format, folder, name) && await this.studio.ask(`${folder.name} already has a session called ${name}. Replace it?`, [["Replace", "replace"]]) !== "replace") return null;
		return writeSession(this.format, folder, name, session, {
			isFloat: this.depth.value === "32", signal,
			onProgress: (done) => showMessage(this.message, `Writing ${done + 1} of ${count(session.sounds.length, "file")}...`, "busy")
		});
	}
}
