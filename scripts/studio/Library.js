// The audio used by every session. It's kept apart from their states as it never changes and is too big to copy.
// Audio stays here after its file is deleted if a session might still need it for undo

import { GrowingPeaks, Peaks } from "./Peaks.js";

function createPeaks(buffer) {
	const channels = [];
	for (let i = 0; i < buffer.numberOfChannels; i++) {
		channels.push(buffer.getChannelData(i));
	}
	return new Peaks(channels);
}

export class Library {
	constructor(context) {
		this.context = context;
		// Each is { path, duration, blob, buffer, peaks, isUnsaved, tiers }. The path is how sessions refer to it, and the blob
		// is the original file. Missing files have no blob or buffer until they're found. The tiers are its transcript, see
		// Transcripts.js, or an empty list. Replace the whole list to change it
		this.items = new Map();
		this.lastId = 0;
	}

	// Throws if the file isn't audio
	async decode(blob) {
		return this.context.decodeAudioData(await blob.arrayBuffer());
	}

	// Returns the ID to find it by. Recordings are unsaved, as they aren't in any file yet
	add(path, blob, buffer, isUnsaved = false) {
		return this.addItem({ path: path, duration: buffer.duration, blob: blob, buffer: buffer, peaks: createPeaks(buffer), isUnsaved: isUnsaved, tiers: [] });
	}

	addMissing(path, duration) {
		return this.addItem({ path: path, duration: duration, blob: null, buffer: null, peaks: new GrowingPeaks(), isUnsaved: false, tiers: [] });
	}

	addItem(item) {
		const id = `audio${++this.lastId}`;
		this.items.set(id, item);
		return id;
	}

	// Gives a missing file its audio. It might not be the same length, if the user chose a different file
	fill(id, path, blob, buffer) {
		Object.assign(this.get(id), { path: path, duration: buffer.duration, blob: blob, buffer: buffer, peaks: createPeaks(buffer) });
	}

	isMissing(id) {
		return !this.get(id).buffer;
	}

	get(id) {
		return this.items.get(id);
	}

	remove(id) {
		this.items.delete(id);
	}
}
