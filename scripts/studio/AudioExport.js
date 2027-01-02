// Render the same mix as playback, without looping or the metronome.
import { createInterpolator, resampleBlock } from "../audio/Resample.js";
import { SILENT } from "./Clips.js";
import { findEdges, findFades, getReach } from "./Crossfades.js";
import { isSilenced, scheduleClips } from "./Engine.js";
import { flacHeader, mostFlacSize } from "./Flac.js";
import { getClipFiles } from "./Recordings.js";
import { findRuns } from "./Shifter.js";
import { encodeSamples, wavHeader } from "./Wav.js";

export function planAudio(state, library, { start, end, rate, outputRate, depth, quality, mode = "stereo", format = "wav", bitrate }) {
	const first = Math.round(start * rate);
	const frames = Math.round(end * rate) - first;
	const length = Math.round(frames * outputRate / rate);
	if (length < 1) throw new Error("The time range is too short");
	const count = mode === "stereo" ? 2 : 1;
	const isFloat = depth === 32;
	let header = null;
	let size;
	if (format === "wav") {
		header = wavHeader(count, length, outputRate, isFloat);
		size = header.byteLength + length * count * (isFloat ? 4 : 2);
	} else if (format === "flac") {
		header = flacHeader(count, length, outputRate, depth);
		size = mostFlacSize(count, length, depth);
	} else {
		// MPEG-1 Layer III uses 1152 samples per frame, plus encoder delay and padding.
		size = Math.ceil(length / 1152 + 1) * 144 * bitrate * 1000 / outputRate;
	}
	const tracks = new Set(state.tracks.filter((track) => !isSilenced(state, track) && track.volume > SILENT).map((track) => track.id));
	const files = new Set();
	const edges = findEdges(findFades(state));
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
		return true;
	});
	if (!clips.length) throw new Error("There's nothing to hear in this range");
	return { state: { ...state, clips }, files, format, bitrate, header, size, first, frames, length, rate, outputRate, depth, isFloat, quality, mode };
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
		for await (const channels of blocks) yield encodeSamples(channels, plan.isFloat);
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
