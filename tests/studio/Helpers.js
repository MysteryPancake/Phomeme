// What the checks share: recording results, and making sessions and sounds to try things on

import { addClip, addGroup, addTrack, placeSources } from "../../scripts/studio/Clips.js";
import { scheduleClips } from "../../scripts/studio/Engine.js";
import { getClipFiles } from "../../scripts/studio/Recordings.js";
import { FileGroups } from "../../scripts/studio/FileGroups.js";
import { FileHistory } from "../../scripts/studio/FileHistory.js";
import { Files } from "../../scripts/studio/Files.js";
import { Library } from "../../scripts/studio/Library.js";
import { createSession, createState, Project } from "../../scripts/studio/Project.js";
import { ClipEditing } from "../../scripts/studio/ClipEditing.js";
import { FileFolders } from "../../scripts/studio/FileFolders.js";
import { PresetFiles } from "../../scripts/studio/PresetFiles.js";
import { Tabs } from "../../scripts/studio/Tabs.js";

export const RATE = 44100;
export const results = [];

export function check(name, passed, detail = "") {
	results.push({ name: name, passed: Boolean(passed), detail: String(detail) });
}

export function isClose(a, b) {
	return Math.abs(a - b) < 1e-9;
}

// Two tracks, and one 10 second recording placed at 1 second on the first
export function createExample() {
	const state = createState();
	const group = addGroup(state, "Voice / 1", { audio: "audio1", transcript: "words1" }, 10);
	addTrack(state);
	addTrack(state);
	addClip(state, group, state.tracks[0].id, 1);
	return state;
}

export function idsOf(clips) {
	return new Set(clips.map((clip) => clip.id));
}

export function createNoise(length) {
	const samples = new Float32Array(length);
	let seed = 1;
	for (let i = 0; i < length; i++) {
		seed = seed * 16807 % 2147483647;
		samples[i] = seed / 2147483647 - 0.5;
	}
	return samples;
}

export async function render(state, samples, seconds, from = 0) {
	return (await renderChannels(1, state, samples, seconds, from)).getChannelData(0);
}

export async function renderChannels(channels, state, samples, seconds, from = 0) {
	const context = new OfflineAudioContext(channels, Math.round(seconds * RATE), RATE);
	const buffer = context.createBuffer(1, samples.length, RATE);
	buffer.copyToChannel(samples, 0);
	scheduleClips(context, state, { get: () => ({ buffer: buffer }) }, from, 0);
	return context.startRendering();
}

export function largestDifference(output, samples, shift) {
	let largest = 0;
	for (let i = 0; i < output.length; i++) {
		largest = Math.max(largest, Math.abs(output[i] - (samples[i + shift] || 0)));
	}
	return largest;
}

export async function getError(promise) {
	try {
		await promise;
		return null;
	} catch (error) {
		return error.message;
	}
}

export async function waitUntil(isReady) {
	for (let i = 0; i < 200 && !isReady(); i++) await new Promise((resolve) => setTimeout(resolve, 5));
}

export function describeKinds(state, clip) {
	return Object.keys(getClipFiles(state, clip)).join("+");
}

// Clip editing without its page. Whatever isn't given of the piano roll and the split tool isn't being used
export function createClipEditing(parts) {
	const { studio, input } = parts;
	if (!studio.pianoRoll) studio.pianoRoll = { editing: { hover: null, remember: () => null } };
	if (input && !input.splitting) input.splitting = { findEdge: () => null };
	return Object.assign(Object.create(ClipEditing.prototype), parts);
}

// The Files panel with two sessions which use the same recording. Only the parts which need a page are replaced
export function createFileStudio() {
	const library = new Library(null);
	const tiers = [{ name: "words", labels: [{ start: 0, end: 0.5, label: "hello" }] }];
	const list = (file) => Object.assign(file, { isListed: true, order: library.files.size });
	const sound = () => new AudioBuffer({ length: RATE, sampleRate: RATE });
	const audio = list(library.addAudio("Voice.wav", new Blob(["voice"]), sound()));
	const words = list(library.addTranscript("words.json", tiers));
	const spare = list(library.addAudio("Spare.wav", new Blob(["spare"]), sound()));
	const handle = {};
	const createSessionTab = (id, order) => {
		const state = createState();
		addTrack(state);
		placeSources(state, [library.getSource(audio)], 0, 0);
		return { id: id, name: id, order: order, handle: handle, isNew: false, session: createSession(state) };
	};
	const [first, second] = [createSessionTab("first", 10), createSessionTab("second", 11)];
	const project = new Project(first.session);
	const studio = { library, project, view: { queueDraw() {}, showLoading() {} }, update() {}, setStatus() {}, ask: async () => "delete", engine: {}, mixing: { followUndo: (undo) => undo() } };
	const tabs = studio.tabs = Object.assign(Object.create(Tabs.prototype), {
		studio, project, sessions: [first, second], open: [first, second], fileTabs: [], current: first, lastSession: first, nothing: {}, forget() {}, finishEditing() {}, getFileTabs: () => [],
		show(tab) {
			tabs.current = tab;
			if (tab.session) project.switchTo(tab.session);
		}
	});
	const files = studio.files = Object.assign(Object.create(Files.prototype), { studio, library, project, view: studio.view, engine: {}, list: { select() {}, update() {} }, columns: { sort: null } });
	const groups = studio.fileGroups = new FileGroups(studio);
	studio.fileFolders = new FileFolders(studio);
	const downloads = [];
	const presets = studio.presets = Object.assign(Object.create(PresetFiles.prototype), { studio, library, downloads: { add: async (files) => downloads.push(files.map((file) => file.name).join()) } });
	const history = studio.fileHistory = new FileHistory(studio);
	const editing = studio.editing = createClipEditing({ studio, project, copied: createState() });
	project.onEdit = () => history.clearRedo();
	project.onChange(() => files.addUsed());
	const describe = ({ session }) => session.state.clips.map((clip) => describeKinds(session.state, clip)).join() || "none";
	return { studio, library, tiers, list, audio, words, spare, handle, first, second, project, tabs, files, groups, downloads, presets, history, editing, describe };
}
