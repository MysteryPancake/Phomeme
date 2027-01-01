// Downloads the files of presets, a few at a time. Audio is only decoded when it's first used, see Library.js.
// Videos are huge, so they're never downloaded whole. The browser plays them from their link

import { getFileName } from "./FileFinder.js";
import { download, downloadAudio } from "./Presets.js";
import { getTranscriptLength, readTranscript } from "./Transcripts.js";

const AT_ONCE = 4;

export class Downloads {
	// "onChange" is called whenever something needs showing, and "onFinish" with each file once it's ready or failed
	constructor(onChange, onFinish) {
		this.onChange = onChange;
		this.onFinish = onFinish;
		this.queue = []; // { file, resolve }
		this.running = 0;
	}

	// Files from the library, whose paths are links. Finishes once they all have, whether or not they worked
	add(files) {
		const finished = files.map((file) => new Promise((resolve) => {
			Object.assign(file, { status: "waiting", progress: 0, problem: null });
			this.queue.push({ file: file, resolve: resolve });
		}));
		this.startNext();
		this.onChange();
		return Promise.all(finished);
	}

	startNext() {
		while (this.running < AT_ONCE && this.queue.length > 0) {
			const { file, resolve } = this.queue.shift();
			this.running++;
			this.run(file).finally(() => {
				this.running--;
				this.startNext();
				resolve();
			});
		}
	}

	async run(file) {
		if (!file.isListed) {
			file.status = "missing"; // It was deleted while it was waiting
			return;
		}
		file.status = "downloading";
		try {
			await this.fetch(file, (progress) => {
				if (!file.isListed) throw new Error("it was deleted"); // Stops the download
				file.progress = progress;
				this.onChange();
			});
			file.status = "ready";
		} catch (error) {
			if (!file.isListed) {
				file.status = "missing";
				return;
			}
			Object.assign(file, { status: "failed", problem: error.message });
		}
		this.onChange();
		this.onFinish(file);
	}

	async fetch(file, onProgress) {
		if (file.kind === "audio") {
			file.blob = await downloadAudio(file.path, onProgress);
			return;
		}
		if (file.kind === "video") return;
		const tiers = await readTranscript(getFileName(file.path), await download(file.path, "transcript", onProgress));
		Object.assign(file, { tiers: tiers, importedTiers: tiers, duration: getTranscriptLength(tiers) });
	}
}
