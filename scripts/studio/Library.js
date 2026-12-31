// Every file the sessions can use, and how they belong together. It's kept apart from the sessions' states as audio never
// changes and is too big to copy. Sessions refer to files by their IDs.
//
// Audio and transcripts are separate files, which know nothing about each other. The only relation between them is a link,
// which makes a recording out of one file of each kind. This is what design.md calls a hard link. It doesn't matter where
// the files or the link came from, so imports, presets, sessions and the user all make the same thing

import { removeExtension } from "./Clips.js";
import { getFileName } from "./FileFinder.js";
import { areSameTiers } from "./Labels.js";
import { KINDS } from "./Layers.js";
import { GrowingPeaks, Peaks } from "./Peaks.js";
import { getTiersEnd, getTranscriptLength } from "./Transcripts.js";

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
		// Files are { id, kind, name, path, duration, status, progress, problem, isListed, order, folder }
		// The path is how sessions refer to it, which is a link for files from presets
		// The duration is null until it's known
		// The status is "waiting" or "downloading", then "ready" or "failed", or it's "missing" if a session needs a file which isn't here
		// The problem is why it failed, or null
		// Files stay here after they're deleted if a session might still need them for undo, but they aren't listed
		// The folder is the ID of the preset it's from, or null. Files from presets can also have a title to show instead of the name
		//
		// Audio also has { blob, buffer, peaks, isUnsaved }. The blob is the original file. The buffer is null until it's first
		// needed, as decoded audio takes far more memory. Recordings are unsaved, as they aren't in any file yet
		//
		// Transcripts also have { tiers, importedTiers, savedTiers }, see Transcripts.js. Replace the whole list to change it.
		// The imported ones are from before the user changed any timing, and the saved ones are from when a session was last saved
		this.files = new Map();
		this.links = []; // { id, name, files, isOpen }, where the files are { kind: ID } and it's open if the Files panel shows them
		this.folders = []; // { id, name, url, order, isOpen }, for presets
		this.lastId = 0;
	}

	createId(type) {
		return `${type}${++this.lastId}`;
	}

	/* Files */

	get(id) {
		return this.files.get(id);
	}

	get listed() {
		return [...this.files.values()].filter((file) => file.isListed);
	}

	add(kind, path, details) {
		const own = kind === "audio" ? { blob: null, buffer: null, peaks: new GrowingPeaks(), isUnsaved: false } : { tiers: [], importedTiers: [], savedTiers: null };
		const file = { id: this.createId("file"), kind: kind, name: getFileName(path), path: path, duration: null, status: "ready", progress: 0, problem: null, isListed: false, order: 0, folder: null, ...own, ...details };
		this.files.set(file.id, file);
		return file;
	}

	addAudio(path, blob, buffer, isUnsaved = false) {
		return this.fill(this.add("audio", path, { isUnsaved: isUnsaved }), path, blob, buffer);
	}

	addTranscript(path, tiers) {
		return this.add("transcript", path, { duration: getTranscriptLength(tiers), tiers: tiers, importedTiers: tiers });
	}

	// One from a session, which has everything except the audio
	addSaved({ kind, path, duration, tiers, importedTiers }) {
		if (kind === "audio") return this.add(kind, path, { duration: duration, status: "missing" });
		return this.add(kind, path, { duration: duration, status: tiers.length > 0 ? "ready" : "missing", tiers: tiers, importedTiers: importedTiers });
	}

	// Gives a file its audio. It might not be the same length, if the user chose a different file
	fill(file, path, blob, buffer) {
		return Object.assign(file, { path: path, duration: buffer.duration, blob: blob, buffer: buffer, peaks: createPeaks(buffer), status: "ready", problem: null });
	}

	// Throws if the file isn't audio
	async decode(blob) {
		return this.context.decodeAudioData(await blob.arrayBuffer());
	}

	remove(id) {
		this.files.delete(id);
		this.links = this.links.filter((link) => !Object.values(link.files).includes(id));
	}

	// If a session can't play some audio until it's found
	isMissing(id) {
		const { kind, status, buffer } = this.get(id);
		return kind === "audio" && !buffer && ["missing", "failed"].includes(status);
	}

	// Changes to timing are only saved inside sessions
	isTimingUnsaved({ kind, tiers, importedTiers, savedTiers }) {
		return kind === "transcript" && tiers !== savedTiers && !areSameTiers(tiers, importedTiers);
	}

	/* Links */

	getLink(id) {
		return this.links.find((link) => Object.values(link.files).includes(id)) || null;
	}

	// Everything in the same recording as a file, including itself, as { kind: ID }
	getLinked(id) {
		const link = this.getLink(id);
		return link ? link.files : { [this.get(id).kind]: id };
	}

	// What the Files panel shows as one row: every listed recording, and every file which isn't in one. Each is { link, files },
	// with its lead first and no link if it's a single file
	getRecordings() {
		const shown = new Set();
		return this.listed.map((file) => {
			if (shown.has(file)) return null;
			const files = this.sort(Object.values(this.getLinked(file.id)).map((id) => this.get(id)));
			files.forEach((file) => shown.add(file));
			return { link: this.getLink(file.id), files: files };
		}).filter(Boolean);
	}

	sort(files) {
		return [...files].sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
	}

	// Why files can't be linked, or null if they can
	getLinkProblem(files) {
		if (files.length < 2) return "Select the files to link first, such as some audio and its transcript";
		const linked = files.find((file) => this.getLink(file.id));
		if (linked) return `${linked.name} is already linked. Unlink it first`;
		const extra = files.find((file, i) => files.some((other, j) => j < i && other.kind === file.kind));
		if (extra) return `Only one ${extra.kind === "audio" ? "audio file" : extra.kind} can be in a link`;
		const [lead, ...others] = this.sort(files);
		const long = others.find((file) => this.isTooLong(file, lead));
		return long ? `${long.name} is longer than ${lead.name}, so it's probably for something else` : null;
	}

	// Aligners can disagree slightly about where the audio ends. It can't be checked until both are known
	isTooLong(transcript, audio) {
		return audio.duration !== null && getTiersEnd(transcript.tiers) > audio.duration + 1;
	}

	// Check for problems first. Sessions have to be told afterwards, see followLinks in Layers.js
	link(files, name = removeExtension(this.sort(files)[0].name)) {
		const link = { id: this.createId("link"), name: name, files: Object.fromEntries(this.sort(files).map((file) => [file.kind, file.id])), isOpen: false };
		this.links.push(link);
		return link;
	}

	unlink(link) {
		this.links = this.links.filter((other) => other !== link);
	}

	// What placeSources needs for the recording a file is in. The kind is to only use that part of it
	getSource(file, kind = null) {
		const files = this.getLinked(file.id);
		const [lead] = this.sort(Object.values(files).map((id) => this.get(id)));
		return { name: lead.name, files: files, duration: lead.duration, ...(kind ? { kind: kind } : {}) };
	}
}
