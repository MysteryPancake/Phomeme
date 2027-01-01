// How much of single view the spectrogram takes up, below the waveform, and its scale. The browser remembers them

import { scales } from "../audio/Spectrum.js";
import { getElement } from "./Page.js";

const KEY = "phomeme-spectrogram";
const USUAL_SHARE = 0.5;

export class SpectrogramSplit {
	constructor(studio) {
		this.studio = studio;
		this.view = studio.view;
		try {
			const { share, isHidden, scale } = JSON.parse(window.localStorage.getItem(KEY)) || {};
			if (Number.isFinite(share)) this.view.spectrogramShare = Math.max(0, Math.min(1, share));
			this.view.showsSpectrogram = isHidden !== true;
			if (scales.some(({ id }) => id === scale)) this.view.spectrogramScale = scale;
		} catch (error) {
			// The browser doesn't allow storage, or it's damaged
		}
		this.addResizing();
	}

	addResizing() {
		const edge = getElement("spectrogramEdge");
		let drag = null;
		edge.addEventListener("pointerdown", (e) => {
			if (e.button !== 0) return;
			edge.setPointerCapture(e.pointerId);
			drag = { y: e.clientY, height: this.view.spectrogramHeight, before: this.view.spectrogramShare };
		});
		edge.addEventListener("pointermove", (e) => {
			if (drag) this.change((drag.height + drag.y - e.clientY) / this.view.scroller.clientHeight);
		});
		edge.addEventListener("pointerup", () => {
			if (drag) this.save();
			drag = null;
		});
		const cancel = () => {
			if (drag) this.change(drag.before);
			drag = null;
		};
		edge.addEventListener("pointercancel", cancel);
		window.addEventListener("keydown", (e) => {
			if (!drag || e.key !== "Escape") return;
			e.preventDefault();
			e.stopPropagation();
			cancel();
		}, true);
		edge.addEventListener("dblclick", () => {
			this.change(USUAL_SHARE);
			this.save();
		});
	}

	change(share) {
		this.view.spectrogramShare = Math.max(0, Math.min(1, share));
		this.view.queueDraw();
	}

	toggle(isShown = !this.view.showsSpectrogram) {
		this.view.showsSpectrogram = isShown;
		this.view.queueDraw();
		this.save();
	}

	setScale(scale) {
		this.view.spectrogramScale = scale;
		this.view.queueDraw();
		this.save();
	}

	getScaleItem() {
		return {
			label: "Spectrogram scale",
			disabled: !this.studio.tabs.isFile || !this.view.showsSpectrogram,
			submenu: scales.map(({ id, name }) => ({ label: name, checked: id === this.view.spectrogramScale, action: () => this.setScale(id) }))
		};
	}

	reset() {
		this.change(USUAL_SHARE);
		this.toggle(true);
	}

	save() {
		try {
			window.localStorage.setItem(KEY, JSON.stringify({ share: this.view.spectrogramShare, isHidden: !this.view.showsSpectrogram, scale: this.view.spectrogramScale }));
		} catch (error) {
			// It still works until the page is closed
		}
	}
}
