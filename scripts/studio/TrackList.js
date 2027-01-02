// How wide the track list is, and whether it's hidden. See TrackHeaders.js for what's inside it

import { uiX } from "./UiScale.js";
import { getElement } from "./Page.js";
import { loadSetting, saveSetting } from "./Storage.js";

const TRACK_LIST_KEY = "phomeme-track-list"; // Where the browser remembers it
const USUAL_WIDTH = 200; // Pixels, unless it has been resized. Any less makes the knobs smaller, see studio.css
const [NARROWEST, WIDEST] = [80, 480];

export class TrackList {
	constructor(studio) {
		this.studio = studio;
		this.width = USUAL_WIDTH;
		this.isHidden = false;
		const { width, isHidden } = loadSetting(TRACK_LIST_KEY) || {};
		if (Number.isFinite(width)) this.width = Math.max(NARROWEST, Math.min(WIDEST, width));
		this.isHidden = isHidden === true;
		this.show();
		this.addResizing();
		const observer = new ResizeObserver(() => this.show());
		observer.observe(getElement("timeline"));
		observer.observe(getElement("pianoRoll"));
	}

	reset() {
		this.width = USUAL_WIDTH;
		this.isHidden = false;
		this.show();
		this.save();
	}

	addResizing() {
		const edge = getElement("headersEdge");
		let drag = null;
		edge.addEventListener("pointerdown", (e) => {
			if (e.button !== 0) return;
			edge.setPointerCapture(e.pointerId);
			drag = { x: uiX(e), width: this.shownWidth };
		});
		edge.addEventListener("pointermove", (e) => {
			if (drag) this.setWidth(drag.width + uiX(e) - drag.x);
		});
		for (const name of ["pointerup", "pointercancel"]) {
			edge.addEventListener(name, () => {
				if (drag) this.save();
				drag = null;
			});
		}
		edge.addEventListener("dblclick", () => {
			this.setWidth(USUAL_WIDTH);
			this.save();
		});
	}

	// Some of the tracks have to stay visible
	limit(width) {
		const room = getElement("timeline").clientWidth || getElement("pianoRoll").clientWidth;
		return Math.max(NARROWEST, Math.min(WIDEST, room - NARROWEST, width));
	}

	// It's narrower than the user chose while the timeline is too narrow for that
	get shownWidth() {
		return this.limit(this.width);
	}

	setWidth(width) {
		this.width = this.limit(width);
		this.show();
	}

	toggle() {
		this.isHidden = !this.isHidden;
		if (this.studio.area === "tracks") this.studio.setArea("clips"); // Otherwise Delete could delete a track which can't be seen
		this.show();
		this.save();
	}

	// Recordings have no tracks, so it's hidden for them too
	show() {
		const isHidden = this.isHidden || this.studio.tabs.isFile;
		const width = isHidden ? 0 : this.shownWidth;
		const timeline = getElement("timeline");
		const piano = getElement("pianoRoll");
		// Align the notes with their clips unless Piano is docked in a narrower column.
		const keys = piano.clientWidth < timeline.clientWidth ? Math.min(width, Math.max(48, Math.round(piano.clientWidth * 0.45))) : width;
		for (const panel of [timeline, piano]) {
			panel.classList.toggle("noHeaders", isHidden);
			panel.style.setProperty("--header-width", `${panel === piano ? keys : width}px`);
		}
		this.studio.view.queueDraw();
	}

	save() {
		saveSetting(TRACK_LIST_KEY, { width: this.width, isHidden: this.isHidden });
	}
}
