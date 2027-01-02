// A small panel for finding a tempo by tapping along. It isn't modal, so the session can play while it's open

import { uiBounds, uiScale } from "./UiScale.js";
import { FASTEST, formatTempo, SLOWEST } from "./Grid.js";
import { addCloseButton } from "./Page.js";

const PAUSE = 3000; // Milliseconds without a tap before the next one starts again
const MOST_TAPS = 32; // Older ones are forgotten, so it can follow a change

// Takes when each tap was in milliseconds, and returns the tempo as a whole number, or null if there aren't enough.
// This is the best fit through every tap, so no single one matters much, not even the first or last
export function getTappedTempo(times) {
	if (times.length < 2) return null;
	const middle = (times.length - 1) / 2;
	const average = times.reduce((total, time) => total + time, 0) / times.length;
	let [top, bottom] = [0, 0];
	times.forEach((time, i) => {
		top += (i - middle) * (time - average);
		bottom += (i - middle) * (i - middle);
	});
	const beat = top / bottom;
	return beat > 0 ? Math.max(SLOWEST, Math.min(FASTEST, Math.round(60000 / beat))) : null;
}

// The taps to keep after another one
export function addTap(times, time) {
	const isNew = times.length > 0 && time - times[times.length - 1] > PAUSE;
	return [...(isNew ? [] : times), time].slice(-MOST_TAPS);
}

export class TempoTapper {
	// onTap plays the sound, and gets how many taps came before it. onApply gets the tempo
	constructor(panel, { onTap, onApply }) {
		Object.assign(this, { panel, onTap });
		this.times = [];
		this.count = 0; // Unlike the times, this includes forgotten taps
		this.button = panel.querySelector(".tap");
		this.applyButton = panel.querySelector(".apply");
		// When it's pressed instead of clicked, as letting go is later
		this.button.addEventListener("pointerdown", (e) => {
			if (e.button === 0) this.tap(e.timeStamp);
		});
		this.applyButton.addEventListener("click", () => {
			this.close();
			onApply(getTappedTempo(this.times));
		});
		panel.querySelector(".reset").addEventListener("click", () => this.reset());
		addCloseButton(panel);
		panel.addEventListener("keydown", (e) => {
			if (e.ctrlKey || e.metaKey || e.altKey) return; // Shortcuts such as undo still work
			e.stopPropagation();
			if (e.key === "Escape") {
				e.preventDefault();
				this.close();
			} else if (e.key === "Enter" && e.target === this.button) {
				e.preventDefault();
				if (!e.repeat) this.applyButton.click();
			} else if (e.target === this.button && !["Tab", "Shift"].includes(e.key)) {
				e.preventDefault();
				if (!e.repeat) this.tap(e.timeStamp);
			}
		});
		// Using anything else gives the keyboard back to the page, so Space plays again
		window.addEventListener("pointerdown", (e) => {
			if (panel.contains(document.activeElement) && !panel.contains(e.target)) document.activeElement.blur();
		}, true);
	}

	// Opens below an element
	open(owner) {
		this.reset();
		if (!this.panel.open) this.panel.show();
		const box = uiBounds(owner);
		this.panel.style.left = `${Math.max(0, Math.min(box.left, window.innerWidth / uiScale - this.panel.offsetWidth - 4))}px`;
		this.panel.style.top = `${box.bottom + 6}px`;
		this.button.focus({ focusVisible: false });
	}

	close() {
		this.panel.close();
	}

	reset() {
		this.times = [];
		this.show();
	}

	tap(time) {
		this.times = addTap(this.times, time);
		if (this.times.length === 1) this.count = 0; // It started again
		this.onTap(this.count++);
		this.show();
	}

	show() {
		const bpm = getTappedTempo(this.times);
		this.button.textContent = bpm === null ? "Tap" : formatTempo(bpm);
		this.applyButton.disabled = bpm === null;
	}
}
