// Transcripts: reading them, editing their labels, and clips following their timing

import { getSourceEnd, addClip, addGroup, addTrack, placeSources } from "../../scripts/studio/Clips.js";
import { addLabel, deleteLabels, emptyTranscript, areSameTiers, canMoveLabel, findBlock, findEdge, moveBlock, moveBoundary, moveLabel, renameLabel, resetLabel, stretchWords } from "../../scripts/studio/Labels.js";
import { Library } from "../../scripts/studio/Library.js";
import { createSession, createState, isUnsaved, Project } from "../../scripts/studio/Project.js";
import { createTranscript, findFirstLabel, findRecording, readEmbedded, readTranscript } from "../../scripts/studio/Transcripts.js";
import { TimingDrag } from "../../scripts/studio/TimelineDrags.js";
import { TimelineInput } from "../../scripts/studio/TimelineInput.js";
import { createFileTab } from "../../scripts/studio/Tab.js";
import { Menus } from "../../scripts/studio/Menus.js";
import { followTiming } from "../../scripts/studio/ClipTiming.js";
import { Timing } from "../../scripts/studio/Timing.js";
import { TimelineView } from "../../scripts/studio/TimelineView.js";
import { getContinuedPart } from "../../scripts/studio/Neighbours.js";
import { createWav } from "../../scripts/studio/Wav.js";
import { readAdpcm } from "../../scripts/studio/WavReader.js";
import { Saving } from "../../scripts/studio/Saving.js";
import { RATE, check, isClose, getError, createFileStudio } from "./Helpers.js";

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

// A WAV from { name: bytes }, where the bytes can also be text
function createChunks(chunks) {
	const parts = Object.entries(chunks).flatMap(([name, contents]) => {
		const bytes = typeof contents === "string" ? new TextEncoder().encode(contents) : contents;
		return [name, new Uint32Array([bytes.length]), bytes, new Uint8Array(bytes.length % 2)];
	});
	return new Blob(["RIFF", new Uint32Array([new Blob(parts).size + 4]), "WAVE", ...parts], { type: "audio/wav" });
}

// The header for Microsoft ADPCM, with two of its usual pairs of coefficients
function createAdpcmFormat(channels, blockSize) {
	const perBlock = 2 + (blockSize - channels * 7) * 2 / channels;
	return new Uint8Array(new Int16Array([2, channels, 22050, 0, 11155, 0, blockSize, 4, 12, perBlock, 2, 256, 0, 512, -256]).buffer);
}

async function checkFacePoser() {
	// These were worked out by hand. Blocks are the pairs to use, the deltas, the last samples, the ones before those, then the codes
	const mono = [0, 16, 0, 100, 0, 50, 0, 0x1f, 0x70, 1, 16, 0, 100, 0, 50, 0, 0x1f, 0];
	const stereo = [0, 1, 16, 0, 16, 0, 100, 0, 100, 0, 50, 0, 50, 0, 0x11, 0xff, 0];
	const readSamples = async (chunks) => (await readAdpcm(createChunks(chunks))).channels.map((samples) => [...samples].map((sample) => sample * 32768).join(" ")).join(", ");
	const first = await readSamples({ "fmt ": createAdpcmFormat(1, 9), fact: new Uint8Array([11, 0, 0, 0]), data: new Uint8Array(mono) });
	check("Decodes Microsoft ADPCM", first === "50 100 116 100 212 212 50 100 166 216 266", first);
	const both = await readSamples({ "fmt ": createAdpcmFormat(2, 17), data: new Uint8Array(stereo) });
	check("Decodes it in stereo", both === "50 100 116 100 100, 50 100 166 216 266", both);
	check("Other files aren't read as ADPCM", await readAdpcm(createWav([new Float32Array(10)], RATE)) === null && await readAdpcm(new Blob(["hello"])) === null);

	const text = await (await fetch("../formats/faceposer/too-sexy.vdat")).text();
	const tiers = await readTranscript("a.vdat", new Blob([text]));
	check("Reads FacePoser transcripts", tiers.map(({ name, labels }) => `${name} ${labels.length}`).join() === "words 16,phones 55" && tiers[1].labels[0].label === "aa2", tiers.map(({ labels }) => labels.length).join(", "));
	const messy = "version 1.0 PLAINTEXT\r\n{\r\nWORDS { in the text\r\n}\r\nWORDS {\nWORD  Rise 4.008 4.926 { 633 r 3.884 3.980 1\n593\tay 3.980 4.314 1 } WORD left 4.4 4.5 { } }\0";
	const expected = [{ name: "words", labels: [{ start: 3.884, end: 4.314, label: "Rise" }] }, { name: "phones", labels: [{ start: 3.884, end: 3.98, label: "r" }, { start: 3.98, end: 4.314, label: "ay" }] }];
	const read = JSON.stringify(await readTranscript("a.vdat", new Blob([messy])));
	check("FacePoser words are where their phonemes are, in any layout", read === JSON.stringify(expected), read);
	const errors = await Promise.all(["hello", text.slice(0, 200), text.replaceAll("0.748", "x")].map((bad) => getError(readTranscript("a.vdat", new Blob([bad])))));
	check("Damaged FacePoser transcripts are refused", errors.every((error) => error && error.startsWith("it")), errors.join(", "));
	const none = "VERSION 1.0 PLAINTEXT { } WORDS { } EMPHASIS { }";
	check("WAVs without a transcript don't have one", await readEmbedded(createWav([new Float32Array(10)], RATE)) === null && await readEmbedded(createChunks({ VDAT: none })) === null);

	// Ten seconds of silence, which is compressed so the browser can't decode it
	const { studio, library, files, history } = createFileStudio();
	library.context = new OfflineAudioContext(1, 1, RATE);
	studio.missing = { getFiles: () => [] };
	let status = "";
	studio.setStatus = (message) => status = message;
	const sound = { "fmt ": createAdpcmFormat(1, 512), data: new Uint8Array(512 * 218) };
	const create = (name, chunks) => new File([createChunks({ ...sound, ...chunks })], name, { type: "audio/wav" });
	const find = (name) => library.listed.filter((file) => file.name === name);
	const wav = create("gman.wav", { LIST: "odd", VDAT: text });
	await files.import([wav]);
	const [audio] = find("gman.wav");
	const [transcript] = find("gman.vdat");
	check("Importing a WAV also lists the transcript inside it", audio && transcript && library.getGroup(audio.id) === library.getGroup(transcript.id) && Math.abs(audio.duration - 10) < 0.01 && audio.buffer.sampleRate === RATE, status);
	await files.import([wav]);
	check("Importing it again changes nothing", find("gman.wav").length === 1 && find("gman.vdat").length === 1);
	history.undo();
	check("Undoing it removes both", find("gman.wav").length === 0 && find("gman.vdat").length === 0);
	await files.import([create("plain.wav", {}), create("bad.wav", { VDAT: "VERSION 1.0 WORDS { WORD" })]);
	check("A damaged transcript doesn't stop the audio", find("plain.wav").length === 1 && !find("plain.vdat").length && find("bad.wav").length === 1 && !find("bad.vdat").length && status.includes("inside bad.wav"), status);
	await files.import([create("both.wav", { VDAT: text }), new File([messy], "both.vdat")]);
	const chosen = find("both.vdat");
	check("A transcript chosen with the WAV is used instead", chosen.length === 1 && chosen[0].tiers[0].labels.length === 1 && library.getGroup(chosen[0].id) !== null, chosen.length);

	// A real one, where "i'm" and "love's" were left behind without phonemes
	await files.import([new File([await (await fetch("../formats/faceposer/vdat-test.wav")).blob()], "vdat-test.wav", { type: "audio/wav" })]);
	const [voice] = find("vdat-test.wav");
	const [spoken] = find("vdat-test.vdat");
	const said = spoken ? spoken.tiers[0].labels.map(({ label }) => label).join(" ") : status;
	check("Imports a real WAV from FacePoser", said === "im too sexy for my love too sexy for my love loves going to leave me" && spoken.tiers[1].labels.length === 51 && library.getGroup(voice.id) === library.getGroup(spoken.id) && Math.abs(voice.duration - 16) < 0.01, said);
}

async function checkTimelineTiming() {
	const project = new Project();
	const library = new Library(null);
	const tiers = [
		{ name: "words", labels: [{ start: 1, end: 2, label: "yes" }] },
		{ name: "phones", labels: [{ start: 1, end: 1.5, label: "y" }, { start: 1.5, end: 2, label: "s" }] }
	];
	const file = library.addTranscript("Yes.json", tiers);
	const audio = library.add("audio", "Yes.wav", { duration: 3 });
	library.group([audio, file]);
	const [clip] = placeSources(project.state, [library.getSource(audio)], 0, 4);
	Object.assign(clip, { offset: 0.5, duration: 2, reversed: true });
	project.state.tracks[0].height = 100;
	const view = Object.assign(Object.create(TimelineView.prototype), { project, library, edges: new Map(), matches: new Map(), mixes: new Map(), scroll: 0, zoom: 0.01, scroller: { scrollTop: 0 }, queueDraw() {}, range: null });
	const input = Object.assign(Object.create(TimelineInput.prototype), { project, view, chosenTool: "select", snapsTo: {} });
	const target = (x, y) => input.findTarget({ x, y });
	check("Multitrack labels move clips and never edit timing", target(500, 24).hit.part === "bar" && !target(500, 24).timing && target(500, 48).hit.part === "body");
	const split = (y, keys) => input.findPiece({ x: 500, y, ...keys });
	const noKey = { splitWord: true };
	check("If the mouse alone is allowed, dragging a label splits out its word", split(24, noKey)?.ids.has(clip.id) && split(48, noKey) === null && split(5, noKey) === null);
	check("Without a key, labels move the whole clip", split(24, {}) === null && target(500, 24).hit.part === "bar");
	check("With a key, words can be split out from anywhere inside them", split(48, { splitWord: true, splitWordKey: true })?.ids.has(clip.id));
	view.range = { top: 0, bottom: 0, start: 4, end: 6 };
	check("The selected time is only split out with its own key", split(48, { splitRange: true })?.range === view.range && split(48, noKey) === null && split(24, noKey)?.range !== view.range);
	view.range = null;
	const menus = Object.assign(Object.create(Menus.prototype), { project, view });
	const isPart = (x, y, start, end, tier) => {
		const part = menus.getRecordingPart(clip, x, y);
		return isClose(part.start, start) && isClose(part.end, end) && part.tier === tier;
	};
	check("Single view opens with the word, phoneme or clip which was clicked", isPart(470, 48, 1, 2, 0) && isPart(470, 90, 1.5, 2, 1) && isPart(470, 5, 0.5, 2.5, 0));
	Object.assign(clip, { offset: 1.2 });
	check("A word cut off by its clip is opened whole", isPart(550, 48, 1, 2, 0));
	Object.assign(clip, { offset: 0.5 });
	view.range = { top: 0, bottom: 0, start: 4.5, end: 5 };
	check("Single view opens with the selected time if it was clicked, and it works for reversed clips", isPart(470, 48, 1.5, 2, 0) && isPart(470, 5, 1.5, 2, 0) && isPart(530, 48, 1, 2, 0));
	const pieces = [0, 1, 2].map((i) => ({ id: i, track: 1, group: 1, start: i, duration: 1, offset: i === 2 ? 5 : i }));
	const whole = getContinuedPart(pieces, 1);
	check("Selected time covers every piece which carries on the recording", whole.start === 0 && whole.end === 2 && getContinuedPart(pieces, 2).start === 5 && getContinuedPart(pieces, 9) === null);
	view.range = null;
	// Other sessions, where a clip plays "yes" and an edit to it can be undone
	const createUse = () => {
		const state = createState();
		const [word] = placeSources(state, [library.getSource(audio)], 0, 4);
		Object.assign(word, { offset: 1, duration: 1 });
		const session = createSession(state);
		new Project(session).change((state) => { state.clips[0].volume = -6; });
		new Project(session).change((state) => { state.bpm = 90; }); // Shares the clip with the one before
		session.saved = session.state;
		return { session: session };
	};
	const [other, deleted] = [createUse(), createUse()];
	const copied = structuredClone(other.session.state);
	const isUsing = (start, end) => [other.session.state, ...other.session.undoStack, deleted.session.state, copied].every(({ clips: [clip] }) => isClose(clip.offset, start) && isClose(getSourceEnd(clip), end) && isClose(clip.start, 4) && isClose(clip.duration, 1));
	const tab = createFileTab(library.getSource(audio), file);
	project.switchTo(tab.session);
	view.isSingle = true;
	const timing = new Timing({ project, library, view, tabs: { current: tab, sessions: [other], getFileTabs: () => [tab] }, files: { markUnsaved() {} }, editing: { copied: copied }, fileHistory: { getDeletedSessions: () => [deleted] } });
	project.onChange(() => timing.share());
	const drag = (x, y, stretch = false) => {
		input.drag = new TimingDrag(input, { ...input.findTarget({ x, y, stretch }), clip: project.state.clips[0], point: { noSnap: true, stretch } });
		input.drag.prepare();
		input.drag.apply(0.2);
		project.commit();
		return file.tiers;
	};
	timing.select({ clip: project.state.clips[0], tier: 0, index: 0 });
	timing.remove();
	check("Deleting a shared label leaves session clips, copied audio and undo history in place", !file.tiers[0].labels.some((label) => label.start === 1) && isUsing(1, 2));
	project.undo();
	check("Undo restores a deleted word and its phones", areSameTiers(file.tiers, tiers) && isUsing(1, 2));
	const onlyPhones = deleteLabels(addLabel(addLabel(emptyTranscript(), 0, 0, 1, "A"), 1, 0, 1, "AH"), 0, 0, 0, true);
	const readPhones = await readTranscript("phones.json", createTranscript(onlyPhones));
	check("Retained phones stay on their own tier after export and import", readPhones[0].labels.length === 0 && readPhones[1].labels[0].label === "AH");
	const word = drag(125, 8);
	check("Sliding a word slides what clips play, without stretching them", isUsing(1.2, 2.2) && other.session.state.clips[0].stretch === undefined && isUnsaved(other.session) && other.session.undoStack.length === 2);
	check("Single view slides words with their phones", isClose(word[0].labels[0].start, 1.2) && isClose(word[1].labels[0].end, 1.7));
	check("The shared edit appears in JSON", areSameTiers(await readTranscript(file.name, createTranscript(file.tiers)), word));
	timing.getLabelResetItem(135, 8).action();
	check("Resetting a word restores its phones", areSameTiers(file.tiers, tiers));
	check("Resetting a word also puts back its clips", isUsing(1, 2));
	const phones = drag(150, 108);
	check("Single view moves phone boundaries", isClose(phones[1].labels[0].end, 1.7));
	project.undo();
	const scaled = drag(200, 8, true);
	check("Stretching words also stretches their phones", isClose(scaled[0].labels[0].end, 2.2) && isClose(scaled[1].labels[0].end, 1.6));
	check("Correcting the end of a word stretches its clips to fit, in every session and its undo", isUsing(1, 2.2) && isClose(other.session.state.clips[0].stretch, 1 / 1.2));
	project.undo();
	check("Undoing a correction puts back its clips, with nothing to process", isUsing(1, 2) && other.session.state.clips[0].stretch === undefined);
	input.actions = { setRange: (range) => { view.range = range; } };
	view.playhead = 0;
	const clipLength = project.state.clips[0].duration;
	view.range = { top: 0, bottom: 0, start: 0, end: clipLength };
	input.drag = new TimingDrag(input, { ...input.findTarget({ x: 125, y: 108 }), clip: project.state.clips[0], before: { range: view.range }, point: { noSnap: true } });
	input.drag.prepare();
	input.drag.apply(0.2);
	project.commit();
	check("Dragging a selected phoneme slides everything selected, and the range", isClose(file.tiers[0].labels[0].start, 1.2) && isClose(file.tiers[1].labels[0].start, 1.2) && isClose(view.range.start, 0.2) && view.range.end === clipLength);
	view.range = null;
	project.undo();
	drag(200, 8, true);
	timing.getResetItem().action();
	check("Reset all restores imported timing", areSameTiers(file.tiers, tiers));
	project.undo();
	check("Single view undo restores the edit", areSameTiers(file.tiers, scaled));
}

// Which clips follow when the timing of their transcript is corrected
function checkFollowing() {
	const tiers = [
		{ name: "words", labels: [{ start: 0, end: 1, label: "oh" }, { start: 1, end: 2, label: "my" }, { start: 2.5, end: 3, label: "dog" }] },
		{ name: "phones", labels: [{ start: 0, end: 1, label: "OW" }, { start: 1, end: 1.4, label: "M" }, { start: 1.4, end: 2, label: "AY" }, { start: 2.5, end: 3, label: "D" }] }
	];
	// Gives where a clip begins and ends in its recording afterwards, and its stretch
	const follow = function(after, offset, end, changes = {}, files = { audio: "a", transcript: "t" }) {
		const state = createState();
		addTrack(state);
		const clip = addClip(state, addGroup(state, "Voice", files, 3), state.tracks[0].id, 5);
		Object.assign(clip, { offset: offset, duration: (end - offset) * (changes.stretch || 1) }, changes);
		const before = JSON.stringify(state);
		const { start, duration } = clip;
		const isChanged = followTiming(state, "t", tiers, after);
		if (clip.start !== start || clip.duration !== duration || isChanged !== (JSON.stringify(state) !== before)) return "moved";
		return [clip.offset, getSourceEnd(clip), clip.stretch ?? 1].map((value) => Number(value.toFixed(4))).join();
	};
	const later = moveBoundary(tiers, 1, 1.2).tiers;
	check("Both clips beside a corrected boundary stretch", follow(later, 1, 2) === "1.2,2,1.25" && follow(later, 0, 1) === "0,1.2,0.8333", `${follow(later, 1, 2)} ${follow(later, 0, 1)}`);
	check("Clips of phonemes stretch too", follow(moveBoundary(tiers, 1.4, 1.5).tiers, 1, 1.4) === "1,1.5,0.8");
	check("Clips of several words stretch", follow(later, 1, 3) === "1.2,3,1.1111");
	check("Clips which were already stretched or reversed still fit", follow(later, 1, 2, { stretch: 2 }) === "1.2,2,2.5" && follow(later, 1, 2, { reversed: true }) === "1.2,2,1.25");
	check("Separating two words only changes the clip of one", follow(moveBoundary(tiers, 1, 0.8, "end").tiers, 0, 1) === "0,0.8,1.25" && follow(moveBoundary(tiers, 1, 0.8, "end").tiers, 1, 2) === "1,2,1");
	check("Clips which were cut somewhere else are left alone", follow(later, 1, 1.9) === "1,1.9,1" && follow(later, 0.5, 1) === "0.5,1,1");
	check("Whole recordings are left alone", follow(moveBoundary(tiers, 0, 0.2).tiers, 0, 3) === "0,3,1");
	check("Boundaries inside a clip don't change it", follow(moveBoundary(tiers, 1.4, 1.5).tiers, 1, 2) === "1,2,1");
	check("Clips which don't use the transcript are left alone", follow(later, 1, 2, { kind: "audio" }) === "1,2,1" && follow(later, 1, 2, {}, { audio: "a", transcript: "b" }) === "1,2,1");
	// The library's timing is used if both were corrected, so the session's clips have to follow that
	const library = new Library(null);
	const loaded = library.addTranscript("Voice.json", tiers);
	Object.assign(loaded, { tiers: later, isListed: true });
	const opened = createState();
	addTrack(opened);
	Object.assign(addClip(opened, addGroup(opened, "Voice", { transcript: "t" }, 3), opened.tracks[0].id, 5), { offset: 1, duration: 1 });
	const studio = { library: library, files: { markUnsaved() {} }, fileGroups: { apply() {} } };
	const { isChanged } = Object.assign(Object.create(Saving.prototype), { studio: studio, library: library }).addSessionFiles(opened, new Map([["t", { kind: "transcript", path: "Voice.json", duration: 3, tiers: tiers, importedTiers: tiers }]]));
	check("Opening a session stretches its clips to timing which was corrected since", isChanged && isClose(opened.clips[0].offset, 1.2) && isClose(getSourceEnd(opened.clips[0]), 2) && isClose(opened.clips[0].duration, 1));
	check("Clips which would stretch too far are left alone", follow(moveBoundary(tiers, 1.4, 1.02).tiers, 1, 1.4) === "1,1.4,1");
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
	const blank = emptyTranscript();
	const made = addLabel(addLabel(blank, 0, 0, 1, "hello"), 1, 0, 0.2, "HH");
	check("A new transcript starts with editable word and phoneme tiers", made[0].labels[0].label === "hello" && made[1].labels[0].label === "HH" && !blank[0].labels.length);
	const over = addLabel(tiers, 0, 1.4, 2.7, "new");
	check("Overwriting part of two words trims both and keeps phonemes within words", describe(over) === "1-1.4 1.4-2.7 2.7-3 4-5 | 1-1.4 1.4-1.5 1.5-2 2-2.4 2.4-2.7 2.7-3 4-5", describe(over));
	const removed = deleteLabels(tiers, 0, 0);
	check("Deleting a word can remove or retain its phones", removed[1].labels.length === 3 && deleteLabels(tiers, 0, 0, 0, true)[1].labels.length === 5);
	const corrected = resetLabel(renameLabel(removed, 0, 0, "test"), tiers, 0, 0);
	check("Reset follows a surviving word after deletion", corrected[0].labels[0].label === "cd");
	check("A phoneme cannot cross a word boundary", addLabel(tiers, 1, 1.5, 2.4, "X") === tiers);
	const squeezed = addLabel(made, 1, 0.05, 0.15, "new");
	check("Deleting a middle phoneme shares its space", describe(deleteLabels(squeezed, 1, 1)) === "0-1 | 0-0.1 0.1-0.2");
	check("Deleting phonemes across a word boundary preserves that boundary", describe(deleteLabels(tiers, 1, 1, 2)) === "1-2 2-3 4-5 | 1-2 2-3 4-5");
	const expect = (name, result, expected) => check(name, result === expected, result);
	expect("A word slides with its phones and stops at the next word", describe(moveLabel(tiers, 0, 1, 3).tiers), "1-2 3-4 4-5 | 1-1.5 1.5-2 3-3.4 3.4-4 4-5");
	const three = [
		{ name: "words", labels: toLabels(["abc", 1, 2], ["d", 2, 3]) },
		{ name: "phones", labels: toLabels(["a", 1, 1.3], ["b", 1.3, 1.6], ["c", 1.6, 2], ["d", 2, 3]) }
	];
	const slide = (index, distance) => describe(moveLabel(three, 1, index, distance).tiers);
	expect("A phoneme slides between its neighbours, which stay joined to it", [slide(1, 0.2), slide(1, -0.1)].join(" / "), "1-2 2-3 | 1-1.5 1.5-1.8 1.8-2 2-3 / 1-2 2-3 | 1-1.2 1.2-1.5 1.5-2 2-3");
	expect("A phoneme can't slide out of its word or over its neighbours", [slide(1, 5), slide(1, -5)].join(" / "), "1-2 2-3 | 1-1.69 1.69-1.99 1.99-2 2-3 / 1-2 2-3 | 1-1.01 1.01-1.31 1.31-2 2-3");
	check("Phonemes at the ends of a word can't slide", [0, 2].every((index) => !canMoveLabel(three, 1, index) && moveLabel(three, 1, index, 0.1).tiers === three) && canMoveLabel(three, 1, 1));
	expect("The only phoneme in a word takes the word with it", slide(3, 0.5), "1-2 2.5-3.5 | 1-1.3 1.3-1.6 1.6-2 2.5-3.5");
	expect("Phonemes inside a word can't be separated", [describe(moveBoundary(three, 1.3, 1.2, "end").tiers), describe(stretchWords(three, 1.3, 1.2, "start").tiers)].join(" / "), "1-2 2-3 | 1-1.2 1.2-1.6 1.6-2 2-3 / 1-2 2-3 | 1-1.2 1.2-1.6 1.6-2 2-3");
	const loose = [{ name: "words", labels: toLabels(["ab", 1, 2]) }, { name: "phones", labels: toLabels(["a", 1.2, 1.4], ["b", 1.4, 1.8]) }];
	const edge = (from, to) => describe(moveBoundary(loose, from, to).tiers);
	expect("Phonemes with gaps around them can't pass the edges of their word, or the other way around", [edge(1.8, 3), edge(1.2, 0), edge(2, 1.5), edge(1, 1.3)].join(" / "), "1-2 | 1.2-1.4 1.4-2 / 1-2 | 1-1.4 1.4-1.8 / 1-1.8 | 1.2-1.4 1.4-1.8 / 1.2-2 | 1.2-1.4 1.4-1.8");
	const block = (tiers, start, end, distance) => describe(moveBlock(tiers, findBlock(tiers, { start, end }), distance).tiers);
	expect("Selected words slide together, and stop at the next word", [block(tiers, 1, 3, 0.5), block(tiers, 0.9, 3.1, 5), block(tiers, 1, 3, -5)].join(" / "), "1.5-2.5 2.5-3.5 4-5 | 1.5-2 2-2.5 2.5-2.9 2.9-3.5 4-5 / 2-3 3-4 4-5 | 2-2.5 2.5-3 3-3.4 3.4-4 4-5 / 0-1 1-2 4-5 | 0-0.5 0.5-1 1-1.4 1.4-2 4-5");
	expect("Selected words keep the gaps between them", block(tiers, 2, 5, 1), "1-2 3-4 5-6 | 1-1.5 1.5-2 3-3.4 3.4-4 5-6");
	expect("Phonemes selected across two words move the edge between them", [block(tiers, 1.5, 2.4, 0.2), block(tiers, 1.5, 2.4, 5)].join(" / "), "1-2.2 2.2-3 4-5 | 1-1.7 1.7-2.2 2.2-2.6 2.6-3 4-5 / 1-2.59 2.59-3 4-5 | 1-2.09 2.09-2.59 2.59-2.99 2.99-3 4-5");
	expect("Phonemes selected at the start of a word move its edge", [block(three, 1, 1.6, 0.2), block(three, 1, 1.6, -0.2)].join(" / "), "1.2-2 2-3 | 1.2-1.5 1.5-1.8 1.8-2 2-3 / 0.8-2 2-3 | 0.8-1.1 1.1-1.4 1.4-2 2-3");
	check("Labels only partly in the range aren't selected", findBlock(three, { start: 1.1, end: 1.7 }) === null && findBlock(three, { start: 1.1, end: 2 }).start === 1.3);
	// Random edits, including resets, should never break either rule
	let seed = 1;
	const random = (size) => {
		seed = seed * 16807 % 2147483647;
		return seed % size;
	};
	let messy = three;
	const broken = [];
	for (let i = 0; i < 3000 && broken.length === 0; i++) {
		const tier = random(2);
		const index = random(three[tier].labels.length);
		const label = messy[tier].labels[index];
		const from = label[["start", "end"][random(2)]];
		const side = [null, "start", "end"][random(3)];
		const by = (random(200) - 100) / 100;
		const old = messy;
		const kind = random(5);
		const [start, end] = [from, messy[1].labels[random(4)].end].sort((a, b) => a - b);
		const selected = findBlock(messy, { start, end });
		messy = kind === 0 ? moveBoundary(messy, from, from + by, side).tiers : kind === 1 ? stretchWords(messy, from, from + by, side).tiers :
			kind === 2 ? moveLabel(messy, tier, index, by).tiers : kind === 4 ? (selected ? moveBlock(messy, selected, by).tiers : messy) : resetLabel(messy, three, tier, index);
		const [[abc, d], [a, b, c, e]] = messy.map(({ labels }) => labels);
		const pairs = [[abc.start, a.start], [a.end, b.start], [b.end, c.start], [c.end, abc.end], [d.start, e.start], [d.end, e.end]];
		if (pairs.some(([first, second]) => Math.abs(first - second) > 2e-4) || abc.end > d.start + 2e-4 || [abc, d, a, b, c, e].some(({ start, end }) => end <= start)) broken.push(`${["move", "stretch", "slide", "reset", "slide several"][kind]} ${describe(old)} became ${describe(messy)}`);
	}
	check("No mix of edits takes phonemes out of their words or apart", broken.length === 0, broken.join());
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
	const reworded = [[0, 1, "CD"], [1, 2, "C"], [1, 3, "D"], [1, 0, "A"]].reduce((tiers, [tier, index, text]) => renameLabel(tiers, tier, index, text), edited);
	const say = (tiers) => tiers.map(({ labels }) => labels.map(({ label }) => label).join(" ")).join(" | ");
	expect("Resetting a word resets what it and its phonemes say", say(resetLabel(reworded, tiers, 0, 1)), "ab cd ef | A b c d e");
	expect("Resetting a phoneme only resets what it says", say(resetLabel(reworded, tiers, 1, 2)), "ab CD ef | A b c D e");
	const apart = tiers.map((tier, i) => i === 0 ? tier : { ...tier, labels: tier.labels.map((label, j) => j === 3 ? { ...label, start: 3.2, end: 3.8 } : label) });
	expect("Resetting a word brings back phonemes which are outside it", describe(resetLabel(apart, tiers, 0, 1)), describe(tiers));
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

export const labelChecks = [
	checkLabels, checkTimelineTiming, checkFollowing, checkTranscripts, checkFacePoser
];
