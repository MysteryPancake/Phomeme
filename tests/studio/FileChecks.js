// The Files panel, presets, and files on the user's computer

import { addTrack, moveClips, linkClips, unlinkClips, placeSources } from "../../scripts/studio/Clips.js";
import { followGroups, getFileUses, getClipFiles } from "../../scripts/studio/Recordings.js";
import { COLUMNS, FileColumns, getCellText, sortGroups } from "../../scripts/studio/FileColumns.js";
import { getFileRows } from "../../scripts/studio/FileRows.js";
import { createNameBox } from "../../scripts/studio/Page.js";
import { FileHistory } from "../../scripts/studio/FileHistory.js";
import { DecodedAudio } from "../../scripts/studio/DecodedAudio.js";
import { Files } from "../../scripts/studio/Files.js";
import { Library } from "../../scripts/studio/Library.js";
import { createSession, createState, isUnsaved, Project } from "../../scripts/studio/Project.js";
import { createProjectFile, readProjectFile } from "../../scripts/studio/ProjectFile.js";
import { createTranscript, readTranscript } from "../../scripts/studio/Transcripts.js";
import { TimelineInput } from "../../scripts/studio/TimelineInput.js";
import { Downloads } from "../../scripts/studio/Downloads.js";
import { Tabs } from "../../scripts/studio/Tabs.js";
import { TimelineView } from "../../scripts/studio/TimelineView.js";
import { createWav } from "../../scripts/studio/Wav.js";
import { KeptFiles } from "../../scripts/studio/KeptFiles.js";
import { MissingSearch } from "../../scripts/studio/MissingSearch.js";
import { Saving } from "../../scripts/studio/Saving.js";
import { Folders } from "../../scripts/studio/Folders.js";
import { countExisting, describeRecording, planFiles, writePreset } from "../../scripts/studio/PresetExport.js";
import { PresetWindow } from "../../scripts/studio/PresetWindow.js";
import { checkLink, describeContents, download, findIndex, isFromPreset, readIndex, readPresets } from "../../scripts/studio/Presets.js";
import { getFileName, isSameLength, rankMatches, readFolder } from "../../scripts/studio/FileFinder.js";
import { RATE, check, idsOf, getError, waitUntil, describeKinds, createFileStudio } from "./Helpers.js";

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

// Locating a file used to be forgotten when the page closed, so sessions lost it again every time
async function checkKeptFiles() {
	const name = "phomeme-check-kept";
	const root = await navigator.storage.getDirectory();
	const folder = await root.getDirectoryHandle(name, { create: true });
	const create = async (fileName, size) => {
		const handle = await folder.getFileHandle(fileName, { create: true });
		const writer = await handle.createWritable();
		await writer.write(new Uint8Array(size));
		await writer.close();
		return handle;
	};
	const [song, other] = [await create("Song.wav", 4), await create("Other.wav", 9)];

	// Each visit is a new page with the same missing file. The size stands in for the length
	const visit = async (wanted = "Song.wav", duration = 4) => {
		const library = new Library(null);
		const file = Object.assign(library.addSaved({ kind: "audio", path: wanted, duration: duration }), { isListed: true });
		const kept = new KeptFiles(name);
		await kept.loaded;
		const files = { countClips: () => 1, read: async (kind, blob) => ({ duration: blob.size }), fill: (file, path, blob, { duration }) => Object.assign(file, { path, blob, duration, status: "ready" }) };
		const search = Object.assign(Object.create(MissingSearch.prototype), { library, kept, studio: { files, setStatus: () => {} }, folders: { searchAllowed: async () => {}, getLocked: async () => [], request: async () => false }, window: { show: () => {}, dialog: {} } });
		const leave = async () => {
			await kept.pending;
			kept.database.close();
		};
		return { search, file, kept, leave };
	};
	const first = await visit();
	await first.search.searchAllowed();
	const wasMissing = first.file.status;
	const { showOpenFilePicker } = window;
	window.showOpenFilePicker = async () => [song];
	await first.search.locate(first.file);
	window.showOpenFilePicker = showOpenFilePicker;
	await first.leave();
	const second = await visit();
	await second.search.searchAllowed();
	check("A located file is found again when the session is reopened", wasMissing === "missing" && first.file.status === "ready" && second.file.status === "ready", `${wasMissing}, ${first.file.status}, ${second.file.status}`);

	Files.prototype.keep.call({ studio: { missing: second.search } }, [other, null, { name: "Words.json" }, { name: "Session.phome" }]);
	await second.leave();
	const third = await visit("Other.wav", 9);
	await third.search.searchAllowed();
	check("So are imported and dropped files, but not transcripts or sessions", third.file.status === "ready" && third.kept.handles.map((handle) => handle.name).join() === "Other.wav,Song.wav");
	await third.leave();
	const wrong = await visit("Other.wav", 20);
	await wrong.search.searchAllowed();
	check("Remembered files with the wrong length aren't used", wrong.file.status === "missing");
	await wrong.leave();

	// Browsers usually forget permission once the page closes
	const locked = await visit();
	let answer = "prompt";
	let asked = 0;
	locked.kept.handles = [{ name: "Unrelated.wav" }, { name: "Song.wav", getFile: () => song.getFile(), queryPermission: async () => answer, requestPermission: async () => {
		asked++;
		return answer;
	} }];
	await locked.search.searchAllowed();
	const offered = locked.search.window.lockedFiles.map((handle) => handle.name).join();
	const wasRefused = locked.file.status === "missing" && asked === 1;
	locked.kept.handles[1].queryPermission = async () => "prompt";
	answer = "granted";
	await locked.search.searchRemembered();
	check("It asks to read remembered files, and the window offers them if that was refused", wasRefused && offered === "Song.wav" && locked.file.status === "ready" && asked === 2, `${offered}, ${asked}`);
	await locked.leave();
	indexedDB.deleteDatabase(name);
	await root.removeEntry(name, { recursive: true });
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

	const dialog = document.createElement("dialog");
	dialog.innerHTML = `<div class="presets"><ul class="builtIn"></ul><ul class="custom"></ul><p class="none"></p></div><form><input class="link"><button type="submit"></button></form><button class="add"></button><p class="message"></p>`;
	const stored = { text: JSON.stringify([{ name: "Mine", url: base }, { name: "Other", url: "https://example.com/other/index.json" }]), getItem: () => stored.text, setItem: (key, text) => { stored.text = text; } };
	const presetWindow = new PresetWindow(dialog, stored, "presets", () => {});
	await presetWindow.ready;
	presetWindow.builtIn = [{ name: "Theirs", url: "https://example.com/theirs/index.json" }];
	presetWindow.update();
	const getNames = (list) => [...dialog.querySelectorAll(`.${list} .name`)].map((name) => name.textContent).join();
	const before = `${getNames("builtIn")} ${getNames("custom")} ${dialog.querySelectorAll(".builtIn .remove").length}`;
	dialog.querySelector(".custom .remove").click();
	const after = `${getNames("builtIn")} ${getNames("custom")} ${JSON.parse(stored.text).map((preset) => preset.name)}`;
	dialog.querySelector(".custom .remove").click();
	check("Only custom presets can be removed", before === "Theirs Mine,Other 0" && after === "Theirs Other Other" && stored.text === "[]" && !dialog.querySelector(".none").hidden, `${before} then ${after}`);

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
	const seen = [];
	respond(new ReadableStream({ start: (controller) => {
		for (let i = 0; i < 3; i++) controller.enqueue(new Uint8Array(5));
		controller.close();
	} }), { "Content-Length": "10" });
	await download(base, "index", (progress) => seen.push(progress));
	check("Download progress is unknown once it passes the size the site gave", seen.join() === "0.5,1,", seen.join());
	window.fetch = realFetch;
	check("Downloads which are too big or redirected are stopped", lying === "it's over 2 MB" && honest === lying && redirected.includes("https") && absent === "the file doesn't exist", [lying, honest, redirected, absent].join(", "));
}

function checkRenaming() {
	const library = new Library(null);
	const audio = library.addAudio("Voice.1.wav", null, new AudioBuffer({ length: RATE, sampleRate: RATE }));
	const words = library.addTranscript("Voice.1.json", []);
	const video = library.addVideo("Camera.mp4", null, 1);
	const group = library.group([audio, words, video]);
	const state = createState();
	addTrack(state);
	placeSources(state, [library.getSource(audio)], 0, 0);
	const tab = { id: "session", session: createSession(state) };
	const view = { queueDraw() {} };
	const studio = { tabs: { sessions: [tab], open: [tab], getFileTabs: () => [], rename: (tab, name) => { tab.name = name; } }, editing: { copied: createState() }, view, library, update() {} };
	studio.fileHistory = new FileHistory(studio);
	const files = Object.assign(Object.create(Files.prototype), { studio, library, view, engine: { update() {} } });
	const describe = () => [group, audio, words, video, state.groups[0]].map(({ name }) => name).join();
	files.renameEntry(group.id, "Poem");
	check("Renaming a recording renames its files which had the same name, and its clips", describe() === "Poem,Poem.wav,Poem.json,Camera.mp4,Poem.wav", describe());
	check("Renaming makes sessions which use it unsaved, and keeps the path", isUnsaved(tab.session) && audio.path === "Voice.1.wav");
	files.renameEntry(words.id, "Lyrics");
	check("Renaming a file which doesn't lead its recording leaves the recording's name", describe() === "Poem,Poem.wav,Lyrics.json,Camera.mp4,Poem.wav", describe());
	files.fill(audio, audio.path, null, audio.buffer);
	check("Loading a renamed file keeps its name", audio.name === "Poem.wav", audio.name);
	const reset = (id) => files.getResetNameItem(id);
	reset(words.id).action();
	check("Resetting a file's name leaves the rest of its recording", describe() === "Poem,Poem.wav,Voice.1.json,Camera.mp4,Poem.wav" && reset(words.id).disabled && !reset(group.id).disabled, describe());
	files.renameEntry(words.id, "Lyrics");
	reset(group.id).action();
	check("Resetting a recording's name resets everything in it", describe() === "Voice.1,Voice.1.wav,Voice.1.json,Camera.mp4,Voice.1.wav" && reset(group.id).disabled, describe());
	Object.assign(audio, { title: "My title" });
	files.renameEntry(audio.id, "Other");
	const hidden = audio.title === null;
	reset(audio.id).action();
	check("Resetting a name brings back its title", hidden && audio.title === "My title" && group.name === "Voice.1", group.name);
	const folder = { id: "folder", name: "Preset" };
	library.folders.push(folder);
	files.renameEntry("folder", "Mine");
	files.renameEntry("session", "Mix");
	check("Folders and sessions can be renamed in the Files panel", folder.name === "Mine" && tab.name === "Mix");
	reset("folder").action();
	check("Resetting a folder's name", folder.name === "Preset" && reset("folder").disabled);

	const names = [];
	const open = function(text, key) {
		const input = createNameBox("old", "Name", (name) => names.push(name));
		document.body.append(input);
		input.focus();
		input.value = text;
		if (key) input.dispatchEvent(new KeyboardEvent("keydown", { key: key }));
		else document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
		if (document.activeElement === input) input.blur();
		input.remove();
	};
	open(" new ", "Enter");
	open("new", "Escape");
	open("  ", "Enter");
	open("clicked");
	if (document.hasFocus()) check("Names are applied by Enter or clicking away, and cancelled by Escape or leaving them empty", JSON.stringify(names) === "[\"new\",null,null,\"clicked\"]", JSON.stringify(names));
}

function checkFileGroups() {
	const library = new Library(null);
	const tiers = [{ name: "words", labels: [{ start: 1, end: 2, label: "hello" }] }];
	const add = (file) => Object.assign(file, { isListed: true, order: library.files.size });
	const audio = add(library.add("audio", "Voice.wav", { duration: 10 }));
	const other = add(library.add("audio", "Other.wav", { duration: 1 }));
	const words = add(library.addTranscript("words.TextGrid", tiers));
	const more = add(library.addTranscript("more.json", tiers));
	check("Any audio can be grouped with any transcript, but only one of each", library.getGroupProblem([words, audio]) === null && [[audio], [audio, other], [words, more], [audio, words, more]].every((files) => library.getGroupProblem(files) !== null));
	check("Transcripts which are too long can't be grouped", library.getGroupProblem([Object.assign(other, { duration: 0.5 }), words]) !== null);

	const state = createState();
	placeSources(state, [library.getSource(audio), library.getSource(words)], 0, 0);
	const getGroupFiles = (id) => library.getGroupFiles(id);
	const describe = () => state.clips.map((clip) => describeKinds(state, clip)).join();
	const getRows = () => getFileRows(library, getFileUses(state), []).flatMap(({ rows }) => rows).map((row) => `${"-".repeat(row.depth)}${row.name}${row.clips || ""}`).join();
	check("Files are separate rows until they're grouped", getRows() === "Voice1,Other,words1,more");
	linkClips(state, idsOf(state.clips));
	const timelineLink = state.clips[0].link;
	const group = library.group([words, audio]);
	group.isOpen = true;
	check("Grouped files are inside one row", getRows() === "Voice2,-Voice1,-words1,Other,more");
	check("A group cannot contain two transcripts", library.getGroupProblem([audio, more]) !== null);
	const rows = getFileRows(library, getFileUses(state), []).flatMap(({ rows }) => rows);
	check("The Files panel distinguishes groups from their files", rows[0].type === "fileGroup" && rows.slice(1, 3).every((row) => row.type === "groupFile" && row.parent === group.id));
	followGroups(state, getGroupFiles);
	check("Grouping gives the transcript to clips of the audio, but doesn't give audio to a transcript", describe() === "audio+transcript,transcript");
	placeSources(state, [library.getSource(audio), { ...library.getSource(words), kind: "transcript" }], 0, 50);
	library.ungroup(group);
	followGroups(state, getGroupFiles);
	check("Grouping and ungrouping source files preserve timeline links", Boolean(timelineLink) && state.clips.slice(0, 2).every((clip) => clip.link === timelineLink));
	const uses = getFileUses(state);
	check("Ungrouping only leaves transcripts where they were placed by themselves", state.clips.every((clip) => Object.keys(getClipFiles(state, clip)).length === 1) && uses.get(audio.id).size === 2 && uses.get(words.id).size === 2 && state.groups.every((group) => Object.keys(group.files).length === 1));

	// Neither needs a screen for this
	const view = Object.assign(Object.create(TimelineView.prototype), { project: { state: state }, library: library, zoom: 0.01, recording: null });
	const input = Object.assign(Object.create(TimelineInput.prototype), { project: view.project, view: view, snapsTo: { clips: true, words: true, phonemes: true } });
	const alone = state.clips.find((clip) => Object.keys(view.getFiles(clip))[0] === "transcript" && clip.start === 0);
	check("Transcripts with no audio can be snapped to", input.getBoundaries(alone).join() === "1,2");
	check("Audio with no transcript has nothing to snap to", input.getBoundaries(state.clips.find((clip) => Object.keys(view.getFiles(clip))[0] === "audio")).length === 0);

	library.group([audio, more]);
	check("Another transcript can be grouped instead", followGroups(state, getGroupFiles) && getFileUses(state).get(more.id).size === 2 && !followGroups(state, getGroupFiles));
	unlinkClips(state, idsOf([state.clips[0]]));
	check("Unlinking clips preserves their file group", library.getGroupFiles(audio.id).transcript === more.id && !state.clips[1].link);
}

// Folders in the Files panel, and saving them with sessions
async function checkFileFolders() {
	const { studio, library, tiers, audio, words, spare, first, second, files, presets, editing, tabs } = createFileStudio();
	files.list.rename = () => {};
	const describeRows = (files) => files.getEntries().filter(({ type }) => type !== "session").map(({ name, folder }) => `${folder ? "-" : ""}${name}`).join();
	const folders = studio.fileFolders;
	folders.create();
	const folder = library.folders[0];
	check("Empty folders are shown", describeRows(files) === "Voice,words,Spare,New folder" && files.getEntries().find(({ id }) => id === folder.id).contents === "Empty", describeRows(files));
	editing.undo();
	const undone = describeRows(files);
	editing.redo();
	check("Adding a folder can be undone", undone === "Voice,words,Spare" && describeRows(files) === "Voice,words,Spare,New folder", undone);

	first.session.saved = first.session.state;
	files.moveEntries([audio.id, "first"], null, folder.id);
	check("Files can go in a folder, but sessions can't", describeRows(files) === "words,Spare,New folder,-Voice" && first.folder === undefined, describeRows(files));
	check("Moving a file makes sessions which use it unsaved", isUnsaved(first.session));
	const getIndex = (id) => files.getEntries().findIndex((entry) => entry.id === id);
	files.moveEntries([spare.id], getIndex(audio.id), folder.id);
	const inside = describeRows(files);
	files.moveEntries([spare.id], getIndex(words.id), null);
	check("Files can be dragged to a place in a folder and out again", inside === "words,New folder,-Spare,-Voice" && describeRows(files) === "Spare,words,New folder,-Voice", `${inside} then ${describeRows(files)}`);
	editing.undo();
	check("Moving files out of a folder can be undone", describeRows(files) === inside, describeRows(files));
	files.moveEntries([folder.id, spare.id, audio.id], 0, null);
	check("Moving a folder keeps its files in it", describeRows(files) === "New folder,-Spare,-Voice,words", describeRows(files));
	files.list.selection = new Set([folder.id]);
	await files.deleteEntries();
	const deleted = describeRows(files);
	editing.undo();
	check("Deleting a folder deletes its files, and undo brings them back", deleted === "words" && describeRows(files) === "New folder,-Spare,-Voice,words", `${deleted} then ${describeRows(files)}`);

	// Only part of a preset is used
	const link = (name) => `https://example.com/${name}`;
	presets.add([{ preset: { name: "Preset", author: "Me", url: link("index.json") }, recordings: ["One", "Two"].map((name) => ({ name: `Poem ${name}`, audio: link(`${name}.wav`), transcript: link(`${name}.json`) })) }]);
	const preset = library.folders[1];
	for (const file of library.listed.filter((file) => file.folder === preset.id)) Object.assign(file, file.kind === "transcript" ? { status: "ready", tiers: tiers, importedTiers: tiers, duration: 0.5 } : { status: "ready", duration: 1 });
	check("Folders nothing uses are saved with any session", [first, second].every((tab) => folders.getSaved(tab).some(({ name }) => name === "Preset")));
	const one = library.listed.find((file) => file.name === "One.wav");
	new Project(first.session).change((state) => placeSources(state, [library.getSource(one)], 0, 5));
	check("Folders another session uses aren't saved", folders.getSaved(first).length === 2 && !folders.getSaved(second).some(({ name }) => name === "Preset"));
	files.renameEntry(preset.id, "Mine");
	preset.isOpen = false;
	const blob = createProjectFile(first.session.state, library, folders.getSaved(first));
	const read = await readProjectFile(blob);
	const spareWords = [...read.files.values()].filter(({ kind, path }) => kind === "transcript" && path.startsWith("https")).map(({ tiers }) => tiers.length).join();
	check("Only the transcripts of a preset which are used are in the session", spareWords === "1,0", spareWords);

	const open = (to, { state, files, folders }) => Object.assign(Object.create(Saving.prototype), { studio: to.studio, library: to.library }).addSessionFiles(state, files, folders);
	const fresh = createFileStudio();
	fresh.library.listed.forEach((file) => { file.isListed = false; });
	fresh.tabs.sessions = [];
	fresh.tabs.nothing = { session: createSession(createState()) };
	open(fresh, read);
	const reopened = describeRows(fresh.files);
	fresh.library.folders.find((folder) => folder.url).isOpen = true;
	check("Folders and presets are the same after reopening a session", reopened === "New folder,-Spare,-Voice,Mine" && describeRows(fresh.files) === "New folder,-Spare,-Voice,Mine,-Poem One,-Poem Two", `${reopened} then ${describeRows(fresh.files)}`);
	check("The rest of a preset can be downloaded again", fresh.library.listed.filter((file) => file.status === "missing" && file.path.startsWith("https")).length === 3);
	const amount = fresh.library.listed.length;
	open(fresh, await readProjectFile(blob));
	check("Opening it again uses the same folders and files", fresh.library.folders.length === 2 && fresh.library.listed.length === amount && fresh.library.groups.length === 2, `${fresh.library.folders.length} folders, ${fresh.library.listed.length} files`);
	open({ studio, library }, await readProjectFile(blob));
	check("A preset which is already here keeps its transcripts", library.folders.length === 2 && library.listed.filter((file) => file.folder === preset.id).length === 4 && library.listed.every((file) => file.kind !== "transcript" || file.tiers.length > 0));

	const project = JSON.parse(await blob.text());
	const damage = [(folder) => { folder.url = "javascript:1"; }, (folder) => { folder.recordings[0].files = ["toString"]; }, (folder) => { folder.recordings.push(folder.recordings[0]); }, (folder) => { folder.name = 1; }];
	const refused = await Promise.all(damage.map((change) => {
		const copy = structuredClone(project);
		change(copy.folders[1]);
		return getError(readProjectFile(new Blob([JSON.stringify(copy)])));
	}));
	check("Damaged folders are refused", refused.every((message) => message === "it's damaged"), refused.join());

	// What's still downloading doesn't hold up opening the session
	tabs.fileTabs = [];
	const [waiting, unused] = ["Three", "Four"].map((name) => files.add(library.add("audio", link(`${name}.wav`), { status: "missing" })));
	new Project(first.session).change((state) => placeSources(state, [{ name: "Three.wav", files: { audio: waiting.id }, duration: 1 }], 0, 20));
	const asked = [];
	Object.assign(presets, { window: { ready: null, presets: [{ url: link("index.json") }] }, downloads: { add: (files) => { asked.push(files.map(({ name }) => name).join()); return files.includes(unused) ? new Promise(() => {}) : Promise.resolve(); } } });
	await presets.downloadMissing([unused, waiting], "first");
	check("Opening a session only waits for the files its clips use", asked.join(";") === "Three.wav;Four.wav", asked.join(";"));
	presets.window.presets = [];
	studio.ask = async () => null;
	asked.length = 0;
	await presets.downloadMissing([unused], "first");
	presets.resume([unused]);
	check("Undo doesn't download files the user refused", asked.length === 0 && unused.isRefused);
}

async function checkDecodedAudio() {
	const library = new Library(null);
	const create = () => new AudioBuffer({ length: RATE, sampleRate: RATE });
	const size = RATE * 4; // Bytes in each
	const list = Array.from({ length: 6 }, (_, i) => Object.assign(library.add("audio", `${i}.wav`, { duration: 1, blob: new Blob(["sound"]) }), { isListed: true }));
	const createSessionWith = (files) => {
		const state = createState();
		files.forEach((file, i) => placeSources(state, [library.getSource(file)], 0, i));
		return createSession(state);
	};
	const [shown, other] = [{ session: createSessionWith(list.slice(0, 5)) }, { session: createSessionWith([list[5]]) }];
	const project = new Project(shown.session);
	let [running, most] = [0, 0];
	const studio = { library, project, tabs: { open: [shown, other] }, files: { prepare: async (file) => {
		most = Math.max(most, ++running);
		file.decoding = Promise.resolve();
		await new Promise((resolve) => setTimeout(resolve, 5));
		file.decoding = null;
		running--;
		if (file === list[1]) file.status = "failed";
		else library.fill(file, file.path, file.blob, create());
	} } };
	const decoded = new DecodedAudio(studio, size * 2, 0);
	const names = () => list.filter((file) => file.buffer).map((file) => file.name[0]).join("");
	project.begin();
	decoded.update();
	const wasWaiting = running === 0;
	project.commit();
	decoded.update();
	await waitUntil(() => running === 0 && list[4].buffer);
	check("Everything on screen is decoded, a few at a time", wasWaiting && names() === "0234" && most > 1 && most <= 3, `${names()}, ${most} at once`);

	clearTimeout(decoded.timer);
	decoded.trim();
	check("Open tabs keep their audio, however much there is", names() === "0234", names());
	project.change((state) => { state.clips = state.clips.slice(0, 1); });
	library.fill(list[5], list[5].path, list[5].blob, create());
	list[2].isUnsaved = true;
	decoded.touch(list[4]);
	await new Promise((resolve) => setTimeout(resolve, 5));
	decoded.touch(list[3]);
	decoded.limit = size * 4;
	decoded.trim();
	const wasOldest = names() === "0235";
	decoded.limit = size;
	decoded.keepTime = 60000;
	decoded.trim();
	const wasRecent = names() === "0235";
	decoded.keepTime = 0;
	decoded.trim();
	check("Unused audio is forgotten if there's too much, oldest first", wasOldest && wasRecent && names() === "025" && list[3].channels === 1 && !library.isMissing(list[3].id), names());
	project.undo();
	decoded.update();
	await waitUntil(() => running === 0 && list[3].buffer && list[4].buffer);
	check("Undo decodes it again", names() === "02345", names());
	clearTimeout(decoded.timer);
}

async function checkFileHistory() {
	const { studio, library, list, audio, words, spare, handle, first, second, project, files, groups, history, editing, describe } = createFileStudio();
	const move = (by) => project.change((state) => moveClips(state, idsOf(state.clips), by, 0));

	groups.group([audio, words]);
	const grouped = library.getGroup(audio.id);
	const wasGrouped = describe(first) === "audio+transcript" && isUnsaved(first.session);
	editing.undo();
	check("Grouping can be undone, along with its clips and being unsaved", wasGrouped && library.groups.length === 0 && [first, second].every((tab) => describe(tab) === "audio" && !isUnsaved(tab.session)));
	editing.redo();
	check("Grouping can be redone", library.getGroup(words.id).id === grouped.id && describe(second) === "audio+transcript" && isUnsaved(second.session));

	move(3);
	groups.ungroup([audio]);
	editing.undo();
	const regrouped = library.getGroup(audio.id) !== null && project.state.clips[0].start === 3;
	editing.undo();
	check("Undo goes back through the files and the session in order", regrouped && project.state.clips[0].start === 0 && library.getGroup(audio.id) !== null);
	editing.redo();
	editing.redo();
	check("Redo goes forward in the same order", project.state.clips[0].start === 3 && library.groups.length === 0);
	editing.undo();

	const video = list(library.addVideo("Camera.mp4", null, 1));
	library.group([audio, video]);
	groups.apply();
	editing.undo();
	editing.undo();
	check("Undoing a group leaves files which were added to it since", library.groups.length === 0 && video.isListed && describe(first) === "audio", describe(first));
	library.group([audio, words]);
	groups.apply();

	const group = library.getGroup(audio.id);
	group.name = "Title";
	const names = () => [group.name, audio.name, words.name, project.state.groups[0].name].join();
	const before = names();
	files.renameFiles([audio, words], "Poem");
	const renamed = names();
	editing.undo();
	check("Renaming a recording can be undone, even if its name was different from its file's", renamed === "Poem,Poem.wav,words.json,Poem.wav" && names() === before && group.originalName === undefined, names());
	editing.redo();
	check("Renaming can be redone", names() === renamed, names());
	editing.undo();

	first.session.saved = first.session.state;
	Tabs.prototype.rename.call({ studio }, first, "Mix");
	const wasRenamed = first.name === "Mix" && first.handle === null && isUnsaved(first.session);
	editing.undo();
	check("Undoing a session's new name keeps its file", wasRenamed && first.name === "first" && first.handle === handle && !isUnsaved(first.session));
	editing.redo();
	Object.assign(first, { handle: {} });
	first.session.saved = first.session.state;
	editing.undo();
	check("A session which was saved with its new name becomes unsaved", first.name === "first" && first.handle === null && isUnsaved(first.session));

	await files.delete([spare]);
	const wasDeleted = !spare.isListed && spare.buffer === null && library.get(spare.id) === spare;
	editing.undo();
	check("Deleting a file nothing uses can be undone, and its audio isn't kept decoded", wasDeleted && spare.isListed && spare.blob !== null);
	editing.redo();
	move(1);
	check("Redoing deletes it again", !spare.isListed && library.get(spare.id) === spare);

	const order = audio.order;
	await files.delete([audio, words]);
	const wereDeleted = [first, second].every((tab) => describe(tab) === "none") && !audio.isListed && !words.isListed;
	editing.undo();
	check("Deleting a recording is one undo for every session", wereDeleted && [first, second].every((tab) => describe(tab) === "audio+transcript") && audio.isListed && words.isListed && audio.order === order && audio.buffer !== null);
	editing.redo();
	check("Redoing it deletes the clips again", [first, second].every((tab) => describe(tab) === "none") && !audio.isListed && !words.isListed);
	new Project(second.session).change(addTrack);
	editing.undo();
	check("A session which was edited since keeps its edits, and can undo later", describe(first) === "audio+transcript" && describe(second) === "none" && second.session.state.tracks.length === 2);
	new Project(second.session).undo();
	new Project(second.session).undo();
	check("Its own undo then brings back the clips", describe(second) === "audio+transcript");
	editing.redo();
	check("Redoing still deletes every clip", [first, second].every((tab) => describe(tab) === "none") && !audio.isListed);
	editing.undo();
	check("Undoing that brings them back again", [first, second].every((tab) => describe(tab) === "audio+transcript") && audio.isListed);

	await files.delete([words]);
	const wasSplit = library.groups.length === 0 && describe(first) === "audio" && audio.isListed && !words.isListed;
	editing.undo();
	check("Deleting part of a recording can be undone", wasSplit && words.isListed && library.getGroup(words.id) === library.getGroup(audio.id) && describe(first) === "audio+transcript");
	await files.delete([words]);
	editing.undo();
	move(1);
	check("Editing a session clears what could be redone", history.redoStack.length === 0);

	await files.delete([video]);
	for (let i = 0; i < 201; i++) files.renameFiles([audio], `Name ${i}`);
	check("Deleted files are forgotten once they can't be undone", library.get(video.id) === undefined && library.get(spare.id) === undefined && history.undoStack.length === 200);
}

async function checkMoreHistory() {
	const { library, tiers, list, audio, words, spare, first, second, project, tabs, files, groups, downloads, presets, history, editing, describe } = createFileStudio();
	const names = () => files.getEntries().map(({ name }) => name).join();

	const before = names();
	files.moveEntries([spare.id], 0);
	const moved = names();
	files.moveEntries([spare.id], 0);
	editing.undo();
	check("Reordering files can be undone, and moving nothing isn't an undo", moved.startsWith("Spare,") && names() === before && history.undoStack.length === 0, names());
	tabs.move(second, 0);
	tabs.move(second, 1);
	history.record("reordering", () => tabs.move(second, 0));
	const wereMoved = tabs.open[0] === second;
	editing.undo();
	check("Reordering tabs can be undone", wereMoved && tabs.open[0] === first);

	groups.group([audio, words]);
	tabs.sessions.forEach(({ session }) => { session.saved = session.state; });
	await files.delete([words], [first]);
	const wasDeleted = !tabs.sessions.includes(first) && !tabs.open.includes(first) && tabs.current === second && !words.isListed;
	files.renameFiles([audio], "Poem");
	files.rename(audio, "Later.wav");
	editing.undo();
	files.rename(audio, "Voice.wav");
	editing.undo();
	check("Deleting a session with some files is one undo, and shows it again", wasDeleted && tabs.sessions.length === 2 && tabs.open[0] === first && tabs.current === first && project.state === first.session.state && words.isListed && [first, second].every((tab) => describe(tab) === "audio+transcript" && !isUnsaved(tab.session)));
	editing.redo();
	check("Redoing deletes it again", tabs.sessions.join() === [second].join() && !words.isListed && history.getDeletedSessions()[0] === first);
	files.rename(audio, "New.wav");
	editing.undo();
	check("A session which comes back follows files which were renamed without it", first.session.state.groups[0].name === "New.wav" && isUnsaved(first.session));
	await files.delete([audio, words]);
	await files.delete([], [first, second]);
	check("Files which only a deleted session needs are kept", library.get(audio.id) === audio && audio.buffer !== null);
	editing.undo();
	editing.undo();

	const importFile = (name) => {
		const file = list(library.addTranscript(name, tiers));
		history.record("importing", () => files.finishImport([file], [file], first, null), [file]);
		return file;
	};
	groups.ungroup([audio]);
	const added = importFile("New.json");
	const wasGrouped = library.getGroup(audio.id) !== null && describe(first) === "audio+transcript";
	editing.undo();
	check("Importing can be undone, including what it was grouped with", wasGrouped && !added.isListed && library.groups.length === 0 && describe(first) === "audio");
	editing.redo();
	check("Importing can be redone", added.isListed && library.getGroup(added.id) === library.getGroup(audio.id) && describe(first) === "audio+transcript");
	editing.undo();

	const clip = list(library.addAudio("Clip.wav", new Blob(["clip"]), new AudioBuffer({ length: RATE, sampleRate: RATE })));
	history.record("importing", () => new Project(second.session).change((state) => placeSources(state, [library.getSource(clip)], 0, 20)), [clip]);
	const count = second.session.state.clips.length;
	editing.undo();
	const wasUndone = second.session.state.clips.length === count - 1 && !clip.isListed;
	editing.redo();
	check("Importing onto the timeline is one undo", wasUndone && second.session.state.clips.length === count && clip.isListed);
	editing.undo();
	editing.redo();
	new Project(second.session).change(addTrack);
	editing.undo();
	check("Undoing an import leaves files which another session has used since", clip.isListed && second.session.state.clips.length === count);

	const link = (name) => `https://example.com/${name}`;
	presets.add([{ preset: { name: "Preset", url: link("index.json") }, recordings: [{ name: "One", audio: link("One.wav"), transcript: link("One.json") }, { name: "Two", audio: link("Two.wav") }] }]);
	const has = () => names().split(",").filter((name) => ["Preset", "One", "Two"].includes(name)).join();
	const shown = has();
	const waiting = library.listed.filter((file) => file.folder);
	editing.undo();
	const hidden = has();
	Object.assign(waiting[0], { status: "missing" });
	downloads.length = 0;
	editing.redo();
	check("Adding a preset can be undone, and redoing it carries on downloading", shown === "Preset,One,Two" && hidden === "" && has() === shown && downloads.join() === "One.wav", `${shown} ${hidden} ${has()} ${downloads}`);

	const file = { kind: "audio", isListed: true };
	const finished = [];
	const queue = new Downloads(() => {}, () => finished.push(file));
	queue.fetch = async (file, onProgress) => {
		file.isListed = false;
		onProgress(0.5);
	};
	await queue.add([file]);
	check("Downloads stop if their file is deleted", file.status === "missing" && finished.length === 0);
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
	library.group([audio, words, video], "First");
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
	columns.setWidths({ format: 140 });
	const getWidth = ({ shown }) => shown.find(({ id }) => id === "format").width;
	const resized = getWidth(new FileColumns(storage, "keys"));
	columns.resetWidths();
	const reset = getWidth(new FileColumns(storage, "keys"));
	stored.set("keys", "{\"widths\": {\"format\": \"wide\"}}");
	check("Column widths are remembered and can be reset", resized === 140 && reset === 88 && getWidth(new FileColumns(storage, "keys")) === 88, `${resized}, ${reset}`);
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

	const [waiting, downloading] = ["z.wav", "y.wav"].map((name) => library.listed.find((file) => file.name === name));
	Object.assign(waiting, { status: "waiting", progress: 0 });
	Object.assign(downloading, { status: "downloading", progress: 0.5 });
	const getBars = () => getFileRows(library, new Map(), []).flatMap(({ rows }) => rows).filter((row) => row.isDownloading).map((row) => `${row.name} ${row.progress}`).join();
	const during = getBars();
	downloading.progress = null;
	const unknown = getBars();
	const words = Object.assign(library.add("transcript", "y.json", { tiers: [] }), { isListed: true, order: 7, folder: "folder", status: "downloading", progress: 0.5 });
	downloading.progress = 0;
	const group = Object.assign(library.group([downloading, words], "y"), { isOpen: true });
	const combined = getFileRows(library, new Map(), []).flatMap(({ rows }) => rows).filter((row) => row.isDownloading).map((row) => `${row.type} ${row.progress.toFixed(3)}`).join();
	check("A recording's progress combines its files, and a preset's combines its recordings", combined === "folder 0.025,file 0.000,fileGroup 0.050,groupFile 0.000,groupFile 0.500", combined);
	library.ungroup(group);
	words.isListed = false;
	waiting.status = downloading.status = "ready";
	check("Files and presets show how much has downloaded", during === "Preset 0.25,z 0,y 0.5" && unknown === "Preset 0.5,z 0,y null" && getBars() === "", `${during} then ${unknown}`);

	const row = { name: "a.wav", clips: 0, duration: 61.5, channels: 2, format: "WAV", size: 3 * 1024 * 1024 };
	const text = COLUMNS.map((column) => getCellText(column, row)).join("|");
	check("Columns describe files", text === "a.wav|WAV|||1:01.500|Stereo|3.0 MB", text);
}

export const fileChecks = [
	checkFileGroups, checkFileHistory, checkDecodedAudio, checkMoreHistory, checkColumns, checkRenaming, checkFinding, checkFolders,
	checkKeptFiles, checkPresets, checkFileFolders, checkExporting
];
