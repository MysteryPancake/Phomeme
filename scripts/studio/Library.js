// Every file the sessions can use, and how they belong together. It's kept apart from the sessions' states as audio never
// changes and is too big to copy. Sessions refer to files by their IDs.
//
// A group combines up to one audio file, transcript, video and image in a recording.
// Imports, presets, sessions and manual grouping all use the same library groups.

import { removeExtension } from "./Clips.js";
import { Crossfades } from "./Crossfades.js";
import { getFileName } from "./FileFinder.js";
import { ImageCache } from "./Image.js";
import { areSameTiers } from "./Labels.js";
import { getLeadKind, KINDS } from "./Recordings.js";
import { GrowingPeaks, Peaks } from "./Peaks.js";
import { isLink } from "./Presets.js";
import { PitchLines } from "./PitchLines.js";
import { Shifter } from "./Shifter.js";
import { Spectrogram } from "./Spectrogram.js";
import { getTiersEnd, getTranscriptLength } from "./Transcripts.js";
import { VoiceWorker } from "./VoiceWorker.js";
import { createWav } from "./Wav.js";
import { readAdpcm } from "./WavReader.js";

const THUMBNAIL_SIZE = { width: 640, height: 360 }; // Pixels, for images on clips

function createPeaks(buffer) {
	const channels = [];
	for (let i = 0; i < buffer.numberOfChannels; i++) {
		channels.push(buffer.getChannelData(i));
	}
	return new Peaks(channels);
}

function getOwnDetails(kind) {
	if (kind === "audio") return { blob: null, buffer: null, channels: null, peaks: new GrowingPeaks(), isUnsaved: false, detection: [], savedDetection: null };
	return ["video", "image"].includes(kind) ? { blob: null } : { tiers: [], importedTiers: [], savedTiers: null };
}

const hashes = new WeakMap(); // By tiers, as those are never changed in place

// A short code for what a transcript says and when. This is the cyrb53 hash
function getHash(tiers) {
	if (!hashes.has(tiers)) {
		const text = tiers.map(({ name, labels }) => [name, ...labels.map(({ start, end, label }) => `${start} ${end} ${label}`)].join("\n")).join("\n\n");
		let [a, b] = [0xdeadbeef, 0x41c6ce57];
		for (let i = 0; i < text.length; i++) {
			const code = text.charCodeAt(i);
			a = Math.imul(a ^ code, 2654435761);
			b = Math.imul(b ^ code, 1597334677);
		}
		a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
		b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
		hashes.set(tiers, (4294967296 * (2097151 & b) + (a >>> 0)).toString(36));
	}
	return hashes.get(tiers);
}

// How sentences remember a transcript, which has to be the same after reopening. Links are always different, but files from the computer
// can share a name, so those also need what they say. It's from before any changes to the timing, so those don't matter
export function getTranscriptKey({ path, importedTiers }) {
	return isLink(path) ? path : `${path}#${getHash(importedTiers)}`;
}

export class Library {
	constructor(context) {
		this.context = context;
		const voices = new VoiceWorker();
		this.pitchLines = new PitchLines(voices);
		this.spectrogram = new Spectrogram();
		this.thumbnails = new ImageCache(THUMBNAIL_SIZE, () => {}); // The images on clips
		this.shifter = new Shifter(this, voices); // The sound of clips which were stretched or had their pitch changed
		this.crossfades = new Crossfades(this, voices);
		this.softensCuts = true; // If the ends of clips get a tiny fade, see findPops in Crossfades.js
		// Files are { id, kind, name, path, duration, status, progress, problem, isListed, order, folder }
		// The path is how sessions refer to it, which is a link for files from presets. The name is from the path until the user changes it
		// The duration is null until it's known
		// The status is "waiting" or "downloading", then "ready" or "failed", or it's "missing" if a session needs a file which isn't here
		// The problem is why it failed, or null
		// Files stay here after they're deleted if undo might still need them, but they aren't listed
		// The folder is the ID of the one it's in, or null. Files from presets can also have a title to show instead of the name,
		// which is kept in originalTitle if the user renames it. Recordings and folders have an originalName once they're renamed
		//
		// Audio also has { blob, buffer, channels, peaks, isUnsaved }. The blob is the original file. The buffer is null until it's first
		// needed, as decoded audio takes far more memory, and can be dropped again. Then it still knows the number of channels. Recordings are unsaved, as they aren't in any file yet
		//
		// Audio also has { detection, savedDetection }, which are the pitch detection settings of each part of it and those from when a session
		// was last saved. See PitchDetection.js. Replace the whole list to change it. It's empty if nothing was changed
		//
		// Videos also have { blob }, which is null if it's from a preset. Those are played from their link instead of being downloaded
		//
		// Images also have { blob }. Their duration is only how long a new clip is, see Image.js
		//
		// Transcripts also have { tiers, importedTiers, savedTiers }, see Transcripts.js. Replace the whole list to change it.
		// The imported ones are from before the user changed any timing or text, and the saved ones are from when a session was last saved
		this.files = new Map();
		this.groups = []; // { id, name, files, isOpen }, where the files are { kind: ID } and it's open if the Files panel shows them
		this.groupsByFile = new Map(); // Which group each file ID is in, as there can be thousands. Only addGroup and removeGroups change these
		// { id, name, order, isOpen, isListed }. Those from presets have { url, author, description } instead of being listed, as they're hidden
		// while they're empty. The user's own are shown until they're deleted
		this.folders = [];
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
		const file = { id: this.createId("file"), kind: kind, name: getFileName(path), path: path, duration: null, status: "ready", progress: 0, problem: null, isListed: false, order: 0, folder: null, ...getOwnDetails(kind), ...details };
		this.files.set(file.id, file);
		return file;
	}

	addAudio(path, blob, buffer, isUnsaved = false) {
		return this.fill(this.add("audio", path, { isUnsaved: isUnsaved }), path, blob, buffer);
	}

	addTranscript(path, tiers) {
		return this.add("transcript", path, { duration: getTranscriptLength(tiers), tiers: tiers, importedTiers: tiers });
	}

	addVideo(path, blob, duration) {
		return this.add("video", path, { blob: blob, duration: duration });
	}

	addImage(path, blob, duration) {
		return this.add("image", path, { blob: blob, duration: duration });
	}

	// One from a session, which has everything except the audio, videos and images. The length is 0 if it was never known
	addSaved({ kind, path, name = getFileName(path), duration, tiers, importedTiers, detection = [] }) {
		if (kind !== "transcript") return this.add(kind, path, { name: name, duration: duration || null, status: "missing", ...(kind === "audio" ? { detection: detection, savedDetection: detection } : {}) });
		return this.add(kind, path, { name: name, duration: duration, status: tiers.length > 0 ? "ready" : "missing", tiers: tiers, importedTiers: importedTiers });
	}

	// Gives a file its audio, or its video or image if that's what it is. It might not be the same length, if the user chose a different
	// file. The contents are decoded audio, or what readVideo or readImage returns
	fill(file, path, blob, contents) {
		const sound = file.kind === "audio" ? { buffer: contents, channels: contents.numberOfChannels, peaks: createPeaks(contents) } : {};
		return Object.assign(file, { path: path, duration: contents.duration, blob: blob, ...sound, status: "ready", problem: null });
	}

	// Throws if the file isn't audio
	async decode(blob) {
		try {
			return await this.context.decodeAudioData(await blob.arrayBuffer());
		} catch (error) {
			const adpcm = await readAdpcm(blob);
			if (!adpcm) throw error;
			// The browser still converts the sample rate, so it's the same as for any other audio
			return this.context.decodeAudioData(await createWav(adpcm.channels, adpcm.sampleRate, false).arrayBuffer());
		}
	}

	// Decoded audio takes a lot of memory, so this drops it until it's used again. DecodedAudio.js decides when, and Files.js decodes it
	unload(file) {
		if (file.blob && file.buffer) Object.assign(file, { buffer: null, peaks: new GrowingPeaks() });
	}

	remove(id) {
		this.files.delete(id);
		if (this.getGroup(id)) this.removeGroups([this.getGroup(id)]);
	}

	// If a session can't play some audio or a video until it's found
	isMissing(id) {
		const { kind, status, buffer } = this.get(id);
		return kind !== "transcript" && !buffer && ["missing", "failed"].includes(status);
	}

	// Changes to timing, text and pitch detection are only saved inside sessions
	isEditUnsaved({ kind, tiers, importedTiers, savedTiers, detection, savedDetection }) {
		if (kind === "audio") return detection !== savedDetection && detection.length > 0;
		return kind === "transcript" && tiers !== savedTiers && !areSameTiers(tiers, importedTiers);
	}

	/* Groups */

	getGroup(id) {
		return this.groupsByFile.get(id) || null;
	}

	// None of its files can be in another group
	addGroup(group) {
		this.groups.push(group);
		for (const id of Object.values(group.files)) this.groupsByFile.set(id, group);
	}

	removeGroups(groups) {
		if (groups.length === 0) return;
		this.groups = this.groups.filter((group) => !groups.includes(group));
		for (const group of groups) {
			for (const id of Object.values(group.files)) {
				if (this.getGroup(id) === group) this.groupsByFile.delete(id);
			}
		}
	}

	// Everything in the same recording as a file, including itself, as { kind: ID }
	getGroupFiles(id) {
		const group = this.getGroup(id);
		return group ? group.files : { [this.get(id).kind]: id };
	}

	// What the Files panel shows as one row: every listed recording, and every file which isn't in one. Each is { group, files },
	// with its lead first and no group if it's a single file
	getRecordings() {
		const shown = new Set();
		return this.listed.map((file) => {
			if (shown.has(file)) return null;
			const files = this.sort(Object.values(this.getGroupFiles(file.id)).map((id) => this.get(id)));
			files.forEach((file) => shown.add(file));
			return { group: this.getGroup(file.id), files: files };
		}).filter(Boolean);
	}

	// The one which leads goes first, see Recordings.js
	sort(files) {
		const lead = getLeadKind(Object.fromEntries(files.map((file) => [file.kind, file])));
		return [...files].sort((a, b) => (b.kind === lead) - (a.kind === lead) || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
	}

	// The file which leads the recording this one is in, which can be itself
	getLead(id) {
		return this.sort(Object.values(this.getGroupFiles(id)).map((id) => this.get(id)))[0];
	}

	// Some files and everything grouped with them
	addGrouped(files) {
		return [...new Set(files.flatMap((file) => [file, ...Object.values(this.getGroupFiles(file.id)).map((id) => this.get(id))]))];
	}

	// Why files can't be grouped, or null if they can. Files can be added to those which are already grouped, if it has none of that kind
	getGroupProblem(files) {
		if (files.length < 2) return "Select at least two files to group";
		const group = this.getGroup(files[0].id);
		if (group && files.every((file) => this.getGroup(file.id) === group)) return "They're already grouped";
		const findExtra = (files) => files.find((file, i) => files.some((other, j) => j < i && other.kind === file.kind));
		const extra = findExtra(files);
		if (extra) return `Only one ${extra.kind === "audio" ? "audio file" : extra.kind} can be in a group`;
		const all = this.addGrouped(files);
		if (findExtra(all)) return `${files.find((file) => this.getGroup(file.id)).name} is already grouped. Ungroup it first`;
		const [lead, ...others] = this.sort(all);
		const long = others.find((file) => this.isTooLong(file, lead));
		return long ? `${long.name} is longer than ${lead.name}` : null;
	}

	// Only transcripts can be. Aligners can disagree slightly about where the audio ends. It can't be checked until both are known
	isTooLong({ kind, tiers }, lead) {
		return kind === "transcript" && lead.duration !== null && getTiersEnd(tiers) > lead.duration + 1;
	}

	// Check for problems first. Sessions have to be told afterwards, see followGroups in Recordings.js.
	// Files which were already grouped bring everything they were grouped with
	group(files, name = null) {
		const all = this.sort(this.addGrouped(files));
		const grouped = new Set(all.map((file) => this.getGroup(file.id)).filter(Boolean));
		const old = grouped.size > 0 ? this.groups.filter((group) => grouped.has(group)) : [];
		const group = {
			id: this.createId("group"), name: name || (old.length > 0 ? old[0].name : removeExtension(all[0].name)),
			files: Object.fromEntries(all.map((file) => [file.kind, file.id])), isOpen: old.some((group) => group.isOpen)
		};
		this.removeGroups(old);
		this.addGroup(group);
		return group;
	}

	ungroup(group) {
		this.removeGroups([group]);
	}

	// What placeSources needs for the recording a file is in. The kind is to only use that part of it
	getSource(file, kind = null) {
		const files = this.getGroupFiles(file.id);
		const lead = this.getLead(file.id);
		return { name: lead.name, files: files, duration: lead.duration, ...(kind ? { kind: kind } : {}) };
	}
}
