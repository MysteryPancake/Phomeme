// Reads and writes sessions as .phomeme files, which are JSON. They refer to audio files by their paths, and don't contain them.
// Transcripts are small and can't be recognised by their length, so they're included

import { MIN_DURATION, SMALLEST_TRACK, TALLEST_TRACK, TRACK_COLORS } from "./Clips.js";
import { areTiers } from "./Transcripts.js";

export function createProjectFile(state, library) {
	// Files whose clips were all deleted aren't needed any more, so they shouldn't be reported missing later
	const used = new Set(state.clips.map((clip) => clip.group));
	const groups = state.groups.filter((group) => used.has(group.id));
	const audio = {};
	for (const group of groups) {
		const { path, duration, tiers } = library.get(group.audio);
		audio[group.audio] = { path: path, duration: duration, tiers: tiers };
	}
	const json = JSON.stringify({ format: "phomeme", audio: audio, state: { ...state, groups: groups } }, null, "\t");
	return new Blob([json], { type: "application/json" });
}

function isNumber(value, low = -Infinity, high = Infinity) {
	return Number.isFinite(value) && value >= low && value <= high;
}

// Files can be edited by hand or damaged, so find problems now instead of breaking later
function check(state, audio) {
	const lists = [state.groups, state.tracks, state.clips];
	if (!lists.every(Array.isArray)) return false;
	const ids = lists.flat().map((item) => item.id);
	const groups = new Map(state.groups.map((group) => [group.id, group]));
	const tracks = new Set(state.tracks.map((track) => track.id));
	return isNumber(state.nextId) && ids.every((id) => isNumber(id, 1, state.nextId - 1)) && new Set(ids).size === ids.length &&
		state.groups.every((group) => typeof group.name === "string" && audio[group.audio] && typeof audio[group.audio].path === "string" && isNumber(audio[group.audio].duration, 0) && areTiers(audio[group.audio].tiers || []) && isNumber(group.duration, 0)) &&
		state.tracks.every((track) => typeof track.name === "string" && Boolean(TRACK_COLORS[track.color]) && isNumber(track.volume) && isNumber(track.pan, -100, 100) && (track.height === undefined || isNumber(track.height, SMALLEST_TRACK, TALLEST_TRACK))) &&
		state.clips.every(function(clip) {
			const group = groups.get(clip.group);
			return group && tracks.has(clip.track) && isNumber(clip.start) && isNumber(clip.offset, 0) && isNumber(clip.volume) && isNumber(clip.pan, -100, 100) && [undefined, true].includes(clip.reversed) &&
				isNumber(clip.duration, MIN_DURATION / 2, group.duration - clip.offset + 1e-6);
		});
}

// Returns the state, and a Map of audio IDs to { path, duration, tiers }. The first two are how to recognise the files
export async function readProjectFile(blob) {
	let project = null;
	try {
		project = JSON.parse(await blob.text());
	} catch (error) {
		// It isn't JSON
	}
	if (!project || project.format !== "phomeme") throw new Error("it isn't a Phomeme session");
	if (!project.state || !project.audio || !check(project.state, project.audio)) throw new Error("it's damaged");
	return { state: project.state, audio: new Map(project.state.groups.map(({ audio }) => [audio, { tiers: [], ...project.audio[audio] }])) };
}
