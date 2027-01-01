// Plays the same cuts with the studio's Video panel, with and without decoding ahead, and counts how often each shows the right picture

import { readTranscript } from "../../scripts/studio/Transcripts.js";
import { clipEnd, getEnd, toRecordingTime } from "../../scripts/studio/Clips.js";
import { VideoPanel } from "../../scripts/studio/VideoPanel.js";
import { VideoReader } from "../../scripts/studio/VideoReader.js";

const PRESET = "https://mysterypancake.github.io/Phomeme-Rosen/index.json";
const CUTS = 200;
const PAUSE = 1500; // Milliseconds to look at the first picture before playing
const GRACE = 0.05; // Seconds a picture can be late. Browsers report what's on screen slightly late, so this is fair to both
const SLOW = 34; // Milliseconds between screen updates

const getElement = (id) => document.getElementById(id);

// The same every time, so runs can be compared
function createRandom(seed = 1) {
	return (limit) => (seed = seed * 16807 % 2147483647) % limit;
}

function nextFrame() {
	return new Promise((resolve) => requestAnimationFrame(resolve));
}

// The time of every picture in a video, and the size. This reads all of it, which the Video panel never does
async function readIndex(source) {
	const reader = await VideoReader.open(source, new AbortController().signal);
	const times = [];
	for (let time = 0, group = null; !group || !group.isLast; time = group.end / 1e6) {
		group = await reader.loadGroup(time);
		times.push(...group.times.map((time) => time / 1e6));
	}
	reader.input.dispose();
	return { width: reader.width, height: reader.height, times: times };
}

// The position of the picture on screen at a time
function findFrame({ times }, time) {
	return Math.max(0, times.findLastIndex((other) => other <= time + 1e-4));
}

/* What to play */

// Videos are { id, link, blob, labels }
async function loadPreset(count, tier) {
	const index = await (await fetch(PRESET)).json();
	return Promise.all(index.filter(({ video, transcript }) => video && transcript).slice(0, count).map(async ({ video, transcript }, i) => {
		const tiers = await readTranscript("transcript.json", await (await fetch(transcript)).blob());
		return { id: `video${i}`, link: video, blob: null, labels: tiers[tier].labels };
	}));
}

// Without a transcript, cuts are random times about as long as phonemes
async function loadFiles(files) {
	const random = createRandom(5);
	return Promise.all([...files].map(async (blob, i) => {
		const { times } = await readIndex(blob);
		const end = times[times.length - 1];
		const labels = Array.from({ length: CUTS }, () => {
			const start = random(1000) / 1000 * Math.max(0, end - 0.3);
			return { start: start, end: start + 0.04 + random(160) / 1000 };
		});
		return { id: `video${i}`, link: null, blob: blob, labels: labels };
	}));
}

// Every cut is from a random video and place, which is harder than most real sentences
function createState(videos, reversed) {
	const random = createRandom();
	const state = { tracks: [{ id: 1, volume: 0, pan: 0 }], groups: videos.map(({ id }) => ({ id: id, files: { video: id } })), clips: [] };
	for (let start = 0; state.clips.length < CUTS;) {
		const video = videos[random(videos.length)];
		const label = video.labels[random(video.labels.length)];
		const duration = label.end - label.start;
		if (duration < 0.02) continue;
		state.clips.push({ id: state.clips.length, group: video.id, track: 1, start: start, offset: label.start, duration: duration, reversed: reversed });
		start += duration;
	}
	return state;
}

/* Playing it */

class Player {
	constructor(videos, state, id, decodesAhead) {
		this.videos = new Map(videos.map((video) => [video.id, video]));
		this.decodesAhead = decodesAhead;
		const files = new Map(videos.map(({ id, link, blob }) => [id, { id: id, status: "ready", path: link, blob: blob, duration: null }]));
		this.studio = { project: { state: state }, library: { get: (id) => files.get(id) }, view: { playhead: 0, activeTrack: 1 }, engine: { playing: null } };
		const old = document.querySelector(`#${id} .screen`);
		const screen = old.cloneNode(false); // Without the last run's panel
		old.replaceWith(screen);
		this.panel = new VideoPanel(this.studio, screen, { decodesAhead });
		this.cell = this.panel.getCell(1);
		this.bySource = new Map([...files.values()].map((file) => [file.blob || file.path, file.id]));
		this.shown = null;
		this.most = 0;
		const watch = () => this.cell.video.requestVideoFrameCallback((now, { mediaTime }) => {
			this.shown = { source: this.cell.source, time: mediaTime };
			watch();
		});
		if (!decodesAhead) watch();
	}

	// Returns how long the first picture took. It's like pressing play after looking at the start
	async prepare() {
		const start = performance.now();
		let ready = null;
		while (performance.now() - start < PAUSE) {
			await nextFrame();
			if (ready === null && this.getShown()) ready = performance.now() - start;
		}
		this.studio.engine.playing = {};
		return ready;
	}

	update(time) {
		this.studio.view.playhead = time;
		this.panel.update();
		if (this.panel.cache) this.most = Math.max(this.most, this.panel.cache.bytes);
	}

	// What's on screen, as { id, frame }
	getShown() {
		const shown = this.decodesAhead ? this.cell.shown : this.shown;
		if (!shown || (!this.decodesAhead && shown.source !== this.cell.source)) return null;
		const id = this.bySource.get(shown.source);
		return { id: id, frame: findFrame(this.videos.get(id).index, this.decodesAhead ? shown.time / 1e6 : shown.time) };
	}

	close() {
		this.panel.visible = false;
		this.panel.release();
		return { most: this.most };
	}
}

async function measure(player, videos, state) {
	const byId = new Map(videos.map((video) => [video.id, video]));
	const expect = (time) => {
		const clip = state.clips.find((clip) => time >= clip.start && time < clipEnd(clip));
		return clip && { clip: clip, id: clip.group, frame: findFrame(byId.get(clip.group).index, toRecordingTime(clip, time)) };
	};
	// A frame either side is too close to notice
	const isRight = (shown, wanted) => Boolean(shown && wanted) && shown.id === wanted.id && Math.abs(shown.frame - wanted.frame) <= 1;
	const ready = await player.prepare();
	const end = getEnd(state);
	const seen = new Set();
	let [updates, right, slow, last] = [0, 0, 0, null];
	const start = await nextFrame();
	for (let now = start; (now - start) / 1000 < end; now = await nextFrame()) {
		const time = (now - start) / 1000;
		if (last !== null && now - last > SLOW) slow++;
		last = now;
		player.update(time);
		const shown = player.getShown();
		const matched = [time, time - GRACE / 2, time - GRACE].map(expect).find((wanted) => isRight(shown, wanted));
		if (matched) {
			right++;
			seen.add(matched.clip.id);
		}
		updates++;
	}
	return { right: right / updates, missed: state.clips.length - seen.size, ready: ready, slow: slow, updates: updates, ...player.close() };
}

/* The page */

function addResult(name, description, { right, missed, ready, slow, updates, most }) {
	const row = getElement("results").insertRow();
	const cells = [name, description, `${(right * 100).toFixed(1)}%`, `${missed} of ${CUTS}`, ready === null ? "-" : `${Math.round(ready)} ms`, `${slow} of ${updates}`,
		most === 0 ? "-" : `${Math.round(most / 1024 / 1024)} MB`];
	for (const text of cells) row.insertCell().textContent = text;
}

async function run() {
	const files = getElement("files").files;
	const [count, tier, isMemory, reversed] = [Number(getElement("count").value), Number(getElement("tier").value), getElement("from").value === "memory", getElement("reversed").checked];
	const say = (text) => getElement("message").textContent = text;
	if (!("VideoDecoder" in window)) throw new Error("This browser can't decode video directly");
	say("Loading...");
	const videos = files.length > 0 ? await loadFiles(files) : await loadPreset(count, tier);
	if (isMemory) await Promise.all(videos.map(async (video) => video.blob ??= await (await fetch(video.link)).blob()));
	const start = performance.now();
	await Promise.all(videos.map(async (video) => video.index = await readIndex(video.blob || video.link)));
	const indexing = Math.round(performance.now() - start);
	const state = createState(videos, reversed);
	const { width, height } = videos[0].index;
	const description = `${videos.length} at ${width}x${height}, ${files.length > 0 ? "your own" : tier === 0 ? "words" : "phonemes"}, ${videos[0].blob ? "memory" : "links"}${reversed ? ", reversed" : ""}`;
	say("Playing by seeking...");
	addResult("Seeking", description, await measure(new Player(videos, state, "seeking", false), videos, state));
	say("Playing by decoding ahead...");
	addResult("Decoding ahead", description, await measure(new Player(videos, state, "decoding", true), videos, state));
	say(`Done. Finding the frames in ${videos.length === 1 ? "the video" : "every video"} took ${indexing} ms`);
}

getElement("run").addEventListener("click", async () => {
	getElement("run").disabled = true;
	try {
		await run();
	} catch (error) {
		console.error(error);
		getElement("message").textContent = `It didn't work: ${error.message}`;
	}
	getElement("run").disabled = false;
});
