// Render the same mix as playback, without looping or the metronome.
import { createInterpolator, resampleBlock } from "../audio/Resample.js";
import { encodeInBrowser, isBrowserFormat } from "./BrowserEncoder.js";
import { SILENT } from "./Clips.js";
import { findEdges, findFades, getReach } from "./Crossfades.js";
import { isSilenced, scheduleClips } from "./Engine.js";
import { flacHeader, mostFlacSize } from "./Flac.js";
import { cleanName, takeName } from "./PresetExport.js";
import { getClipFiles } from "./Recordings.js";
import { getTitle } from "./Sentences.js";
import { findRuns } from "./Shifter.js";
import { encodeSamples, wavHeader, wavPadding } from "./Wav.js";

const LONGEST_NAME = 80; // Letters of what a clip says, as some systems can't have long file names

// Everything which can be heard between two times, as { clips, files, start, end }, where the files are from the library and the times are when the sound starts and ends
function findAudible(state, library, start, end) {
	const tracks = new Set(state.tracks.filter((track) => !isSilenced(state, track) && track.volume > SILENT).map((track) => track.id));
	const files = new Set();
	const edges = findEdges(findFades(state));
	let [first, last] = [Infinity, -Infinity];
	const clips = state.clips.filter((clip) => {
		const reach = getReach(clip, edges);
		if (!tracks.has(clip.track) || clip.volume <= SILENT || reach.start >= end || reach.end <= start) return false;
		const { audio } = getClipFiles(state, clip);
		if (!audio) return false;
		const file = library.get(audio);
		if (!file || (!file.buffer && (!file.blob || file.status !== "ready"))) {
			throw new Error(`${file?.name || "Some audio"} isn't loaded. Locate it or mute its track`);
		}
		files.add(file);
		[first, last] = [Math.min(first, reach.start), Math.max(last, reach.end)];
		return true;
	});
	if (!clips.length) throw new Error("There's nothing to hear in this range");
	return { clips, files, start: Math.max(start, first), end: Math.min(end, last) };
}

export function planAudio(state, library, { start, end, rate, outputRate, depth, quality, mode = "stereo", format = "wav", bitrate }) {
	const first = Math.round(start * rate);
	const frames = Math.round(end * rate) - first;
	const length = Math.round(frames * outputRate / rate);
	if (length < 1) throw new Error("The time range is too short");
	const count = mode === "stereo" ? 2 : 1;
	let header = null;
	let size;
	if (format === "wav") {
		header = wavHeader(count, length, outputRate, depth);
		size = header.byteLength + length * count * depth / 8 + wavPadding(count, length, depth).length;
	} else if (format === "flac") {
		header = flacHeader(count, length, outputRate, depth);
		size = mostFlacSize(count, length, depth);
	} else if (format === "mp3") {
		// MPEG-1 Layer III uses 1152 samples per frame, plus encoder delay and padding.
		size = Math.ceil(length / 1152 + 1) * 144 * bitrate * 1000 / outputRate;
	} else {
		size = length / outputRate * bitrate * 1000 / 8;
	}
	const { clips, files } = findAudible(state, library, start, end);
	return { state: { ...state, clips }, files, format, bitrate, header, size, first, frames, length, rate, outputRate, depth, quality, mode };
}

// The clips which go in each file, as { title, clips }, in order. All of a sentence goes together, as it can have hundreds
function findParts(state, clips, split, getClipTitle) {
	if (split === "tracks") return state.tracks.map((track) => ({ title: track.name, clips: clips.filter((clip) => clip.track === track.id) })).filter((part) => part.clips.length > 0);
	const sentences = new Map(state.sentences.map((sentence) => [sentence.id, sentence]));
	const parts = new Map(); // By sentence, or clips by themselves
	for (const clip of [...clips].sort((a, b) => a.start - b.start)) {
		const key = sentences.get(clip.sentence) || clip;
		if (parts.has(key)) parts.get(key).push(clip);
		else parts.set(key, [clip]);
	}
	return [...parts].map(([key, own]) => ({ title: (key !== own[0] && getTitle({ clips: own }, key)) || getClipTitle(own[0]), clips: own }));
}

// Plans each file to export, as { blank, parts }, where the parts are { name, plan }. Blank is how long there's nothing before the first sound.
// The split is "mix" for one file, "tracks", or "clips". Tracks all start and end together, so they line up in other software. Clips only have their own sound.
// With trims, none of them have the blank part. getClipTitle gives what to call a clip, and the other options are planAudio's
export function planExport(state, library, { split = "mix", trims = false, name, getClipTitle = () => "", ...options }) {
	const { start, end, format = "wav" } = options;
	const heard = findAudible(state, library, start, end);
	const blank = heard.start - start;
	const from = trims ? heard.start : start;
	const taken = new Set();
	const plan = (title, state, start, end) => ({ name: takeName(taken, cleanName(title), `.${format}`), plan: planAudio(state, library, { ...options, start, end }) });
	if (split === "mix") return { blank, parts: [plan(name, state, from, end)] };
	return { blank, parts: findParts(state, heard.clips, split, getClipTitle).map(({ title, clips }) => {
		const own = { ...state, clips };
		if (split === "tracks") return plan(`${name} - ${title}`, own, from, end);
		const reach = findAudible(own, library, start, end);
		return plan(title.slice(0, LONGEST_NAME), own, reach.start, reach.end);
	}) };
}

// Keep the stereo pan and gain calculations intact, then fold down the finished mix.
function outputChannels(mix, mode) {
	if (mode === "right") return [mix.getChannelData(1)];
	const left = mix.getChannelData(0);
	if (mode === "left") return [left];
	const right = mix.getChannelData(1);
	if (mode === "stereo") return [left, right];
	for (let i = 0; i < left.length; i++) left[i] = (left[i] + right[i]) * 0.5;
	return [left];
}

export async function* renderAudio(plan, library, signal, onProgress = () => {}) {
	signal.throwIfAborted();
	const { state } = plan;
	const sounds = findRuns(state).size > 0 ? await library.shifter.prepare(state, signal, plan.quality) : new Map();
	if (findFades(state).length > 0) await library.crossfades.prepare(state, signal);
	const blocks = renderMix(plan, library, sounds, signal, onProgress);
	if (plan.header) yield plan.header;
	if (plan.format === "wav") {
		for await (const channels of blocks) yield encodeSamples(channels, plan.depth);
		const padding = wavPadding(plan.mode === "stereo" ? 2 : 1, plan.length, plan.depth);
		if (padding.length) yield padding;
	} else if (isBrowserFormat(plan.format)) {
		yield* encodeInBrowser(plan, blocks);
	} else {
		yield* encodeInWorker(plan, blocks, signal);
	}
	signal.throwIfAborted();
	onProgress(1);
}

// Keep one encoder alive across blocks and wait for each write before requesting more.
async function* encodeInWorker({ format, outputRate, bitrate, depth }, blocks, signal) {
	let worker;
	function encode(channels) {
		signal.throwIfAborted();
		if (!worker) worker = new Worker(new URL(format === "mp3" ? "./Mp3Worker.js" : "./FlacWorker.js", import.meta.url), { type: "module" });
		let abort;
		return new Promise((resolve, reject) => {
			worker.onmessage = (event) => resolve(event.data);
			worker.onerror = (event) => reject(new Error(event.message || `the ${format.toUpperCase()} encoder couldn't be loaded`));
			abort = () => reject(signal.reason);
			signal.addEventListener("abort", abort);
			worker.postMessage({ channels, outputRate, bitrate, depth }, channels.map((channel) => channel.buffer));
		}).finally(() => signal.removeEventListener("abort", abort));
	}
	try {
		for await (const channels of blocks) yield await encode(channels);
		yield await encode([]);
	} finally {
		worker?.terminate();
	}
}

// Limit temporary buffers to a few seconds. Each chunk begins at an absolute output frame.
async function* renderMix(plan, library, sounds, signal, onProgress) {
	const { state, first, frames, length, rate, outputRate, quality } = plan;
	const speed = rate / outputRate;
	const interpolator = rate === outputRate ? null : createInterpolator(quality, speed);
	const padding = interpolator ? interpolator.reach || 2 : 0;
	const block = 5 * outputRate;
	for (let offset = 0; offset < length; offset += block) {
		signal.throwIfAborted();
		onProgress(offset / length);
		const count = Math.min(block, length - offset);
		const from = Math.max(0, Math.floor(offset * speed) - padding);
		const until = Math.min(frames, Math.ceil((offset + count) * speed) + padding);
		const context = new OfflineAudioContext(2, until - from, rate);
		scheduleClips(context, state, library, (first + from) / rate, 0, (first + until) / rate, undefined, (clip) => sounds.get(clip.id), quality);
		const mix = await context.startRendering();
		signal.throwIfAborted();
		yield outputChannels(mix, plan.mode).map((samples) => {
			return interpolator ? resampleBlock(samples, interpolator, speed, from, offset, count) : samples;
		});
	}
}
