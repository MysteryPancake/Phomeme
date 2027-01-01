// How the pitch of recordings is found, which decides how clips sound once they're stretched or shifted. Like transcripts, the settings
// belong to the recording. They're changed in single view, for the selected time or all of it, and affect every clip which uses it.
//
// Audio files have them as a list of { start, end, settings } in seconds, see changeParts in Detection.js. It's empty until something is changed

import { changeParts, cropParts, detectionDefaults, getSharedSettings, methods } from "../psola/Detection.js";
import { getSourceEnd } from "./Clips.js";
import { groupByQuality, toggleMenu } from "./Menu.js";
import { addNumberEditing, formatOffset } from "./NumberEditing.js";
import { getElement } from "./Page.js";

const SHOWS_KEY = "phomeme-pitch";
const WINDOWS_KEY = "phomeme-windows";
const SMALLEST_RATIO = 1.5; // Between the highest and lowest pitch

// How each number is shown. The scale is what it's multiplied by
const NUMBERS = {
	minPitch: { id: "detectionLowest", low: 30, high: 1000, scale: 1, unit: "Hz", step: 5 },
	maxPitch: { id: "detectionHighest", low: 45, high: 2000, scale: 1, unit: "Hz", step: 20 },
	silence: { id: "detectionSilence", low: 0, high: 0.5, scale: 100, unit: "%", step: 1 }
};

export function areSameDetection(a, b) {
	return a === b || JSON.stringify(a) === JSON.stringify(b);
}

function areSettings(settings) {
	return Object.keys(detectionDefaults).every((name) => name === "method" ? methods.some(({ id }) => id === settings.method) : Number.isFinite(settings[name])) &&
		Object.entries(NUMBERS).every(([name, { low, high }]) => settings[name] >= low && settings[name] <= high) && settings.minPitch < settings.maxPitch;
}

// If some settings from a file can be used
export function isDetection(parts) {
	return Array.isArray(parts) && parts.every(({ start, end, settings }, i) => Number.isFinite(start) && Number.isFinite(end) && end > start && start === (i === 0 ? 0 : parts[i - 1].end) && areSettings(settings));
}

// Returns new parts. The start and end are in seconds. Settings can be functions which take what each part has now and return the new one, which
// keeps them different
export function changeDetection(parts, settings, start, end, duration) {
	const whole = parts.length > 0 ? parts : [{ start: 0, end: duration, settings: detectionDefaults }];
	let changed = whole;
	for (const part of whole) {
		const wanted = Object.fromEntries(Object.entries(settings).map(([name, value]) => [name, typeof value === "function" ? value(part.settings[name]) : value]));
		changed = changeParts(changed, wanted, Math.max(0, start, part.start), Math.min(duration, end, part.end));
	}
	// The lowest and highest push each other along, and each part can have a different one
	for (const part of changed) {
		const { minPitch, maxPitch } = part.settings;
		if (maxPitch >= minPitch * SMALLEST_RATIO) continue;
		const pushed = settings.maxPitch === undefined ? { maxPitch: minPitch * SMALLEST_RATIO } : { minPitch: maxPitch / SMALLEST_RATIO };
		changed = changeParts(changed, pushed, part.start, part.end);
	}
	return changed.every((part) => areSameDetection(part.settings, { ...detectionDefaults })) ? [] : changed;
}

export class PitchDetection {
	constructor(studio) {
		this.studio = studio;
		const { project, library, view } = studio;
		Object.assign(this, { project, library, view });
		try {
			this.view.showsPitch = window.localStorage.getItem(SHOWS_KEY) !== "false";
			this.view.showsWindows = window.localStorage.getItem(WINDOWS_KEY) === "true";
		} catch (error) {
			// The browser doesn't allow storage, so they start with their defaults
		}
		const button = getElement("detectionMethod");
		button.addEventListener("click", () => toggleMenu(button, this.getMethodMenu()));
		getElement("detectionReset").addEventListener("click", () => this.change(detectionDefaults));
		getElement("openDetection").addEventListener("click", () => this.openClip());
		for (const name in NUMBERS) this.addNumber(name);
	}

	/* The dots on waveforms, and the line on the spectrogram */

	toggle(showsPitch = !this.view.showsPitch) {
		this.view.showsPitch = showsPitch;
		this.view.queueDraw();
		this.studio.mixing.drawAlternatives();
		try {
			window.localStorage.setItem(SHOWS_KEY, showsPitch);
		} catch (error) {
			// It still works until the page is closed
		}
	}

	// The PSOLA windows around each peak
	toggleWindows(showsWindows = !this.view.showsWindows) {
		this.view.showsWindows = showsWindows;
		this.view.queueDraw();
		this.studio.mixing.drawAlternatives();
		try {
			window.localStorage.setItem(WINDOWS_KEY, showsWindows);
		} catch (error) {
			// It still works until the page is closed
		}
	}

	/* Changing the settings */

	// The audio on screen in single view, or null
	get file() {
		const { isFile, current } = this.studio.tabs;
		return isFile && current.files.audio ? this.library.get(current.files.audio) : null;
	}

	get range() {
		const { range } = this.view;
		return range && range.end > range.start ? range : null;
	}

	getSettings() {
		const { start, end } = this.range || { start: 0, end: Infinity };
		return getSharedSettings(this.project.state.detection, start, end);
	}

	// What a setting is for each part of the selected time
	getValues(name) {
		const { start, end } = this.range || { start: 0, end: Infinity };
		return cropParts(this.project.state.detection, start, end).map(({ settings }) => settings[name]);
	}

	edit(state, settings) {
		const { start, end } = this.range || { start: 0, end: Infinity };
		state.detection = changeDetection(state.detection, settings, start, end, this.file.duration);
	}

	change(settings) {
		if (this.file && this.file.duration) this.project.change((state) => this.edit(state, settings));
	}

	// Changes a recording everywhere. The tab is where it was changed, if it was in one
	set(file, detection, from = null) {
		if (areSameDetection(file.detection, detection)) return;
		file.detection = detection;
		this.studio.files.markUnsaved(file);
		for (const tab of this.studio.tabs.getFileTabs(file.id)) {
			// Each tab has its own undo
			if (tab !== from) this.studio.tabs.getProject(tab).change((state) => { state.detection = detection; });
		}
	}

	// Edits and undo in a recording's tab change its state, and this applies them everywhere else
	share() {
		if (this.file && !this.project.isChanging) this.set(this.file, this.project.state.detection, this.studio.tabs.current);
	}

	// Shows the part of a recording which the selected clip uses, ready to change
	openClip() {
		const [clip] = this.studio.clipPanel.mixTargets(this.project.state).filter((clip) => this.view.getFiles(clip).audio);
		if (!clip) return;
		const { offset } = clip;
		const end = getSourceEnd(clip);
		this.studio.tabs.openClip(clip, clip.start);
		this.studio.selectRange({ top: 0, bottom: 0, start: offset, end: end });
		this.toggle(true);
	}

	/* The Clip panel */

	getMethodMenu() {
		const { method } = this.getSettings();
		return groupByQuality(methods, ({ id, name }) => ({ label: name, checked: id === method, action: () => this.change({ method: id }) }));
	}

	addNumber(name) {
		const { id, low, high, scale, unit, step } = NUMBERS[name];
		const limit = (shown) => Math.max(low, Math.min(high, parseFloat((Math.round(shown * 10) / 10 / scale).toFixed(4))));
		let values = []; // What each part had before dragging, as it's shown
		let isMixed = false;
		addNumberEditing(getElement(id), (text) => {
			const clean = text.trim().toLowerCase().replace(/\s*(hz|%)$/, "");
			if (/^(\d+\.?\d*|\.\d+)$/.test(clean)) {
				this.studio.setStatus("Ready");
				this.change({ [name]: limit(parseFloat(clean)) });
			} else {
				this.studio.setStatus(`Type a number of ${unit === "Hz" ? "hertz, such as 80" : "percent, such as 2"}`, true);
			}
			this.update();
		}, {
			getScale: () => step / 10,
			step: step,
			start: () => {
				this.project.begin();
				values = this.getValues(name).map((value) => value * scale);
				isMixed = values.some((value) => value !== values[0]);
			},
			move: (amount, isFine) => {
				const round = (value) => isFine ? Math.round(value * 10) / 10 : Math.round(value);
				if (!isMixed) {
					this.project.update((state) => this.edit(state, { [name]: limit(round(values[0] + amount)) }));
					return undefined;
				}
				// Parts which are different all change by the same amount
				const offset = Math.max(low * scale - Math.max(...values), Math.min(high * scale - Math.min(...values), round(amount)));
				this.project.update((state) => this.edit(state, { [name]: (before) => limit(before * scale + offset) }));
				return formatOffset(parseFloat(offset.toFixed(1)), unit === "%" ? unit : ` ${unit}`);
			},
			end: () => this.project.commit(),
			cancel: () => this.project.cancel()
		});
	}

	update() {
		const { file } = this;
		getElement("detectionSettings").hidden = !file;
		if (!file) return;
		const settings = this.getSettings();
		getElement("detectionScope").textContent = this.range ? "Selected time" : "Whole recording";
		const method = methods.find(({ id }) => id === settings.method);
		getElement("detectionMethod").firstElementChild.textContent = method ? method.name : "Varies";
		for (const [name, { id, scale, unit }] of Object.entries(NUMBERS)) {
			const value = settings[name];
			// Blank when it varies
			if (document.activeElement !== getElement(id)) getElement(id).value = value === undefined ? "" : `${parseFloat((value * scale).toFixed(1))} ${unit}`.replace(" %", "%");
		}
		getElement("detectionReset").disabled = Object.keys(detectionDefaults).every((name) => settings[name] === detectionDefaults[name]);
	}
}
