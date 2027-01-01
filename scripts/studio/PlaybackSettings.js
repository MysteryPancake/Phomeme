// How everything sounds while playing. It's for every session, so the browser remembers it instead. Exports have their own quality, but also soften the ends of clips

import { interpolations } from "../audio/Resample.js";
import { renderDefaults } from "../psola/Psola.js";
import { groupByQuality } from "./Menu.js";

export class PlaybackSettings {
	constructor(storage, storageKey) {
		this.storage = storage;
		this.storageKey = storageKey;
		this.interpolation = renderDefaults.interpolation; // An ID from interpolations
		this.softensCuts = true;
		this.onChange = () => {};
		try {
			const saved = JSON.parse(storage.getItem(storageKey)) || {};
			if (interpolations.some(({ id }) => id === saved.interpolation)) this.interpolation = saved.interpolation;
			this.softensCuts = saved.softensCuts !== false;
		} catch (error) {
			// Damaged, or the browser doesn't allow storage, so use the default
		}
	}

	get label() {
		return interpolations.find(({ id }) => id === this.interpolation).name;
	}

	setInterpolation(id) {
		this.interpolation = id;
		this.save();
	}

	setSoftensCuts(softensCuts) {
		this.softensCuts = softensCuts;
		this.save();
	}

	save() {
		try {
			this.storage.setItem(this.storageKey, JSON.stringify({ interpolation: this.interpolation, softensCuts: this.softensCuts }));
		} catch (error) {
			// It still works until the page is closed
		}
		this.onChange();
	}

	getMenuItems() {
		return groupByQuality(interpolations, ({ id, name }) => ({ label: name, checked: id === this.interpolation, action: () => this.setInterpolation(id) }));
	}
}
