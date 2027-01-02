// Describes what's in the library as rows for the Files panel, see FileList.js. A grouped recording is a row which opens to show
// its files, and so is a folder

import { getExtension, removeExtension } from "./Clips.js";
import { describeChannels, sortGroups } from "./FileColumns.js";
import { describeContents } from "./Presets.js";

function isPending({ status }) {
	return ["waiting", "downloading"].includes(status);
}

// How much of a recording's bar each kind fills. Sizes aren't known until each download starts, so using those would make it jump.
// Videos and images aren't downloaded
const SHARES = { audio: 9, transcript: 1, video: 0, image: 0 };

// For the bar on rows which are downloading, from 0 to 1, or null if it isn't known. A recording's combines its files
function getProgress(files) {
	const pending = files.filter(isPending);
	if (pending.length > 0 && pending.every(({ progress }) => progress === null)) return null;
	const total = files.reduce((total, { kind }) => total + SHARES[kind], 0);
	const left = pending.reduce((left, { kind, progress }) => left + SHARES[kind] * (1 - (progress ?? 1)), 0);
	return total > 0 ? 1 - left / total : 1;
}

function describeStatus({ status, progress, kind }) {
	return { waiting: "Waiting", downloading: progress === null ? "Downloading" : `${Math.floor(progress * 100)}%`, missing: "Missing", failed: "Failed" }[status] || describeContents({ [kind]: true });
}

function getDetails({ kind, problem, status, channels }) {
	if (problem) return `Problem: ${problem}`;
	if (status === "missing") return "The file is missing";
	return channels ? describeChannels(channels) : null;
}

// For the columns. The number of channels isn't known until the audio is decoded, and only audio keeps its original file
function getProperties(files) {
	const [{ duration, channels = null }] = files;
	const sizes = files.filter((file) => file.blob).map((file) => file.blob.size);
	return {
		duration: duration, channels: channels, format: files.map((file) => getExtension(file.name).toUpperCase()).filter(Boolean).join("/"),
		size: sizes.length > 0 ? sizes.reduce((total, size) => total + size, 0) : null
	};
}

function describeFile(file) {
	return {
		...getProperties([file]), id: file.id, name: removeExtension(file.name), fileName: file.name, kind: file.kind, files: [file.id], contents: describeStatus(file), details: getDetails(file),
		isMissing: ["missing", "failed"].includes(file.status), isUnsaved: Boolean(file.isUnsaved), isDownloading: isPending(file), progress: getProgress([file]), isDecoding: Boolean(file.decoding)
	};
}

// A recording is as ready as its lead, and only mentions the files which can be used
function describeGroup({ id, name, isOpen }, files) {
	const [lead] = files;
	const ready = files.filter((file) => file.status === "ready");
	return {
		...getProperties(files), id: id, name: name, kind: lead.kind, files: files.map((file) => file.id), isOpen: isOpen, details: getDetails(lead),
		contents: lead.status === "ready" ? describeContents(Object.fromEntries(ready.map((file) => [file.kind, true]))) : describeStatus(lead),
		isMissing: ["missing", "failed"].includes(lead.status), isUnsaved: files.some((file) => file.isUnsaved),
		isDownloading: files.some(isPending), progress: getProgress(files), isDecoding: files.some(({ decoding }) => decoding)
	};
}

// "uses" is which clips use each file, from getFileUses. "shown" is the IDs of the files in the tab on screen, if it's a recording.
// The sort is for what's inside folders, see sortGroups in FileColumns.js.
// Returns { order, rows } for everything which can be moved, which still need sorting. The rows are for FileList, and also have
// "files", the IDs of every file which belongs to them, and "parent", the ID of the recording if they're inside one, and "folder", the same for a folder
export function getFileRows(library, uses, shown, sort = null) {
	const countClips = (ids) => new Set(ids.flatMap((id) => [...(uses.get(id) || [])])).size;
	const isShown = (ids) => shown.length === ids.length && ids.every((id) => shown.includes(id));
	const describe = function({ group, files }, depth) {
		if (!group) {
			const row = describeFile(files[0]);
			return [{ ...row, name: files[0].title || row.name, type: "file", depth: depth }];
		}
		const row = { ...describeGroup(group, files), type: "fileGroup", depth: depth };
		const inside = files.map((file) => ({ ...describeFile(file), contents: "", type: "groupFile", depth: depth + 1, parent: group.id }));
		// While it's closed, it stands in for the files inside it
		row.isShown = isShown(row.files) || (!group.isOpen && inside.some(({ files }) => isShown(files)));
		return group.isOpen ? [row, ...inside] : [row];
	};
	const finish = (row) => ({ isShown: isShown(row.files), ...row, clips: countClips(row.files) });
	const recordings = library.getRecordings();
	const createGroup = (recording, depth) => ({ order: recording.files[0].order, rows: describe(recording, depth).map(finish) });
	const folders = library.folders.map((folder) => {
		const inside = recordings.filter(({ files }) => files[0].folder === folder.id);
		if (inside.length === 0 && !folder.isListed) return null; // Everything in it was deleted, or grouped with something outside
		const files = inside.flatMap(({ files }) => files);
		const waiting = inside.filter(({ files }) => files.some(isPending)).length;
		const contents = describeContents(Object.fromEntries(files.filter((file) => file.status === "ready").map((file) => [file.kind, true])));
		const problem = files.length === 0 ? "Empty" : files.some((file) => file.status === "failed") ? "Failed" : "Missing";
		const row = {
			id: folder.id, type: "folder", name: folder.name, isOpen: folder.isOpen, isMissing: false, isUnsaved: false, isShown: false, files: files.map((file) => file.id),
			size: files.length > 0 ? getProperties(files).size : null, contents: waiting > 0 ? `${inside.length - waiting} of ${inside.length}` : contents || problem,
			isDownloading: waiting > 0, progress: inside.reduce((total, { files }) => total + (getProgress(files) ?? 1), 0) / Math.max(1, inside.length), isDecoding: files.some(({ decoding }) => decoding)
		};
		return { order: folder.order, rows: [finish(row), ...(folder.isOpen ? sortGroups(inside.map((recording) => createGroup(recording, 1)), sort).flatMap(({ rows }) => rows).map((row) => ({ ...row, folder: folder.id })) : [])] };
	}).filter(Boolean);
	const loose = recordings.filter(({ files }) => !files[0].folder).map((recording) => createGroup(recording, 0));
	return [...folders, ...loose];
}
