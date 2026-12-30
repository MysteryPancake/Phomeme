// Automatic checks for the parts of the new editor which work without a screen

import { addClip, addGroup, addTrack, clipEnd, findSnap, moveClips, moveTrack, copyClips, detachRange, pasteClips, pasteOnRow, placeFiles, removeGroup, reverseClips, rippleCutRange, ripplePasteClips, ripplePasteOnRow, rippleRemoveClips, rippleTrim, splitClips, trimEnd, trimStart, closeGap, cutRange, findGap, getRangeClips, rowToY, setHeight, yToRow } from "../../scripts/studio/Clips.js";
import { Engine, MASTER, scheduleClips } from "../../scripts/studio/Engine.js";
import { GrowingPeaks, Peaks } from "../../scripts/studio/Peaks.js";
import { createSession, createState, isUnsaved, Project } from "../../scripts/studio/Project.js";
import { createProjectFile, readProjectFile } from "../../scripts/studio/ProjectFile.js";
import { COMMANDS, readKeys, Shortcuts } from "../../scripts/studio/Shortcuts.js";
import { formatTime, parseTime } from "../../scripts/studio/Time.js";
import { formatPeak, toDecibels } from "../../scripts/studio/Meter.js";
import { parsePan, parseVolume } from "../../scripts/studio/MixControls.js";
import { RecordingSettings } from "../../scripts/studio/RecordingSettings.js";
import { findFirstLabel, findRecording, readTranscript } from "../../scripts/studio/Transcripts.js";
import { createWav } from "../../scripts/studio/Wav.js";
import { Folders } from "../../scripts/studio/Folders.js";
import { checkLink, describeContents, download, findIndex, isFromPreset, readIndex, readPresets } from "../../scripts/studio/Presets.js";
import { getFileName, isSameLength, rankMatches, readFolder } from "../../scripts/studio/FileFinder.js";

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

	setHeight(state.tracks[1], 300);
	const edges = [0, 1, 2, 3, 5].map((row) => rowToY(state.tracks, row));
	const rows = [0, 115, 116, 415, 416, 531, 532, 648].map((y) => yToRow(state.tracks, y));
	check("Tracks can have different heights", edges.join() === "0,116,416,532,764" && rows.join() === "0,0,1,1,2,2,3,4", `${edges}, ${rows}`);
	setHeight(state.tracks[1], -50);
	const smallest = state.tracks[1].height;
	setHeight(state.tracks[1], 99999);
	check("Track heights have limits", smallest === 34 && state.tracks[1].height === 800);
	delete state.tracks[1].height;

	moveTrack(state, state.tracks[0].id, 4);
	check("Moving a track past the last one adds more above it", names() === "Track 1,Track 3,Track 4,Track 5,Track 2" && state.clips.length === 1, names());

	check("Snapping picks the closest edge", isClose(findSnap([1, 5], [1.3, 5.1, 9], 0.5), 0.1) && findSnap([1], [3], 0.5) === 0);
}

// Reversed clips have to be edited from the other end of the recording
function checkReversing() {
	const state = createExample();
	const [clip] = state.clips;
	const describe = (clip) => [clip.start, clip.offset, clip.duration].map((value) => Number(value.toFixed(6))).join(" ");
	const reverse = (isReversed) => reverseClips(state, idsOf(state.clips), isReversed);
	const original = JSON.stringify(state);
	reverse(true);
	reverse(false);
	check("Reversing twice changes nothing", JSON.stringify(state) === original);

	reverse(true);
	trimStart(state, clip, 3);
	const start = describe(clip);
	trimEnd(state, clip, 7);
	check("Trimming a reversed clip keeps the sound in place", start === "3 0 8" && describe(clip) === "3 4 4", `${start}, ${describe(clip)}`);
	const [right] = splitClips(state, idsOf([clip]), 4);
	check("Splitting a reversed clip joins up", describe(clip) === "3 7 1" && describe(right) === "4 4 3", `${describe(clip)}, ${describe(right)}`);
	trimStart(state, clip, -99);
	trimEnd(state, right, 99);
	check("Reversed clips can't be trimmed past the recording", describe(clip) === "1 7 3" && describe(right) === "4 0 7", `${describe(clip)}, ${describe(right)}`);

	state.clips = [right];
	const range = { top: 0, bottom: 0, start: 5, end: 6 };
	const copied = getRangeClips(state, range).map(describe).join();
	cutRange(state, range);
	const left = state.clips.map(describe).sort().join(", ");
	check("Ranges take the right part of reversed clips", copied === "5 5 1" && left === "4 6 1, 6 0 5" && state.clips.every((clip) => clip.reversed), `${copied}, leaving ${left}`);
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
	const [pasted] = pasteOnRow(target, copied, 4, 0);
	const group = target.groups.find((other) => other.id === pasted.group);
	check("Pasting into another project brings the recording", group.audio === "audio1" && group.name === "Voice / 1" && isClose(pasted.start, 4) && target.tracks.length === 1);
	pasteOnRow(target, copied, 20, 0);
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

	const backwards = samples.slice().reverse();
	state = createTimeline();
	reverseClips(state, idsOf(state.clips), true);
	difference = largestDifference(await render(state, samples, 2.5), backwards, shift);
	check("A reversed clip plays every sample backwards", difference === 0, `Largest difference ${difference}`);
	for (const time of [0.4, 0.71234567, 1.1, 1.2345678, 1.9]) {
		splitClips(state, idsOf(state.clips), time);
	}
	trimStart(state, state.clips[0], 0.2);
	trimStart(state, state.clips[0], 0);
	difference = largestDifference(await render(state, samples, 2.5), backwards, shift);
	const later = largestDifference(await render(state, samples, 1, 0.98765432), backwards, shift + Math.round(0.98765432 * RATE));
	check("Splitting and trimming a reversed clip can't be heard", state.clips.length === 6 && difference === 0 && later === 0, `Largest difference ${Math.max(difference, later)}`);
	state = createTimeline();
	reverseClips(state, idsOf(state.clips), true);
	const short = samples.slice(0, RATE);
	difference = largestDifference(await render(state, short, 2.5), short.slice().reverse(), shift - RATE);
	check("A reversed clip stays in place if its file is shorter", difference === 0, `Largest difference ${difference}`);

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
	engine.getPart = () => ({ start: 0.3, end: 0.3, repeats: true });
	engine.play(0);
	const repeats = engine.playing.passes.length;
	engine.stop();
	check("Looping a range with no length doesn't repeat forever", repeats > 1 && repeats < 400, repeats);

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
	reverseClips(state, idsOf(state.clips), true);
	const tiers = [{ name: "words", labels: [{ start: 1, end: 2, label: "hello" }, { start: 2, end: 2.5, label: "you" }] }];
	const library = { get: () => ({ path: "voices/Voice 1.wav", duration: 10, tiers: tiers }) };
	const file = createProjectFile(state, library);
	const opened = await readProjectFile(file);
	check("Saving and opening gives the same session", JSON.stringify(opened.state) === JSON.stringify(state) && opened.audio.get("audio1").path === "voices/Voice 1.wav" && opened.audio.get("audio1").duration === 10, `${file.size} bytes`);
	check("Sessions keep their transcripts", JSON.stringify(opened.audio.get("audio1").tiers) === JSON.stringify(tiers));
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
		(state) => { state.tracks[0].height = 1e9; },
		(state) => { state.clips[0].pan = "L"; },
		(state) => { state.clips[0].reversed = "yes"; },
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

	const badTiers = [5, [null], [{ name: "words" }], [{ name: "words", labels: [{ start: 2, end: 1, label: "a" }] }], [{ name: "words", labels: [{ start: 2, end: 3, label: "a" }, { start: 1, end: 2, label: "b" }] }]];
	let refused = 0;
	for (const bad of badTiers) {
		const project = JSON.parse(await file.text());
		project.audio.audio1.tiers = bad;
		if (await getError(readProjectFile(new Blob([JSON.stringify(project)]))) === "it's damaged") refused++;
	}
	check("Damaged transcripts are refused", refused === badTiers.length, `${refused} of ${badTiers.length} caught`);
}

async function checkTranscripts() {
	const load = async (path) => readTranscript(path, await (await fetch(`../formats/${path}`)).blob());
	const gentle = await load("gentle/rosen.json");
	const [words, phones] = gentle;
	check("Reads Gentle transcripts", words.labels.length === 93 && phones.labels.length === 270 && words.labels[0].label === "Conversations" && phones.labels[0].label === "k", `${words.labels.length} words, ${phones.labels.length} phonemes`);

	const long = await load("textgrid/rosen-long.TextGrid");
	const short = await load("textgrid/rosen-short.TextGrid");
	const sizes = long.map((tier) => `${tier.name} ${tier.labels.length}`).join(", ");
	check("Reads TextGrids", sizes === "ORT 93, KAN 93, MAU 295" && JSON.stringify(long) === JSON.stringify(short), sizes);
	check("Both formats give the same words at the same times", words.labels.every((word, i) => {
		const other = long[0].labels[i];
		return word.label.toLowerCase() === other.label.toLowerCase() && Math.abs(word.start - other.start) < 0.001 && Math.abs(word.end - other.end) < 0.001;
	}));

	// The same tier in Praat's other layouts, with the things which are easy to misread
	const expected = JSON.stringify([{ name: "Mary", labels: [{ start: 0.5, end: 1, label: "say \"5 = 6\"" }, { start: 1, end: 2.3, label: "wow! 7" }] }]);
	const freeForm = `"ooTextFile"\n"TextGrid"\n0 2.3 ! from 0 to 9\n<exists>\n2 tiers\n"IntervalTier" "Mary" ! tier 1\n0 2.3\n3 intervals coming\n0 0.5 ""\n0.5 1 "say ""5 = 6"""\n1 2.3 "wow! 7"\n"TextTier" "bell"\n0 2.3\n1 point coming\n1.5 "ding"`;
	const indented = `File type = "ooTextFile"\r\nObject class = "TextGrid"\r\n\r\n\t0\r\n\t2.3\r\n<exists>\r\n1\r\n\r\n\r\n\t"IntervalTier"\r\n\t"Mary"\r\n0\r\n2.3\r\n\t\t2\r\n\r\n0.5\r\n1\r\n"say ""5 = 6"""\r\n1\r\n2.3\r\n"wow! 7"`;
	const utf16 = new Uint8Array(2 + freeForm.length * 2);
	utf16.set([0xfe, 0xff]);
	for (let i = 0; i < freeForm.length; i++) utf16[3 + i * 2] = freeForm.charCodeAt(i);
	const layouts = [freeForm, indented, utf16];
	const read = await Promise.all(layouts.map((layout) => readTranscript("a.TextGrid", new Blob([layout]))));
	check("Reads every TextGrid layout", read.every((tiers) => JSON.stringify(tiers) === expected), read.map((tiers) => tiers[0].labels.length).join(", "));

	const empty = await Promise.all(["free-form", "long", "short", "short-indented"].map((name) => getError(load(`textgrid/empty-${name}.TextGrid`))));
	check("Transcripts with no labels are refused", empty.every((error) => error === "it has no timed labels"), empty.join(", "));
	const others = [["a.json", "hello"], ["a.json", "null"], ["a.json", "[]"], ["a.TextGrid", "hello"], ["a.TextGrid", freeForm.slice(0, 140)]];
	const errors = await Promise.all(others.map(([name, text]) => getError(readTranscript(name, new Blob([text])))));
	check("Other files aren't read as transcripts", errors.every((error) => typeof error === "string" && error.startsWith("it")), errors.join(", "));

	const files = ["Poem.mp3", "1.wav", "1.mp3"].map((name) => ({ name: name }));
	check("Transcripts find their recording, but never guess", findRecording("poem.TextGrid", files) === files[0] && findRecording("1.json", files) === null && findRecording("align.json", files) === null);
	const { labels } = words;
	check("Finds the first visible label", findFirstLabel(labels, 0) === 0 && findFirstLabel(labels, labels[5].start + 0.001) === 5 && findFirstLabel(labels, 999) === 92);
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

function checkCutting() {
	const describe = (state) => state.clips.map((clip) => [clip.track, clip.start, clip.offset, clip.duration].map((value) => Number(value.toFixed(6))).join(" ")).sort().join(", ");
	const cut = function(start, end, prepare = () => {}) {
		const state = createExample(); // From 1 to 11 seconds
		const [top, bottom] = state.tracks.map((track) => track.id);
		addClip(state, state.groups[0], top, 12);
		addClip(state, state.groups[0], bottom, 5);
		prepare(state);
		cutRange(state, { top: 0, bottom: 0, start: start, end: end });
		return { state: state, text: describe(state), expect: (...clips) => clips.map(([row, ...times]) => [[top, bottom][row], ...times].join(" ")).sort().join(", ") };
	};
	const other = [1, 5, 0, 10];
	const middle = cut(3, 5);
	check("Cutting the middle of a clip leaves a gap", middle.text === middle.expect([0, 1, 0, 2], [0, 5, 4, 6], [0, 12, 0, 10], other) && idsOf(middle.state.clips).size === 4, middle.text);
	const first = middle.state.clips.find((clip) => clip.start === 1);
	trimEnd(middle.state, first, 99);
	check("What was cut can be brought back", isClose(first.duration, 10));
	const start = cut(0.5, 3);
	check("Cutting the start of a clip", start.text === start.expect([0, 3, 2, 8], [0, 12, 0, 10], other), start.text);
	const across = cut(9, 14);
	check("Cutting across two clips", across.text === across.expect([0, 1, 0, 8], [0, 14, 2, 8], other), across.text);
	const whole = cut(1, 11);
	check("Cutting a whole clip removes it", whole.text === whole.expect([0, 12, 0, 10], other), whole.text);
	const uncut = cut(50, 60).state;
	const before = JSON.stringify(uncut);
	const range = { top: 0, bottom: 0, start: 9, end: 14 };
	const parts = getRangeClips(uncut, range);
	const isRight = parts.length === 2 && isClose(parts[0].start, 9) && isClose(parts[0].offset, 8) && isClose(parts[0].duration, 2) && isClose(parts[1].start, 12) && isClose(parts[1].offset, 0) && isClose(parts[1].duration, 2);
	check("Copying a range only takes the parts inside it", isRight && JSON.stringify(uncut) === before, JSON.stringify(parts));
	cutRange(uncut, range);
	pasteClips(uncut, copyClips(uncut, parts).clips, 9);
	check("Pasting a cut range puts the same sound back", uncut.clips.length === 5 && describe({ clips: getRangeClips(uncut, range) }) === describe({ clips: parts }));
	const both = cut(50, 60);
	const wide = { top: 0, bottom: 5, start: 6, end: 8 }; // Past the last track
	const taken = copyClips(both.state, getRangeClips(both.state, wide));
	cutRange(both.state, wide);
	const cutText = describe(both.state);
	const isCut = cutText === both.expect([0, 1, 0, 5], [0, 8, 7, 3], [0, 12, 0, 10], [1, 5, 0, 1], [1, 8, 3, 7]);
	const placed = pasteOnRow(both.state, taken, 30, 0);
	check("A range can cover several tracks", isCut && describe({ clips: placed }) === both.expect([0, 30, 5, 2], [1, 30, 1, 2]), cutText);
	const lower = pasteOnRow(both.state, taken, 40, 1).map((clip) => both.state.tracks.findIndex((track) => track.id === clip.track));
	check("Pasting begins on the chosen track, and adds more to keep the arrangement", lower.join() === "1,2" && both.state.tracks.length === 3, lower);
	const second = both.state.clips.filter((clip) => clip.track === both.state.tracks[1].id).slice(0, 1);
	const fromBlank = pasteOnRow(both.state, copyClips(both.state, second, 0), 50, 0);
	check("Copying a range remembers empty tracks above the clips", fromBlank[0].track === both.state.tracks[1].id);
	const hidden = cut(0, 2, (state) => moveClips(state, idsOf([state.clips[0]]), -3, 0));
	check("Cutting from 0 leaves nothing out of reach", hidden.text === hidden.expect([0, 2, 4, 6], [0, 12, 0, 10], other), hidden.text);
}

function checkDetaching() {
	const describe = (clips) => clips.map((clip) => [clip.start, clip.offset, clip.duration].map((value) => Number(value.toFixed(6))).join(" ")).join(", ");
	const range = { top: 0, bottom: 0, start: 3, end: 5 };
	let state = createExample();
	let pieces = detachRange(state, idsOf(state.clips), range);
	check("Detaching a word leaves the rest of its clip", describe(pieces) === "3 2 2" && describe(state.clips) === "1 0 2, 3 2 2, 5 4 6", describe(state.clips));
	pieces = detachRange(state, idsOf(state.clips), range);
	check("Detaching it again changes nothing", describe(pieces) === "3 2 2" && state.clips.length === 3);
	state = createExample();
	addClip(state, state.groups[0], state.tracks[0].id, 2);
	addClip(state, state.groups[0], state.tracks[1].id, 2);
	pieces = detachRange(state, idsOf(state.clips.slice(0, 1)), range);
	check("Detaching leaves other clips alone", describe(pieces) === "3 2 2" && state.clips.length === 5);
	state = createExample();
	pieces = detachRange(state, idsOf(state.clips), { top: 0, bottom: 0, start: 1, end: 11 });
	check("Detaching a whole clip doesn't split it", describe(pieces) === "1 0 10" && state.clips.length === 1);
}

function checkRipples() {
	// Clips which touch, then a gap, and another track which has one clip
	const create = function() {
		const state = createState();
		const group = addGroup(state, "Noise", "audio1", 2);
		const [top, bottom] = [addTrack(state).id, addTrack(state).id];
		for (const [track, start] of [[top, 0], [top, 2], [top, 4], [top, 8], [bottom, 5]]) {
			addClip(state, group, track, start);
		}
		return state;
	};
	const describe = (state) => state.tracks.map((track) => state.clips.filter((clip) => clip.track === track.id).sort((a, b) => a.start - b.start).map((clip) => `${Number(clip.start.toFixed(6))}-${Number(clipEnd(clip).toFixed(6))}`).join(" ")).join(" / ");
	const test = function(name, edit, expected) {
		const state = create();
		edit(state, state.clips);
		check(name, describe(state) === expected, describe(state));
	};
	test("Ripple delete closes the gap, on that track only", (state, clips) => rippleRemoveClips(state, idsOf([clips[1]])), "0-2 2-4 6-8 / 5-7");
	test("Ripple delete closes several gaps", (state, clips) => rippleRemoveClips(state, idsOf([clips[0], clips[2]])), "0-2 4-6 / 5-7");
	test("Ripple delete keeps time which other clips use", function(state, clips) {
		clips[2].start = 3;
		rippleRemoveClips(state, idsOf([clips[1]]));
	}, "0-2 2-4 7-9 / 5-7");
	test("Ripple deleting a range moves all of its tracks", (state) => rippleCutRange(state, { top: 0, bottom: 1, start: 1, end: 4.5 }), "0-1 1-2.5 4.5-6.5 / 1.5-3.5");
	test("Ripple trimming the start", (state, clips) => rippleTrim(state, idsOf([clips[1]]), 2.5, true), "0-2 2-3.5 3.5-5.5 7.5-9.5 / 5-7");
	test("Ripple trimming the end", (state, clips) => rippleTrim(state, idsOf([clips[1]]), 2.5, false), "0-2 2-2.5 2.5-4.5 6.5-8.5 / 5-7");
	test("Ripple trimming outside a clip does nothing", (state, clips) => rippleTrim(state, idsOf([clips[1]]), 5, true), "0-2 2-4 4-6 8-10 / 5-7");
	test("Ripple paste makes room, splitting what's in the way", (state, clips) => ripplePasteOnRow(state, copyClips(state, [clips[3]]), 3, 0), "0-2 2-3 3-5 5-6 6-8 10-12 / 5-7");
	test("Ripple paste can add tracks", (state, clips) => ripplePasteOnRow(state, copyClips(state, [clips[3]]), 3, 2), "0-2 2-4 4-6 8-10 / 5-7 / 3-5");
	test("Ripple duplicate makes room", (state, clips) => ripplePasteClips(state, clips.slice(0, 2), 4), "0-2 2-4 4-6 6-8 8-10 12-14 / 5-7");
	test("Ripple cut and paste puts everything back", function(state, clips) {
		const copied = copyClips(state, [clips[1]]);
		rippleRemoveClips(state, idsOf([clips[1]]));
		ripplePasteOnRow(state, copied, 2, 0);
	}, "0-2 2-4 4-6 8-10 / 5-7");
	const usual = COMMANDS.flatMap((command) => command.keys);
	check("No two commands have the same keys", new Set(usual).size === usual.length);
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

function getProblem(action) {
	try {
		action();
		return null;
	} catch (error) {
		return error.message;
	}
}

async function checkPresets() {
	const base = "https://example.com/voice/index.json";
	const unsafe = ["javascript:alert(1)", "data:audio/wav;base64,AAAA", "http://example.com/a.mp3", "file:///C:/a.mp3", "blob:https://example.com/1", "https://user:pass@example.com/a.mp3", `https://example.com/${"a".repeat(3000)}`, "//", 5, null, { toString: () => "https://example.com" }];
	const allowed = unsafe.filter((link) => getProblem(() => checkLink(link, base)) === null);
	check("Unsafe links are refused", allowed.length === 0, allowed.join(", "));
	check("Safe links work", checkLink("a b.mp3", base) === "https://example.com/voice/a%20b.mp3" && checkLink("http://localhost:8000/a.mp3") === "http://localhost:8000/a.mp3");

	const raw = "https://raw.githubusercontent.com/me/voice";
	const typed = [["https://github.com/me/voice", `${raw}/HEAD/index.json`], ["github.com/me/voice.git", `${raw}/HEAD/index.json`], ["https://github.com/me/voice/blob/main/b/list.json", `${raw}/main/b/list.json`], ["example.com/voice/", base], [` ${base} `, base], ["http://localhost:8000/v", "http://localhost:8000/v/index.json"]];
	const wrong = typed.filter(([text, expected]) => findIndex(text) !== expected).map(([text]) => `${text} gave ${findIndex(text)}`);
	check("Finds a preset from what was typed", wrong.length === 0, wrong.join(", "));

	const good = { name: "A\u202e<b>\n", audio: "a.mp3", transcript: "a.json", extra: "x" };
	const index = readIndex(JSON.stringify([good, good, null, 5, {}, { name: "B", audio: "javascript:alert(1)" }, { name: "C", audio: "c.mp3", transcript: "http://example.com/c.json" }, { audio: "d%20d.mp3", video: "d.mp4" }, { name: "E", transcript: "e.json" }]), base);
	check("Only usable recordings are kept, with only the expected values", index.name === "voice" && index.skipped === 6 && JSON.stringify(index.recordings) === JSON.stringify([
		{ name: "A <b>", audio: "https://example.com/voice/a.mp3", transcript: "https://example.com/voice/a.json", video: null },
		{ name: "d d.mp3", audio: "https://example.com/voice/d%20d.mp3", transcript: null, video: "https://example.com/voice/d.mp4" },
		{ name: "E", audio: null, transcript: "https://example.com/voice/e.json", video: null }
	]), JSON.stringify(index.recordings));
	const contents = index.recordings.map(describeContents).join();
	check("Shows what recordings contain", contents === "Transcript + audio,Audio + video,Transcript", contents);
	const named = readIndex(JSON.stringify({ name: "Me", author: 5, recordings: [good] }), base);
	check("Presets can have a name", named.name === "Me" && named.author === "" && named.recordings.length === 1);
	const damaged = ["<html>", "null", "5", "{}", "[]", "{\"recordings\": 5}", JSON.stringify(new Array(6000).fill(good))].map((text) => getProblem(() => readIndex(text, base)));
	check("Damaged presets are refused", damaged.every((message) => message && message.startsWith("it")), damaged.join(", "));
	check("Damaged lists of presets are cleaned", readPresets(null).length === 0 && readPresets([null, { name: "A" }, { name: "A", url: "javascript:1" }, { name: "A", url: base }]).length === 1);

	const presets = [{ url: base }];
	check("Knows which files are from a preset", isFromPreset("https://example.com/voice/a.mp3", presets) && !isFromPreset("https://example.com/voice2/a.mp3", presets) && !isFromPreset(checkLink("https://example.com/voice/../a.mp3"), presets));
	check("Links give readable file names", getFileName("https://example.com/my%20voice/a%20b.mp3?x=1/2") === "a b.mp3" && getFileName("c/100%.wav") === "100%.wav");

	// Pretends to be a site, to try things which are hard to host
	const realFetch = window.fetch;
	const respond = (body, headers = {}) => { window.fetch = async () => ({ ok: true, url: base, headers: new Headers(headers), body: body }); };
	const endless = () => new ReadableStream({ pull: (controller) => controller.enqueue(new Uint8Array(500000)) });
	respond(endless(), { "Content-Length": "10" });
	const lying = await getError(download(base, "index"));
	respond(endless(), { "Content-Length": "999999999" });
	const honest = await getError(download(base, "index"));
	window.fetch = async () => ({ ok: true, url: "http://example.com/", headers: new Headers(), body: endless() });
	const redirected = await getError(download(base, "index"));
	window.fetch = async () => ({ ok: false, status: 404 });
	const absent = await getError(download(base, "index"));
	window.fetch = realFetch;
	check("Downloads which are too big or redirected are stopped", lying === "it's over 2 MB" && honest === lying && redirected.includes("https") && absent === "the file doesn't exist", [lying, honest, redirected, absent].join(", "));
}

checkEditing();
checkReversing();
checkCutting();
checkDetaching();
checkRipples();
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
await checkTranscripts();
await checkPresets();
document.getElementById("checksSummary").textContent = `${results.filter((result) => result.passed).length} of ${results.length} checks passed`;
document.getElementById("checks").append(...results.map(function(result) {
	const item = document.createElement("li");
	item.className = result.passed ? "passed" : "failed";
	const verdict = document.createElement("b");
	verdict.textContent = result.passed ? "Pass" : "Fail";
	item.append(verdict, `${result.name}. ${result.detail}`);
	return item;
}));
