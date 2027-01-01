// Decodes audio for the session on screen, and forgets it again when there's too much. Decoded audio takes about 20 times more memory than
// the files it's from. The files always stay, so anything forgotten is decoded again once it's needed

import { getFileUses } from "./Recordings.js";

const AT_ONCE = 3; // How many to decode together. The browser does this on other threads
const LIMIT = 512 * 1024 * 1024; // Bytes. Nothing is forgotten until there's more than this
const KEEP_TIME = 30000; // Milliseconds since something was last used, so undo and listening to alternatives don't have to wait

function getSize({ buffer }) {
	return buffer ? buffer.length * buffer.numberOfChannels * 4 : 0;
}

export class DecodedAudio {
	constructor(studio, limit = LIMIT, keepTime = KEEP_TIME) {
		this.studio = studio;
		Object.assign(this, { limit, keepTime });
		this.running = 0;
		this.timer = null;
		this.lastUsed = new WeakMap(); // Times, by file
	}

	touch(file) {
		this.lastUsed.set(file, performance.now());
	}

	// Call this after anything changes
	update() {
		if (this.studio.project.isChanging) return; // Dragging can go through many recordings on the way
		this.load();
		this.timer ??= setTimeout(() => {
			this.timer = null;
			this.trim();
		}, this.keepTime);
	}

	// Each one which finishes starts the next, and looks for it again as the user could have changed something since
	load() {
		while (this.running < AT_ONCE) {
			const file = this.findNext();
			if (!file) return;
			this.running++;
			this.studio.files.prepare(file).then(() => {
				this.running--;
				this.load();
			}, (error) => {
				this.running--;
				console.error(error);
			});
		}
	}

	// Anything the session on screen needs which could be decoded but isn't
	findNext() {
		const { library, project } = this.studio;
		return [...getFileUses(project.state).keys()].map((id) => library.get(id)).find((file) => file && file.kind === "audio" && !file.buffer && !file.decoding && file.blob && file.status === "ready");
	}

	// Forgets whatever was used longest ago, until there's little enough. Open tabs keep everything they use, however much that is
	trim() {
		const { library, project, tabs } = this.studio;
		const decoded = [...library.files.values()].filter((file) => file.buffer);
		let total = decoded.reduce((total, file) => total + getSize(file), 0);
		if (total <= this.limit) return;
		if (project.isChanging) return; // This is called again after it's finished
		const used = new Set(tabs.open.flatMap(({ session }) => [...getFileUses(session.state).keys()]));
		for (const file of decoded) {
			if (used.has(file.id) || !this.lastUsed.has(file)) this.touch(file);
		}
		const unused = decoded.filter((file) => !used.has(file.id) && !file.isUnsaved && file.blob).sort((a, b) => this.lastUsed.get(a) - this.lastUsed.get(b));
		for (const file of unused) {
			if (total <= this.limit || performance.now() - this.lastUsed.get(file) < this.keepTime) break;
			total -= getSize(file);
			library.unload(file);
		}
		// Whatever is left was used too recently, so check again later
		if (total > this.limit && unused.some((file) => file.buffer)) this.update();
	}
}
