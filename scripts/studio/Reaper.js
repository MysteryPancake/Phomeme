// Writes projects for REAPER, which are text. REAPER can play recordings backwards and change the pitch inside a clip, so it keeps almost everything without baking.
// Everything about how it treats them was measured with REAPER 7.86, see "Exporting to REAPER" in docs/studio.md

import { TRACK_COLORS } from "./Clips.js";
import { gainFromDecibels } from "./Engine.js";

const PITCH_MODE = 8 * 65536; // élastique Soloist, monophonic. It was much closer to ours than the others
const LINEAR = 0; // How envelopes get from one point to the next
const OWN_COLOR = 0x1000000; // Added to colours, or REAPER ignores them

/* Text */

// Nothing can be escaped, but there are three kinds of quotes
function quote(value) {
	const text = String(value).replace(/[\x00-\x1f\x7f]+/g, " ");
	const mark = [`"`, "'", "`"].find((mark) => !text.includes(mark));
	return mark ? mark + text + mark : `\`${text.replaceAll("`", "'")}\``;
}

// Very small numbers would be written like 1e-7
function write(value) {
	return typeof value === "number" ? String(Number(value.toFixed(12))) : value;
}

function createLine(...values) {
	return values.map(write).join(" ");
}

function createBlock(values, lines) {
	return `<${createLine(...values)}\n${lines.join("\n").replace(/^/gm, "  ")}\n>`;
}

/* Clips */

// REAPER turns the other side down in a straight line, and ours follows a cosine
export function convertReaperPan(pan) {
	return Math.sign(pan) * (1 - Math.cos(Math.abs(pan) / 100 * Math.PI / 2));
}

// How loud REAPER's S shaped fades are halfway through, by how much they're curved. 0 is nearly the same curve as ours. Less than half is the same the other way around
const CURVES = [[0, 0.5], [0.25, 0.5929], [0.5, 0.6809], [0.75, 0.7601], [1, 0.8278]];

export function findCurvature(middle) {
	const loudness = Math.min(CURVES.at(-1)[1], Math.max(middle, 1 - middle));
	const next = Math.max(1, CURVES.findIndex(([, value]) => value >= loudness));
	const [[first, low], [last, high]] = [CURVES[next - 1], CURVES[next]];
	return Math.sign(middle - 0.5) * (first + (last - first) * (loudness - low) / (high - low));
}

// Fading in gets louder with a negative curve, and fading out with a positive one
function createFade(name, fade, rate) {
	const [length, curve] = fade ? [fade.length / rate, findCurvature(fade.middle) * (name === "FADEIN" ? -1 : 1)] : [0, 0];
	return createLine(name, 5, length, 0, 5, 0, curve, curve);
}

function createSource({ buffer, path }, isBackwards) {
	const source = createBlock(["SOURCE", "WAVE"], [createLine("FILE", quote(path))]);
	return isBackwards ? createBlock(["SOURCE", "SECTION"], [createLine("LENGTH", buffer.duration), "MODE 3", "STARTPOS 0", "OVERLAP 0", source]) : source;
}

function createItem({ clip, title, sound, isBackwards, start, length, source, ratio, semitones, curve, fadeIn, fadeOut }, sounds, rate) {
	return createBlock(["ITEM"], [
		createLine("POSITION", start / rate),
		createLine("LENGTH", length / rate),
		"LOOP 0",
		createFade("FADEIN", fadeIn, rate),
		createFade("FADEOUT", fadeOut, rate),
		createLine("NAME", quote(title)),
		createLine("VOLPAN", gainFromDecibels(clip.volume), convertReaperPan(clip.pan), 1, -1),
		createLine("SOFFS", source / rate / ratio), // In the recording's own time
		createLine("PLAYRATE", 1 / ratio, 1, semitones, PITCH_MODE, 0, 0.0025),
		createSource(sounds[sound], isBackwards),
		// Its time starts from the clip, but runs at the speed of the recording
		...(curve ? [createBlock(["PITCHENV"], ["ACT 1 -1", "VIS 1 1 1", `DEFSHAPE ${LINEAR} -1 -1`, ...curve.map((point) => createLine("PT", (point.time - start / rate) / ratio, point.semitones, LINEAR))])] : [])
	]);
}

/* Putting it together */

function getColor(color) {
	const [red, green, blue] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
	return OWN_COLOR + blue * 65536 + green * 256 + red;
}

function createProject({ rate, state, tracks, sounds }) {
	return createBlock(["REAPER_PROJECT", 0.1, `"7.86/win64"`, Math.floor(Date.now() / 1000)], [
		"PANLAW 1", // Nothing is quieter in the middle
		"PANMODE 3",
		"PANLAWFLAGS 3",
		createLine("SAMPLERATE", rate, 0, 0),
		createLine("TEMPO", state.bpm, state.beats, state.beatUnit),
		"MASTER_VOLUME 1 0 -1 -1 1",
		...tracks.map(({ track, clips }) => createBlock(["TRACK"], [
			createLine("NAME", quote(track.name)),
			createLine("PEAKCOL", getColor(TRACK_COLORS[track.color].color)),
			createLine("VOLPAN", gainFromDecibels(track.volume), convertReaperPan(track.pan), -1, -1, 1),
			createLine("MUTESOLO", Number(Boolean(track.muted)), Number(Boolean(track.solo)), 0),
			...clips.map((placed) => createItem(placed, sounds, rate))
		]))
	]) + "\n";
}

export const reaper = {
	id: "reaper", name: "REAPER", extension: ".rpp", canReverse: true, hasPitchCurves: true, create: createProject,
	needsBaking: ({ formants }) => formants !== undefined,
	pitchHint: "Notes become a pitch envelope on each clip. Formants are only kept by baking",
	getWarning: (clips) => `REAPER can't shift formants by themselves, so they'd be lost in ${clips}. Bake to keep them`
};
