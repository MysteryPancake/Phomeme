// Reads and writes sessions as .phomeme files, which are JSON. They refer to audio and videos by their paths, and don't contain them.
// Transcripts are small and can't be recognised by their length, so they're included

import { validBoundaries } from "./ClipJoins.js";
import { areChanges, areEdges } from "./Notes.js";
import { getContentLength, getStretch, LONGEST_STRETCH, LOUDEST, MIN_DURATION, SHORTEST_STRETCH, SMALLEST_TRACK, TALLEST_TRACK, TRACK_COLORS, WIDEST_SHIFT } from "./Clips.js";
import { HIGHEST_MIDDLE, LOWEST_MIDDLE } from "./Crossfades.js";
import { getFileName } from "./FileFinder.js";
import { BEAT_UNITS, FASTEST, MOST_BEATS, SLOWEST } from "./Grid.js";
import { areSameTiers } from "./Labels.js";
import { KINDS } from "./Recordings.js";
import { getUsedSentences, LONGEST_FADE } from "./Sentences.js";
import { HIGHEST_WEIGHT, WEIGHTS } from "../mixing/Search.js";
import { checkLink, cleanText, isLink } from "./Presets.js";
import { areTiers } from "./Transcripts.js";
import { isTuning } from "./Tunings.js";
import { isDetection } from "./PitchDetection.js";
import { windowNames } from "../psola/Psola.js";

// The folders are from getSaved in FileFolders.js. Everything in those is saved, even if it has no clips
export function createProjectFile(state, library, folders = []) {
	// Files whose clips were all deleted aren't needed any more, so they shouldn't be reported missing later
	const used = new Set(state.clips.map((clip) => clip.group));
	const groups = state.groups.filter((group) => used.has(group.id));
	const needed = new Set(groups.flatMap((group) => Object.values(group.files)));
	// They're in the order the Files panel has them, as that's how they're listed when it's opened
	const places = new Map(folders.flatMap(({ order, recordings }) => recordings.flatMap(({ files }) => files.map((id) => [id, order]))));
	const getOrder = (id) => library.get(id).order ?? 0;
	const ids = [...new Set([...needed, ...places.keys()])].sort((a, b) => (places.get(a) ?? getOrder(a)) - (places.get(b) ?? getOrder(b)) || getOrder(a) - getOrder(b));
	const files = {};
	for (const id of ids) {
		const { kind, name, path, duration, importedTiers, detection = [], ...file } = library.get(id);
		// The rest of a preset can be downloaded again, and its transcripts are big
		const tiers = kind === "transcript" && !needed.has(id) && isLink(path) && areSameTiers(file.tiers, importedTiers) ? [] : file.tiers;
		// The name is only there if the user changed it
		files[id] = { kind: kind, path: path, ...(name !== getFileName(path) ? { name: name } : {}), duration: duration || 0, ...(kind === "transcript" ? { tiers: tiers } : {}) };
		if (kind === "audio" && detection.length > 0) files[id].detection = detection;
		// The labels from they were edited are only there if they're different
		if (kind === "transcript" && !areSameTiers(file.tiers, importedTiers)) files[id].importedTiers = importedTiers;
	}
	const json = JSON.stringify({ format: "phomeme", files: files, ...(folders.length > 0 ? { folders: folders.map(({ order, ...folder }) => folder) } : {}), state: { ...state, groups: groups, sentences: getUsedSentences(state) } }, null, "\t");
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

function isFolder({ name, originalName = "", url, author = "", description = "", isOpen, recordings }, files) {
	return [name, originalName, author, description].every((text) => typeof text === "string") && (url === undefined || isLink(url)) && typeof isOpen === "boolean" && Array.isArray(recordings) &&
		recordings.every(({ name = "", files: ids }) => typeof name === "string" && areStrings(ids) && ids.length > 0 && ids.every((id) => Object.hasOwn(files, id) && isFile(files[id])) && new Set(ids.map((id) => files[id].kind)).size === ids.length);
}

// Each file can only be in one place
function areFolders(folders, files) {
	if (!Array.isArray(folders) || !folders.every((folder) => isFolder(folder, files))) return false;
	const ids = folders.flatMap(({ recordings }) => recordings.flatMap((recording) => recording.files));
	return new Set(ids).size === ids.length;
}

// Sessions can come from anyone, so this only copies what's expected, like with presets
function cleanFolder({ name, originalName, url, author, description, isOpen, recordings }) {
	return {
		name: cleanText(name) || "Folder", ...(originalName ? { originalName: cleanText(originalName) } : {}), isOpen: isOpen,
		...(url ? { url: checkLink(url), author: cleanText(author), description: cleanText(description) } : {}),
		recordings: recordings.map(({ name, files }) => ({ name: cleanText(name) || null, files: files }))
	};
}

function isNumber(value, low = -Infinity, high = Infinity) {
	return Number.isFinite(value) && value >= low && value <= high;
}

// Most settings are only saved if they were changed
function isOptional(value, isValid) {
	return value === undefined || isValid(value);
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

function hasTempo({ bpm, beats, beatUnit }) {
	return isNumber(bpm, SLOWEST, FASTEST) && Number.isInteger(beats) && isNumber(beats, 1, MOST_BEATS) && BEAT_UNITS.includes(beatUnit);
}

function isTrack({ name, color, volume, pan, height }) {
	return typeof name === "string" && Boolean(TRACK_COLORS[color]) && isNumber(volume, -Infinity, LOUDEST) && isNumber(pan, -100, 100) &&
		isOptional(height, (height) => isNumber(height, SMALLEST_TRACK, TALLEST_TRACK));
}

// Changes to how a clip sounds, apart from its notes and fades
function hasSound({ volume, pan, pitch, formants, reversed, blend, window }) {
	return isNumber(volume, -Infinity, LOUDEST) && isNumber(pan, -100, 100) && [pitch, formants].every((ratio) => isNumber(ratio ?? 1, 1 / WIDEST_SHIFT, WIDEST_SHIFT)) &&
		[undefined, true].includes(reversed) && [undefined, false].includes(blend) && isOptional(window, (window) => windowNames.includes(window));
}

function hasNotes({ notes, noteEdges, soundEdges }) {
	return isOptional(notes, (notes) => areChanges(notes, WIDEST_SHIFT)) && isOptional(noteEdges, areEdges) &&
		isOptional(soundEdges, (edges) => Array.isArray(edges) && edges.every(({ at, time, gap }) => isNumber(at, 0) && isNumber(time, 0) && typeof gap === "boolean"));
}

function hasFades({ fadeIn, fadeOut, lead, tail, fadeInMiddle, fadeOutMiddle }) {
	return [fadeIn, fadeOut, lead, tail].every((length) => isOptional(length, (length) => isNumber(length, 0))) &&
		[fadeInMiddle, fadeOutMiddle].every((middle) => isOptional(middle, (middle) => isNumber(middle, LOWEST_MIDDLE, HIGHEST_MIDDLE)));
}

// A clip can't play past the end of its recording, so this needs its group to exist
function hasTiming(clip, state) {
	const stretch = getStretch(clip);
	return isNumber(clip.start) && isNumber(clip.offset, 0) && isNumber(stretch, SHORTEST_STRETCH, LONGEST_STRETCH) &&
		isNumber(clip.duration, MIN_DURATION / 2, (getContentLength(state, clip) - clip.offset + 1e-6) * stretch);
}

// If everything a clip refers to exists. The groups are a Map by ID, and the others are Sets of IDs
function hasReferences({ group, track, kind, link, sentence, parts }, { groups, tracks, sentences, nextId }) {
	return groups.has(group) && tracks.has(track) && isOptional(kind, (kind) => KINDS.includes(kind) && groups.get(group).files[kind]) &&
		isOptional(link, (link) => Number.isInteger(link) && isNumber(link, 1, nextId - 1)) &&
		isOptional(sentence, (sentence) => sentences.has(sentence) && Array.isArray(parts) && parts.length > 0 && parts.every(Number.isInteger));
}

function check(state, files) {
	const lists = [state.groups, state.tracks, state.clips, state.sentences];
	if (!lists.every(Array.isArray)) return false;
	const { nextId } = state;
	const ids = lists.flat().map((item) => item.id);
	const existing = {
		groups: new Map(state.groups.map((group) => [group.id, group])),
		tracks: new Set(state.tracks.map((track) => track.id)),
		sentences: new Set(state.sentences.map((sentence) => sentence.id)),
		nextId: nextId
	};
	return hasTempo(state) && isOptional(state.tuning, isTuning) &&
		isNumber(nextId) && ids.every((id) => isNumber(id, 1, nextId - 1)) && new Set(ids).size === ids.length &&
		state.groups.every((group) => isGroup(group, files)) && state.sentences.every(isSentence) && state.tracks.every(isTrack) &&
		state.clips.every((clip) => hasReferences(clip, existing) && hasTiming(clip, state) && hasSound(clip) && hasNotes(clip) && hasFades(clip)) &&
		validBoundaries(state.clips, nextId);
}

// Returns the state, the folders, and a Map of file IDs to { kind, path, name, duration, tiers, importedTiers, detection }. Only transcripts have tiers,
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
		if (!check(project.state, project.files) || !areFolders(project.folders ?? [], project.files)) throw new Error("something is wrong");
	} catch (error) {
		throw new Error("it's damaged");
	}
	const { state, files, folders = [] } = project;
	const used = new Set([...state.groups, ...folders.flatMap(({ recordings }) => recordings)].flatMap((item) => Object.values(item.files)));
	return { state: state, folders: folders.map(cleanFolder), files: new Map(Object.keys(files).filter((id) => used.has(id)).map((id) => [id, files[id].kind === "transcript" ? { importedTiers: files[id].tiers, ...files[id] } : files[id]])) };
}
