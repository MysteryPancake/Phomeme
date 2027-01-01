// How wide the track list is, and whether it's hidden. See TrackHeaders.js for what's inside it

import { getElement } from "./Page.js";

const TRACK_LIST_KEY = "phomeme-track-list"; // Where the browser remembers it
const USUAL_WIDTH = 200; // Pixels, unless it has been resized. Any less makes the knobs smaller, see studio.css
const [NARROWEST, WIDEST] = [80, 480];

export class TrackList {
	constructor(studio) {
		this.studio = studio;
		this.width = USUAL_WIDTH;
		this.isHidden = false;
		try {
			const { width, isHidden } = JSON.parse(window.localStorage.getItem(TRACK_LIST_KEY)) || {};
			if (Number.isFinite(width)) this.width = Math.max(NARROWEST, Math.min(WIDEST, width));
			this.isHidden = isHidden === true;
		} catch (error) {
			// The browser doesn't allow storage, or it's damaged
		}
		this.show();
		this.addResizing();
		new ResizeObserver(() => this.show()).observe(getElement("timeline"));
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
			drag = { x: e.clientX, width: this.shownWidth };
		});
		edge.addEventListener("pointermove", (e) => {
			if (drag) this.setWidth(drag.width + e.clientX - drag.x);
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
		return Math.max(NARROWEST, Math.min(WIDEST, getElement("timeline").clientWidth - NARROWEST, width));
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
		const timeline = getElement("timeline");
		timeline.classList.toggle("noHeaders", isHidden);
		timeline.style.setProperty("--header-width", `${isHidden ? 0 : this.shownWidth}px`);
		this.studio.view.queueDraw();
	}

	save() {
		try {
			window.localStorage.setItem(TRACK_LIST_KEY, JSON.stringify({ width: this.width, isHidden: this.isHidden }));
		} catch (error) {
			// It still works until the page is closed
		}
	}
}
