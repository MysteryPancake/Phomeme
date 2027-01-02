// A recording groups source files. The timeline only stores the group's ID and an optional single file kind.
import { findById } from "./Clips.js";
import { stopRemembering } from "./Remembered.js";

export const KINDS = ["audio", "transcript", "video", "image"];

export function getLeadKind(files) {
	return ["audio", "video", "image", "transcript"].find((kind) => files[kind]);
}

// Images have no start or end, so clips which are led by one can be any length
export function isStill(state, clip) {
	return getLeadKind(getClipFiles(state, clip)) === "image";
}

// The renderer and playback use the same source window for every file.
export function getClipFiles(state, clip) {
	const { files } = findById(state.groups, clip.group);
	return clip.kind ? { [clip.kind]: files[clip.kind] } : files;
}

export function getFileUses(state) {
	const groups = new Map(state.groups.map((group) => [group.id, group.files]));
	const uses = new Map();
	for (const clip of state.clips) {
		const files = groups.get(clip.group);
		for (const id of clip.kind ? [files[clip.kind]] : Object.values(files)) {
			if (!uses.has(id)) uses.set(id, new Set());
			uses.get(id).add(clip);
		}
	}
	return uses;
}

// Whole recordings follow their leading file. A file placed alone stays independent.
export function followGroups(state, getGroupFiles) {
	let changed = false;
	stopRemembering(state);
	for (const group of state.groups) {
		const lead = getLeadKind(group.files);
		const grouped = getGroupFiles(group.files[lead]);
		const files = getLeadKind(grouped) === lead ? grouped : { [lead]: group.files[lead] };
		if (KINDS.every((kind) => files[kind] === group.files[kind])) continue;
		group.files = { ...files };
		if (state.clips.some((clip) => clip.group === group.id)) changed = true;
	}
	return changed;
}
