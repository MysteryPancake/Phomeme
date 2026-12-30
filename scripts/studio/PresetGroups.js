// The presets in the Files panel. Each is a group of parts, which are the recordings the user picked from it.
// They're downloaded straight away, but the audio is only decoded when it's first used, as it takes far more memory then

import { download, downloadAudio, getKey } from "./Presets.js";
import { readTranscript } from "./Transcripts.js";
import { getFileName } from "./FileFinder.js";

const AT_ONCE = 4; // Downloads

export class PresetGroups {
	// "onChange" is called whenever something needs showing. "onFinish" gets { group, failed } once a whole group is done
	constructor(onChange, onFinish) {
		this.onChange = onChange;
		this.onFinish = onFinish;
		this.groups = []; // { id, order, url, name, isOpen, parts }
		this.queue = [];
		this.running = 0;
		this.lastId = 0;
	}

	// Adds recordings from a preset. If some of it is already here, they join the rest
	add(preset, recordings, order) {
		let group = this.groups.find((group) => group.url === preset.url);
		if (!group) {
			group = { id: `preset${++this.lastId}`, order: order, url: preset.url, name: preset.name, isOpen: true, parts: [] };
			this.groups.push(group);
		}
		const existing = new Set(group.parts.map((part) => getKey(part.recording)));
		for (const recording of recordings) {
			if (existing.has(getKey(recording))) continue;
			// The state is "waiting", "downloading", "ready" or "failed"
			const part = { id: `part${++this.lastId}`, group: group, recording: recording, state: "waiting", progress: 0, blob: null, tiers: [], problem: null };
			group.parts.push(part);
			this.queue.push(part);
		}
		this.startNext();
		this.onChange();
		return group;
	}

	get parts() {
		return this.groups.flatMap((group) => group.parts);
	}

	find(id) {
		return this.groups.find((group) => group.id === id) || null;
	}

	findPart(id) {
		return this.parts.find((part) => part.id === id) || null;
	}

	toggle(id) {
		const group = this.find(id);
		group.isOpen = !group.isOpen;
		this.onChange();
	}

	// Takes parts and whole groups. Anything still downloading is ignored when it arrives
	remove(ids) {
		for (const group of this.groups) {
			group.parts = ids.has(group.id) ? [] : group.parts.filter((part) => !ids.has(part.id));
		}
		this.groups = this.groups.filter((group) => group.parts.length > 0);
		const left = new Set(this.parts);
		this.queue = this.queue.filter((part) => left.has(part));
		this.onChange();
	}

	retry(parts) {
		for (const part of parts) {
			if (part.state !== "failed") continue;
			Object.assign(part, { state: "waiting", progress: 0, problem: null });
			this.queue.push(part);
		}
		this.startNext();
		this.onChange();
	}

	startNext() {
		while (this.running < AT_ONCE && this.queue.length > 0) {
			this.running++;
			this.fetchPart(this.queue.shift()).finally(() => {
				this.running--;
				this.startNext();
			});
		}
	}

	async fetchPart(part) {
		const { audio, transcript } = part.recording;
		part.state = "downloading";
		const onProgress = (progress) => {
			part.progress = progress;
			this.onChange();
		};
		const [blob, tiers] = await Promise.allSettled([
			audio ? downloadAudio(audio, onProgress) : null,
			transcript ? download(transcript, "transcript", audio ? undefined : onProgress).then((file) => readTranscript(getFileName(transcript), file)) : []
		]);
		part.blob = blob.value || null;
		part.tiers = tiers.value || [];
		const failure = [blob, tiers].find((result) => result.reason);
		part.problem = failure ? failure.reason.message : null;
		// The audio is still useful without its transcript, but not the other way around
		part.state = blob.reason || (!part.blob && part.tiers.length === 0) ? "failed" : "ready";
		this.onChange();
		const { group } = part;
		if (this.groups.includes(group) && group.parts.includes(part) && group.parts.every((part) => ["ready", "failed"].includes(part.state))) this.onFinish(group);
	}
}
