// Reads and writes sessions as .phomeme files, which are JSON. They refer to audio and videos by their paths, and don't contain them.
// Transcripts are small and can't be recognised by their length, so they're included

import { validBoundaries } from "./ClipJoins.js";
import { areChanges, areEdges } from "./Notes.js";
import { findById, getContentLength, getStretch, LONGEST_STRETCH, LOUDEST, MIN_DURATION, SHORTEST_STRETCH, SMALLEST_TRACK, TALLEST_TRACK, TRACK_COLORS, WIDEST_SHIFT } from "./Clips.js";
import { HIGHEST_MIDDLE, LOWEST_MIDDLE } from "./Crossfades.js";
import { getFileName } from "./FileFinder.js";
import { BEAT_UNITS, FASTEST, MOST_BEATS, SLOWEST } from "./Grid.js";
import { areSameTiers } from "./Labels.js";
import { KINDS } from "./Recordings.js";
import { getUsedSentences, LONGEST_FADE } from "./Sentences.js";
import { HIGHEST_WEIGHT, WEIGHTS } from "../mixing/Search.js";
import { areTiers } from "./Transcripts.js";
import { isTuning } from "./Tunings.js";
import { isDetection } from "./PitchDetection.js";
import { windowNames } from "../psola/Psola.js";

export function createProjectFile(state, library) {
	// Files whose clips were all deleted aren't needed any more, so they shouldn't be reported missing later
	const used = new Set(state.clips.map((clip) => clip.group));
	const groups = state.groups.filter((group) => used.has(group.id));
	const files = {};
	for (const id of groups.flatMap((group) => Object.values(group.files))) {
		const { kind, name, path, duration, tiers, importedTiers, detection = [] } = library.get(id);
		// The name is only there if the user changed it
		files[id] = { kind: kind, path: path, ...(name !== getFileName(path) ? { name: name } : {}), duration: duration || 0, ...(kind === "transcript" ? { tiers: tiers } : {}) };
		if (kind === "audio" && detection.length > 0) files[id].detection = detection;
		// The labels from they were edited are only there if they're different
		if (kind === "transcript" && !areSameTiers(tiers, importedTiers)) files[id].importedTiers = importedTiers;
	}
	const json = JSON.stringify({ format: "phomeme", files: files, state: { ...state, groups: groups, sentences: getUsedSentences(state) } }, null, "\t");
	return new Blob([json], { type: "application/json" });
}

// Each nonnegative ID refers to a distinct original label. Untouched tiers still use their indices.
function validOrigins(tiers, imported) {
	if (!areTiers(tiers) || !areTiers(imported) || tiers.length < imported.length) return false;
	return tiers.every((tier, i) => {
		const source = imported[i];
		if (source && source.name !== tier.name) return false;
		const ids = new Set();
		return tier.labels.every((label, j) => {
			const id = label.id ?? j;
			if (!Number.isSafeInteger(id) || id >= (source?.labels.length ?? 0) || ids.has(id)) return false;
			ids.add(id);
			return true;
		});
	});
}

function isFile({ kind, path, name = "", duration, tiers, importedTiers = tiers, detection = [] }) {
	return KINDS.includes(kind) && typeof path === "string" && typeof name === "string" && isNumber(duration, 0) && isDetection(detection) && (kind !== "transcript" || validOrigins(tiers, importedTiers));
}

function isGroup({ name, files, duration }, all) {
	return typeof name === "string" && isNumber(duration, 0) && Object.keys(files).length > 0 && Object.entries(files).every(([kind, id]) => all[id] && all[id].kind === kind && isFile(all[id]));
}

function isNumber(value, low = -Infinity, high = Infinity) {
	return Number.isFinite(value) && value >= low && value <= high;
}

function areSettings(settings, isWhole) {
	const { fade = 0, ...others } = settings; // Only there if it was changed
	return isNumber(fade, 0, LONGEST_FADE) && Object.entries(others).every(([name, value]) => WEIGHTS.includes(name) ? isNumber(value, 0, HIGHEST_WEIGHT) : ["usesWords", "usesSimilar"].includes(name) && typeof value === "boolean") &&
		(!isWhole || Object.keys(others).length === WEIGHTS.length + 2);
}

function areStrings(list) {
	return Array.isArray(list) && list.every((text) => typeof text === "string");
}

function isPart({ id, type, key, said, group, start, end }, nextPart) {
	return isNumber(id, 1, nextPart - 1) && ["word", "phone", "sound"].includes(type) && areStrings([key, said]) && (group === null || isNumber(group)) && isNumber(start) && isNumber(end, start);
}

function isSentence({ text, sources, settings, nextPart, words }) {
	return typeof text === "string" && (sources === null || areStrings(sources)) && areSettings(settings, true) && isNumber(nextPart, 1) && Array.isArray(words) &&
		words.every((word) => areStrings([word.text, word.key]) && (word.say === null || areStrings(word.say)) && areSettings(word.settings, false) && Array.isArray(word.parts) && word.parts.every((part) => isPart(part, nextPart)));
}

function check(state, files) {
	const lists = [state.groups, state.tracks, state.clips, state.sentences];
	if (!lists.every(Array.isArray)) return false;
	const ids = lists.flat().map((item) => item.id);
	const groups = new Map(state.groups.map((group) => [group.id, group]));
	const tracks = new Set(state.tracks.map((track) => track.id));
	const sentences = new Set(state.sentences.map((sentence) => sentence.id));
	return isNumber(state.bpm, SLOWEST, FASTEST) && Number.isInteger(state.beats) && isNumber(state.beats, 1, MOST_BEATS) && BEAT_UNITS.includes(state.beatUnit) && (state.tuning === undefined || isTuning(state.tuning)) &&
		isNumber(state.nextId) && validBoundaries(state.clips, state.nextId) && ids.every((id) => isNumber(id, 1, state.nextId - 1)) && new Set(ids).size === ids.length &&
		state.groups.every((group) => isGroup(group, files)) && state.sentences.every(isSentence) &&
		state.tracks.every((track) => typeof track.name === "string" && Boolean(TRACK_COLORS[track.color]) && isNumber(track.volume, -Infinity, LOUDEST) && isNumber(track.pan, -100, 100) && (track.height === undefined || isNumber(track.height, SMALLEST_TRACK, TALLEST_TRACK))) &&
		state.clips.every(function(clip) {
			const group = groups.get(clip.group);
			return group && (clip.kind === undefined || (KINDS.includes(clip.kind) && group.files[clip.kind])) && (clip.link === undefined || (Number.isInteger(clip.link) && isNumber(clip.link, 1, state.nextId - 1))) && tracks.has(clip.track) && isNumber(clip.start) && isNumber(clip.offset, 0) && isNumber(clip.volume, -Infinity, LOUDEST) && isNumber(clip.pan, -100, 100) && [undefined, true].includes(clip.reversed) &&
				isNumber(getStretch(clip), SHORTEST_STRETCH, LONGEST_STRETCH) && isNumber(clip.pitch ?? 1, 1 / WIDEST_SHIFT, WIDEST_SHIFT) && isNumber(clip.formants ?? 1, 1 / WIDEST_SHIFT, WIDEST_SHIFT) &&
				(clip.soundEdges === undefined || (Array.isArray(clip.soundEdges) && clip.soundEdges.every((edge) => isNumber(edge.at, 0) && isNumber(edge.time, 0) && typeof edge.gap === "boolean"))) &&
				(clip.notes === undefined || areChanges(clip.notes, WIDEST_SHIFT)) && (clip.noteEdges === undefined || areEdges(clip.noteEdges)) &&
				[clip.fadeIn, clip.fadeOut, clip.lead, clip.tail].every((length) => length === undefined || isNumber(length, 0)) && [clip.fadeInMiddle, clip.fadeOutMiddle].every((middle) => middle === undefined || isNumber(middle, LOWEST_MIDDLE, HIGHEST_MIDDLE)) &&
				[undefined, false].includes(clip.blend) && (clip.window === undefined || windowNames.includes(clip.window)) &&
				(clip.sentence === undefined || (sentences.has(clip.sentence) && Array.isArray(clip.parts) && clip.parts.length > 0 && clip.parts.every(Number.isInteger))) &&
				isNumber(clip.duration, MIN_DURATION / 2, (getContentLength(state, clip) - clip.offset + 1e-6) * getStretch(clip));
		});
}

// Returns the state, and a Map of file IDs to { kind, path, name, duration, tiers, importedTiers, detection }. Only transcripts have tiers,
// only audio whose pitch detection was changed has the last, and only files which were renamed have a name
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
	const used = new Set(state.groups.flatMap((group) => Object.values(group.files)));
	return { state: state, files: new Map([...used].map((id) => [id, files[id].kind === "transcript" ? { importedTiers: files[id].tiers, ...files[id] } : files[id]])) };
}
