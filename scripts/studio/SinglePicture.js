// The picture of a recording without any sound, which fills single view where there would be a waveform. It works like the Video panel, but
// the mouse goes through it to the timeline underneath

import { TIER_HEIGHT } from "./ClipDrawing.js";
import { clipEnd } from "./Clips.js";
import { VideoPanel } from "./VideoPanel.js";

const BEFORE_END = 0.001; // Seconds. The end itself has no picture

export class SinglePicture extends VideoPanel {
	constructor(studio, element) {
		super(studio, element);
		this.element = element;
		this.imageSize = { width: 2560, height: 1440 }; // There's only one, so it can be sharper
	}

	// It always shows every track, as there's only one
	createButtons() {
		this.buttons = [];
		return "";
	}

	// The clip, if its picture should be shown
	get clip() {
		const { tabs, view, project } = this.studio;
		if (!tabs.isFile) return null;
		const [clip] = project.state.clips;
		const { audio, video, image } = view.getFiles(clip);
		return !audio && (video || image) ? clip : null;
	}

	// The last picture stays once the playhead reaches the end
	get time() {
		return Math.max(0, Math.min(super.time, clipEnd(this.clip) - BEFORE_END));
	}

	get holdsEnd() {
		return true;
	}

	update() {
		const { clip } = this;
		this.element.hidden = !clip;
		if (!clip) return this.release();
		// Words go above it and phonemes below, see getTierRows in ClipDrawing.js
		const { view } = this.studio;
		const count = view.getFiles(clip).transcript ? view.getTiers(clip).length : 0;
		this.element.style.top = `${count > 0 ? TIER_HEIGHT : 0}px`;
		this.element.style.bottom = `${count > 1 ? TIER_HEIGHT : 0}px`;
		super.update();
	}
}
