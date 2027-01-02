// Exports sessions for other audio software, as a project file and a folder of WAVs. This works out where everything goes, and each format only has to write it down.
//
// A format is { id, name, extension, canReverse, hasPitchCurves, needsBaking, create, pitchHint, getWarning }. canReverse is if it can play recordings backwards by itself, and hasPitchCurves is if the pitch can change
// inside a clip. needsBaking(clip) gives if it has changes which the format can't keep, and create gets a plan from planSession and returns the text of the file.
// The last two are for SessionExportWindow.js: what to say about pitch, and about clips which need baking, which gets text like "2 clips"

import { clipEnd, getSourceEnd, getStretch, isShifted, removeExtension, SILENT, toRecordingTime } from "./Clips.js";
import { findEdges, findFades, findPops, getClipSound, getNaturalMiddle, getSoftened, USUAL_MATCH } from "./Crossfades.js";
import { createMove, createShift } from "./Notes.js";
import { cleanName, takeName, writeBlob } from "./PresetExport.js";
import { getClipFiles } from "./Recordings.js";
import { findRuns } from "./Shifter.js";
import { createWav } from "./Wav.js";

const QUALITY = "sinc64"; // For baking. The same as what exporting audio starts with
const CURVE_STEP = 0.005; // Seconds between the pitches which are measured for a curve
const CURVE_ERROR = 0.02; // Semitones a curve can be off by, so it doesn't need a point for every step

// What can be left out. Baking uses our own pitch and stretch instead of the other software's, which can't be changed there afterwards
export const exportDefaults = { pitch: true, stretch: true, fades: true, mix: true, bakes: false };

/* What to export */

// Takes out everything which isn't wanted
function simplify(state, options) {
	const clips = state.clips.filter((clip) => getClipFiles(state, clip).audio).map((original) => {
		const clip = { ...original };
		if (!options.pitch) {
			for (const name of ["pitch", "notes", "formants", "noteEdges"]) delete clip[name];
		}
		if (!options.stretch && clip.stretch !== undefined) {
			// It starts at the same time and sound, and can't reach the next clip
			const sourceEnd = getSourceEnd(clip);
			delete clip.stretch;
			clip.duration = Math.min(clip.duration, sourceEnd - clip.offset);
			if (clip.reversed) clip.offset = sourceEnd - clip.duration;
		}
		if (!options.mix) Object.assign(clip, { volume: clip.volume <= SILENT ? clip.volume : 0, pan: 0 });
		return clip;
	});
	const tracks = options.mix ? state.tracks : state.tracks.map((track) => ({ ...track, volume: 0, pan: 0 }));
	return { ...state, clips, tracks };
}

// The audio files which a session needs, from the library
export function getExportFiles(state, library) {
	const files = new Set(state.clips.map((clip) => getClipFiles(state, clip).audio).filter(Boolean).map((id) => library.get(id)));
	for (const file of files) {
		if (!file || (!file.buffer && (!file.blob || file.status !== "ready"))) throw new Error(`${file?.name || "Some audio"} isn't loaded. Locate it or delete its clips`);
	}
	if (files.size === 0) throw new Error("There's no audio to export");
	return files;
}

/* Fades */

// How loud a clip is halfway through a fade. Our crossfades choose that from how alike both sides are, which isn't measured here
function getMiddle(fade, isStart) {
	const isBoth = fade.first && fade.second;
	const middle = fade.middle ?? getNaturalMiddle(isBoth ? USUAL_MATCH : null);
	// For two clips it's the volume of the second. The first has whatever keeps the total the same
	if (isStart || !isBoth || fade.middle === undefined) return middle;
	return Math.max(0, Math.sqrt(Math.max(0, 1 - middle * middle * (1 - USUAL_MATCH * USUAL_MATCH))) - middle * USUAL_MATCH);
}

/* Pitch */

// The pitch of a recording at a time, from the peaks on both sides
function createReader({ times, pitches }) {
	let next = 0;
	return function(time) {
		while (next < times.length && times[next] < time) next++;
		while (next > 0 && times[next - 1] >= time) next--;
		if (next === 0) return pitches[0];
		if (next === times.length) return pitches[next - 1];
		return pitches[next - 1] + (pitches[next] - pitches[next - 1]) * (time - times[next - 1]) / (times[next] - times[next - 1]);
	};
}

// Leaves out points which are on the line between others
function straighten(points) {
	const kept = [points[0]];
	const add = (first, last) => {
		let [furthest, most] = [-1, CURVE_ERROR];
		const [a, b] = [points[first], points[last]];
		for (let i = first + 1; i < last; i++) {
			const { time, semitones } = points[i];
			const miss = Math.abs(semitones - a.semitones - (b.semitones - a.semitones) * (time - a.time) / (b.time - a.time));
			if (miss > most) [furthest, most] = [i, miss];
		}
		if (furthest >= 0) {
			add(first, furthest);
			add(furthest, last);
		} else {
			kept.push(b);
		}
	};
	if (points.length > 1) add(0, points.length - 1);
	return kept;
}

// How much the notes of a clip change its pitch over time, as a list of { time, semitones } between two times in the project. Null if nothing does.
// Only some changes depend on the pitch in the recording, so it isn't searched for the rest
async function findCurve(clip, file, library, start, end) {
	const slides = clip.noteEdges && clip.noteEdges.slides;
	if (!clip.notes && !slides) return null;
	const [getMove, getShift] = [createMove(slides), createShift(clip.notes)];
	const [from, to] = [start, end].map((time) => toRecordingTime(clip, time)).sort((a, b) => a - b);
	let getPitch = () => 1;
	if ((clip.notes || []).some(({ drift, glide }) => drift !== undefined || glide)) {
		const found = await library.shifter.voices.run("pitch", file, Math.max(0, from), to);
		if (found.times.length > 0) getPitch = createReader(found);
	}
	const count = Math.max(1, Math.ceil((end - start) / CURVE_STEP));
	const points = Array.from({ length: count + 1 }, (_, i) => {
		const time = start + (end - start) * i / count;
		const recorded = toRecordingTime(clip, time);
		const move = getMove(recorded);
		return { time, semitones: 12 * Math.log2(move * getShift(recorded, getPitch(recorded) * move)) };
	});
	return straighten(points);
}

/* Sounds */

// Gives each sound a WAV, with names which aren't taken
class Sounds {
	constructor(folder) {
		this.folder = folder;
		this.items = []; // { buffer, isBackwards, path, name }
		this.taken = new Set();
	}

	// Returns its number
	add(buffer, isBackwards, title) {
		const found = this.items.findIndex((item) => item.buffer === buffer && item.isBackwards === isBackwards);
		if (found >= 0) return found;
		const name = takeName(this.taken, cleanName(title).slice(0, 80).trim(), ".wav");
		return this.items.push({ buffer, isBackwards, name, path: `${this.folder}/${name}` }) - 1;
	}
}

/* Putting it together */

// Where a clip is heard, and where that is in its sound, in samples. The source is in stretched time, and counts from the end if it's backwards.
// Anything baked is an ordinary clip, as its run already has the rest
function placeClip(clip, edges, run, buffer, rate) {
	const { before, after } = edges.get(clip.id) || {};
	const [start, end] = [before ? before.start : clip.start, after ? after.end : clipEnd(clip)].map((time) => Math.round(time * rate));
	const offset = start - Math.round(clip.start * rate);
	if (run || !isShifted(clip)) {
		const { position, isBackwards = false } = getClipSound(clip, run, buffer, rate);
		return { start, end, source: position + offset, available: buffer.length, ratio: 1, isBackwards };
	}
	const ratio = getStretch(clip);
	const time = toRecordingTime(clip, clip.start + offset / rate);
	const source = Math.round((clip.reversed ? buffer.length / rate - time : time) * ratio * rate);
	return { start, end, source, available: Math.round(buffer.length * ratio), ratio, isBackwards: Boolean(clip.reversed) };
}

// Everything a format needs, as { name, rate, state, tracks, sounds, duration }. Each track is { track, clips }, and the clips are
// { clip, title, sound, isBackwards, start, length, source, ratio, semitones, isBaked, curve, fadeIn, fadeOut }, see placeClip. The sound is its number. The semitones are for the whole clip, and the
// curve adds to them, see findCurve. Fades are { length, middle }, or null. Lengths are in samples.
// Every file has to have its buffer already. getTitle gives what a clip says, which can be empty
async function planSession(format, original, library, { name, rate, options = exportDefaults, getTitle = () => "", signal }) {
	const state = simplify(original, options);
	if (state.clips.length === 0) throw new Error("There's no audio to export");
	const runs = options.bakes ? findRuns(state) : new Map();
	const baked = runs.size > 0 ? await library.shifter.prepare(state, signal, QUALITY) : new Map();
	const edges = findEdges(options.fades ? findFades(state) : []);
	const pops = options.fades && library.softensCuts ? findPops(state, edges) : new Map();
	const sounds = new Sounds(getSoundFolder(name));
	const tracks = new Map(state.tracks.map((track) => [track.id, { track, clips: [] }]));
	const originals = new Map(original.clips.map((clip) => [clip.id, clip]));
	let duration = 0;
	for (const clip of [...state.clips].sort((a, b) => a.start - b.start)) {
		signal.throwIfAborted();
		const file = library.get(getClipFiles(state, clip).audio);
		const run = runs.get(clip.id);
		const buffer = baked.get(clip.id) || file.buffer;
		const { start: placed, end, source: from, available, ratio, isBackwards } = placeClip(clip, edges, run, buffer, rate);
		// A located file can be shorter than the original
		const skipped = Math.max(0, -from);
		const [start, source] = [placed + skipped, from + skipped];
		const length = Math.min(end - start, available - source);
		if (length <= 0) continue;
		const fileName = removeExtension(file.name);
		const title = getTitle(originals.get(clip.id)) || fileName;
		const needsCopy = isBackwards && !format.canReverse;
		const { before, after } = edges.get(clip.id) || {};
		const pop = pops.get(clip.id) || {};
		const softened = getSoftened(length, rate);
		const createFade = (fade, size, isStart) => {
			if (fade) return size > 0 ? { length: Math.min(length, size), middle: getMiddle(fade, isStart) } : null;
			return pop[isStart ? "start" : "end"] && softened > 0 ? { length: softened, middle: 0.5 } : null;
		};
		tracks.get(clip.track).clips.push({
			clip, title, start, length, source, ratio, isBackwards, isBaked: Boolean(run),
			sound: sounds.add(buffer, needsCopy, run ? `${title} baked` : needsCopy ? `${fileName} reversed` : fileName),
			semitones: run ? 0 : 12 * Math.log2(clip.pitch ?? 1),
			curve: run || !format.hasPitchCurves ? null : await findCurve(clip, file, library, start / rate, (start + length) / rate),
			fadeIn: createFade(before, before && Math.round(before.end * rate) - start, true),
			fadeOut: createFade(after, after && start + length - Math.round(after.start * rate), false)
		});
		duration = Math.max(duration, start + length);
	}
	return { name, rate, state, tracks: [...tracks.values()], sounds: sounds.items, duration };
}

// Returns { text, sounds }, which are for writeSession. The options are planSession's
export async function buildExport(format, state, library, options) {
	const plan = await planSession(format, state, library, options);
	return { text: format.create(plan), sounds: plan.sounds };
}

/* Writing */

function getSoundFolder(name) {
	return `${cleanName(name)} audio`;
}

function getFileName(format, name) {
	return cleanName(name) + format.extension;
}

function createSound({ buffer, isBackwards }, isFloat) {
	const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
	return createWav(isBackwards ? channels.map((samples) => samples.slice().reverse()) : channels, buffer.sampleRate, isFloat ? 32 : 16);
}

// If a folder already has a session with this name
export function hasSession(format, folder, name) {
	return folder.getFileHandle(getFileName(format, name)).then(() => true, () => false);
}

// The session is written last, so it never uses files which aren't there. Returns its name
export async function writeSession(format, folder, name, { text, sounds }, { isFloat = true, onProgress = () => {}, signal }) {
	const inside = await folder.getDirectoryHandle(getSoundFolder(name), { create: true });
	for (const [i, sound] of sounds.entries()) {
		signal.throwIfAborted();
		onProgress(i);
		await writeBlob(inside, sound.name, createSound(sound, isFloat));
	}
	signal.throwIfAborted();
	const fileName = getFileName(format, name);
	await writeBlob(folder, fileName, new Blob([text]));
	return fileName;
}
