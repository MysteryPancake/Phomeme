// Which microphone to use, and whether to hear the other tracks. The browser remembers these, not the project

import { getInputDevices } from "./Recorder.js";

export class RecordingSettings {
	constructor(storage, storageKey) {
		this.storage = storage;
		this.storageKey = storageKey;
		this.device = { id: "", label: "Default" };
		this.playsOthers = true;
		this.listeners = [];
		try {
			const saved = JSON.parse(storage.getItem(storageKey)) || {};
			if (saved.device && typeof saved.device.id === "string" && typeof saved.device.label === "string") this.device = saved.device;
			if (typeof saved.playsOthers === "boolean") this.playsOthers = saved.playsOthers;
		} catch (error) {
			// Damaged, or the browser doesn't allow storage, so use the defaults
		}
	}

	onChange(listener) {
		this.listeners.push(listener);
	}

	set(name, value) {
		this[name] = value;
		try {
			this.storage.setItem(this.storageKey, JSON.stringify({ device: this.device, playsOthers: this.playsOthers }));
		} catch (error) {
			// It still works until the page is closed
		}
		for (const listener of this.listeners) {
			listener();
		}
	}

	// Menu items for choosing a device, or null if canAsk is false and the browser is hiding their names
	async getDeviceItems(canAsk) {
		const devices = await getInputDevices(canAsk);
		return devices && devices.map((device) => ({ label: device.label, checked: device.id === this.device.id, action: () => this.set("device", device) }));
	}
}
