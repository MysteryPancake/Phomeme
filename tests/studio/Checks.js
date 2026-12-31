// Automatic checks for the parts of the new editor which work without a screen

import { getBoundaries, snapSlip } from "../../scripts/studio/Boundaries.js";
import { addClip, addGroup, addTrack, canRippleCutRange, canSplit, canTrim, clipEnd, findSnap, moveClips, moveTrack, copyClips, createLayer, detachRange, pasteClips, pasteOnRow, placeSources, removeGroup, reverseClips, rippleCutRange, rippleEdit, ripplePasteClips, ripplePasteOnRow, rippleRemoveClips, rippleTrim, slipClips, splitClips, trimEnd, trimStart, closeGap, cutRange, findGap, getClipGroups, getHeight, getRangeClips, LAYER_HEIGHT, rowToY, setHeight, toRecordingTime, yToRow } from "../../scripts/studio/Clips.js";
import { COMMANDS, isAvailable } from "../../scripts/studio/Commands.js";
import { Engine, MASTER, scheduleClips } from "../../scripts/studio/Engine.js";
import { findSnapSize, formatBeats, getBand, getBar, getBeat, getTicks, parseSignature, parseTempo, snapToGrid, SNAPS } from "../../scripts/studio/Grid.js";
import { areSameTiers, findEdge, moveBoundary, resetLabel, stretchWords } from "../../scripts/studio/Labels.js";
import { canResetLink, canUnlink, extractLayer, extractLayerPart, followLinks, getFileUses, getLayerParts, getSound, linkClips, moveLayerPart, pairLayers, removeLayerPart, resetLinks, splitLayerPart, trimLayerPart, unlinkClips } from "../../scripts/studio/Layers.js";
import { COLUMNS, FileColumns, getCellText, sortGroups } from "../../scripts/studio/FileColumns.js";
import { getFileRows } from "../../scripts/studio/FileRows.js";
import { Files } from "../../scripts/studio/Files.js";
import { Library } from "../../scripts/studio/Library.js";
import { GrowingPeaks, Peaks } from "../../scripts/studio/Peaks.js";
import { createSession, createState, isUnsaved, Project } from "../../scripts/studio/Project.js";
import { createProjectFile, readProjectFile } from "../../scripts/studio/ProjectFile.js";
import { readKeys, Shortcuts } from "../../scripts/studio/Shortcuts.js";
import { formatTime, parseTime } from "../../scripts/studio/Time.js";
import { formatPeak, toDecibels } from "../../scripts/studio/Meter.js";
import { createSound, getBeats, Metronome, SOUNDS } from "../../scripts/studio/Metronome.js";
import { parsePan, parseVolume } from "../../scripts/studio/MixControls.js";
import { RecordingSettings } from "../../scripts/studio/RecordingSettings.js";
import { createTranscript, findFirstLabel, findRecording, readTranscript } from "../../scripts/studio/Transcripts.js";
import { isVideo, readVideo } from "../../scripts/studio/Video.js";
import { TimelineInput } from "../../scripts/studio/TimelineInput.js";
import { TimelineView } from "../../scripts/studio/TimelineView.js";
import { createWav } from "../../scripts/studio/Wav.js";
import { Folders } from "../../scripts/studio/Folders.js";
import { countExisting, describeRecording, planFiles, writePreset } from "../../scripts/studio/PresetExport.js";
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
	const group = addGroup(state, "Voice / 1", { audio: "audio1", transcript: "words1" }, 10);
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
	const wasUndone = JSON.stringify(project.state) === original && !isUnsaved(project.session);
	project.redo();
	check("Undo and redo", wasUndone && JSON.stringify(project.state) === moved && isUnsaved(project.session));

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
	check("Cancelling or changing nothing adds no undo", JSON.stringify(project.state) === original && project.undoStack.length === 0 && !isUnsaved(project.session));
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
	addGroup(target, "Other", { audio: "audio9" }, 3);
	const [pasted] = pasteOnRow(target, copied, 4, 0);
	const group = target.groups.find((other) => other.id === pasted.group);
	check("Pasting into another project brings the recording", group.files.audio === "audio1" && group.name === "Voice / 1" && isClose(pasted.start, 4) && target.tracks.length === 1);
	pasteOnRow(target, copied, 20, 0);
	check("Pasting again reuses the recording", target.groups.length === 2 && target.clips.length === 2);

	const file = { name: "New", files: { audio: "audio5" }, duration: 2 };
	placeSources(target, [file, file], 1, 0);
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
		const group = addGroup(state, "Noise", { audio: "audio1", transcript: "words1" }, 2);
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

	const separate = unlinkClips(state, idsOf([state.clips[2]]));
	linkClips(state, idsOf([...state.clips.filter((clip) => !separate.includes(clip)), ...separate]));
	difference = largestDifference(await render(state, samples, 2.5), samples, shift);
	check("Linking can't be heard", state.clips.length === 5 + 1 && state.clips.some((clip) => clip.layers) && difference === 0, `Largest difference ${difference}`);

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
	const files = {
		audio1: { kind: "audio", path: "voices/Voice 1.wav", duration: 10 },
		words1: { kind: "transcript", path: "Voice 1.json", duration: 3.5, tiers: tiers, importedTiers: tiers },
		audio2: { kind: "audio", path: "Voice 2.wav", duration: 10 },
		words2: { kind: "transcript", path: "Voice 2.json", duration: 3.5, tiers: tiers, importedTiers: tiers }
	};
	const library = { get: (id) => files[id] };
	const file = createProjectFile(state, library);
	const opened = await readProjectFile(file);
	check("Saving and opening gives the same session", JSON.stringify(opened.state) === JSON.stringify(state) && opened.files.get("audio1").path === "voices/Voice 1.wav" && opened.files.get("audio1").duration === 10, `${file.size} bytes`);
	check("Sessions keep their transcripts, which are separate files", areSameTiers(opened.files.get("words1").tiers, tiers) && opened.files.get("words1").path === "Voice 1.json" && !opened.files.get("audio1").tiers);
	const lone = createState();
	addTrack(lone);
	addClip(lone, addGroup(lone, "a.json", { transcript: "words1" }, 3.5), lone.tracks[0].id, 0);
	const alone = await readProjectFile(createProjectFile(lone, library));
	check("Sessions can use transcripts with no audio", alone.files.size === 1 && alone.files.get("words1").kind === "transcript");
	const edited = moveBoundary(tiers, 2, 1.8).tiers;
	const both = createProjectFile(state, { get: (id) => id === "words1" ? { ...files.words1, tiers: edited } : files[id] });
	const { tiers: openedTiers, importedTiers } = (await readProjectFile(both)).files.get("words1");
	check("Sessions keep changes to timing, and what it was before", areSameTiers(openedTiers, edited) && areSameTiers(importedTiers, tiers) && !(await file.text()).includes("importedTiers"));
	const mismatched = JSON.parse(await both.text());
	mismatched.files.words1.importedTiers[0].labels.pop();
	check("Timing which doesn't match its transcript is refused", await getError(readProjectFile(new Blob([JSON.stringify(mismatched)]))) === "it's damaged");
	const linked = structuredClone(state);
	addClip(linked, addGroup(linked, "Voice / 2", { audio: "audio2", transcript: "words2" }, 10), linked.tracks[1].id, 2);
	const [{ layers }] = linkClips(linked, idsOf(linked.clips));
	linked.clips[0].isOpen = true;
	const openedLinked = await readProjectFile(createProjectFile(linked, library));
	check("Sessions keep linked clips and all of their recordings", JSON.stringify(openedLinked.state.clips) === JSON.stringify(linked.clips) && openedLinked.files.size === 4);
	let badLayers = 0;
	const layerDamages = [(layers) => { layers[0].kind = "smell"; }, (layers) => { layers[0].pieces[0].group = 99; }, (layers) => { layers[0].pieces[0].duration = 1000; }, (layers) => { layers.length = 0; }, (layers) => { layers[0].pieces = []; }];
	for (const damage of layerDamages) {
		const project = JSON.parse(await createProjectFile(linked, library).text());
		damage(project.state.clips[0].layers);
		if (await getError(readProjectFile(new Blob([JSON.stringify(project)]))) === "it's damaged") badLayers++;
	}
	check("Damaged layers are refused", layers.length === 4 && badLayers === layerDamages.length, `${badLayers} of ${layerDamages.length} caught`);
	const unused = structuredClone(state);
	addGroup(unused, "Unused", { audio: "audio2" }, 5);
	check("Files without clips aren't saved", (await readProjectFile(createProjectFile(unused, library))).files.size === 2);

	check("Other files are refused", (await getError(readProjectFile(new Blob(["hello"])))) === "it isn't a Phomeme session" && (await getError(readProjectFile(new Blob(["null"])))) === "it isn't a Phomeme session");

	const damages = [
		(state) => { state.clips[0].group = 99; },
		(state) => { state.clips[0].duration = 1000; },
		(state) => { state.clips[0].start = null; },
		(state) => { state.tracks[0].color = 50; },
		(state) => { state.nextId = 1; },
		(state) => { state.bpm = 0; },
		(state) => { state.beats = 2.5; },
		(state) => { state.beatUnit = 3; },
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
		project.files.words1.tiers = bad;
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
	const group = addGroup(state, "Spike", { audio: "audio1" }, 1);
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

// Menus grey out edits which would do nothing
function checkPossible() {
	const state = createExample(); // One clip from 1 to 11, using its whole recording
	const [clip] = state.clips;
	check("Splitting has to be inside a clip", canSplit(clip, 5) && ![0, 1, 11, 12].some((time) => canSplit(clip, time)));
	const canTrims = (isStart, times) => times.map((time) => canTrim(state, clip, time, isStart)).join();
	const whole = [canTrims(true, [0, 1, 5, 11]), canTrims(false, [1, 5, 11, 12])];
	trimStart(state, clip, 4);
	trimEnd(state, clip, 6);
	const hidden = [canTrims(true, [2, 4, 5, 7]), canTrims(false, [3, 5, 6, 8])];
	check("Trimming has to change the clip", [...whole, ...hidden].join(" ") === "false,false,true,false false,true,false,false true,false,true,false false,true,false,true", [...whole, ...hidden].join(" "));
	check("Checking doesn't change the clip", clip.start === 4 && clip.duration === 2);
	const canCut = (start, end, row = 0) => canRippleCutRange(state, { top: row, bottom: row, start: start, end: end });
	check("Ripple deleting a range needs something in or after it", canCut(1, 2) && canCut(5, 9) && !canCut(6, 9) && !canCut(1, 2, 9));
}

function checkBoundaries() {
	const state = createExample(); // One clip from 1 to 11, using its whole recording
	const [clip] = state.clips;
	const words = { name: "words", labels: [{ start: 1, end: 2, label: "a" }, { start: 2, end: 4, label: "b" }, { start: 6, end: 8, label: "c" }] };
	const phones = { name: "phones", labels: [{ start: 1, end: 1.5, label: "x" }, { start: 1.5, end: 2, label: "y" }] };
	const list = (tiers, includesHidden) => getBoundaries(clip, tiers, includesHidden).map((time) => Number(time.toFixed(6))).join(" ");
	const whole = list([words]);
	trimStart(state, clip, 4);
	trimEnd(state, clip, 8);
	const [visible, hidden] = [list([words]), list([words], true)];
	check("Finds where words start and end", whole === "2 3 3 5 7 9" && visible === "5 7" && hidden === "2 3 3 5 7 9", [whole, visible, hidden].join(", "));
	check("Labels too small to see are left out", getBoundaries(clip, [phones], true, 0.6).length === 0 && getBoundaries(clip, [phones], true, 0.4).length === 4);
	// It plays from 3 to 7 in the recording, between 4 and 8
	const slips = [0.9, -1.1, 0.5, 0].map((distance) => snapSlip(clip, getBoundaries(clip, [words], true), distance, 0.2));
	check("Slipping puts a word at either end of the clip when it's close", slips.join(" ") === "1 -1  ", slips.join(" "));
	reverseClips(state, idsOf(state.clips), true);
	check("Finds words in reversed clips", list([words]) === "7 5", list([words]));
}

function checkSlipping() {
	const state = createExample();
	const [clip] = state.clips;
	const ids = idsOf(state.clips);
	const describe = () => [clip.start, clip.offset, clip.duration].map((value) => Number(value.toFixed(6))).join(" ");
	slipClips(state, ids, 1);
	const whole = describe();
	trimStart(state, clip, 4);
	trimEnd(state, clip, 6);
	const steps = [[1], [-2], [99], [-99]].map(([seconds]) => {
		slipClips(state, ids, seconds);
		return describe();
	});
	check("Slipping moves the recording but not the clip", whole === "1 0 10" && steps.join(", ") === "4 2 2, 4 4 2, 4 0 2, 4 8 2", steps.join(", "));
	reverseClips(state, ids, true);
	slipClips(state, ids, -3);
	check("Slipping a reversed clip follows the mouse too", describe() === "4 5 2", describe());
}

function checkGrid() {
	const waltz = { bpm: 120, beats: 3, beatUnit: 4 };
	const compound = { bpm: 120, beats: 6, beatUnit: 8 };
	check("Beats and bars follow the tempo and time signature", isClose(getBeat(waltz), 0.5) && isClose(getBar(waltz), 1.5) && isClose(getBeat(compound), 0.25) && isClose(getBar(compound), 1.5));

	const typed = [["120", 120], ["92.5 bpm", 92.5], ["0", null], ["1000", null], ["fast", null]];
	check("Reads typed tempos", typed.every(([text, bpm]) => parseTempo(text) === bpm));
	const signatures = [["3/4", 3, 4], [" 12 / 8 ", 12, 8]].every(([text, beats, unit]) => parseSignature(text, waltz, false).beats === beats && parseSignature(text, waltz, true).beatUnit === unit);
	const [beatsOnly, unitOnly] = [parseSignature("8", waltz, false), parseSignature("8", waltz, true)];
	check("Either half of a time signature can be typed", beatsOnly.beats === 8 && beatsOnly.beatUnit === 4 && unitOnly.beats === 3 && unitOnly.beatUnit === 8 && parseSignature("3", waltz, true) === null && parseSignature("33", waltz, false) === null);
	check("Reads typed time signatures", signatures && ["x", "0/4", "4/3", "33/4", "3.5/4", "3/", ""].every((text) => parseSignature(text, waltz, false) === null));

	const labels = (state, step, times) => times.map((time) => formatBeats(state, time, step)).join(" ");
	const beats = labels(waltz, 0.5, [0, 0.5, 1, 1.5, 2]);
	const parts = labels(waltz, 0.125, [0, 0.125, 0.5, 0.875, 1.5]);
	const bars = labels(waltz, 6, [0, 6, 12]);
	check("Counts bars and beats", beats === "1 1.2 1.3 2 2.2" && parts === "1 1.1.2 1.2 1.2.4 2" && bars === "1 5 9", `${beats} | ${parts} | ${bars}`);

	// Every zoom from whole hours to single samples
	const problems = [];
	for (const state of [waltz, compound, { bpm: 97.3, beats: 7, beatUnit: 8 }, { bpm: 999, beats: 1, beatUnit: 32 }, { bpm: 10, beats: 32, beatUnit: 1 }]) {
		for (const inBeats of [true, false]) {
			for (let zoom = 1e-5; zoom < 100; zoom *= 1.3) {
				const { step, parts } = getTicks(state, zoom, inBeats);
				if (!(step / zoom >= 80 - 1e-6) || !Number.isInteger(parts) || step / parts / zoom < 11) problems.push(`${JSON.stringify(state)} ${inBeats} ${zoom}: ${step} ${parts}`);
			}
		}
	}
	check("Labels and lines have enough room at every zoom", problems.length === 0, problems[0] || "");
	const matched = getTicks(waltz, 0.005, true, getBeat(waltz) / 3);
	check("The grid shows the lines being snapped to", isClose(matched.step / matched.parts, 0.5 / 3), `${matched.step} / ${matched.parts}`);

	check("Shading follows the time signature", isClose(getBand({ bpm: 120, beats: 4, beatUnit: 4 }), 8) && isClose(getBand(waltz), 4.5) && isClose(getBand(compound), 9));

	check("Snaps to the closest line", isClose(snapToGrid(1.3, 0.5), 1.5) && isClose(snapToGrid(-0.2, 0.5), 0));
	const ends = [snapToGrid(1.1, 2, 1), snapToGrid(1.9, 2, -Infinity, 1.95), snapToGrid(2, 2, 2), snapToGrid(2, 2, -Infinity, 2)];
	check("Trimming to the grid can't pass the other end", ends.join(" ") === "2 0 4 0", ends.join(" "));
	check("Every snap size works", SNAPS.filter(Boolean).every((snap) => findSnapSize(snap.id) === snap && (!snap.getSize || snap.getSize(waltz) > 0)));
}

function checkRipples() {
	// Clips which touch, then a gap, and another track which has one clip
	const create = function() {
		const state = createState();
		const group = addGroup(state, "Noise", { audio: "audio1" }, 2);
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
	test("Ripple editing the end closes the gap", (state, clips) => rippleEdit(state, clips[1], 2.5, false), "0-2 2-2.5 2.5-4.5 6.5-8.5 / 5-7");
	test("Ripple editing the start leaves the clip where it is", (state, clips) => rippleEdit(state, clips[1], 2.5, true), "0-2 2-3.5 3.5-5.5 7.5-9.5 / 5-7");
	test("Ripple editing makes room, up to the end of the recording", function(state, clips) {
		trimEnd(state, clips[1], 3);
		rippleEdit(state, clips[1], 9, false);
	}, "0-2 2-4 5-7 9-11 / 5-7");
	for (const isReversed of [false, true]) {
		test(`Ripple editing can reveal the start of a clip at 0:00${isReversed ? ", reversed" : ""}`, function(state, clips) {
			if (isReversed) reverseClips(state, idsOf([clips[0]]), true);
			rippleEdit(state, clips[0], 1.5, true);
			rippleEdit(state, clips[0], -1, true);
		}, "0-1.5 1.5-3.5 3.5-5.5 7.5-9.5 / 5-7");
	}
	test("Ripple editing never makes clips overlap", function(state, clips) {
		clips[2].start = 3;
		rippleEdit(state, clips[1], 2.5, false);
	}, "0-2 2-2.5 2.5-4.5 7.5-9.5 / 5-7");
	test("Ripple paste makes room, splitting what's in the way", (state, clips) => ripplePasteOnRow(state, copyClips(state, [clips[3]]), 3, 0), "0-2 2-3 3-5 5-6 6-8 10-12 / 5-7");
	test("Ripple paste can add tracks", (state, clips) => ripplePasteOnRow(state, copyClips(state, [clips[3]]), 3, 2), "0-2 2-4 4-6 8-10 / 5-7 / 3-5");
	test("Ripple duplicate makes room", (state, clips) => ripplePasteClips(state, clips.slice(0, 2), 4), "0-2 2-4 4-6 6-8 8-10 12-14 / 5-7");
	test("Ripple cut and paste puts everything back", function(state, clips) {
		const copied = copyClips(state, [clips[1]]);
		rippleRemoveClips(state, idsOf([clips[1]]));
		ripplePasteOnRow(state, copied, 2, 0);
	}, "0-2 2-4 4-6 8-10 / 5-7");
	// The same edits on every track, which act like cutting and joining tape
	const music = (state) => { state.clips[4].start = 1; };
	test("Ripple delete can move every track", (state, clips) => rippleRemoveClips(state, idsOf([clips[1]]), true), "0-2 2-4 6-8 / 3-5");
	test("Ripple delete cuts the start off clips on other tracks", function(state, clips) {
		music(state);
		rippleRemoveClips(state, idsOf([clips[0]]), true);
	}, "0-2 2-4 6-8 / 0-1");
	test("Ripple delete cuts through the middle of clips on other tracks", function(state, clips) {
		music(state);
		trimEnd(state, clips[1], 2.5);
		rippleRemoveClips(state, idsOf([clips[1]]), true);
	}, "0-2 3.5-5.5 7.5-9.5 / 1-2 2-2.5");
	test("Ripple deleting overlapping clips on two tracks cuts the time once", function(state, clips) {
		clips[4].start = 3;
		addClip(state, state.groups[0], state.tracks[1].id, 9);
		rippleRemoveClips(state, idsOf([clips[1], clips[4]]), true);
	}, "0-2 2-3 5-7 / 6-8");
	test("Ripple deleting several clips cuts each time from every track", function(state, clips) {
		clips[4].start = 9;
		rippleRemoveClips(state, idsOf([clips[0], clips[2]]), true);
	}, "0-2 4-6 / 5-7");
	test("Ripple deleting a range can cut the other tracks", (state) => rippleCutRange(state, { top: 0, bottom: 0, start: 1, end: 5.5 }, true), "0-1 1-1.5 3.5-5.5 / 1-2.5");
	test("Ripple trimming can cut every track", function(state, clips) {
		music(state);
		rippleTrim(state, idsOf([clips[1]]), 2.5, true, true);
	}, "0-2 2-3.5 3.5-5.5 7.5-9.5 / 1-2 2-2.5");
	test("Ripple editing the end can cut every track", function(state, clips) {
		music(state);
		rippleEdit(state, clips[1], 2.5, false, true);
	}, "0-2 2-2.5 2.5-4.5 6.5-8.5 / 1-2.5");
	test("Ripple editing the start can cut every track", function(state, clips) {
		music(state);
		rippleEdit(state, clips[1], 2.5, true, true);
	}, "0-2 2-3.5 3.5-5.5 7.5-9.5 / 1-2 2-2.5");
	test("Ripple editing can add time to every track", function(state, clips) {
		clips[4].start = 2;
		trimEnd(state, clips[1], 3);
		rippleEdit(state, clips[1], 4, false, true);
	}, "0-2 2-4 5-7 9-11 / 2-3 4-5");
	test("Ripple editing the start can add time to every track", function(state, clips) {
		music(state);
		trimStart(state, clips[1], 3);
		rippleEdit(state, clips[1], 2.5, true, true);
	}, "0-2 3-4.5 4.5-6.5 8.5-10.5 / 1-3");
	test("Ripple paste can add time to every track", function(state, clips) {
		clips[4].start = 2;
		ripplePasteOnRow(state, copyClips(state, [clips[3]]), 3, 0, true);
	}, "0-2 2-3 3-5 5-6 6-8 10-12 / 2-3 5-6");
	test("Closing a gap can cut every track", (state) => closeGap(state, { track: state.tracks[0].id, start: 6, end: 8 }, true), "0-2 2-4 4-6 6-8 / 5-6");
	// Which part of each recording is heard at a time
	const listen = (state, time) => state.tracks.map((track) => state.clips.filter((clip) => clip.track === track.id && clip.start <= time && clipEnd(clip) > time).map((clip) => (clip.offset + (clip.reversed ? clipEnd(clip) - time : time - clip.start)).toFixed(4)).sort().join("+")).join("/");
	const [before, after] = [create(), create()];
	for (const state of [before, after]) reverseClips(state, idsOf([state.clips[4]]), true);
	rippleCutRange(after, { top: 0, bottom: 0, start: 5.3, end: 6.1 }, true);
	const times = Array.from({ length: 95 }, (value, i) => i / 10 + 0.05);
	check("Ripple deleting sounds the same as cutting a tape", times.every((time) => listen(after, time) === listen(before, time < 5.3 ? time : time + 0.8)));
	const usual = COMMANDS.flatMap((command) => command.keys);
	check("No two commands have the same keys", new Set(usual).size === usual.length);
}

function checkGaps() {
	const state = createState();
	const group = addGroup(state, "Noise", { audio: "audio1" }, 2);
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

async function checkCommands() {
	const ids = COMMANDS.map(({ id }) => id);
	const keys = COMMANDS.flatMap((command) => command.keys);
	check("Commands have different IDs and keys", new Set(ids).size === ids.length && new Set(keys).size === keys.length);

	const isKnown = (value, options) => value === undefined || options.includes(value);
	const names = ["id", "group", "label", "name", "keys", "run", "canRun", "isChecked", "where", "usesFiles", "once", "hasButton", "dragging"];
	const wrong = COMMANDS.filter((command) => typeof command.run !== "function" || !Object.keys(command).every((name) => names.includes(name))
		|| !isKnown(command.where, ["session", "open", "anywhere"]) || !isKnown(command.dragging, ["edit", "wait", "never", "play", "zoom"]));
	check("Commands are described properly", wrong.length === 0, wrong.map(({ id }) => id).join());

	const list = (place) => COMMANDS.filter((command) => isAvailable(command, place)).map(({ id }) => id).join();
	const nothing = { hasSession: false, isFile: false, area: "clips" };
	check("Without a session, only commands which don't need one work", list(nothing) === "new,open,import,preferences" && list({ ...nothing, area: "files" }) === "delete,selectAll,link,unlink,new,open,import,preferences");
	const file = list({ hasSession: true, isFile: true, area: "clips" }).split(",");
	check("Recordings can be played and copied, but not cut", ["playStop", "copy", "selectAll", "undo"].every((id) => file.includes(id)) && ["cut", "delete", "split", "record", "addTrack"].every((id) => !file.includes(id)));
	check("Everything works in a session", list({ hasSession: true, isFile: false, area: "clips" }) === ids.join());

	const page = new DOMParser().parseFromString(await (await fetch("../../index.html")).text(), "text/html");
	const absent = COMMANDS.filter(({ id, hasButton }) => hasButton && !page.querySelector(`button[id="${id}"]`)).map(({ id }) => id);
	check("Commands with a button have one on the page", absent.length === 0, absent.join());
}

async function checkMetronome() {
	const waltz = { bpm: 120, beats: 3, beatUnit: 4 };
	const beats = getBeats(waltz, 0.9, 3).map(({ time, isFirst }) => `${time}${isFirst ? "!" : ""}`).join(" ");
	check("The metronome finds every beat, and the first of each bar", beats === "1 1.5! 2 2.5", beats);
	const sounds = SOUNDS.flatMap(({ id }) => [createSound(id, true, RATE), createSound(id, false, RATE)]);
	check("Every metronome sound works", sounds.every((samples) => samples.length > 0 && samples.every((sample) => Math.abs(sample) <= 0.5 + 1e-6)));

	// Looping an empty project, so only the ticks can be heard. The loop isn't a whole number of beats
	const project = new Project();
	const state = createState();
	addTrack(state);
	project.open(Object.assign(state, waltz));
	const context = new OfflineAudioContext(1, RATE * 2, RATE);
	context.resume = () => {}; // Only allowed once rendering has started
	const engine = new Engine(context, project, { get: () => ({}) });
	const stored = new Map([["key", "{\"isOn\": true, \"sound\": \"beep\"}"]]);
	const storage = { getItem: (key) => stored.get(key), setItem: (key, value) => stored.set(key, value) };
	engine.metronome = new Metronome(context, engine.output, project, storage, "key");
	engine.getPart = () => ({ start: 0.4, end: 1.2, repeats: true });
	engine.play(0.4);
	const heard = (await context.startRendering()).getChannelData(0);
	engine.stop();
	const starts = [];
	for (let i = 1; i < heard.length; i++) {
		if (heard[i] !== 0 && (starts.length === 0 || i - starts[starts.length - 1] > RATE * 0.08)) starts.push(i);
	}
	const times = starts.map((sample) => (sample / RATE - 0.03).toFixed(2)).join(" ");
	check("The metronome stays in time while looping", times === "0.10 0.60 0.90 1.40 1.70", times);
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

// "ab" and "cd" touch at 2, and "ef" is after a gap
function checkLabels() {
	const toLabels = (...labels) => labels.map(([label, start, end]) => ({ start: start, end: end, label: label }));
	const tiers = [
		{ name: "words", labels: toLabels(["ab", 1, 2], ["cd", 2, 3], ["ef", 4, 5]) },
		{ name: "phones", labels: toLabels(["a", 1, 1.5], ["b", 1.5, 2.00000001], ["c", 2, 2.4], ["d", 2.4, 3], ["e", 4, 5]) }
	];
	const before = JSON.stringify(tiers);
	const describe = (tiers) => tiers.map(({ labels }) => labels.map(({ start, end }) => `${parseFloat(start.toFixed(3))}-${parseFloat(end.toFixed(3))}`).join(" ")).join(" | ");
	const move = (from, to, side) => describe(moveBoundary(tiers, from, to, side).tiers);
	const expect = (name, result, expected) => check(name, result === expected, result);
	expect("Words and phonemes which share a boundary move together", move(2, 1.8), "1-1.8 1.8-3 4-5 | 1-1.5 1.5-1.8 1.8-2.4 2.4-3 4-5");
	expect("Moving a phoneme inside a word leaves the word alone", move(1.5, 1.2), "1-2 2-3 4-5 | 1-1.2 1.2-2 2-2.4 2.4-3 4-5");
	expect("Labels can't vanish or pass each other", [move(2, 0), move(3, 9)].join(" / "), "1-1.51 1.51-3 4-5 | 1-1.5 1.5-1.51 1.51-2.4 2.4-3 4-5 / 1-2 2-4 4-5 | 1-1.5 1.5-2 2-2.4 2.4-4 4-5");
	expect("Labels which touch can be separated, but not overlapped", [move(2, 1.8, "end"), move(2, 2.2, "end")].join(" / "), "1-1.8 2-3 4-5 | 1-1.5 1.5-1.8 2-2.4 2.4-3 4-5 / 1-2 2-3 4-5 | 1-1.5 1.5-2 2-2.4 2.4-3 4-5");
	expect("Labels can't begin before the recording", move(1, -5), "0-2 2-3 4-5 | 0-1.5 1.5-2 2-2.4 2.4-3 4-5");

	const stretch = (from, to, side) => describe(stretchWords(tiers, from, to, side).tiers);
	expect("Stretching a word spreads out its phonemes, and stretches the word it touches", stretch(2, 1.8), "1-1.8 1.8-3 4-5 | 1-1.4 1.4-1.8 1.8-2.28 2.28-3 4-5");
	expect("Stretching the end of a word before a gap leaves the others alone", [stretch(3, 3.5), stretch(3, 9)].join(" / "), "1-2 2-3.5 4-5 | 1-1.5 1.5-2 2-2.6 2.6-3.5 4-5 / 1-2 2-4 4-5 | 1-1.5 1.5-2 2-2.8 2.8-4 4-5");
	expect("Stretching one side separates words which touch", [stretch(2, 1.8, "end"), stretch(2, 2.5, "start"), stretch(2, 2.5, "end")].join(" / "), "1-1.8 2-3 4-5 | 1-1.4 1.4-1.8 2-2.4 2.4-3 4-5 / 1-2 2.5-3 4-5 | 1-1.5 1.5-2 2.5-2.7 2.7-3 4-5 / 1-2 2-3 4-5 | 1-1.5 1.5-2 2-2.4 2.4-3 4-5");
	expect("Stretching between phonemes moves them as usual", stretch(1.5, 1.2), move(1.5, 1.2));
	const squashed = stretchWords(tiers, 2, 0).tiers;
	check("Stretched words can't vanish", squashed.every(({ labels }) => labels.every((label, i) => label.end - label.start > 5e-4 && (i === 0 || label.start >= labels[i - 1].end - 1e-4))), describe(squashed));

	const sides = [1.95, 2.05].map((time) => findEdge(tiers[0].labels, time, 0.1).side).join(" ");
	check("Finds the edge which is closest to the mouse", sides === "end start" && findEdge(tiers[0].labels, 1.5, 0.1) === null && findEdge(tiers[0].labels, 3.05, 0.1).time === 3 && findEdge(tiers[1].labels, 2.05, 0.1, 0.55) === null, sides);

	let edited = moveBoundary(tiers, 2, 1.8).tiers;
	edited = moveBoundary(edited, 2.4, 2.1).tiers;
	edited = moveBoundary(edited, 5, 4.5).tiers;
	expect("Resetting a word also resets its phonemes, and what touches it", describe(resetLabel(edited, tiers, 0, 1)), "1-2 2-3 4-4.5 | 1-1.5 1.5-2 2-2.4 2.4-3 4-4.5");
	expect("Resetting a phoneme only affects what touches it", describe(resetLabel(edited, tiers, 1, 4)), "1-1.8 1.8-3 4-5 | 1-1.5 1.5-1.8 1.8-2.1 2.1-3 4-5");
	// The end of "a" was past 2, so it can't go back without the others
	let crossed = moveBoundary(tiers, 2.4, 2.9).tiers;
	crossed = moveBoundary(crossed, 2, 2.8).tiers;
	crossed = moveBoundary(crossed, 1.5, 2.5).tiers;
	const safe = resetLabel(crossed, tiers, 1, 2);
	check("Resetting never makes labels overlap", safe.every(({ labels }) => labels.every((label, i) => label.end > label.start && (i === 0 || label.start >= labels[i - 1].end - 1e-4))), describe(safe));
	check("Changing the timing never changes the imported timing", JSON.stringify(tiers) === before && !areSameTiers(edited, tiers) && areSameTiers(tiers, JSON.parse(before)));

	const project = new Project(createSession({ ...createState(), tiers: tiers }, (state) => ({ ...state })));
	project.change((state) => { state.tiers = moveBoundary(state.tiers, 2, 1.8).tiers; });
	const changed = project.state.tiers !== tiers;
	project.undo();
	check("Changes to timing can be undone", changed && project.state.tiers === tiers);
}

function describeKinds(state, clip) {
	return getLayerParts(state, clip).map((layer) => layer.kind).join("+");
}

function checkLinks() {
	const library = new Library(null);
	const tiers = [{ name: "words", labels: [{ start: 1, end: 2, label: "hello" }] }];
	const add = (file) => Object.assign(file, { isListed: true, order: library.files.size });
	const audio = add(library.add("audio", "Voice.wav", { duration: 10 }));
	const other = add(library.add("audio", "Other.wav", { duration: 1 }));
	const words = add(library.addTranscript("words.TextGrid", tiers));
	const more = add(library.addTranscript("more.json", tiers));
	check("Any audio can be linked to any transcript, but only one of each", library.getLinkProblem([words, audio]) === null && [[audio], [audio, other], [words, more], [audio, words, more]].every((files) => library.getLinkProblem(files) !== null));
	check("Transcripts which are too long can't be linked", library.getLinkProblem([Object.assign(other, { duration: 0.5 }), words]) !== null);

	const state = createState();
	placeSources(state, [library.getSource(audio), library.getSource(words)], 0, 0);
	const getLinked = (id) => library.getLinked(id);
	const describe = () => state.clips.map((clip) => describeKinds(state, clip)).join();
	const getRows = () => getFileRows(library, getFileUses(state), []).flatMap(({ rows }) => rows).map((row) => `${"-".repeat(row.depth)}${row.name}${row.clips || ""}`).join();
	check("Files are separate rows until they're linked", getRows() === "Voice1,Other,words1,more");
	const link = library.link([words, audio]);
	link.isOpen = true;
	check("Linked files are inside one row", getRows() === "Voice2,-Voice1,-words1,Other,more");
	check("Linked files can't be linked again", library.getLinkProblem([audio, more]) !== null);
	followLinks(state, getLinked);
	check("Linking gives the transcript to clips of the audio, but doesn't give audio to a transcript", describe() === "audio+transcript,transcript");
	unlinkClips(state, idsOf([state.clips[0]]));
	placeSources(state, [library.getSource(audio), { ...library.getSource(words), kind: "transcript" }], 0, 50);
	library.unlink(link);
	followLinks(state, getLinked);
	const uses = getFileUses(state);
	check("Unlinking only leaves transcripts where they were placed by themselves", state.clips.every((clip) => getLayerParts(state, clip).length === 1) && uses.get(audio.id).size === 2 && uses.get(words.id).size === 3 && state.groups.every((group) => Object.keys(group.files).length === 1));

	const soft = createState();
	placeSources(soft, [{ ...library.getSource(audio), files: { audio: audio.id, transcript: words.id } }], 0, 0);
	const [clip] = soft.clips;
	clip.layers = ["audio", "transcript"].map((kind) => createLayer(kind, soft.groups[0]));
	check("Sessions notice links changing for clips with their own layers", followLinks(soft, getLinked) && describeKinds(soft, clip) === "audio+transcript" && !followLinks(soft, getLinked));

	// Neither needs a screen for this
	const view = Object.assign(Object.create(TimelineView.prototype), { project: { state: state }, library: library, zoom: 0.01, recording: null });
	const input = Object.assign(Object.create(TimelineInput.prototype), { project: view.project, view: view, snapsTo: { clips: true, words: true, phonemes: true } });
	const alone = state.clips.find((clip) => view.getLayers(clip)[0].kind === "transcript" && clip.start === 0);
	check("Transcripts with no audio can be snapped to", input.getBoundaries(alone).join() === "1,2");
	check("Audio with no transcript has nothing to snap to", input.getBoundaries(state.clips.find((clip) => view.getLayers(clip)[0].kind === "audio")).length === 0);

	library.link([audio, more]);
	check("Another transcript can be linked instead", followLinks(state, getLinked) && getFileUses(state).get(more.id).size === 1 && !followLinks(state, getLinked));
}

// Records a moment of a changing canvas, as browsers have no other way to make a video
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
	const getLinked = (id) => library.getLinked(id);

	library.link([words, video]);
	check("A video leads its transcript", library.getSource(words).duration === 12 && library.getLead(words.id) === video);
	const state = createState();
	placeSources(state, [library.getSource(video)], 0, 0);
	library.unlink(library.getLink(video.id));
	library.link([audio, words]);
	check("A video can be added to files which are already linked", library.getLinkProblem([audio, video]) === null && library.getLinkProblem([audio, words]) !== null);
	const link = library.link([video, audio]);
	check("Adding a file keeps the others linked", library.links.length === 1 && Object.keys(link.files).join() === "audio,transcript,video" && link.name === "Voice");
	check("Only one video can be linked", library.getLinkProblem([audio, library.addVideo("b.mp4", null, 1)]) !== null);
	const [row] = getFileRows(library, new Map(), []).flatMap(({ rows }) => rows);
	check("The Files panel says which recordings have a video", row.contents === "Transcript + audio + video" && row.format === "WAV + JSON + MP4", `${row.contents}, ${row.format}`);

	followLinks(state, getLinked);
	check("Placing a video by itself was a choice, so it doesn't gain audio", describeKinds(state, state.clips[0]) === "video");
	const [clip] = placeSources(state, [library.getSource(audio)], 1, 0);
	const [, , alone] = unlinkClips(state, idsOf([clip]));
	check("Unlinking gives the video its own clip, which is silent", describeKinds(state, alone) === "video" && getSound(state, alone).length === 0);
	const [linked] = linkClips(state, idsOf(state.clips.filter((other) => other !== state.clips[0])));
	check("Linking clips keeps their videos", describeKinds(state, linked) === "audio+transcript+video");
	const view = Object.assign(Object.create(TimelineView.prototype), { project: { state: state }, library: library, zoom: 0.01, recording: null });
	check("Clips with only a video have an empty row", view.getRows(alone, 0, 100).length === 1 && view.getName(alone) === "Voice.wav (video)".replace(".wav", ""), view.getName(alone));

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
	const files = Object.assign(Object.create(Files.prototype), { library: imported, studio: { missing: { getFiles: () => [] }, links: { getLinkedAudio: () => null } } });
	const kinds = (await files.addVideo("Voice.webm", blob)).map((file) => file.kind).join();
	await files.addVideo("Voice.webm", blob);
	check("Importing a video also gives its sound, and only once", kinds === "audio,video" && imported.listed.length === 2, kinds);
	check("Files with no picture aren't videos", await readVideo(createWav([new Float32Array(4410)], RATE)) === null && await readVideo(new Blob(["no"])) === null);
}

async function checkExporting() {
	const tiers = [
		{ name: "words", labels: [{ start: 1, end: 2, label: "Hello" }, { start: 3, end: 4, label: "you" }] },
		{ name: "phones", labels: [{ start: 1.1, end: 1.4, label: "hh" }, { start: 1.5, end: 1.9, label: "ow" }, { start: 2.5, end: 2.6, label: "sil" }, { start: 3, end: 4, label: "y" }] }
	];
	const transcript = createTranscript(tiers);
	const json = JSON.parse(await transcript.text());
	check("Exported transcripts keep their exact timing", JSON.stringify(await readTranscript("a.json", transcript)) === JSON.stringify(tiers));
	const gentle = json.words.map(({ word, phones }) => `${word} ${phones.map(({ phone, duration }) => `${phone} ${duration.toFixed(1)}`).join(" ")}`).join(", ");
	check("They work as Gentle transcripts too", gentle === "Hello hh_B 0.5 ow_E 0.5, you y_S 1.0", gentle);
	delete json.tiers;
	check("Words keep their timing without the exact version", JSON.stringify((await readTranscript("a.json", new Blob([JSON.stringify(json)])))[0]) === JSON.stringify(tiers[0]));

	const small = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await createWav([new Float32Array([0, 0.5, -1, 2])], RATE, false).arrayBuffer());
	check("16 bit WAV files work, and clip anything too loud", small.length === 4 && [0, 0.5, -1, 1].every((value, i) => Math.abs(small.getChannelData(0)[i] - value) < 0.001));

	const library = new Library(null);
	const add = (file, blob = null) => Object.assign(file, { isListed: true, status: "ready", blob: blob });
	const buffer = new AudioBuffer({ length: 10, sampleRate: RATE });
	const audio = add(library.add("audio", "one/#1 100%.mp3", { duration: 1 }), new Blob(["first"]));
	const words = add(library.addTranscript("one/#1 100%.json", tiers));
	const video = add(library.add("video", "https://example.com/v.mp4", { duration: null }));
	const same = add(library.add("audio", "two/#1 100%.MP3", { duration: 1 }), new Blob(["second"]));
	const sound = add(library.add("audio", "Clip.mp4", { duration: 1, buffer: buffer }), new Blob(["video"]));
	const missing = Object.assign(library.add("audio", "gone.wav", { duration: 1 }), { isListed: true, status: "missing" });
	library.link([audio, words, video], "First");
	const all = library.getRecordings().map(describeRecording);
	check("Missing recordings can't be exported", all.find(({ name }) => name === "gone").problem === "Missing" && all.filter(({ problem }) => problem === null).length === 3 && missing.status === "missing");
	const recordings = all.filter(({ problem }) => problem === null);
	const plan = planFiles(recordings, false);
	const names = plan.map(({ name }) => name).join();
	check("Exported files have different names, and sound from videos becomes a WAV", names === "#1 100%.mp3,#1 100%.json,,#1 100% (2).mp3,Clip.wav", names);
	const bad = planFiles([{ files: [{ kind: "audio", name: "_a:b?.wav", path: "a", blob: new Blob() }] }], false)[0].name;
	check("Exported names work everywhere", bad === "a_b_.wav", bad);

	const root = await navigator.storage.getDirectory();
	const folder = await root.getDirectoryHandle("check-export", { create: true });
	const details = { name: "Voice", author: "Me", description: "Test" };
	const options = { prepare: async () => true, onProgress: () => {}, signal: new AbortController().signal };
	const before = await countExisting(folder, plan);
	const problems = await writePreset(folder, details, recordings, plan, options);
	const read = async (folder, name) => (await folder.getFileHandle(name)).getFile();
	const index = readIndex(await (await read(folder, "index.json")).text(), "https://example.com/voice/index.json");
	const first = index.recordings[0];
	check("Exported presets can be read again", problems.length === 0 && index.name === "Voice" && index.author === "Me" && index.recordings.length === 3 && index.skipped === 0 && first.name === "First" && first.video === "https://example.com/v.mp4");
	const inside = await folder.getDirectoryHandle("recordings");
	const saved = await read(inside, decodeURIComponent(first.audio.split("/").pop()));
	check("Links lead to the exported files", first.audio.startsWith("https://example.com/voice/recordings/") && await saved.text() === "first", first.audio);
	await writePreset(folder, details, recordings, plan, options);
	check("Files which haven't changed aren't written again", (await read(inside, saved.name)).lastModified === saved.lastModified && before === 0 && await countExisting(folder, plan) === 5);
	const controller = new AbortController();
	controller.abort();
	const empty = await root.getDirectoryHandle("check-cancelled", { create: true });
	const wasStopped = await writePreset(empty, details, recordings, plan, { ...options, signal: controller.signal }).then(() => false, (error) => error.name === "AbortError");
	check("Cancelling doesn't write an index", wasStopped && await countExisting(empty, plan) === 0);
	await root.removeEntry("check-export", { recursive: true });
	await root.removeEntry("check-cancelled", { recursive: true });
}

function checkColumns() {
	const stored = new Map();
	const storage = { getItem: (key) => stored.has(key) ? stored.get(key) : null, setItem: (key, value) => stored.set(key, value) };
	const columns = new FileColumns(storage, "keys");
	const describe = ({ shown, sort }) => `${shown.map(({ id }) => id).join()} ${sort ? `${sort.id} ${sort.isDown ? "down" : "up"}` : "none"}`;
	const steps = [describe(columns)];
	columns.toggle("size");
	columns.toggle("contents");
	for (let i = 0; i < 3; i++) {
		columns.sortBy("size");
		steps.push(describe(columns));
	}
	check("Only names and formats are shown at first, and clicking a column sorts up, down, then stops", steps.join("; ") === "name,format none; name,format,contents,size size up; name,format,contents,size size down; name,format,contents,size none", steps.join("; "));
	columns.sortBy("size");
	const remembered = describe(new FileColumns(storage, "keys"));
	columns.toggle("size");
	stored.set("keys", "{\"shown\": 5, \"sort\": {\"id\": \"wrong\"}}");
	check("Columns are remembered, and damage is ignored", remembered === "name,format,contents,size size up" && describe(new FileColumns(storage, "keys")) === "name,format none", remembered);
	check("Hiding the column which sorts stops sorting", describe(columns) === "name,format,contents none");
	columns.toggle("format");
	check("The format can be hidden", describe(new FileColumns(storage, "keys")) === "name,contents none");

	const library = new Library(null);
	const folder = { id: "folder", name: "Preset", order: 2, isOpen: true };
	library.folders.push(folder);
	const add = (name, order, duration, folder = null) => Object.assign(library.add("audio", name, { duration: duration }), { isListed: true, order: order, folder: folder });
	add("b10.wav", 1, 5);
	add("B2.wav", 3, 20);
	add("a.wav", 4, null);
	add("z.wav", 5, 9, "folder");
	add("y.wav", 6, 3, "folder");
	const list = (sort) => sortGroups(getFileRows(library, new Map(), [], sort), sort).flatMap(({ rows }) => rows).map((row) => row.name).join();
	check("Files begin in the user's order", list(null) === "b10,Preset,z,y,B2,a", list(null));
	check("Sorting by name counts numbers, and keeps folders together", list({ id: "name", isDown: false }) === "a,B2,b10,Preset,y,z", list({ id: "name", isDown: false }));
	check("Files with nothing in a column are last both ways", list({ id: "duration", isDown: false }) === "b10,B2,Preset,y,z,a" && list({ id: "duration", isDown: true }) === "B2,b10,Preset,z,y,a", list({ id: "duration", isDown: true }));

	const row = { name: "a.wav", clips: 0, duration: 61.5, channels: 2, format: "WAV", size: 3 * 1024 * 1024 };
	const text = COLUMNS.map((column) => getCellText(column, row)).join("|");
	check("Columns describe files", text === "a.wav|WAV|||1:01.500|Stereo|3.0 MB", text);
}

// Which sound of which recording is at a time in some layer, or null
function findSound(state, clip, kind, time) {
	const parts = getLayerParts(state, clip).filter((layer) => layer.kind === kind).flatMap((layer) => layer.parts);
	const part = parts.find((part) => time >= part.start && time <= clipEnd(part));
	return part ? toRecordingTime(part, time) : null;
}

function checkSilence() {
	const state = createExample();
	const [clip] = state.clips;
	clip.volume = 5;
	clip.layers = ["audio", "transcript"].map((kind) => createLayer(kind, state.groups[0]));
	clip.layers[0].pieces[0].volume = -40;
	const [audio] = unlinkClips(state, idsOf([clip]));
	const [linked] = linkClips(state, idsOf(state.clips));
	check("Turning up a clip can't turn on a layer which is off", audio.volume === -40 && linked.volume === -40);
}

function checkLayers() {
	let state = createExample();
	let [clip] = state.clips;
	trimStart(state, clip, 3);
	trimEnd(state, clip, 8);
	check("Clips begin with the audio and transcript of their recording", getLayerParts(state, clip).map((layer) => layer.kind).join() === "audio,transcript" && canUnlink(state, clip));

	// Unlinking and resetting
	let clips = unlinkClips(state, idsOf([clip]));
	check("Unlinking gives a clip for each layer, on tracks beside each other", clips.length === 2 && state.clips.length === 2 && clips[0].track === state.tracks[0].id && clips[1].track === state.tracks[1].id);
	check("Unlinked clips stay in place", clips.every((clip) => isClose(clip.start, 3) && isClose(clip.duration, 5) && isClose(clip.offset, 2)));
	check("An unlinked transcript is silent, and the audio isn't", getSound(state, clips[0]).length === 1 && getSound(state, clips[1]).length === 0);
	moveClips(state, idsOf([clips[1]]), 20, 0);
	trimStart(state, clips[1], 24);
	check("Unlinked clips can still be trimmed", isClose(clips[1].offset, 3) && isClose(findSound(state, clips[1], "transcript", 24), 3));
	resetLinks(state, idsOf([clips[1]]));
	check("Resetting makes a clip whole where it is, and leaves the other alone", !clips[1].layers && isClose(clips[1].start, 24) && isClose(clips[1].duration, 4) && isClose(clips[1].offset, 3) && canResetLink(clips[0]) && state.clips.length === 2);
	resetLinks(state, idsOf(state.clips));
	check("Resetting both gives two whole clips", state.clips.every((clip) => !clip.layers && getSound(state, clip).length === 1));

	state = createExample();
	addClip(state, state.groups[0], state.tracks[1].id, 5);
	unlinkClips(state, idsOf([state.clips[0]]));
	check("Unlinking adds a track if the one below is in use", state.tracks.length === 3 && state.clips.some((clip) => clip.track === state.tracks[1].id && clip.layers) && !state.clips.find((clip) => clip.track === state.tracks[2].id).layers);

	// Placing only one layer
	state = createState();
	const file = { name: "Voice", files: { audio: "audio1", transcript: "words1" }, duration: 10 };
	clips = placeSources(state, [{ ...file, kind: "transcript" }, { ...file, kind: "audio" }, file], 0, 2);
	check("The audio or transcript of a file can be placed by itself", clips.map((clip) => getLayerParts(state, clip).map((layer) => layer.kind).join("+")).join() === "transcript,audio,audio+transcript" && state.groups.length === 1);
	resetLinks(state, idsOf([clips[0]]));
	check("Resetting one gives the whole recording", !clips[0].layers && isClose(clips[0].start, 2) && isClose(clips[0].duration, 10));

	// Linking
	state = createExample();
	clips = unlinkClips(state, idsOf(state.clips));
	moveClips(state, idsOf([clips[1]]), 2, 0);
	let linked = linkClips(state, idsOf(state.clips));
	check("Linking makes one clip which covers everything", linked.length === 1 && state.clips.length === 1 && isClose(linked[0].start, 1) && isClose(clipEnd(linked[0]), 13));
	check("Linking keeps things where they are", isClose(findSound(state, linked[0], "audio", 5), 4) && isClose(findSound(state, linked[0], "transcript", 5), 2));
	const [half] = splitClips(state, idsOf(linked), 6);
	check("Linked clips are split together", isClose(findSound(state, half, "audio", 8), 7) && isClose(findSound(state, half, "transcript", 8), 5) && half.layers.length === 2);
	reverseClips(state, idsOf([half]), true);
	check("Linked clips are reversed together", isClose(findSound(state, half, "audio", clipEnd(half) - 2), 7) && isClose(findSound(state, half, "transcript", clipEnd(half) - 2), 5));
	moveLayerPart(state, half, 1, 0, 0);
	check("Editing a layer of a reversed clip keeps its sound", isClose(findSound(state, half, "audio", clipEnd(half) - 2), 7) && isClose(findSound(state, half, "transcript", clipEnd(half) - 2), 5));

	state = createExample();
	clips = unlinkClips(state, idsOf(state.clips));
	const pieces = splitClips(state, idsOf([clips[0]]), 6);
	const third = splitClips(state, idsOf(pieces), 8);
	moveClips(state, idsOf(third), 1, 0);
	linked = linkClips(state, idsOf(state.clips));
	check("A transcript over several clips is cut into one for each", linked.length === 3 && linked.every((clip) => clip.layers.length === 2) && isClose(findSound(state, linked[1], "transcript", 7), 6));
	const ownTimes = linked.map((clip) => clip.layers.map((layer) => layer.kind).join());
	check("Transcripts come after their audio", ownTimes.every((kinds) => kinds === "audio,transcript"));

	state = createExample();
	const second = addGroup(state, "Voice / 2", { audio: "audio2", transcript: "words2" }, 4);
	addClip(state, second, state.tracks[1].id, 2);
	state.clips[1].volume = -6;
	[clip] = linkClips(state, idsOf(state.clips));
	const rows = pairLayers(getLayerParts(state, clip));
	check("Different recordings can be linked, each with its own transcript", clip.layers.length === 4 && rows.length === 2 && rows.every((row) => row.audio.parts[0].group === row.transcript.parts[0].group) && getClipGroups(clip).size === 2);
	check("Linked audio keeps its volume", getSound(state, clip).map((part) => clip.volume + part.volume).join() === "0,-6");
	check("Several recordings can't be reset", !canResetLink(clip));
	const copied = copyClips(state, [clip]);
	const target = createState();
	const [pasted] = pasteOnRow(target, copied, 0, 0);
	check("Linked clips bring every recording when pasted", target.groups.length === 2 && [...getClipGroups(pasted)].every((id) => target.groups.some((group) => group.id === id)));
	removeGroup(state, state.groups[0].id);
	check("Deleting a recording leaves the rest of a linked clip", state.clips.length === 1 && isClose(clip.start, 2) && isClose(clip.duration, 4) && getClipGroups(clip).size === 1);

	// Single layers
	state = createExample();
	[clip] = state.clips;
	trimEnd(state, clip, 9);
	moveLayerPart(state, clip, 1, 0, 1);
	check("Moving a layer leaves the others, and the clip grows to fit", isClose(findSound(state, clip, "audio", 5), 4) && isClose(findSound(state, clip, "transcript", 5), 3) && isClose(clip.start, 1) && isClose(clipEnd(clip), 10));
	trimEnd(state, clip, 11);
	check("Trimming can still reveal what a changed clip hides", isClose(clipEnd(clip), 11) && isClose(findSound(state, clip, "transcript", 10.5), 8.5));
	trimLayerPart(state, clip, 0, 0, 4, true);
	check("Trimming a layer doesn't trim the others", findSound(state, clip, "audio", 3.9) === null && isClose(findSound(state, clip, "audio", 5), 4) && isClose(findSound(state, clip, "transcript", 3), 1));
	splitLayerPart(state, clip, 0, 0, 6);
	check("Splitting a layer doesn't split the others", getLayerParts(state, clip).map((layer) => layer.parts.length).join() === "2,1");
	removeLayerPart(state, clip, 0, 0);
	check("Part of a layer can be deleted", findSound(state, clip, "audio", 5) === null && isClose(findSound(state, clip, "audio", 7), 6));
	const extracted = extractLayerPart(state, clip, 1, 0, 0, 3);
	check("A layer can be taken out onto another track", state.tracks.length === 4 && extracted.track === state.tracks[3].id && isClose(findSound(state, extracted, "transcript", 5), 3) && clip.layers.length === 1);
	check("The clip shrinks to what's left", isClose(clip.start, 6) && isClose(findSound(state, clip, "audio", 7), 6));
	removeLayerPart(state, clip, 0, 0);
	check("A clip with nothing left is deleted", state.clips.length === 1);

	const project = new Project(createSession(createExample()));
	const before = getHeight(project.state.tracks[0]);
	project.change((state) => { state.clips[0].isOpen = true; });
	check("Opening a clip makes its track taller", getHeight(project.state.tracks[0]) === before + LAYER_HEIGHT * 2);
	project.change((state) => extractLayer(state, state.clips[0], 1));
	check("A clip with one layer left closes", getHeight(project.state.tracks[0]) === before && project.state.clips.length === 2);
	project.undo();
	project.undo();
	check("Linking and opening can be undone", getHeight(project.state.tracks[0]) === before && project.state.clips.length === 1 && !project.state.clips[0].layers);
}

checkEditing();
checkLinks();
await checkVideos();
checkColumns();
checkSilence();
	checkLayers();
checkLabels();
checkReversing();
checkCutting();
checkDetaching();
checkPossible();
checkBoundaries();
checkSlipping();
checkGrid();
checkRipples();
checkGaps();
checkMeter();
await checkMeasuring();
checkShortcuts();
await checkCommands();
checkTyping();
checkUndo();
checkSessions();
checkPeaks();
checkTimes();
await checkPlayback();
await checkMetronome();
await checkRecording();
await checkFinding();
await checkFolders();
await checkSaving();
await checkTranscripts();
await checkPresets();
await checkExporting();
document.getElementById("checksSummary").textContent = `${results.filter((result) => result.passed).length} of ${results.length} checks passed`;
document.getElementById("checks").append(...results.map(function(result) {
	const item = document.createElement("li");
	item.className = result.passed ? "passed" : "failed";
	const verdict = document.createElement("b");
	verdict.textContent = result.passed ? "Pass" : "Fail";
	item.append(verdict, `${result.name}. ${result.detail}`);
	return item;
}));
