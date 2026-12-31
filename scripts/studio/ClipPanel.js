// The Clip panel, which has the settings of whatever clips are selected

import { clipEnd, moveClips, trimEnd } from "./Clips.js";
import { MixControls } from "./MixControls.js";
import { addNumberEditing, TIME_STEP } from "./NumberEditing.js";
import { count, getElement } from "./Page.js";
import { formatTime, parseTime } from "./Time.js";

export class ClipPanel {
	constructor(studio) {
		this.studio = studio;
		const { project, view } = studio;
		Object.assign(this, { project, view });
		const trimBy = (state, seconds) => {
			for (const clip of state.clips) {
				if (this.view.selection.has(clip.id)) trimEnd(state, clip, clipEnd(clip) + seconds);
			}
		};
		for (const [id, edit, dragBy] of [
			["clipStart", (state, clip, time) => moveClips(state, new Set([clip.id]), time - clip.start, 0), (state, seconds) => moveClips(state, this.view.selection, seconds, 0)],
			["clipLength", (state, clip, time) => trimEnd(state, clip, clip.start + time), trimBy]
		]) {
			addNumberEditing(getElement(id), (text) => {
				const time = parseTime(text);
				if (time === null) {
					this.studio.setStatus("Type a time such as 4.5 or 1:20.5", true);
				} else {
					this.studio.setStatus("Ready");
					this.studio.editing.changeSelected((state, clip) => edit(state, clip, time));
				}
				this.update();
			}, {
				getScale: () => this.view.zoom,
				step: TIME_STEP,
				start: () => this.project.begin(),
				move: (seconds) => this.project.update((state) => dragBy(state, seconds)),
				end: () => this.project.commit(),
				cancel: () => this.project.cancel()
			});
		}
		this.mix = new MixControls(this.project, (state, name, value) => {
			for (const clip of state.clips) {
				if (this.view.selection.has(clip.id)) clip[name] = value;
			}
		});
		getElement("clipReversed").parentElement.before(this.mix.element);
		getElement("clipReversed").addEventListener("change", () => this.studio.editing.toggleReverse());
	}

	update() {
		const clips = this.studio.selected;
		getElement("clipSettings").hidden = clips.length === 0;
		if (clips.length === 0) return;
		getElement("clipTitle").textContent = clips.length === 1 ? this.view.getName(clips[0]) : count(clips.length, "clip");
		// Blank when they're different
		const shared = (values) => values.every((value) => value === values[0]) ? values[0] : null;
		for (const [id, values] of [["clipStart", clips.map((clip) => clip.start)], ["clipLength", clips.map((clip) => clip.duration)]]) {
			const value = shared(values);
			if (document.activeElement !== getElement(id)) getElement(id).value = value === null ? "" : formatTime(value);
		}
		getElement("clipReversed").checked = this.studio.editing.isReversed;
		getElement("clipReversed").indeterminate = !this.studio.editing.isReversed && clips.some((clip) => clip.reversed);
		this.mix.show(shared(clips.map((clip) => clip.volume)), shared(clips.map((clip) => clip.pan)));
	}
}
