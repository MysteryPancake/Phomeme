// Reads and writes sessions as .phomeme files, which are JSON. They refer to audio and videos by their paths, and don't contain them.
// Transcripts are small and can't be recognised by their length, so they're included

import { findById, fitOpenLayers, getClipGroups, getContentLength, MIN_DURATION, SMALLEST_TRACK, TALLEST_TRACK, TRACK_COLORS } from "./Clips.js";
import { BEAT_UNITS, FASTEST, MOST_BEATS, SLOWEST } from "./Grid.js";
import { areSameTiers, haveSameLabels } from "./Labels.js";
import { KINDS } from "./Layers.js";
import { areTiers } from "./Transcripts.js";

export function createProjectFile(state, library) {
	// Files whose clips were all deleted aren't needed any more, so they shouldn't be reported missing later
	const used = new Set(state.clips.flatMap((clip) => [...getClipGroups(clip)]));
	const groups = state.groups.filter((group) => used.has(group.id));
	const files = {};
	for (const id of groups.flatMap((group) => Object.values(group.files))) {
		const { kind, path, duration, tiers, importedTiers } = library.get(id);
		files[id] = { kind: kind, path: path, duration: duration || 0, ...(kind === "transcript" ? { tiers: tiers } : {}) };
		// The timing from before it was edited is only there if it's different
		if (kind === "transcript" && !areSameTiers(tiers, importedTiers)) files[id].importedTiers = importedTiers;
	}
	const json = JSON.stringify({ format: "phomeme", files: files, state: { ...state, groups: groups } }, null, "\t");
	return new Blob([json], { type: "application/json" });
}

function isFile({ kind, path, duration, tiers, importedTiers = tiers }) {
	return KINDS.includes(kind) && typeof path === "string" && isNumber(duration, 0) && (kind !== "transcript" || (areTiers(tiers) && areTiers(importedTiers) && haveSameLabels(tiers, importedTiers)));
}

function isGroup({ name, files, duration }, all) {
	return typeof name === "string" && isNumber(duration, 0) && Object.keys(files).length > 0 && Object.entries(files).every(([kind, id]) => all[id] && all[id].kind === kind && isFile(all[id]));
}

function isNumber(value, low = -Infinity, high = Infinity) {
	return Number.isFinite(value) && value >= low && value <= high;
}

function areLayers(layers, state) {
	return Array.isArray(layers) && layers.length > 0 && layers.every((layer) => layer && KINDS.includes(layer.kind) &&
		Array.isArray(layer.pieces) && layer.pieces.length > 0 && layer.pieces.every(function(piece) {
		const group = piece && findById(state.groups, piece.group);
		return group && group.files[layer.kind] && isNumber(piece.start, -1e-6) && isNumber(piece.offset, -1e-6) && isNumber(piece.duration, 0, group.duration - piece.offset + 1e-6) &&
			[undefined, true].includes(piece.reversed) && isNumber(piece.volume || 0) && isNumber(piece.pan || 0, -100, 100);
	}));
}

// Files can be edited by hand or damaged, so find problems now instead of breaking later
function check(state, files) {
	const lists = [state.groups, state.tracks, state.clips];
	if (!lists.every(Array.isArray)) return false;
	const ids = lists.flat().map((item) => item.id);
	const groups = new Map(state.groups.map((group) => [group.id, group]));
	const tracks = new Set(state.tracks.map((track) => track.id));
	return isNumber(state.bpm, SLOWEST, FASTEST) && Number.isInteger(state.beats) && isNumber(state.beats, 1, MOST_BEATS) && BEAT_UNITS.includes(state.beatUnit) &&
		isNumber(state.nextId) && ids.every((id) => isNumber(id, 1, state.nextId - 1)) && new Set(ids).size === ids.length &&
		state.groups.every((group) => isGroup(group, files)) &&
		state.tracks.every((track) => typeof track.name === "string" && Boolean(TRACK_COLORS[track.color]) && isNumber(track.volume) && isNumber(track.pan, -100, 100) && (track.height === undefined || isNumber(track.height, SMALLEST_TRACK, TALLEST_TRACK))) &&
		state.clips.every(function(clip) {
			const group = groups.get(clip.group);
			return group && (clip.layers === undefined || areLayers(clip.layers, state)) && [undefined, true].includes(clip.isOpen) && tracks.has(clip.track) && isNumber(clip.start) && isNumber(clip.offset, 0) && isNumber(clip.volume) && isNumber(clip.pan, -100, 100) && [undefined, true].includes(clip.reversed) &&
				isNumber(clip.duration, MIN_DURATION / 2, getContentLength(state, clip) - clip.offset + 1e-6);
		});
}

// Returns the state, and a Map of file IDs to { kind, path, duration, tiers, importedTiers }. Only transcripts have the last two
export async function readProjectFile(blob) {
	let project = null;
	try {
		project = JSON.parse(await blob.text());
	} catch (error) {
		// It isn't JSON
	}
	if (!project || project.format !== "phomeme") throw new Error("it isn't a Phomeme session");
	try {
		if (!check(project.state, project.files)) throw new Error("something is wrong");
	} catch (error) {
		throw new Error("it's damaged");
	}
	const { state, files } = project;
	fitOpenLayers(state);
	const used = new Set(state.groups.flatMap((group) => Object.values(group.files)));
	return { state: state, files: new Map([...used].map((id) => [id, files[id].kind === "transcript" ? { importedTiers: files[id].tiers, ...files[id] } : files[id]])) };
}
