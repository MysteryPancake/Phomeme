import { interpolations } from "../audio/Resample.js";
import { planAudio, renderAudio } from "./AudioExport.js";
import { getEnd } from "./Clips.js";
import { addCloseButton, getElement, showMessage } from "./Page.js";
import { getClipFiles } from "./Recordings.js";
import { findRuns } from "./Shifter.js";
import { download } from "./Saving.js";
import { formatTime } from "./Time.js";

const TYPES = { wav: "audio/wav", flac: "audio/flac", mp3: "audio/mpeg" };
const DEPTHS = { wav: ["16", "32"], flac: ["16", "24"] };

export class AudioExportWindow {
	constructor(studio) {
		this.studio = studio;
		this.dialog = getElement("exportAudio");
		this.format = getElement("audioFormat");
		this.bitrate = getElement("mp3Bitrate");
		this.range = getElement("audioRange");
		this.channels = getElement("audioChannels");
		this.rate = getElement("audioRate");
		this.quality = getElement("audioQuality");
		this.depth = getElement("audioDepth");
		this.message = this.dialog.querySelector(".message");
		this.button = this.dialog.querySelector("[type=submit]");
		for (const bitrate of [128, 160, 192, 224, 256, 320]) {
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
		this.dialog.addEventListener("change", () => this.update());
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

	update() {
		const { project: { state }, library, context, view } = this.studio;
		const { start, end } = this.range.value === "session" ? { start: 0, end: getEnd(state) } : view.range;
		const rate = context.sampleRate;
		const format = this.format.value;
		const mp3 = format === "mp3";
		this.depth.hidden = this.depth.labels[0].hidden = mp3;
		this.bitrate.hidden = this.bitrate.labels[0].hidden = !mp3;
		if (!mp3) {
			for (const option of this.depth.options) {
				option.hidden = option.disabled = !DEPTHS[format].includes(option.value);
			}
			// Each has a 16-bit one and a better one
			if (this.depth.selectedOptions[0].disabled) this.depth.value = DEPTHS[format][1];
		}
		for (const option of this.rate.options) {
			option.hidden = option.disabled = mp3 && ![44100, 48000].includes(Number(option.value));
		}
		if (this.rate.selectedOptions[0].disabled) this.rate.value = "48000";
		const outputRate = Number(this.rate.value);
		const bitrate = Number(this.bitrate.value);
		const depth = Number(this.depth.value);
		for (const select of this.dialog.querySelectorAll("select")) select.disabled = Boolean(this.controller);
		this.quality.disabled = Boolean(this.controller) || (rate === outputRate && findRuns(state).size === 0);
		this.button.disabled = Boolean(this.controller);
		if (this.controller) return;
		try {
			const mode = this.channels.value;
			const plan = planAudio(state, library, { start, end, rate, outputRate, format, bitrate, depth, mode, quality: this.quality.value });
			this.showMessage(`${formatTime(end - start)} · ${{ mp3: "~", flac: "Up to " }[format] || ""}${(plan.size / 1000000).toFixed(2)} MB`);
			return plan;
		} catch (error) {
			this.showMessage(error.message, "warning");
			this.button.disabled = true;
		}
	}

	showMessage(message, tone) {
		showMessage(this.message, message, tone);
	}

	async export() {
		if (this.controller) return;
		const plan = this.update();
		if (!plan) return;
		const { tabs, library, files } = this.studio;
		const name = tabs.current.name.replace(/[\\/:*?"<>|]/g, "_");
		const extension = "." + plan.format;
		const mime = TYPES[plan.format];
		const label = plan.format.toUpperCase();
		const suggestedName = name + (this.range.value === "selection" ? " - selection" : "") + extension;
		this.controller = new AbortController();
		const { signal } = this.controller;
		this.update();
		let writer;
		let problem;
		try {
			const handle = window.showSaveFilePicker && await window.showSaveFilePicker({
				suggestedName, types: [{ description: label + " audio", accept: { [mime]: [extension] } }]
			});
			for (const file of plan.files) {
				signal.throwIfAborted();
				if (file.buffer) continue;
				this.showMessage(`Loading ${file.name}...`, "busy");
				if (!await files.prepare(file) || !file.buffer) throw new Error(`${file.name} couldn't be loaded`);
			}
			const chunks = [];
			if (handle) writer = await handle.createWritable();
			const progress = (fraction) => this.showMessage(`Exporting ${label}… ${Math.floor(fraction * 100)}%`);
			this.showMessage("Preparing clips...", "busy"); // Until the first progress
			for await (const chunk of renderAudio(plan, library, signal, progress)) {
				if (writer) await writer.write(chunk);
				else chunks.push(new Blob([chunk]));
			}
			if (writer) await writer.close();
			else download(new Blob(chunks, { type: mime }), suggestedName);
			this.studio.setStatus(`Exported ${handle ? handle.name : suggestedName}`);
			this.dialog.close();
		} catch (error) {
			if (writer) await writer.abort().catch(() => {});
			if (signal.aborted) this.dialog.close();
			else if (error.name !== "AbortError") problem = `Couldn't export ${label}: ${error.message}`;
		} finally {
			this.controller = null;
			this.showMessage("");
			if (this.dialog.open) this.update();
			if (problem) this.showMessage(problem, "error");
		}
	}
}
