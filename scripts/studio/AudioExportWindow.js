import { interpolations } from "../audio/Resample.js";
import { planExport, renderAudio } from "./AudioExport.js";
import { findBitrates, isBrowserFormat } from "./BrowserEncoder.js";
import { getEnd, removeExtension } from "./Clips.js";
import { addCloseButton, count, getElement, showMessage } from "./Page.js";
import { getClipFiles } from "./Recordings.js";
import { findRuns } from "./Shifter.js";
import { download } from "./Saving.js";
import { browserStorage, loadSetting, saveSetting } from "./Storage.js";
import { formatTime } from "./Time.js";

const STORAGE_KEY = "phomeme-export-audio";
const TYPES = { wav: "audio/wav", flac: "audio/flac", mp3: "audio/mpeg", opus: "audio/ogg", m4a: "audio/mp4" };
const DEPTHS = { wav: ["16", "24", "32"], flac: ["16", "24"] };
const RATES = { mp3: [44100, 48000], opus: [48000], m4a: [44100, 48000] }; // Opus always uses 48000 inside
const BITRATES = { mp3: [128, 160, 192, 224, 256, 320], opus: [64, 96, 128, 160, 192, 224, 256, 320], m4a: [96, 128, 160, 192, 224, 256, 320] };

// Only shows some options. If the chosen one is hidden, this chooses the closest below it, or otherwise the lowest
function limitOptions(select, values) {
	const chosen = Number(select.value);
	for (const option of select.options) option.hidden = option.disabled = !values.includes(Number(option.value));
	if (values.length && !values.includes(chosen)) select.value = values.filter((value) => value < chosen).pop() ?? values[0];
}

export class AudioExportWindow {
	constructor(studio) {
		this.studio = studio;
		this.dialog = getElement("exportAudio");
		this.split = getElement("audioSplit");
		this.trims = getElement("audioTrims");
		this.format = getElement("audioFormat");
		this.bitrate = getElement("audioBitrate");
		this.range = getElement("audioRange");
		this.channels = getElement("audioChannels");
		this.rate = getElement("audioRate");
		this.quality = getElement("audioQuality");
		this.depth = getElement("audioDepth");
		this.message = this.dialog.querySelector(".message");
		this.button = this.dialog.querySelector("[type=submit]");
		for (const bitrate of BITRATES.opus) {
			this.bitrate.add(new Option(bitrate + " kbps", bitrate));
		}
		this.bitrate.value = "192";
		const native = studio.context.sampleRate;
		for (const rate of new Set([native, 44100, 48000, 96000])) {
			this.rate.add(new Option(String(rate), rate));
		}
		// Best first, like the menus
		const best = [...interpolations].reverse();
		for (const quality of new Set(best.map((method) => method.quality))) {
			const group = document.createElement("optgroup");
			group.label = quality;
			group.append(...best.filter((method) => method.quality === quality).map((method) => new Option(method.name, method.id)));
			this.quality.append(group);
		}
		this.quality.value = "sinc64";
		// The range isn't remembered, as it depends on what's selected
		this.remembered = Object.fromEntries(["split", "format", "bitrate", "channels", "rate", "quality", "depth"].map((name) => [name, this[name]]));
		// Separate files need a folder
		for (const option of this.split.options) option.disabled = option.value !== "mix" && !window.showDirectoryPicker;
		this.browserBitrates = new Map(); // By format, sample rate and channels, as browsers can't all encode the same things
		this.load();
		this.ready = this.findFormats();
		this.dialog.addEventListener("change", () => {
			this.update();
			this.save();
		});
		this.dialog.querySelector("form").addEventListener("submit", (e) => {
			e.preventDefault();
			this.export();
		});
		const cancel = (e) => {
			e.preventDefault();
			if (this.controller) this.controller.abort();
			else this.dialog.close();
		};
		addCloseButton(this.dialog, cancel);
		this.dialog.addEventListener("cancel", cancel);
	}

	// Opus and M4A are greyed out until this knows they work
	async findFormats() {
		const formats = [...this.format.options].filter((option) => isBrowserFormat(option.value));
		for (const option of formats) option.disabled = true;
		await Promise.all(formats.flatMap(({ value: format }) => RATES[format].flatMap((rate) => [1, 2].map(async (channels) => {
			this.browserBitrates.set([format, rate, channels].join(), await findBitrates(format, BITRATES[format], rate, channels));
		}))));
		for (const option of formats) {
			option.disabled = RATES[option.value].some((rate) => [1, 2].some((channels) => !this.browserBitrates.get([option.value, rate, channels].join()).length));
			if (option.disabled) option.title = "This browser can't make these";
		}
		this.load(); // One of them could have been remembered
		if (this.dialog.open) this.update();
	}

	load() {
		const saved = loadSetting(STORAGE_KEY, browserStorage) || {};
		for (const [name, select] of Object.entries(this.remembered)) {
			if ([...select.options].some((option) => option.value === saved[name] && !option.disabled)) select.value = saved[name];
		}
		this.trims.checked = saved.trims === true;
	}

	save() {
		const chosen = Object.entries(this.remembered).map(([name, select]) => [name, select.value]);
		saveSetting(STORAGE_KEY, { ...Object.fromEntries(chosen), trims: this.trims.checked }, browserStorage);
	}

	get available() {
		const { project: { state }, recording, tabs } = this.studio;
		return tabs.hasSession && !tabs.isFile && !recording.isOn && state.clips.some((clip) => getClipFiles(state, clip).audio);
	}

	show() {
		if (!this.available) {
			this.studio.setStatus(this.studio.recording.isOn ? "Stop recording before exporting" : "There's no audio to export", "warning");
			return;
		}
		const { view } = this.studio;
		this.range.options[1].disabled = !view.range || view.range.end <= view.range.start;
		this.range.value = view.isRangeActive && !this.range.options[1].disabled ? "selection" : "session";
		this.update();
		this.dialog.showModal();
	}

	// Returns the parts from planExport, or nothing if it can't be exported
	update() {
		const { project: { state }, library, context, view, tabs } = this.studio;
		const { start, end } = this.range.value === "session" ? { start: 0, end: getEnd(state) } : view.range;
		const rate = context.sampleRate;
		const format = this.format.value;
		const hasDepth = format in DEPTHS;
		this.depth.hidden = this.depth.labels[0].hidden = !hasDepth;
		this.bitrate.hidden = this.bitrate.labels[0].hidden = hasDepth;
		if (hasDepth) {
			for (const option of this.depth.options) {
				option.hidden = option.disabled = !DEPTHS[format].includes(option.value);
			}
			if (this.depth.selectedOptions[0].disabled) this.depth.value = DEPTHS[format].at(-1); // The best
		}
		for (const option of this.rate.options) {
			option.hidden = option.disabled = format in RATES && !RATES[format].includes(Number(option.value));
		}
		if (this.rate.selectedOptions[0].disabled) this.rate.value = "48000";
		const outputRate = Number(this.rate.value);
		if (!hasDepth) limitOptions(this.bitrate, this.browserBitrates.get([format, outputRate, this.channels.value === "stereo" ? 2 : 1].join()) || BITRATES[format]);
		const bitrate = Number(this.bitrate.value);
		const depth = Number(this.depth.value);
		for (const select of this.dialog.querySelectorAll("select")) select.disabled = Boolean(this.controller);
		this.quality.disabled = Boolean(this.controller) || (rate === outputRate && findRuns(state).size === 0);
		const split = this.split.value;
		this.button.disabled = this.trims.disabled = Boolean(this.controller);
		if (this.controller) return;
		try {
			const mode = this.channels.value;
			const name = tabs.current.name + (this.range.value === "selection" ? " - selection" : "");
			const getClipTitle = (clip) => view.getTitle(clip) || removeExtension(library.get(getClipFiles(state, clip).audio).name);
			const { parts, blank } = planExport(state, library, { split, trims: this.trims.checked, name, getClipTitle, start, end, rate, outputRate, format, bitrate, depth, mode, quality: this.quality.value });
			this.trims.disabled = split === "clips" || Math.round(blank * rate) < 1;
			const size = parts.reduce((total, { plan }) => total + plan.size, 0);
			const details = [
				...(split === "mix" ? [] : [count(parts.length, "file")]),
				...(split === "clips" ? [] : [formatTime(parts[0].plan.frames / rate)]),
				`${hasDepth ? (format === "flac" ? "Up to " : "") : "~"}${(size / 1000000).toFixed(2)} MB`
			];
			this.showMessage(details.join(" · "));
			return parts;
		} catch (error) {
			this.showMessage(error.message, "warning");
			this.button.disabled = this.trims.disabled = true;
		}
	}

	showMessage(message, tone) {
		showMessage(this.message, message, tone);
	}

	async export() {
		if (this.controller) return;
		const parts = this.update();
		if (!parts) return;
		const label = { opus: "Opus" }[this.format.value] || this.format.value.toUpperCase();
		const isSeparate = this.split.value !== "mix";
		this.controller = new AbortController();
		const { signal } = this.controller;
		this.update();
		let problem;
		try {
			const exported = await (isSeparate ? this.exportSeparately(parts, label, signal) : this.exportTogether(parts[0], label, signal));
			if (exported === null) return;
			this.studio.setStatus(`Exported ${exported}`);
			this.dialog.close();
		} catch (error) {
			if (signal.aborted) this.dialog.close();
			else if (error.name !== "AbortError") problem = `Couldn't export ${label}: ${error.message}`; // Closing the picker gives an AbortError
		} finally {
			this.controller = null;
			this.showMessage("");
			if (this.dialog.open) this.update();
			if (problem) this.showMessage(problem, "error");
		}
	}

	// These return what was exported
	async exportTogether({ name, plan }, label, signal) {
		const mime = TYPES[plan.format];
		const handle = window.showSaveFilePicker && await window.showSaveFilePicker({
			suggestedName: name, types: [{ description: label + " audio", accept: { [mime]: [`.${plan.format}`] } }]
		});
		await this.prepare([plan], signal);
		const onProgress = (fraction) => this.showMessage(`Exporting ${label}… ${Math.floor(fraction * 100)}%`);
		if (handle) {
			await this.write(handle, plan, signal, onProgress);
			return handle.name;
		}
		const chunks = [];
		for await (const chunk of renderAudio(plan, this.studio.library, signal, onProgress)) chunks.push(new Blob([chunk]));
		download(new Blob(chunks, { type: mime }), name);
		return name;
	}

	// Returns null if the user didn't want to replace anything
	async exportSeparately(parts, label, signal) {
		const folder = await window.showDirectoryPicker({ id: "audio", mode: "readwrite" });
		const isThere = await Promise.all(parts.map(({ name }) => folder.getFileHandle(name).then(() => true, () => false)));
		const existing = isThere.filter(Boolean).length;
		if (existing > 0 && await this.studio.ask(`${folder.name} already has ${count(existing, "file")} with the same ${existing === 1 ? "name" : "names"}. Replace ${existing === 1 ? "it" : "them"}?`, [["Replace", "replace"]]) !== "replace") return null;
		await this.prepare(parts.map(({ plan }) => plan), signal);
		for (const [i, { name, plan }] of parts.entries()) {
			signal.throwIfAborted();
			const handle = await folder.getFileHandle(name, { create: true });
			try {
				await this.write(handle, plan, signal, (fraction) => this.showMessage(`Exporting ${label} ${i + 1} of ${parts.length}… ${Math.floor(fraction * 100)}%`));
			} catch (error) {
				if (!isThere[i]) await folder.removeEntry(name).catch(() => {}); // It would be empty
				throw error;
			}
		}
		return `${count(parts.length, "file")} to ${folder.name}`;
	}

	// Loads the audio which some plans need
	async prepare(plans, signal) {
		for (const file of new Set(plans.flatMap((plan) => [...plan.files]))) {
			signal.throwIfAborted();
			if (file.buffer) continue;
			this.showMessage(`Loading ${file.name}...`, "busy");
			if (!await this.studio.files.prepare(file) || !file.buffer) throw new Error(`${file.name} couldn't be loaded`);
		}
		this.showMessage("Preparing clips...", "busy"); // Until the first progress
	}

	// Nothing is replaced until all of it has been written
	async write(handle, plan, signal, onProgress) {
		const writer = await handle.createWritable();
		try {
			for await (const chunk of renderAudio(plan, this.studio.library, signal, onProgress)) await writer.write(chunk);
			await writer.close();
		} catch (error) {
			await writer.abort().catch(() => {});
			throw error;
		}
	}
}
