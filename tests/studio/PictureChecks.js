// Videos and images

import { linkClips, placeSources, splitClips, trimEnd, trimStart } from "../../scripts/studio/Clips.js";
import { ungroupClips } from "../../scripts/studio/ClipParts.js";
import { followGroups, getClipFiles } from "../../scripts/studio/Recordings.js";
import { getFileRows } from "../../scripts/studio/FileRows.js";
import { Files } from "../../scripts/studio/Files.js";
import { Library } from "../../scripts/studio/Library.js";
import { createState } from "../../scripts/studio/Project.js";
import { createProjectFile, readProjectFile } from "../../scripts/studio/ProjectFile.js";
import { FrameCache } from "../../scripts/studio/FrameCache.js";
import { IMAGE_LENGTH, ImageCache, isImage, readImage } from "../../scripts/studio/Image.js";
import { isVideo, readVideo } from "../../scripts/studio/Video.js";
import { isBuffering } from "../../scripts/studio/VideoCell.js";
import { getGrid, getPicture, getPictures, getVideoTracks, VideoPanel } from "../../scripts/studio/VideoPanel.js";
import { VideoReader } from "../../scripts/studio/VideoReader.js";
import { TimelineView } from "../../scripts/studio/TimelineView.js";
import { createWav } from "../../scripts/studio/Wav.js";
import { describeRecording } from "../../scripts/studio/PresetExport.js";
import { RATE, check, idsOf, waitUntil, describeKinds } from "./Helpers.js";

// Records a moment of a changing canvas, as browsers have no other way to make a video
// Each frame of shades.mp4 is a slightly lighter grey, 10 a second, with a whole picture every second. Some are decoded out of order
async function checkDecodingAhead() {
	const blob = await (await fetch("shades.mp4")).blob();
	const canDecode = "VideoDecoder" in window;
	const openVideo = (source) => VideoReader.open(source, new AbortController().signal);
	if (canDecode) {
		const reader = await openVideo(blob);
		const groups = [];
		while (!groups.length || !groups[groups.length - 1].isLast) groups.push(await reader.loadGroup(groups.length ? groups[groups.length - 1].end / 1e6 : 0));
		const times = groups.flatMap((group) => group.times);
		check("Reads when every picture in a video is shown, in order", times.length === 40 && times.every((time, i) => Math.abs(time - i * 1e5) < 1000) && Math.abs(groups[3].end - 4e6) < 1000, times.length);
		check("Reads which pictures need each other, and are decoded out of order", groups.length === 4 && groups.every(({ times, packets }) => times.length === 10 && packets.length === 10) && groups[0].packets.some(({ time }, i) => time !== groups[0].times[i]));
		const find = (time) => reader.findGroup(time).times[reader.findGroup(time).find(time)];
		check("Finds the picture on screen at a time", [[0, 0], [0.05, 0], [0.1, 1], [3.99, 39], [9, 39]].every(([time, frame]) => find(time) === times[frame]));
		const isRefused = (source) => openVideo(source).then(() => false, () => true);
		const bytes = new Uint8Array(await blob.arrayBuffer());
		check("Refuses files which aren't videos, or are cut short", await isRefused(new Blob(["no"])) && await isRefused(new Blob([new Uint8Array(100)])) && await isRefused(new Blob([bytes.slice(0, 200)])));
		check("Reads links from sites which can't send part of a file", (await openVideo(new URL("shades.mp4", location.href).href)).width === 320);
	}

	const files = new Map(["a", "b"].map((id) => [id, { id: id, kind: "video", status: "ready", blob: blob, duration: 4 }]));
	const library = { get: (id) => files.get(id) };
	const clip = (track, start, offset, duration, reversed = false, group = "a") => ({ id: `${track} ${start}`, track, start, offset, duration, reversed, group });
	const state = { tracks: [{ id: 1 }, { id: 2 }], groups: ["a", "b"].map((id) => ({ id: id, files: { video: id } })), clips: [clip(2, 0, 0, 3), clip(1, 1, 3, 1, true, "b")] };
	const list = (track, from, to) => getPictures(state, library, { id: track }, from, to).map(({ file, from, to }) => [file.id, ...[from, to].map((time) => Math.round(time * 100) / 100)].join(" ")).join();
	check("Lists the pictures which are coming up, across cuts and backwards", list(1, 0.5, 2.5) === "b 4 3" && list(2, 0.5, 2.5) === "a 0.5 2.5", `${list(1, 0.5, 2.5)} | ${list(2, 0.5, 2.5)}`);
	check("Lists no pictures where there are none", list(1, 3, 5) === "" && list(2, 3, 5) === "");
	state.clips = [clip(1, 0, 3, 2)];
	check("Stops listing pictures where a video ends", getPictures(state, library, { id: 1 }, 0, 2).length === 1 && getPictures(state, library, { id: 1 }, 1.5, 2).length === 0);

	if (!canDecode) return;
	const getShade = (image) => {
		const context = new OffscreenCanvas(image.width, image.height).getContext("2d");
		context.drawImage(image, 0, 0);
		return context.getImageData(image.width / 2, image.height / 2, 1, 1).data[0];
	};
	// Each is 5.8 lighter than the last, and compressing them made most about 3 darker
	const isFrame = (image, frame) => Boolean(image) && Math.round((getShade(image) + 2.5) / (5 * 255 / 219)) === frame;
	const load = async (cache, source) => {
		const video = cache.open(source);
		await waitUntil(() => video.status !== "loading");
		return video;
	};
	let ready = 0;
	const frameBytes = 160 * 90 * 4;
	const cache = new FrameCache({ onVideo: () => {}, onPicture: () => ready++, limit: frameBytes * 12 });
	cache.setSize(160, 90);
	const video = await load(cache, blob);
	for (const time of [0, 1, 2, 3]) await video.reader.loadGroup(time);
	const getFrame = (frame) => cache.findFrame(video, frame / 10);
	const getImage = (frame) => cache.get(getFrame(frame));
	const want = (frames) => cache.want(frames.map(getFrame));
	want([35, 12, 11, 3]);
	await waitUntil(() => [35, 12, 11, 3].every(getImage));
	check("Decodes the right pictures from anywhere, and shrinks them", [35, 12, 11, 3].every((frame) => isFrame(getImage(frame), frame)) && getImage(3).width === 160 && getImage(10) === null && ready > 0);
	want([3, 20, 21, 22]);
	await waitUntil(() => [3, 20, 21, 22].every(getImage));
	check("Forgets the pictures which were used longest ago", cache.bytes <= frameBytes * 12 && !getImage(35) && [3, 20, 21, 22].every(getImage), cache.bytes / frameBytes);
	check("Doesn't ask for more pictures than it can keep", want([1, 1, ...Array.from({ length: 20 }, (_, i) => i + 2)]) === 10);
	await waitUntil(() => cache.workers.every(({ isBusy }) => !isBusy));
	for (const { decoder } of cache.workers) if (decoder) decoder.close();
	want([38]);
	await waitUntil(() => getImage(38));
	check("Carries on if the browser takes its decoders away", isFrame(getImage(38), 38) && video.status === "ready");
	check("Videos it can't read are left to the video element", (await load(cache, new Blob(["no"]))).status === "failed");
	cache.close();
	check("Closing it frees everything", cache.bytes === 0 && cache.pictures.size === 0);

	const element = document.createElement("div");
	element.style.cssText = "position: fixed; width: 320px; height: 180px; visibility: hidden";
	document.body.append(element);
	state.clips = [clip(1, 0, 0, 1), clip(1, 1, 3, 1, true, "b"), clip(1, 3, 0, 1, false, "c")];
	state.groups.push({ id: "c", files: { video: "c" } });
	files.set("c", { id: "c", kind: "video", status: "ready", blob: new Blob(["no"]), duration: null });
	const studio = { project: { state: state }, library: library, view: { playhead: 0.35 }, engine: { playing: null } };
	const panel = new VideoPanel(studio, element);
	const isShowing = (id, frame) => {
		const cell = panel.cells.get(id);
		return Boolean(cell && cell.shown) && Math.round(cell.shown.time / 1e5) === frame && !cell.isWaiting && isFrame(cell.canvas, frame) && !cell.element.hidden && !cell.canvas.hidden && cell.video.hidden;
	};
	const show = async (time, frame) => {
		studio.view.playhead = time;
		panel.update();
		await waitUntil(() => isShowing(1, frame));
		return isShowing(1, frame);
	};
	await waitUntil(() => panel.visible);
	check("The Video panel shows the exact picture, forwards and backwards", await show(0.35, 3) && await show(1.25, 37) && await show(0.95, 9));
	studio.engine.playing = { part: { start: 0, end: 0.5, repeats: true } };
	studio.view.playhead = 0.45;
	panel.update();
	check("It decodes the start of a loop before getting there", panel.cache.wanted.some(({ time }) => time === 0));
	studio.engine.playing = null;
	studio.view.playhead = 2.5;
	panel.update();
	const isMessage = () => [...panel.cells.values()].every((cell) => cell.element.hidden) && panel.message.textContent === "No picture at the playhead" && !panel.message.hidden;
	check("It shows nothing in a gap", isMessage());
	studio.view.playhead = 3.1;
	panel.update();
	const cell = panel.getCell(1);
	await waitUntil(() => cell.source !== null);
	check("It uses the video element for anything it can't read", cell.canvas.hidden && cell.source === files.get("c").blob);

	// Several at once
	state.tracks = [{ id: 1, name: "One" }, { id: 2, name: "Two" }, { id: 3, name: "Three" }];
	state.clips = [clip(1, 0, 0, 2), clip(2, 1, 3, 1, false, "b")];
	const getShown = () => [1, 2, 3].filter((id) => panel.cells.has(id) && !panel.cells.get(id).element.hidden).join();
	studio.view.playhead = 1.25;
	panel.update();
	await waitUntil(() => isShowing(1, 12) && isShowing(2, 32));
	const isBoth = isShowing(1, 12) && isShowing(2, 32) && getShown() === "1,2";
	studio.view.playhead = 0.55;
	panel.update();
	const [alone, width] = [getShown(), panel.cells.get(1).element.style.width];
	check("Every track with a picture is shown at once, and the rest make room", isBoth && alone === "1" && width === "100%", `${isBoth}, ${alone}, ${width}`);
	panel.setMode("tracks");
	check("Every track with videos can keep its place", getShown() === "1,2" && panel.cells.get(2).message.textContent === "Two", getShown());
	studio.view.activeTrack = 2;
	panel.setMode("selected");
	const nothing = isMessage();
	studio.view.playhead = 1.25;
	panel.update();
	check("It can show only the selected track", nothing && getShown() === "2", getShown());
	panel.setMode("playing");
	files.get("b").blob = blob.slice(); // Otherwise they're the same video
	studio.view.playhead = 1;
	panel.update();
	const getSoonest = () => new Set(panel.cache.wanted.slice(0, 4).map(({ video }) => video.id)).size;
	await waitUntil(() => getSoonest() === 2);
	check("The soonest pictures of every track are decoded first", getSoonest() === 2);
	element.style.display = "none";
	await waitUntil(() => panel.cache === null);
	check("Hiding it frees everything", panel.cache === null && panel.cells.size === 0);
	element.remove();
}

async function createVideo() {
	const canvas = Object.assign(document.createElement("canvas"), { width: 32, height: 32 });
	const context = canvas.getContext("2d");
	const recorder = new MediaRecorder(canvas.captureStream(30));
	const parts = [];
	recorder.ondataavailable = (e) => parts.push(e.data);
	const stopped = new Promise((resolve) => { recorder.onstop = resolve; });
	recorder.start();
	for (let i = 0; i < 20; i++) {
		context.fillStyle = i % 2 ? "red" : "blue";
		context.fillRect(0, 0, 32, 32);
		await new Promise((resolve) => setTimeout(resolve, 30));
	}
	recorder.stop();
	await stopped;
	return new Blob(parts, { type: "video/webm" });
}

async function checkVideos() {
	const library = new Library(null);
	const tiers = [{ name: "words", labels: [{ start: 1, end: 2, label: "hello" }] }];
	const add = (file) => Object.assign(file, { isListed: true, order: library.files.size });
	const audio = add(library.add("audio", "Voice.wav", { duration: 10 }));
	const words = add(library.addTranscript("Voice.json", tiers));
	const video = add(library.addVideo("Voice.mp4", null, 12));
	const getGroupFiles = (id) => library.getGroupFiles(id);

	library.group([words, video]);
	check("A video leads its transcript", library.getSource(words).duration === 12 && library.getLead(words.id) === video);
	const state = createState();
	placeSources(state, [library.getSource(video)], 0, 0);
	library.ungroup(library.getGroup(video.id));
	library.group([audio, words]);
	check("A video can be added to files which are already grouped", library.getGroupProblem([audio, video]) === null && library.getGroupProblem([audio, words]) !== null);
	const group = library.group([video, audio]);
	check("Adding a file keeps the others grouped", library.groups.length === 1 && Object.keys(group.files).join() === "audio,transcript,video" && group.name === "Voice");
	const isIndexed = () => [...library.files.keys()].every((id) => library.getGroup(id) === (library.groups.find(({ files }) => Object.values(files).includes(id)) || null));
	const wasIndexed = isIndexed();
	const extra = [library.addTranscript("Other.json", tiers), library.addVideo("Other.mp4", null, 12)];
	library.group(extra);
	const wasExtraIndexed = isIndexed() && library.getGroup(extra[0].id) !== null;
	library.remove(extra[1].id);
	check("Files know which group they're in after it changes", wasIndexed && wasExtraIndexed && isIndexed() && library.getGroup(extra[0].id) === null && library.groups.length === 1);
	library.remove(extra[0].id);
	check("Only one video can be grouped", library.getGroupProblem([audio, library.addVideo("b.mp4", null, 1)]) !== null);
	const [row] = getFileRows(library, new Map(), []).flatMap(({ rows }) => rows);
	check("The Files panel says which recordings have a video", row.contents === "Transcript + audio + video" && row.format === "WAV/JSON/MP4", `${row.contents}, ${row.format}`);

	followGroups(state, getGroupFiles);
	check("Placing a video by itself was a choice, so it doesn't gain audio", describeKinds(state, state.clips[0]) === "video");
	const [clip] = placeSources(state, [library.getSource(audio)], 1, 0);
	const alone = state.clips[0];
	check("Video clips are silent", describeKinds(state, alone) === "video" && !getClipFiles(state, alone).audio);
	linkClips(state, idsOf(state.clips));
	check("Linking keeps video clips separate", state.clips.length === 2 && describeKinds(state, clip) === "audio+transcript+video");
	const buffers = (details) => isBuffering({ readyState: 1, networkState: 2, paused: true, seeking: false, ended: false, error: null, ...details });
	check("The Video panel knows when it's waiting for the video", buffers({}) && buffers({ networkState: 1, seeking: true }) && buffers({ readyState: 2, networkState: 1, paused: false }));
	check("The Video panel isn't waiting once there's a picture, or if none is coming", !buffers({ readyState: 2 }) && !buffers({ readyState: 3, paused: false }) && !buffers({ networkState: 1 }) && !buffers({ error: {} }) && !buffers({ readyState: 2, paused: false, ended: true }));
	const picture = (time, row = 0) => getPicture(state, library, state.tracks[row], time);
	const slow = { ...state, clips: [{ ...alone, start: 0, offset: 0, duration: 0.2, stretch: 2 }] };
	const [slowed] = getPictures(slow, library, state.tracks[0], 0, 0.1);
	check("Pictures follow a stretched clip", slowed && slowed.from === 0 && Math.abs(slowed.to - 0.0495) < 1e-9, slowed && slowed.to);
	const top = state.clips[0];
	Object.assign(top, { start: 2, offset: 4, duration: 2 });
	check("Each track has its own picture, starting at its trim", picture(2).file === video && picture(2).time === 4 && picture(2, 1).time === 2);
	check("A track has no picture after its clip, but others do", picture(4) === null && picture(4, 1).time === 4);
	top.reversed = true;
	check("Reversed video counts back from the trimmed end", picture(2.5).time === 5.5);
	state.tracks[0].muted = true;
	check("Muting a track hides its picture", picture(3) === null && picture(3, 1).time === 3);
	state.tracks[0].muted = false;
	state.tracks[1].solo = true;
	check("Solo hides other tracks' pictures", picture(3) === null && picture(3, 1).time === 3);
	state.tracks[1].solo = false;
	const piece = clip;
	Object.assign(piece, { start: 1, offset: 2, duration: 5, reversed: true });
	check("A gap in a video clip has no picture", picture(0.5, 1) === null && picture(6, 1) === null);
	check("Video clips have their own timing and direction", picture(1.5, 1).time === 6.5 && picture(1.5, 1).reversed);
	const getIds = (mode) => getVideoTracks({ ...state, tracks: [...state.tracks, { id: -1 }] }, mode, state.tracks[1].id).map(({ id }) => state.tracks.findIndex((track) => track.id === id)).join();
	check("Tracks without videos don't have a place in the Video panel", getIds("tracks") === "0,1" && getIds("playing") === "0,1" && getIds("selected") === "1", getIds("tracks"));
	const describeGrid = (...options) => getGrid(...options).map(({ left, top, width, height }) => [left, top, width, height].map((value) => Math.round(value * 100)).join(" ")).join();
	check("Videos are arranged to be as big as they can", describeGrid(1, 320, 180) === "0 0 100 100" && describeGrid(2, 300, 600) === "0 0 100 50,0 50 100 50" && describeGrid(2, 800, 200) === "0 0 50 100,50 0 50 100" && describeGrid(3, 320, 180) === "0 0 50 50,50 0 50 50,25 50 50 50" && getGrid(0, 320, 180).length === 0, describeGrid(3, 320, 180));
	const view = Object.assign(Object.create(TimelineView.prototype), { project: { state: state }, library: library, zoom: 0.01, recording: null });
	check("Clips with only a video have an empty row", view.getFiles(alone).video === video.id && view.getName(alone) === "Voice.wav (video)".replace(".wav", ""), view.getName(alone));

	const opened = await readProjectFile(createProjectFile(state, library));
	const saved = opened.files.get(video.id);
	check("Sessions refer to videos by their path", saved.kind === "video" && saved.path === "Voice.mp4" && saved.duration === 12);
	const missing = library.addSaved(saved);
	check("Videos are missing until they're found", library.isMissing(missing.id) && !library.isMissing(library.fill(missing, "Voice.mp4", new Blob(), { duration: 12 }).id));

	check("Recognises videos by their type or name", isVideo({ name: "a", type: "video/mp4" }) && isVideo({ name: "a.MOV", type: "" }) && !isVideo({ name: "a.mp3", type: "audio/mpeg" }));
	const blob = await createVideo();
	const recorded = await readVideo(blob);
	check("Reads how long a video is, even if it doesn't say", recorded && recorded.duration > 0.2 && recorded.duration < 5, recorded && recorded.duration);
	const imported = new Library(new OfflineAudioContext(1, 1, RATE));
	imported.decode = async () => new AudioBuffer({ length: Math.round(recorded.duration * RATE), sampleRate: RATE });
	const files = Object.assign(Object.create(Files.prototype), { library: imported, studio: { missing: { getFiles: () => [] }, fileGroups: { getGroupedAudio: () => null } } });
	const kinds = (await files.addVideo("Voice.webm", blob)).map((file) => file.kind).join();
	await files.addVideo("Voice.webm", blob);
	check("Importing a video also gives its sound, and only once", kinds === "audio,video" && imported.listed.length === 2, kinds);
	check("Files with no picture aren't videos", await readVideo(createWav([new Float32Array(4410)], RATE)) === null && await readVideo(new Blob(["no"])) === null);
}

// A plain colour
async function createImage(color, width = 64, height = 32) {
	const canvas = new OffscreenCanvas(width, height);
	const context = canvas.getContext("2d");
	context.fillStyle = color;
	context.fillRect(0, 0, width, height);
	return canvas.convertToBlob();
}

async function checkImages() {
	const blob = await createImage("red");
	check("Recognises images by their type or name", isImage({ name: "a", type: "image/png" }) && isImage({ name: "a.JPG", type: "" }) && !isImage({ name: "a.mp4", type: "video/mp4" }) && !isImage({ name: "a.wav", type: "" }));
	const read = await readImage(blob);
	check("Reads images, and refuses anything else", read.duration === IMAGE_LENGTH && await readImage(new Blob(["no"], { type: "image/png" })) === null);

	const library = new Library(null);
	const add = (file) => Object.assign(file, { isListed: true, order: library.files.size });
	const image = add(library.addImage("Photo.png", blob, IMAGE_LENGTH));
	const state = createState();
	const [clip] = placeSources(state, [library.getSource(image)], 0, 10);
	const describe = ({ start, duration }) => `${start} ${duration}`;
	trimEnd(state, clip, 100);
	trimStart(state, clip, 2);
	check("Images can be made any length from both ends", describe(clip) === "2 98", describe(clip));
	const [half] = splitClips(state, new Set([clip.id]), 50);
	trimStart(state, half, 40);
	trimEnd(state, half, 300);
	check("So can the pieces of one which was split", describe(half) === "40 260" && describe(clip) === "2 48", `${describe(half)}, ${describe(clip)}`);
	const getTime = (time) => getPicture(state, library, state.tracks[0], time);
	check("Images are shown for all of their clip", getTime(299).file === image && getTime(3).file === image && getTime(1) === null && getTime(300) === null);
	check("Tracks with images have a place in the Video panel", getVideoTracks(state, "tracks", null).length === 1);

	const opened = await readProjectFile(createProjectFile(state, library));
	const saved = opened.files.get(image.id);
	check("Sessions refer to images by their path, and keep their length", saved.kind === "image" && saved.path === "Photo.png" && opened.state.clips.some((clip) => describe(clip) === "40 260"));
	const missing = library.addSaved(saved);
	check("Images are missing until they're found", library.isMissing(missing.id) && !library.isMissing(library.fill(missing, "Photo.png", blob, read).id));

	const audio = add(library.add("audio", "Photo.wav", { duration: 10 }));
	const grouped = createState();
	library.group([audio, image]);
	const [sound] = placeSources(grouped, [library.getSource(audio)], 0, 0);
	trimEnd(grouped, sound, 100);
	check("An image grouped with audio is as long as the audio", sound.duration === 10 && getPicture(grouped, library, grouped.tracks[0], 9).file === image);
	ungroupClips(grouped, new Set([sound.id]));
	const part = grouped.clips.find(({ kind }) => kind === "image");
	trimEnd(grouped, part, 100);
	check("Ungrouping the clip lets the image be any length again", part.duration === 100 && sound.duration === 10);
	const exported = describeRecording(library.getRecordings().find(({ files }) => files.includes(image)));
	check("Presets leave images out", !exported.files.includes(image) && describeRecording({ group: null, files: [image] }).problem === "Only an image");

	const cache = new ImageCache({ width: 100, height: 100 }, () => {});
	const big = await createImage("lime", 400, 200);
	cache.get(big);
	await waitUntil(() => cache.get(big).bitmap);
	const { bitmap } = cache.get(big);
	check("Big images are shrunk to fit", bitmap.width === 100 && bitmap.height === 50);
	const broken = new Blob(["no"]);
	cache.get(broken);
	await waitUntil(() => cache.get(broken).hasFailed);
	check("Images which can't be shown say so", cache.get(broken).hasFailed);
	cache.close();
	check("Closing it frees every image", cache.images.size === 0 && bitmap.width === 0);
}

export const pictureChecks = [
	checkVideos, checkImages, checkDecodingAhead
];
