// Wheels which turn over a canvas where something is loading, when nobody knows how long it will take. They're elements instead of being drawn,
// so the canvas isn't drawn again for every frame of them. The style sheet waits before showing any, as most things are quicker.
// Text which is waiting has the "busy" class instead

export class Spinners {
	constructor(canvas) {
		this.element = document.createElement("div");
		this.element.className = "spinners";
		this.element.setAttribute("aria-hidden", true);
		canvas.after(this.element);
		this.shown = new Map(); // Elements by key
	}

	// Replaces the last ones. Places are { key, x, y, back }, with the middle of each in pixels. Those with the same key as before carry on turning.
	// "back" is a light colour to go behind it, or left out if it's over something dark
	show(places) {
		const old = this.shown;
		this.shown = new Map();
		for (const { key, x, y, back = "" } of places) {
			const spinner = old.get(key) || document.createElement("span");
			old.delete(key);
			this.shown.set(key, spinner);
			spinner.className = back ? "spinner onLight" : "spinner";
			spinner.style.left = `${Math.round(x)}px`;
			spinner.style.top = `${Math.round(y)}px`;
			spinner.style.setProperty("--back", back);
			if (!spinner.parentElement) this.element.append(spinner);
		}
		for (const spinner of old.values()) spinner.remove();
	}
}
