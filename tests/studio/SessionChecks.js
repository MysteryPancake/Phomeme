// Undo, saving and opening sessions, and remembered settings

import { setSoundOption, shiftFormants, shiftPitch, stretchClips, addClip, addGroup, addTrack, moveClips, copyClips, linkClips, pasteOnRow, placeSources, reverseClips, slipClips, splitClips } from "../../scripts/studio/Clips.js";
import { areSameDetection, changeDetection } from "../../scripts/studio/PitchDetection.js";
import { addLabel, areSameTiers, moveBoundary, renameLabel, resetLabel } from "../../scripts/studio/Labels.js";
import { createSession, createState, editHistory, isUnsaved, Project } from "../../scripts/studio/Project.js";
import { createProjectFile, readProjectFile } from "../../scripts/studio/ProjectFile.js";
import { carriesOn, editBoundaries, isJoined } from "../../scripts/studio/Neighbours.js";
import { findFades } from "../../scripts/studio/Crossfades.js";
import { findRuns } from "../../scripts/studio/Shifter.js";
import { followGroups } from "../../scripts/studio/Recordings.js";
import { HandleHistory } from "../../scripts/studio/HandleHistory.js";
import { Saving } from "../../scripts/studio/Saving.js";
import { loadSetting, loadText, saveSetting, saveText } from "../../scripts/studio/Storage.js";
import { check, isClose, createExample, idsOf, getError } from "./Helpers.js";

function checkStorage() {
	const stored = new Map();
	const storage = { getItem: (key) => stored.has(key) ? stored.get(key) : null, setItem: (key, value) => stored.set(key, value) };
	saveSetting("on", true, storage);
	saveSetting("list", { a: [1] }, storage);
	saveText("mode", "grid", storage);
	check("Settings are remembered, and text is kept as it is", loadSetting("on", storage) === true && loadSetting("list", storage).a[0] === 1 && loadText("mode", storage) === "grid" && stored.get("mode") === "grid");
	stored.set("list", "{");
	check("Missing and damaged settings are nothing", loadSetting("list", storage) === null && loadSetting("other", storage) === null);
	const refuse = () => {
		throw new Error("Refused");
	};
	const refusing = { getItem: refuse, setItem: refuse };
	saveSetting("on", true, refusing);
	saveSetting("on", true, null);
	check("Nothing breaks if the browser refuses to store settings", loadSetting("on", refusing) === null && loadSetting("on", null) === null);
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

async function checkRecent() {
	const name = "phomeme-check-recent";
	const root = await navigator.storage.getDirectory();
	const folder = await root.getDirectoryHandle(name, { create: true });
	const first = await folder.getFileHandle("one.phome", { create: true });
	const second = await folder.getFileHandle("two.phome", { create: true });
	const subfolder = await folder.getDirectoryHandle("other", { create: true });
	const sameName = await subfolder.getFileHandle(first.name, { create: true });
	const before = new HandleHistory(name, "sessions");
	await before.clear();
	await Promise.all([before.add(first), before.add(sameName), before.add(second), before.add(await folder.getFileHandle(first.name))]);
	const after = new HandleHistory(name, "sessions");
	await after.loaded;
	check("Recent sessions persist in order without duplicates", after.handles.length === 3 &&
		await after.handles[0].isSameEntry(first) && await after.handles[1].isSameEntry(second));
	check("Sessions with the same name in different folders stay separate", await after.handles[2].isSameEntry(sameName));
	await after.remove(after.handles[2]);
	let opened;
	const saving = { recent: after, studio: { setStatus() {} }, open: (file) => opened = file };
	await Saving.prototype.openRecent.call(saving, after.handles[0]);
	check("A remembered handle opens its file", opened?.name === first.name);
	opened = null;
	await Saving.prototype.openRecent.call(saving, { requestPermission: async () => "denied" });
	check("Permission denial leaves history intact", !opened && after.handles.length === 2);
	await folder.removeEntry(second.name);
	await Saving.prototype.openRecent.call(saving, after.handles[1]);
	await after.pending;
	check("Missing sessions leave the list", !opened && after.handles.length === 1);
	await after.clear();
	const cleared = new HandleHistory(name, "sessions");
	await cleared.loaded;
	check("Clearing history keeps the session file", cleared.handles.length === 0 && (await first.getFile()).name === first.name);
	for (const history of [before, after, cleared]) history.database.close();
	indexedDB.deleteDatabase(name);
	await folder.removeEntry(first.name);
	await subfolder.removeEntry(sameName.name);
	await folder.removeEntry(subfolder.name);
	await root.removeEntry(name);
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
	const separated = createExample();
	splitClips(separated, idsOf(separated.clips), 5);
	editBoundaries(separated, idsOf(separated.clips), "separate");
	const reopened = await readProjectFile(createProjectFile(separated, library));
	check("A saved separation overrides an automatic join after reopening", carriesOn(...reopened.state.clips) && !isJoined(...reopened.state.clips));
	slipClips(separated, idsOf([separated.clips[1]]), 1);
	editBoundaries(separated, idsOf(separated.clips), "join");
	separated.clips[0].soundEdges = [{ at: 0.25, time: 0.3, gap: false }];
	const rejoined = await readProjectFile(createProjectFile(separated, library));
	check("Manual sound boundaries survive a save and reopen", rejoined.state.clips[0].soundEdges?.[0].time === 0.3);
	delete separated.clips[1].joinIn;
	check("Unpaired timing joins are refused", await getError(readProjectFile(createProjectFile(separated, library))) === "it's damaged");
	check("A manual join survives reopening", !carriesOn(...rejoined.state.clips) && isJoined(...rejoined.state.clips));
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
	const reworded = renameLabel(edited, 0, 1, "ewe");
	const renamed = createProjectFile(state, { get: (id) => id === "words1" ? { ...files.words1, tiers: reworded, name: "Poem.json" } : files[id] });
	const { files: renamedFiles } = await readProjectFile(renamed);
	check("Sessions keep changed labels and names", areSameTiers(renamedFiles.get("words1").tiers, reworded) && areSameTiers(renamedFiles.get("words1").importedTiers, tiers) && renamedFiles.get("words1").name === "Poem.json" && renamedFiles.get("audio1").name === undefined);
	check("Changing a label only changes its text", !areSameTiers(reworded, edited) && reworded[0].labels.map(({ label }) => label).join() === "hello,ewe" && edited[0].labels[1].label === "you");
	check("Resetting a word resets its text and timing", areSameTiers(resetLabel(reworded, tiers, 0, 1), tiers));
	const inserted = addLabel(tiers, 0, 0, 0.5, "new");
	const changedTranscript = createProjectFile(state, { get: (id) => id === "words1" ? { ...files.words1, tiers: inserted } : files[id] });
	const restoredTranscript = (await readProjectFile(changedTranscript)).files.get("words1");
	check("Inserted labels and the original transcript survive reopening", areSameTiers(restoredTranscript.tiers, inserted) && areSameTiers(restoredTranscript.importedTiers, tiers));
	const mismatched = JSON.parse(await both.text());
	mismatched.files.words1.importedTiers[0].labels.pop();
	check("Timing which doesn't match its transcript is refused", await getError(readProjectFile(new Blob([JSON.stringify(mismatched)]))) === "it's damaged");
	const linked = structuredClone(state);
	addClip(linked, addGroup(linked, "Voice / 2", { audio: "audio2", transcript: "words2" }, 10), linked.tracks[1].id, 2);
	linkClips(linked, idsOf(linked.clips));
	const openedLinked = await readProjectFile(createProjectFile(linked, library));
	check("Sessions keep linked clips and all of their recordings", JSON.stringify(openedLinked.state.clips) === JSON.stringify(linked.clips) && openedLinked.files.size === 4);
	linked.clips[0].link = -1;
	check("Invalid timeline links are refused", await getError(readProjectFile(createProjectFile(linked, library))) === "it's damaged");
	const unused = structuredClone(state);
	addGroup(unused, "Unused", { audio: "audio2" }, 5);
	check("Files without clips aren't saved", (await readProjectFile(createProjectFile(unused, library))).files.size === 2);
	const stretched = structuredClone(state);
	stretchClips(stretched, idsOf(stretched.clips), 1.7);
	shiftPitch(stretched, idsOf(stretched.clips), 0.8);
	const openedStretched = await readProjectFile(createProjectFile(stretched, library));
	check("Saving keeps the stretch and pitch of clips", stretched.clips.length > 0 && JSON.stringify(openedStretched.state.clips) === JSON.stringify(stretched.clips));
	shiftFormants(stretched, idsOf(stretched.clips), 1.5);
	setSoundOption(stretched, idsOf(stretched.clips), "blend", false);
	const detection = changeDetection([], { method: "yin", maxPitch: 300 }, 1, 2, 10);
	const withDetection = { get: (id) => library.get(id).kind === "audio" ? { ...library.get(id), detection: detection } : library.get(id) };
	const openedSound = await readProjectFile(createProjectFile(stretched, withDetection));
	const audioFile = [...openedSound.files.values()].find(({ kind }) => kind === "audio");
	check("Saving keeps formants, smoothing and pitch detection", JSON.stringify(openedSound.state) === JSON.stringify({ ...stretched, groups: openedSound.state.groups }) && areSameDetection(audioFile.detection, detection));
	check("Files with the usual pitch detection don't mention it", !("detection" in [...opened.files.values()].find(({ kind }) => kind === "audio")));
	stretched.clips[0].stretch = 0;
	check("Impossible stretches are refused", await getError(readProjectFile(createProjectFile(stretched, library))) === "it's damaged");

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
		(state) => { state.tracks[0].volume = 1e9; },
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

function checkSharing() {
	const project = new Project(createSession(createExample()));
	project.change((state) => {
		addClip(state, state.groups[0], state.tracks[1].id, 20);
		state.sentences.push({ id: 90, words: [{ parts: [{ id: 1 }] }, { parts: [{ id: 1 }] }] });
	});
	const first = project.state;
	project.change((state) => moveClips(state, new Set([state.clips[0].id]), 2, 0));
	const second = project.state;
	check("Undo steps share whatever didn't change", first !== second && first.clips !== second.clips && first.clips[0] !== second.clips[1] && first.clips[1] === second.clips[0] && first.tracks === second.tracks && first.sentences === second.sentences);
	project.change((state) => state.clips.reverse());
	check("They still do after moving in their list", project.state.clips[0] === second.clips[1] && project.state.clips[1] === second.clips[0] && project.state.clips !== second.clips);

	// Two things with the same ID can't become one
	project.change((state) => state.sentences[0].words[0].parts.push({ id: 1 }, { id: 2 }));
	const { parts } = project.state.sentences[0].words[0];
	check("Nothing is shared inside one step", parts[0] !== parts[1] && parts[0] !== project.state.sentences[0].words[1].parts[0]);

	const texts = [...project.undoStack, project.state].map((state) => JSON.stringify(state));
	project.begin();
	for (let i = 1; i < 4; i++) {
		project.update((state) => {
			for (const clip of state.clips) Object.assign(clip, { start: clip.start + i, volume: -i });
			state.sentences[0].words[1].parts[0].id = 5;
			state.tracks[0].name = "Changed";
		});
	}
	project.commit();
	check("Changing a step never changes the others", project.undoStack.every((state, i) => JSON.stringify(state) === texts[i]));
	const last = JSON.stringify(project.state);
	while (project.undoStack.length > 0) project.undo();
	const isFirst = JSON.stringify(project.state) === texts[0];
	while (project.redoStack.length > 0) project.redo();
	check("Undoing and redoing everything gives the same steps", isFirst && JSON.stringify(project.state) === last);

	project.undo();
	const { session } = project;
	const versions = [...session.undoStack, session.state, ...session.redoStack];
	const starts = versions.map((state) => state.clips.map(({ start }) => start));
	const result = editHistory(session, (state) => {
		for (const clip of state.clips) clip.start += 1;
		return state;
	});
	check("Editing every step changes each once, and they're shared again", result === session.state && versions.every((state, i) => state.clips.every(({ start }, j) => start === starts[i][j] + 1)) && versions[1].clips[1] === versions[2].clips[0] && versions[1].tracks === versions[2].tracks);
}

// Fades and runs are remembered for finished states, so they have to be found again after anything changes one
function checkRemembering() {
	const project = new Project();
	project.change((state) => {
		const group = addGroup(state, "Voice", { audio: "audio1" }, 10);
		const track = addTrack(state);
		for (const start of [0, 3, 6]) Object.assign(addClip(state, group, track.id, start), { duration: 3.5, pitch: 1.1 });
	});
	// A copy is never remembered, so it's always worked out
	const isRight = (state = project.state) => [findFades, findRuns].every((find) => JSON.stringify([...find(state)]) === JSON.stringify([...find({ ...state })]));
	const { state } = project;
	check("A finished state only has its fades and runs worked out once", findFades(state).length === 2 && findFades(state) === findFades(state) && findRuns(state).size === 3 && findRuns(state) === findRuns(state) && isRight());

	const during = [];
	const edit = (amount) => (state) => {
		findFades(state);
		state.clips[1].start += amount;
		during.push(findFades(state)[0].start === state.clips[1].start);
	};
	project.begin();
	const steps = [0.1, 0.2].map((amount) => {
		project.update(edit(amount));
		return isRight();
	});
	project.commit();
	check("Edits always see the fades as they are now", during.every(Boolean) && steps.every(Boolean) && isRight());
	const after = [];
	for (const step of ["undo", "redo", "undo"]) {
		project[step]();
		after.push(isRight());
	}
	project.begin();
	project.update(edit(0.3));
	project.cancel();
	check("Undo, redo and cancelling find them again", after.every(Boolean) && isRight());
	const last = project.state;
	project.change(edit(0.1));
	check("Older states aren't remembered, or undo would take more memory", findFades(last) !== findFades(last) && findFades(project.state) === findFades(project.state));

	editHistory(project.session, (state) => {
		findFades(state);
		for (const clip of state.clips.slice(1)) clip.start += clip.id / 100; // The first step has no clips
	});
	const isEdited = isRight();
	project.notify();
	findFades(project.state);
	followGroups(project.state, () => ({ transcript: "transcript1" }));
	const isUngrouped = isRight();
	project.notify();
	findFades(project.state);
	followGroups(project.state, (id) => ({ audio: id, transcript: "transcript1" }));
	check("Changing finished states in place finds them again", isEdited && isUngrouped && isRight());
}

export const sessionChecks = [
	checkUndo, checkSharing, checkRemembering, checkSessions, checkRecent, checkSaving, checkStorage
];
