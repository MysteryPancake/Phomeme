// How much of single view the spectrogram takes up, below the waveform, and its scale. The browser remembers them

import { scales } from "../audio/Spectrum.js";
import { addSplitDragging } from "./Controls.js";
import { getElement } from "./Page.js";
import { loadSetting, saveSetting } from "./Storage.js";

const KEY = "phomeme-spectrogram";
const USUAL_SHARE = 0.5;

export class SpectrogramSplit {
	constructor(studio) {
		this.studio = studio;
		this.view = studio.view;
		const { share, isHidden, scale } = loadSetting(KEY) || {};
		if (Number.isFinite(share)) this.view.spectrogramShare = Math.max(0, Math.min(1, share));
		this.view.showsSpectrogram = isHidden !== true;
		if (scales.some(({ id }) => id === scale)) this.view.spectrogramScale = scale;
		this.addResizing();
	}

	addResizing() {
		addSplitDragging(getElement("spectrogramEdge"), {
			getHeight: () => this.view.spectrogramHeight,
			getTotal: () => this.view.scroller.clientHeight,
			getShare: () => this.view.spectrogramShare,
			change: (share) => this.change(share),
			save: () => this.save(),
			reset: () => this.change(USUAL_SHARE)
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
		saveSetting(KEY, { share: this.view.spectrogramShare, isHidden: !this.view.showsSpectrogram, scale: this.view.spectrogramScale });
	}
}
