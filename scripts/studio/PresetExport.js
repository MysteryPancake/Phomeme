// Writes recordings to a folder as a preset, which can be uploaded anywhere. The folder gets an index.json, with everything
// else in a folder inside it. See Presets.js for reading them

import { getExtension, removeExtension } from "./Clips.js";
import { KINDS } from "./Recordings.js";
import { checkLink, describeContents, isLink, LIMITS, MEGABYTE } from "./Presets.js";
import { createTranscript } from "./Transcripts.js";
import { isVideo } from "./Video.js";
import { createWav } from "./Wav.js";

const FOLDER = "recordings";
const INDEX = "index.json";
const PART_SIZE = 4 * MEGABYTE; // How much of a file to compare at once

/* What can be exported */

// A video from a preset is only a link until it's copied
export function isOnline({ kind, blob, path }) {
	return kind === "video" && !blob && isLink(path);
}

// Presets have no place for images
function canWrite(file) {
	return file.kind !== "image" && file.status === "ready" && (file.kind === "transcript" || Boolean(file.blob) || isOnline(file));
}

// Takes a recording from the library, as { group, files }. Returns { name, files, contents, problem }, where the files are only
// those which can be exported. The problem is why it can't be, or null
export function describeRecording({ group, files }) {
	const [lead] = files;
	const usable = files.filter(canWrite);
	const name = group ? group.name : lead.title || removeExtension(lead.name);
	let problem = null;
	if (files.some((file) => ["waiting", "downloading"].includes(file.status))) problem = "Still downloading";
	else if (lead.kind === "audio" && !usable.includes(lead)) problem = "Missing";
	// The audio is what identifies a recording, or its transcript if there's none
	else if (!usable.some((file) => file.kind !== "video")) problem = { video: "Only a video", image: "Only an image" }[lead.kind] || "Missing";
	return { name: name, files: usable, contents: describeContents(Object.fromEntries(usable.map((file) => [file.kind, true]))), problem: problem };
}

/* Names */

// Some characters aren't allowed on every system. GitHub Pages leaves out files which begin with "_" or "."
function cleanName(name) {
	return name.replace(/[\p{Cc}\\/:*?"<>|]+/gu, "_").replace(/^[_.\s]+|[.\s]+$/g, "") || "file";
}

// Returns { recording, file, name } for each file to write. The name is null if it's staying online.
// Files can come from different folders, so names which are already taken get a number
export function planFiles(recordings, copiesVideos) {
	const taken = new Set();
	return recordings.flatMap((recording) => recording.files.map((file) => {
		if (isOnline(file) && !copiesVideos) return { recording: recording, file: file, name: null };
		// The sound of a video becomes a WAV, or people would download the video twice
		const type = file.kind === "transcript" ? "json" : file.kind === "audio" && isVideo({ name: file.name, type: "" }) ? "wav" : getExtension(file.name).toLowerCase();
		const base = cleanName(removeExtension(file.name));
		const end = type ? `.${type}` : "";
		let name = `${base}${end}`;
		for (let number = 2; taken.has(name.toLowerCase()); number++) name = `${base} (${number})${end}`;
		taken.add(name.toLowerCase());
		return { recording: recording, file: file, name: name };
	}));
}

// Links are relative, so the folder works wherever it's uploaded
export function createIndex({ name, author, description }, recordings, plan) {
	return {
		name: name, author: author, description: description,
		recordings: recordings.map((recording) => {
			const own = plan.filter((item) => item.recording === recording);
			const links = KINDS.map((kind) => own.find(({ file }) => file.kind === kind)).filter(Boolean)
				.map(({ file, name }) => [file.kind, name === null ? file.path : `${FOLDER}/${encodeURIComponent(name)}`]);
			return { name: recording.name, ...Object.fromEntries(links) };
		})
	};
}

/* Writing */

async function findFile(folder, name) {
	try {
		return await (await folder.getFileHandle(name)).getFile();
	} catch (error) {
		return null;
	}
}

async function isSame(first, second) {
	if (first.size !== second.size) return false;
	for (let start = 0; start < first.size; start += PART_SIZE) {
		const [a, b] = await Promise.all([first, second].map(async (blob) => new Uint8Array(await blob.slice(start, start + PART_SIZE).arrayBuffer())));
		if (a.some((value, i) => value !== b[i])) return false;
	}
	return true;
}

// Files only change once they're completely written. Those which are already the same are left alone, as the library could
// be using them, and browsers can't read a file any more once it changes
async function writeBlob(folder, name, blob) {
	const existing = await findFile(folder, name);
	if (existing && await isSame(existing, blob)) return;
	const writer = await (await folder.getFileHandle(name, { create: true })).createWritable();
	await writer.write(blob);
	await writer.close();
}

// Goes straight to the folder, as videos could be too big for memory. Nothing about the user is sent along
async function copyOnline(folder, name, url, signal) {
	const isNew = await findFile(folder, name) === null;
	try {
		const response = await fetch(checkLink(url), { credentials: "omit", referrerPolicy: "no-referrer", signal: signal });
		if (!response.ok) throw new Error(`the site gave error ${response.status}`);
		const writer = await (await folder.getFileHandle(name, { create: true })).createWritable();
		await response.body.pipeTo(writer, { signal: signal });
	} catch (error) {
		if (isNew) await folder.removeEntry(name).catch(() => {}); // It would be empty
		throw error;
	}
}

// What to write for a file. "prepare" decodes audio which hasn't been used yet, and returns whether it could
async function getContents(file, prepare) {
	if (file.kind === "transcript") return createTranscript(file.tiers);
	if (file.kind === "video" || !isVideo(file)) return file.blob;
	if (!(await prepare(file)) || !file.buffer) throw new Error("it can't be decoded");
	const { buffer } = file;
	return createWav(Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i)), buffer.sampleRate, false);
}

// How many of the files are already in a folder, including the index
export async function countExisting(folder, plan) {
	const inside = await folder.getDirectoryHandle(FOLDER).catch(() => null);
	const found = await Promise.all([findFile(folder, INDEX), ...(inside ? plan.filter(({ name }) => name).map(({ name }) => findFile(inside, name)) : [])]);
	return found.filter(Boolean).length;
}

// The details are { name, author, description }, and recordings are from describeRecording. The plan is from planFiles.
// "onProgress" gets how many files are done. Returns a list of problems which didn't stop it. The index is written last,
// so it never lists files which aren't there
export async function writePreset(folder, details, recordings, plan, { prepare, onProgress, signal }) {
	const inside = await folder.getDirectoryHandle(FOLDER, { create: true });
	const problems = [];
	const written = [];
	for (const item of plan) {
		signal.throwIfAborted();
		onProgress(written.length);
		const { file, name } = item;
		written.push(item);
		if (name === null) continue;
		try {
			if (isOnline(file)) {
				await copyOnline(inside, name, file.path, signal);
				continue;
			}
			const blob = await getContents(file, prepare);
			const limit = LIMITS[file.kind];
			if (blob.size > limit) problems.push(`${name} is over ${limit / MEGABYTE} MB, which is too big for Phomeme to download`);
			await writeBlob(inside, name, blob);
		} catch (error) {
			signal.throwIfAborted();
			if (!isOnline(file)) throw new Error(`couldn't write ${name}: ${error.message}`);
			// It can still be played from where it was
			problems.push(`Couldn't copy ${name}, so it's still a link: ${error.message}`);
			written[written.length - 1] = { ...item, name: null };
		}
	}
	signal.throwIfAborted();
	const index = createIndex(details, recordings, written);
	await writeBlob(folder, INDEX, new Blob([JSON.stringify(index, null, "\t")], { type: "application/json" }));
	return problems;
}
