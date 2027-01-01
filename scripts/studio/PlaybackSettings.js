// How good everything sounds while playing. It's for every session, so the browser remembers it instead. Exports have their own quality

import { interpolations } from "../audio/Resample.js";
import { renderDefaults } from "../psola/Psola.js";

export class PlaybackSettings {
	constructor(storage, storageKey) {
		this.storage = storage;
		this.storageKey = storageKey;
		this.interpolation = renderDefaults.interpolation; // An ID from interpolations
		this.onChange = () => {};
		try {
			const saved = JSON.parse(storage.getItem(storageKey)) || {};
			if (interpolations.some(({ id }) => id === saved.interpolation)) this.interpolation = saved.interpolation;
		} catch (error) {
			// Damaged, or the browser doesn't allow storage, so use the default
		}
	}

	get label() {
		return interpolations.find(({ id }) => id === this.interpolation).name;
	}

	setInterpolation(id) {
		this.interpolation = id;
		try {
			this.storage.setItem(this.storageKey, JSON.stringify({ interpolation: id }));
		} catch (error) {
			// It still works until the page is closed
		}
		this.onChange();
	}

	// With a line between each quality
	getMenuItems() {
		return interpolations.flatMap(({ id, name, quality }, i) => [
			...(i > 0 && interpolations[i - 1].quality !== quality ? [null] : []),
			{ label: name, shortcut: quality, checked: id === this.interpolation, action: () => this.setInterpolation(id) }
		]);
	}
}
