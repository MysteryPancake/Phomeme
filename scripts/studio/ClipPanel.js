// The Clip panel, which has the settings of whatever clips are selected

import { windowNames } from "../psola/Psola.js";
import { clipEnd, getSound, isShifted, moveClips, setSoundOption, shiftFormants, shiftPitch, stretchClips, trimLinked } from "./Clips.js";
import { toggleMenu } from "./Menu.js";
import { MixControls, ShiftControls } from "./MixControls.js";
import { addNumberEditing, TIME_STEP } from "./NumberEditing.js";
import { count, getElement } from "./Page.js";
import { formatTime, parseTime } from "./Time.js";

const CHANGES = { pitch: shiftPitch, stretch: stretchClips, formants: shiftFormants };

function capitalize(text) {
	return text[0].toUpperCase() + text.slice(1);
}

// Tracks have no room for names, but here they line up with the other settings
function createRow({ label, element }) {
	const row = document.createElement("div");
	row.className = "field";
	row.append(label, element);
	return row;
}

export class ClipPanel {
	constructor(studio) {
		this.studio = studio;
		const { project, view } = studio;
		Object.assign(this, { project, view });
		const trimBy = (state, seconds) => {
			for (const clip of this.editTargets(state)) {
				trimLinked(state, clip, clipEnd(clip) + seconds, false);
			}
		};
		for (const [id, name, edit, dragBy] of [
			["clipStart", "start", (state, clip, time) => moveClips(state, new Set([clip.id]), time - clip.start, 0), (state, seconds) => moveClips(state, this.view.selection, seconds, 0)],
			["clipLength", "duration", (state, clip, time) => trimLinked(state, clip, clip.start + time, false), trimBy]
		]) {
			let before = null; // What each clip had before dragging, if they're different
			addNumberEditing(getElement(id), (text) => {
				const time = parseTime(text);
				if (time === null) {
					this.studio.setStatus("Type a time such as 4.5 or 1:20.5", "warning");
				} else {
					this.studio.setStatus("Ready");
					this.project.change((state) => {
						for (const clip of this.editTargets(state)) edit(state, clip, time);
						this.studio.editing.overwrite(state);
					});
				}
				this.update();
			}, {
				getScale: () => this.view.zoom,
				step: TIME_STEP,
				start: () => {
					this.project.begin();
					const values = this.mixTargets(this.project.state).map((clip) => [clip.id, clip[name]]);
					before = values.some(([, value]) => value !== values[0][1]) ? new Map(values) : null;
				},
				move: (seconds) => {
					this.project.update((state) => {
						dragBy(state, seconds);
						this.studio.editing.overwrite(state);
					});
					if (!before) return undefined;
					// Some might not be able to go as far as the rest
					const changes = this.mixTargets(this.project.state).filter((clip) => before.has(clip.id)).map((clip) => clip[name] - before.get(clip.id));
					const furthest = changes.reduce((most, change) => Math.abs(change) > Math.abs(most) ? change : most, 0);
					return `${furthest > 0 ? "+" : ""}${formatTime(furthest)}`;
				},
				end: () => this.project.commit(),
				cancel: () => this.project.cancel()
			});
		}
		this.mix = new MixControls(this.project, (state, name, edit) => {
			for (const clip of this.mixTargets(state)) clip[name] = edit(clip[name]);
		});
		this.shift = new ShiftControls(this.project, (state, name, edit) => {
			CHANGES[name](state, this.getTargetIds(state), edit);
		});
		const knobs = [this.mix.volume, this.mix.pan, this.shift.pitch, this.shift.formants, this.shift.stretch];
		getElement("clipReversed").parentElement.before(...knobs.map(createRow));
		getElement("clipReversed").addEventListener("change", () => this.studio.editing.toggleReverse());
		getElement("clipBlend").addEventListener("change", (e) => this.setOption("blend", e.target.checked));
		getElement("clipWindow").addEventListener("click", () => toggleMenu(getElement("clipWindow"), this.getWindowMenu()));
	}

	setOption(name, value) {
		this.project.change((state) => setSoundOption(state, this.getTargetIds(state), name, value));
	}

	getWindowMenu() {
		const sounds = this.mixTargets(this.project.state).map((clip) => getSound(clip));
		return windowNames.map((name) => ({ label: capitalize(name), checked: sounds.every(({ window }) => window === name), action: () => this.setOption("window", name) }));
	}

	getTargetIds(state) {
		return new Set(this.mixTargets(state).map((clip) => clip.id));
	}

	// A link coordinates positions, but its members have independent mix controls.
	mixTargets(state) {
		const clips = state.clips.filter((clip) => this.view.selection.has(clip.id));
		const focus = clips.find((clip) => clip.id === this.view.mixClip);
		return focus ? [focus] : clips;
	}

	editTargets(state) {
		const seen = new Set();
		return this.mixTargets(state).filter((clip) => {
			if (!clip.link) return true;
			if (seen.has(clip.link)) return false;
			seen.add(clip.link);
			return true;
		});
	}

	update() {
		this.studio.pitch.update();
		const clips = this.mixTargets(this.project.state);
		getElement("clipSettings").hidden = clips.length === 0;
		if (clips.length === 0) return;
		getElement("clipTitle").textContent = clips.length === 1 ? this.view.getName(clips[0]) : count(clips.length, "clip");
		// Blank when they're different. Dragging changes them all by the same amount, see "Changing several things at once" in docs/design.md
		const shared = (values) => values.every((value) => value === values[0]) ? values[0] : null;
		for (const [id, values] of [["clipStart", clips.map((clip) => clip.start)], ["clipLength", clips.map((clip) => clip.duration)]]) {
			const value = shared(values);
			if (document.activeElement !== getElement(id)) getElement(id).value = value === null ? "" : formatTime(value);
		}
		getElement("clipReversed").checked = this.studio.editing.isReversed;
		getElement("clipReversed").indeterminate = !this.studio.editing.isReversed && clips.some((clip) => clip.reversed);
		this.mix.show(clips.map((clip) => clip.volume), clips.map((clip) => clip.pan));
		const sounds = clips.map((clip) => getSound(clip));
		const get = (name) => shared(sounds.map((sound) => sound[name]));
		this.shift.show(...["pitch", "stretch", "formants"].map((name) => sounds.map((sound) => sound[name])));
		getElement("clipBlend").checked = get("blend") === true;
		getElement("clipBlend").indeterminate = get("blend") === null;
		getElement("clipWindow").firstElementChild.textContent = get("window") === null ? "Varies" : capitalize(get("window"));
		// Images, and videos and transcripts by themselves, have nothing to hear. They can still be stretched and reversed
		const isSilent = !clips.some((clip) => this.view.getFiles(clip).audio);
		for (const knob of [this.mix.volume, this.mix.pan, this.shift.pitch, this.shift.formants]) knob.setDisabled(isSilent);
		// These do nothing until something else about the sound is changed
		for (const id of ["clipBlend", "clipWindow"]) getElement(id).disabled = !clips.some((clip) => isShifted(clip) && this.view.getFiles(clip).audio);
		getElement("openDetection").disabled = clips.length > 1 || !this.view.getFiles(clips[0]).audio;
	}
}
