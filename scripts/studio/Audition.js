// Writes sessions for Adobe Audition, which are XML. Everything about how Audition treats them was measured with Audition 2025, see "Exporting to Audition" in docs/studio.md

import { getSourceEnd, TRACK_COLORS } from "./Clips.js";
import { gainFromDecibels } from "./Engine.js";

const MASTER_ID = 10000;

/* Pitch. Audition has one for each clip */

// How much the notes of a clip were shifted by, as a ratio. If most of it was changed, that's the note which lasts the longest
function getNoteShift(clip) {
	const [from, to] = [clip.offset, getSourceEnd(clip)];
	const parts = (clip.notes || []).map(({ start, end, shift }) => ({ shift, length: Math.max(0, Math.min(end, to) - Math.max(start, from)) }));
	if (parts.reduce((total, { length }) => total + length, 0) < (to - from) / 2) return 1;
	return parts.reduce((longest, part) => part.length > longest.length ? part : longest).shift;
}

// If a clip has changes which Audition doesn't, so they're only kept by baking
function needsBaking({ notes, formants, noteEdges }) {
	return Boolean(notes || formants !== undefined || (noteEdges && noteEdges.slides));
}

/* Volume and pan */

// Audition turns one side down by another curve, and turns the other up to keep the power the same. This finds the pan which turns it down by as much as ours does, and
// the gain which undoes the rest. The gain can't be seen in Audition, so the volumes are the same as here
export function convertPan(pan) {
	const side = Math.cos(Math.abs(pan) / 100 * Math.PI / 2);
	return { pan: Math.sign(pan) * (1 - side) * 100, gain: Math.hypot(1, side) / Math.SQRT2 };
}

const MIDDLE_GAIN = Math.SQRT2; // Tracks are also 3 dB quieter, even in the middle. The master track undoes that for all of them

const LOUDEST_FADER = Math.pow(10, 15 / 20); // Anything above this has to be in the hidden gain

function createMixer(prefix, volume, pan, isMuted, extra = 1) {
	const gain = gainFromDecibels(volume);
	const shown = Math.min(gain, LOUDEST_FADER);
	const converted = convertPan(pan);
	const fixed = converted.gain * extra * (shown > 0 ? gain / shown : 1);
	return [
		createElement("component", { componentID: "Audition.Fader", id: prefix === "clip" ? "clipGain" : "trackFader", name: "volume", powered: true }, [
			createElement("parameter", { index: 0, name: "volume", parameterValue: shown }),
			createElement("parameter", { index: 1, name: "static gain", parameterValue: fixed })
		]),
		createElement("component", { componentID: "Audition.Mute", id: `${prefix}Mute`, name: "Mute", powered: true }, [
			createElement("parameter", { index: 0, parameterValue: 0 }),
			createElement("parameter", { index: 1, name: "mute", parameterValue: isMuted ? 1 : 0 })
		]),
		createElement("component", { componentID: "Audition.StereoPanner", id: `${prefix}Pan`, name: "StereoPanner", powered: true }, [
			createElement("parameter", { index: 0, name: "Pan", parameterValue: converted.pan })
		])
	];
}

/* Fades */

// How loud Audition's "cosine" fades are halfway through, by their shape. 0 is the same curve as ours. They're only whole numbers
const SHAPES = [[-100, 0], [-70, 0.0024], [-50, 0.0304], [-40, 0.074], [-30, 0.1474], [-20, 0.25], [-15, 0.3096], [-10, 0.3724], [-5, 0.4364], [0, 0.5],
	[5, 0.5613], [10, 0.6191], [15, 0.6726], [20, 0.721], [30, 0.8021], [40, 0.8632], [50, 0.9073], [70, 0.9594], [90, 0.9829], [100, 1]];

export function findShape(middle) {
	const next = Math.max(1, SHAPES.findIndex(([, loudness]) => loudness >= middle));
	const [[first, low], [last, high]] = [SHAPES[next - 1], SHAPES[next]];
	return Math.round(first + (last - first) * (middle - low) / (high - low));
}

function createFade(name, start, end, middle) {
	return createElement(name, { crossFadeLinkType: "linkedAsymmetric", startPoint: start, endPoint: end, shape: findShape(middle), type: "cosine" });
}

/* XML */

function escape(value) {
	return String(value).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, "").replace(/[&<>"']/g, (letter) => `&#${letter.charCodeAt(0)};`);
}

function createElement(name, attributes, children = []) {
	const start = `<${name}${Object.entries(attributes).map(([key, value]) => ` ${key}="${escape(value)}"`).join("")}`;
	return children.length > 0 ? `${start}>\n${children.join("\n").replace(/^/gm, "\t")}\n</${name}>` : `${start}/>`;
}

function createName(name) {
	return `<name>${escape(name)}</name>`;
}

// Audition has any colour, as degrees
function getHue(color) {
	const [red, green, blue] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
	const most = Math.max(red, green, blue);
	const range = most - Math.min(red, green, blue);
	const sixth = most === red ? (green - blue) / range : most === green ? 2 + (blue - red) / range : 4 + (red - green) / range;
	return Math.round(sixth * 60 + 360) % 360;
}

function createTrack(kind, { id, index, name, hue, volume, pan, isMuted, isSolo }, output, clips) {
	return createElement(kind, { automationLaneOpenState: false, id, index, select: false, visible: true }, [
		createElement("trackParameters", { trackHeight: 98, trackHue: hue, trackMinimized: false }, [createName(name)]),
		createElement("trackAudioParameters", { audioChannelType: "stereo", automationMode: 1, monitoring: false, recordArmed: false, solo: isSolo, soloSafe: kind === "masterTrack" }, [
			createElement("trackOutput", output),
			createElement("trackInput", { inputID: kind === "masterTrack" ? -1 : 1 }),
			...createMixer("track", volume, pan, isMuted, kind === "masterTrack" ? MIDDLE_GAIN : 1)
		]),
		...clips
	]);
}

/* Putting it together */

function createClip({ clip, title, sound, start, length, source, ratio, semitones, isBaked, fadeIn, fadeOut }, id) {
	return createElement("audioClip", {
		clipAutoCrossfade: false, crossFadeHeadClipID: -1, crossFadeTailClipID: -1, startPoint: start, endPoint: start + length, sourceInPoint: source, sourceOutPoint: source + length,
		fileID: sound, hue: -1, id, lockedInTime: false, looped: false, name: title, offline: false, select: false, zOrder: id
	}, [
		...createMixer("clip", clip.volume, clip.pan, false),
		...(fadeIn ? [createFade("fadeIn", 0, fadeIn.length, fadeIn.middle)] : []),
		...(fadeOut ? [createFade("fadeOut", length - fadeOut.length, length, fadeOut.middle)] : []),
		createElement("clipStretch", {
			adaptiveWindowSize: 37, pitchAdjustment: isBaked ? 0 : semitones + 12 * Math.log2(getNoteShift(clip)), preserveFormants: true,
			stretchMode: "realtime", stretchQuality: "high", stretchRatio: ratio, stretchType: "solo", transientSensitivity: 40
		})
	]);
}

function createXml({ name, rate, tracks, sounds, duration }) {
	const audio = tracks.map(({ track, clips }, i) => createTrack("audioTrack", {
		id: MASTER_ID + 1 + i, index: i + 1, name: track.name, hue: getHue(TRACK_COLORS[track.color].color), volume: track.volume, pan: track.pan, isMuted: track.muted, isSolo: track.solo
	}, { outputID: MASTER_ID, type: "trackID" }, clips.map((placed, id) => createClip(placed, id))));
	const master = createTrack("masterTrack", { id: MASTER_ID, index: tracks.length + 1, name: "Mix", hue: -1, volume: 0, pan: 0, isMuted: false, isSolo: false }, { outputID: 1, type: "hardwareOutput" }, []);
	const session = createElement("session", { appBuild: "23.1.0.75", appVersion: "23.1", audioChannelType: "stereo", bitDepth: 32, duration, sampleRate: rate }, [
		createName(`${name}.sesx`),
		createElement("tracks", {}, [...audio, master]),
		createElement("sessionState", { ctiPosition: 0, smpteStart: 0 }, [
			// Otherwise it only plays the clip on top where they overlap
			createElement("mixingOptionState", { defaultPanModeLogarithmic: false, panPower: -3, playOverlappingClips: true })
		])
	]);
	const files = createElement("files", {}, sounds.map(({ path }, id) => createElement("file", { id, relativePath: path })));
	return `<?xml version="1.0" encoding="UTF-8" standalone="no" ?>\n<!DOCTYPE sesx>\n${createElement("sesx", { version: "1.9" }, [session, files])}\n`;
}

export const audition = {
	id: "audition", name: "Adobe Audition", extension: ".sesx", canReverse: false, hasPitchCurves: false, create: createXml, needsBaking,
	pitchHint: "Audition has one pitch for each clip, so notes are only kept exactly by baking",
	getWarning: (clips) => `Audition has one pitch for each clip, so changes to notes and formants in ${clips} won't be exact. Bake to keep them`
};
