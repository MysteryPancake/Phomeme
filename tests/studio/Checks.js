// Automatic checks for the parts of the new editor which work without a screen

import { addClip, addGroup, addTrack, clipEnd, findSnap, moveClips, moveTrack, copyClips, pasteClips, pasteFromElsewhere, placeFiles, removeGroup, splitClips, trimEnd, trimStart, closeGap, findGap } from "../../scripts/studio/Clips.js";
import { Engine, MASTER, scheduleClips } from "../../scripts/studio/Engine.js";
import { GrowingPeaks, Peaks } from "../../scripts/studio/Peaks.js";
import { createSession, createState, isUnsaved, Project } from "../../scripts/studio/Project.js";
import { createProjectFile, readProjectFile } from "../../scripts/studio/ProjectFile.js";
import { readKeys, Shortcuts } from "../../scripts/studio/Shortcuts.js";
import { formatTime, parseTime } from "../../scripts/studio/Time.js";
import { formatPeak, toDecibels } from "../../scripts/studio/Meter.js";
import { parsePan, parseVolume } from "../../scripts/studio/MixControls.js";
import { RecordingSettings } from "../../scripts/studio/RecordingSettings.js";
import { createWav } from "../../scripts/studio/Wav.js";
import { Folders } from "../../scripts/studio/Folders.js";
import { isSameLength, rankMatches, readFolder } from "../../scripts/studio/FileFinder.js";

const RATE = 44100;
const results = [];

function check(name, passed, detail = "") {
	results.push({ name: name, passed: Boolean(passed), detail: String(detail) });
}

function isClose(a, b) {
	return Math.abs(a - b) < 1e-9;
}

// Two tracks, and one 10 second recording placed at 1 second on the first
function createExample() {
	const state = createState();
	const group = addGroup(state, "Voice / 1", "audio1", 10);
	addTrack(state);
	addTrack(state);
	addClip(state, group, state.tracks[0].id, 1);
	return state;
}

function idsOf(clips) {
	return new Set(clips.map((clip) => clip.id));
}

function checkEditing() {
	let state = createExample();
	let clip = state.clips[0];
	trimStart(state, clip, 3);
	check("Trimming the start keeps the sound in place", isClose(clip.start, 3) && isClose(clip.offset, 2) && isClose(clip.duration, 8));
	trimStart(state, clip, -5);
	check("The start can't be trimmed past the recording", isClose(clip.start, 1) && isClose(clip.offset, 0) && isClose(clip.duration, 10));
	trimEnd(state, clip, 99);
	check("The end can't be trimmed past the recording", isClose(clipEnd(clip), 11));
	trimEnd(state, clip, 0);
	check("Trimming can't make a clip vanish or flip", clip.duration > 0);

	state = createExample();
	clip = state.clips[0];
	const [right] = splitClips(state, idsOf(state.clips), 4);
	check("Splitting joins up exactly", isClose(clipEnd(clip), 4) && isClose(right.start, 4) && isClose(right.offset, 3) && isClose(clipEnd(right), 11));
	check("Splitting outside a clip does nothing", splitClips(state, idsOf(state.clips), 50).length === 0 && state.clips.length === 2);

	moveClips(state, idsOf(state.clips), -3, 0);
	check("Clips can begin before 0", isClose(clip.start, -2) && isClose(right.start, 1));
	moveClips(state, idsOf(state.clips), -99, 0);
	check("Some of every clip stays after 0", isClose(clipEnd(clip), 0.1) && isClose(right.start, 0.1));
	moveClips(state, idsOf(state.clips), 2.9, 0);
	moveClips(state, idsOf([right]), 0, 1);
	moveClips(state, idsOf(state.clips), 0, 5);
	check("Moving clips past the last track adds enough for them all", state.tracks.length === 7 && clip.track === state.tracks[5].id && right.track === state.tracks[6].id);
	moveClips(state, idsOf(state.clips), 0, -5);
	check("Clips stop at the first track and keep their arrangement", clip.track === state.tracks[0].id && right.track === state.tracks[1].id);

	const pasted = pasteClips(state, structuredClone(state.clips), 20);
	check("Pasting starts at the playhead with new IDs", isClose(Math.min(...pasted.map((copy) => copy.start)), 20) && idsOf(state.clips).size === 4);
	state.tracks = [];
	state.clips = [];
	check("Pasting with no tracks adds one", pasteClips(state, pasted, 0).every((copy) => copy.track === state.tracks[0].id));
	removeGroup(state, state.groups[0].id);
	check("Removing a recording removes its clips", state.clips.length === 0 && pasteClips(state, pasted, 0).length === 0);

	state = createExample();
	const names = () => state.tracks.map((track) => track.name).join();
	addTrack(state);
	moveTrack(state, state.tracks[2].id, 0);
	const first = names();
	moveTrack(state, state.tracks[0].id, 2);
	moveTrack(state, state.tracks[0].id, 1);
	check("Tracks can be reordered", first === "Track 3,Track 1,Track 2" && names() === "Track 2,Track 1,Track 3" && state.clips.length === 1, names());

	moveTrack(state, state.tracks[0].id, 4);
	check("Moving a track past the last one adds more above it", names() === "Track 1,Track 3,Track 4,Track 5,Track 2" && state.clips.length === 1, names());

	check("Snapping picks the closest edge", isClose(findSnap([1, 5], [1.3, 5.1, 9], 0.5), 0.1) && findSnap([1], [3], 0.5) === 0);
}

function checkUndo() {
	const project = new Project();
	project.open(createExample());
	const original = JSON.stringify(project.state);
	project.change((state) => moveClips(state, idsOf(state.clips), 2, 1));
	const moved = JSON.stringify(project.state);
	project.undo();
	const wasUndone = JSON.stringify(project.state) === original && project.isSaved;
	project.redo();
	check("Undo and redo", wasUndone && JSON.stringify(project.state) === moved && !project.isSaved);

	project.open(createExample());
	project.begin();
	for (let i = 1; i <= 50; i++) {
		project.update((state) => moveClips(state, idsOf(state.clips), i * 0.1, 0));
	}
	project.commit();
	const end = project.state.clips[0].start;
	project.undo();
	check("Dragging is one undo, with no build up", isClose(end, 6) && JSON.stringify(project.state) === original && project.undoStack.length === 0);

	project.begin();
	project.update((state) => moveClips(state, idsOf(state.clips), 5, 0));
	project.cancel();
	project.change(() => {});
	check("Cancelling or changing nothing adds no undo", JSON.stringify(project.state) === original && project.undoStack.length === 0 && project.isSaved);
}

function checkSessions() {
	const first = createSession(createExample());
	const second = createSession(createExample());
	const project = new Project(first);
	project.change((state) => moveClips(state, idsOf(state.clips), 2, 0));
	project.switchTo(second);
	project.change((state) => moveClips(state, idsOf(state.clips), 5, 0));
	project.undo();
	project.undo();
	check("Each open project has its own undo", isClose(second.state.clips[0].start, 1) && isClose(first.state.clips[0].start, 3) && first.undoStack.length === 1);
	check("Each open project knows if it's saved", isUnsaved(first) && !isUnsaved(second));
	project.switchTo(first);
	project.undo();
	check("Undo still works after switching back", isClose(first.state.clips[0].start, 1) && !isUnsaved(first));
	new Project(second).change(addTrack);
	check("A project can be edited while another is showing", isUnsaved(second) && project.state === first.state);
	project.begin();
	project.commit();
	project.update(() => { throw new Error("This shouldn't run"); });

	const source = createExample();
	addTrack(source);
	source.clips[0].track = source.tracks[2].id;
	const copied = copyClips(source, source.clips);
	const target = createState();
	addGroup(target, "Other", "audio9", 3);
	const [pasted] = pasteFromElsewhere(target, copied, 4);
	const group = target.groups.find((other) => other.id === pasted.group);
	check("Pasting into another project brings the recording", group.audio === "audio1" && group.name === "Voice / 1" && isClose(pasted.start, 4) && target.tracks.length === 1);
	pasteFromElsewhere(target, copied, 20);
	check("Pasting again reuses the recording", target.groups.length === 2 && target.clips.length === 2);

	const file = { name: "New", audio: "audio5", duration: 2 };
	placeFiles(target, [file, file], 1, 0);
	check("A session only gets one group for each file", target.groups.length === 3 && target.clips.length === 4 && target.tracks.length === 3);
}

function createNoise(length) {
	const samples = new Float32Array(length);
	let seed = 1;
	for (let i = 0; i < length; i++) {
		seed = seed * 16807 % 2147483647;
		samples[i] = seed / 2147483647 - 0.5;
	}
	return samples;
}

async function render(state, samples, seconds, from = 0) {
	return (await renderChannels(1, state, samples, seconds, from)).getChannelData(0);
}

async function renderChannels(channels, state, samples, seconds, from = 0) {
	const context = new OfflineAudioContext(channels, Math.round(seconds * RATE), RATE);
	const buffer = context.createBuffer(1, samples.length, RATE);
	buffer.copyToChannel(samples, 0);
	scheduleClips(context, state, { get: () => ({ buffer: buffer }) }, from, 0);
	return context.startRendering();
}

function largestDifference(output, samples, shift) {
	let largest = 0;
	for (let i = 0; i < output.length; i++) {
		largest = Math.max(largest, Math.abs(output[i] - (samples[i + shift] || 0)));
	}
	return largest;
}

async function checkPlayback() {
	const samples = createNoise(RATE * 2);
	const createTimeline = function() {
		const state = createState();
		const group = addGroup(state, "Noise", "audio1", 2);
		addTrack(state);
		addClip(state, group, state.tracks[0].id, 0.12345678);
		return state;
	};
	const shift = -Math.round(0.12345678 * RATE);
	let state = createTimeline();
	let difference = largestDifference(await render(state, samples, 2.5), samples, shift);
	check("An unedited clip plays the original exactly", difference === 0, `Largest difference ${difference}`);

	for (const time of [0.4, 0.71234567, 1.1, 1.2345678, 1.9]) {
		splitClips(state, idsOf(state.clips), time);
	}
	difference = largestDifference(await render(state, samples, 2.5), samples, shift);
	check("Splitting can't be heard", state.clips.length === 6 && difference === 0, `Largest difference ${difference}`);

	difference = largestDifference(await render(state, samples, 1, 0.98765432), samples, shift + Math.round(0.98765432 * RATE));
	check("Playing from the middle starts in the right place", difference === 0, `Largest difference ${difference}`);

	state = createTimeline();
	moveClips(state, idsOf(state.clips), -0.6, 0);
	difference = largestDifference(await render(state, samples, 2), samples, -Math.round(state.clips[0].start * RATE));
	check("A clip which begins before 0 plays the rest", state.clips[0].start < -0.4 && difference === 0, `Largest difference ${difference}`);

	// The real engine, with a loop shorter than the clip and starting partway through it
	const project = new Project();
	project.open(createTimeline());
	const context = new OfflineAudioContext(1, RATE * 2, RATE);
	context.resume = () => {}; // Only allowed once rendering has started
	const buffer = context.createBuffer(1, samples.length, RATE);
	buffer.copyToChannel(samples, 0);
	const engine = new Engine(context, project, { get: () => ({ buffer: buffer }) });
	engine.getPart = () => ({ start: 0.3, end: 0.6123, repeats: true });
	const began = engine.play(0.5);
	const [first, loopStart, loopEnd] = [0.5, 0.3, 0.6123].map((time) => Math.round(time * RATE));
	const delay = Math.ceil(0.03 * RATE - 0.001);
	const looped = (await context.startRendering()).getChannelData(0);
	engine.stop();
	let worst = 0;
	for (let i = delay, sample = first; i < looped.length; i++) {
		worst = Math.max(worst, Math.abs(looped[i] - samples[sample + shift]));
		sample++;
		if (sample === loopEnd) sample = loopStart;
	}
	check("Loops repeat with no gap or overlap", began === 0.5 && worst === 0, `Largest difference ${worst}`);
	const moved = engine.play(5);
	engine.stop();
	check("Playing outside the loop starts at its beginning", Math.abs(moved - 0.3) < 1 / RATE);

	const onceContext = new OfflineAudioContext(1, RATE * 2, RATE);
	onceContext.resume = () => {};
	const once = new Engine(onceContext, project, { get: () => ({ buffer: buffer }) });
	once.getPart = () => ({ start: 0.3, end: 0.6123, repeats: false });
	once.play(0);
	const played = (await onceContext.startRendering()).getChannelData(0);
	const isRight = played.every((value, i) => value === (i >= delay && i < delay + loopEnd - loopStart ? samples[loopStart + i - delay + shift] : 0));
	check("A range plays once from start to end", isRight && once.isFinished && Math.abs(once.position - 0.6123) < 1 / RATE);
	once.stop();

	state = createTimeline();
	state.tracks[0].muted = true;
	const muted = largestDifference(await render(state, samples, 1), [], 0);
	state.tracks[0].muted = false;
	addTrack(state).solo = true;
	const other = largestDifference(await render(state, samples, 1), [], 0);
	check("Mute and solo", muted === 0 && other === 0);

	const pan = async function(amount) {
		state = createTimeline();
		state.tracks[0].pan = amount;
		const output = await renderChannels(2, state, samples, 1);
		return [0, 1].map((side) => largestDifference(output.getChannelData(side), samples, shift));
	};
	const panClip = async function(amount, trackAmount) {
		state = createTimeline();
		state.clips[0].pan = amount;
		state.tracks[0].pan = trackAmount;
		splitClips(state, idsOf(state.clips), 0.5);
		const output = await renderChannels(2, state, samples, 1);
		return [0, 1].map((side) => [largestDifference(output.getChannelData(side), samples, shift), largestDifference(output.getChannelData(side), [], 0)]);
	};
	const [clipLeft, both] = [await panClip(-100, 0), await panClip(-100, 100)];
	check("Clips can be panned, even after splitting", clipLeft[0][0] === 0 && clipLeft[1][1] < 1e-6, clipLeft.join(", "));
	check("Clip and track panning combine", both[0][1] < 1e-6 && both[1][1] < 1e-6, both.join(", "));
	const [middle, left, right] = [await pan(0), await pan(-100), await pan(100)];
	check("Panning in the middle changes nothing", middle[0] === 0 && middle[1] === 0, middle.join(", "));
	check("Panning to a side only silences the other", left[0] === 0 && left[1] > 0.4 && right[1] === 0 && right[0] > 0.4);
}

async function getError(promise) {
	try {
		await promise;
		return null;
	} catch (error) {
		return error.message;
	}
}

async function checkFinding() {
	const find = (path, paths) => rankMatches(path, paths.map((path) => ({ path: path }))).map((file) => file.path).join(", ");
	check("Missing files are found by name", find("a.wav", ["x/b.wav", "x/A.WAV", "x/aa.wav"]) === "x/A.WAV");
	check("Files in similar folders are tried first", find("old/kong/1.wav", ["new/rosen/1.wav", "new/kong/1.wav"]) === "new/kong/1.wav, new/rosen/1.wav");
	check("The same type is tried before others", find("kong/1.wav", ["kong/1.mp3", "rosen/1.wav"]) === "rosen/1.wav, kong/1.mp3");
	check("Lengths can differ slightly", isSameLength(10, 10.05) && !isSameLength(10, 10.5));
	const file = { kind: "file", getFile: async () => null };
	const createFolder = (name, contents) => ({ kind: "directory", name: name, entries: async function*() { yield* Object.entries(contents); } });
	const locked = { kind: "directory", name: "locked", entries: async function*() { throw new Error("not allowed"); } };
	const files = await readFolder(createFolder("top", { "a.wav": file, locked: locked, inner: createFolder("inner", { "b.wav": file }) }));
	check("Folders inside folders are searched", files.map((file) => file.path).join(", ") === "top/a.wav, top/inner/b.wav");
}

async function checkFolders() {
	const name = "phomeme-check-folders";
	const root = await navigator.storage.getDirectory();
	const [first, second] = [await root.getDirectoryHandle("check-first", { create: true }), await root.getDirectoryHandle("check-second", { create: true })];
	const before = new Folders(name);
	for (const folder of [first, second, first]) {
		await before.add(folder);
	}
	const after = new Folders(name);
	await after.loaded;
	check("Folders are remembered once each, with the last first", after.handles.map((folder) => folder.name).join(", ") === "check-first, check-second");
	after.handles = ["a", "b", "c"].map((name) => ({ name: name, queryPermission: async () => name === "a" ? "granted" : "prompt" }));
	const locked = await after.getLocked(["old/c/1.wav"]);
	check("Folders in the missing paths are asked for first", locked.map((folder) => folder.name).join(", ") === "c, b");
	for (const folders of [before, after]) {
		folders.database.close();
	}
	indexedDB.deleteDatabase(name);
	await root.removeEntry("check-first");
	await root.removeEntry("check-second");
}

async function checkSaving() {
	const state = createExample();
	state.clips[0].start = -1;
	const library = { get: () => ({ path: "voices/Voice 1.wav", duration: 10 }) };
	const file = createProjectFile(state, library);
	const opened = await readProjectFile(file);
	check("Saving and opening gives the same session", JSON.stringify(opened.state) === JSON.stringify(state) && opened.audio.get("audio1").path === "voices/Voice 1.wav" && opened.audio.get("audio1").duration === 10, `${file.size} bytes`);
	const unused = structuredClone(state);
	addGroup(unused, "Unused", "audio2", 5);
	check("Files without clips aren't saved", (await readProjectFile(createProjectFile(unused, library))).audio.size === 1);

	check("Other files are refused", (await getError(readProjectFile(new Blob(["hello"])))) === "it isn't a Phomeme session" && (await getError(readProjectFile(new Blob(["null"])))) === "it isn't a Phomeme session");

	const damages = [
		(state) => { state.clips[0].group = 99; },
		(state) => { state.clips[0].duration = 1000; },
		(state) => { state.clips[0].start = null; },
		(state) => { state.tracks[0].color = 50; },
		(state) => { state.nextId = 1; },
		(state) => { state.tracks[0].pan = 200; },
		(state) => { state.clips[0].pan = "L"; },
		(state) => { delete state.tracks; }
	];
	let caught = 0;
	for (const damage of damages) {
		const project = JSON.parse(await file.text());
		damage(project.state);
		const damaged = new Blob([JSON.stringify(project)]);
		if (await getError(readProjectFile(damaged)) === "it's damaged") caught++;
	}
	check("Damaged projects are refused", caught === damages.length, `${caught} of ${damages.length} caught`);

}

function checkPeaks() {
	const samples = createNoise(500000);
	const peaks = new Peaks([samples]);
	let worst = 0;
	for (const [from, to] of [[0, 500000], [123, 456], [1000, 1001], [70000, 200000], [499990, 600000]]) {
		peaks.read(from, to);
		const part = samples.subarray(from, to);
		const high = part.reduce((most, value) => Math.max(most, value), -Infinity);
		// Blocks can include slightly more than was asked for, but must never miss anything
		if (peaks.high < high) worst = Infinity;
		worst = Math.max(worst, peaks.high - high);
	}
	check("Waveforms never miss a peak", worst < 0.05, `Off by ${worst.toFixed(4)} at most`);
}

function checkTimes() {
	const times = ["4.5", "1:20.5", "1:00:00", ".5", "x", "", "1:2:3:4", "-1:02"].map(parseTime);
	check("Reads typed times", JSON.stringify(times) === JSON.stringify([4.5, 80.5, 3600, 0.5, null, null, null, -62]), times.join(", "));
	check("Shows times", formatTime(80.5) === "1:20.500" && formatTime(59.9999) === "1:00.000" && formatTime(-62.5) === "-1:02.500" && formatTime(-0.0001) === "0:00.000");
}

function checkTyping() {
	const pans = ["L30", "30 r", "-30", "0", "x", "LR5"].map(parsePan);
	check("Reads typed panning", JSON.stringify(pans) === JSON.stringify([-30, 30, -30, 0, null, null]), pans.join(", "));
	const volumes = ["-4.5", "+3 dB", "off", "loud"].map(parseVolume);
	check("Reads typed volumes", JSON.stringify(volumes) === JSON.stringify([-4.5, 3, -40, null]), volumes.join(", "));
}

async function checkMeasuring() {
	// One sample is louder than the rest, which is easy to miss
	const samples = new Float32Array(RATE).fill(0.1);
	samples[31234] = -0.9;
	const state = createState();
	const group = addGroup(state, "Spike", "audio1", 1);
	addTrack(state);
	addTrack(state);
	addClip(state, group, state.tracks[1].id, 0);
	const context = new OfflineAudioContext(2, RATE * 1.5, RATE);
	const buffer = context.createBuffer(1, RATE, RATE);
	buffer.copyToChannel(samples, 0);
	const project = { state: state, onChange: () => {} };
	const engine = new Engine(context, project, { get: () => ({ buffer: buffer }) });
	context.resume = () => {}; // Rendering does this
	await engine.startMeasuring();
	engine.play(0);
	await context.startRendering();
	await new Promise((resolve) => setTimeout(resolve, 200));
	const levels = engine.takeLevels();
	const [quiet, loud] = state.tracks.map((track) => levels.get(track.id));
	const isLevel = (pair, level) => pair.every((value) => Math.abs(value - level) < 0.0001);
	check("Level meters catch single samples", isLevel(loud, 0.9) && isLevel(levels.get(MASTER), 0.9), loud.join(", "));
	check("Each track is measured alone", isLevel(quiet, 0), quiet.join(", "));
}

function checkMeter() {
	check("Levels are in decibels", isClose(toDecibels(1), 0) && Math.abs(toDecibels(0.5) + 6.02) < 0.01 && toDecibels(0) === -Infinity);
	const peaks = [-3.21, 0, 0.01, -0.04, -Infinity].map(formatPeak);
	check("Peaks never claim more room than there is", peaks.join() === "-3.2,0.0,+0.1,0.0,-\u221e", peaks.join());
}

function checkGaps() {
	const state = createState();
	const group = addGroup(state, "Noise", "audio1", 2);
	const [top, bottom] = [addTrack(state).id, addTrack(state).id];
	for (const [track, start] of [[top, 1], [top, 2.5], [top, 7.1], [top, 9.1], [bottom, 6]]) {
		addClip(state, group, track, start);
	}
	// The first two overlap, and the last two touch
	const gap = findGap(state, top, 5);
	const start = findGap(state, top, 0.5);
	const others = [2, 8, 9.1, 20].map((time) => findGap(state, top, time));
	check("Finds gaps between clips", gap.start === 4.5 && gap.end === 7.1 && start.start === 0 && start.end === 1 && others.every((other) => other === null));
	closeGap(state, gap);
	const starts = state.clips.map((clip) => clip.start);
	check("Closing a gap only moves later clips on its track", starts[0] === 1 && starts[1] === 2.5 && starts[2] === 4.5 && isClose(starts[3], 6.5) && starts[4] === 6 && findGap(state, top, 4.5) === null, starts.join(", "));
}

function checkShortcuts() {
	const read = (key, held = {}) => readKeys(Object.assign({ key: key }, held));
	const keys = [read(" "), read("z", { ctrlKey: true }), read("Z", { ctrlKey: true, shiftKey: true }), read("+", { shiftKey: true }), read("Delete", { shiftKey: true }), read("Shift", { shiftKey: true })];
	check("Reads keys", keys.join(" ") === "Space Ctrl+Z Ctrl+Shift+Z + Shift+Delete ", keys.join(" "));

	const stored = new Map();
	const storage = { getItem: (key) => stored.has(key) ? stored.get(key) : null, setItem: (key, value) => stored.set(key, value) };
	const shortcuts = new Shortcuts(storage, "keys");
	shortcuts.set("fit", ["K"]);
	const moved = shortcuts.find("K") === "fit" && shortcuts.get("split").length === 0;
	const reopened = new Shortcuts(storage, "keys");
	check("Shortcuts are remembered, and only do one thing", moved && reopened.find("K") === "fit" && reopened.get("split").length === 0);
	reopened.reset("split");
	check("Resetting a shortcut takes its keys back", reopened.find("K") === "split" && reopened.get("fit").length === 0);
	reopened.set("redo", ["Ctrl+Y"]);
	reopened.set("save", []);
	const removed = reopened.find("Ctrl+Shift+Z") === null && reopened.find("Ctrl+S") === null;
	reopened.resetAll();
	check("Shortcuts can be removed and reset", removed && reopened.find("Ctrl+S") === "save" && stored.get("keys") === "{}");
	stored.set("keys", "{\"save\": 5, \"gone\": [\"Q\"]");
	check("Damaged shortcuts are ignored", new Shortcuts(storage, "keys").find("Ctrl+S") === "save");
}

async function checkRecording() {
	const left = createNoise(5000);
	const right = left.map((sample) => sample * -0.5);
	const context = new OfflineAudioContext(1, 1, RATE);
	const decoded = await context.decodeAudioData(await createWav([left, right], RATE).arrayBuffer());
	const isExact = [left, right].every((samples, i) => decoded.getChannelData(i).every((sample, j) => sample === samples[j]));
	check("Recordings are saved without losing anything", decoded.length === 5000 && decoded.numberOfChannels === 2 && isExact);

	const growing = new GrowingPeaks();
	for (let i = 0; i < 5000; i += 300) {
		growing.add([left.subarray(i, i + 300), right.subarray(i, i + 300)]);
	}
	const whole = new Peaks([left, right]);
	growing.read(512, 2048);
	whole.read(512, 2048);
	check("Waveforms are right while recording", growing.length === 5000 && growing.low === whole.low && growing.high === whole.high);

	// The track being recorded on is silent, and the others aren't
	const project = new Project();
	project.open(createExample());
	project.change((state) => addClip(state, state.groups[0], state.tracks[1].id, 1));
	const loudness = async function(recordingTrack) {
		const output = new OfflineAudioContext(1, RATE, RATE);
		output.resume = () => {};
		const buffer = output.createBuffer(1, RATE * 10, RATE);
		buffer.getChannelData(0).fill(0.25);
		const engine = new Engine(output, project, { get: () => ({ buffer: buffer }) });
		engine.recordingTrack = recordingTrack;
		engine.play(2);
		project.change((state) => { state.tracks[0].volume = state.tracks[0].volume === 0 ? 0.0001 : 0; });
		return (await output.startRendering()).getChannelData(0)[RATE / 2];
	};
	const [both, one] = [await loudness(null), await loudness(project.state.tracks[0].id)];
	check("Only the other tracks play while recording", Math.abs(both - 0.5) < 1e-4 && Math.abs(one - 0.25) < 1e-4, `${both}, ${one}`);

	const stored = new Map();
	const storage = { getItem: (key) => stored.has(key) ? stored.get(key) : null, setItem: (key, value) => stored.set(key, value) };
	new RecordingSettings(storage, "keys").set("device", { id: "abc", label: "Microphone" });
	const isRemembered = new RecordingSettings(storage, "keys").device.id === "abc";
	stored.set("keys", "{\"device\": 5");
	check("The input device is remembered, and damage is ignored", isRemembered && new RecordingSettings(storage, "keys").device.id === "");
}

checkEditing();
checkGaps();
checkMeter();
await checkMeasuring();
checkShortcuts();
checkTyping();
checkUndo();
checkSessions();
checkPeaks();
checkTimes();
await checkPlayback();
await checkRecording();
await checkFinding();
await checkFolders();
await checkSaving();
document.getElementById("checksSummary").textContent = `${results.filter((result) => result.passed).length} of ${results.length} checks passed`;
document.getElementById("checks").append(...results.map(function(result) {
	const item = document.createElement("li");
	item.className = result.passed ? "passed" : "failed";
	const verdict = document.createElement("b");
	verdict.textContent = result.passed ? "Pass" : "Fail";
	item.append(verdict, `${result.name}. ${result.detail}`);
	return item;
}));
