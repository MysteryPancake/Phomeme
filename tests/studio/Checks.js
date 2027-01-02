// Automatic checks for the parts of the new editor which work without a screen

import { getBoundaries, snapInside, snapSlip } from "../../scripts/studio/Boundaries.js";
import { setSoundOption, shiftFormants, fromRecordingTime, getSourceEnd, shiftPitch, stretchClips, stretchEdge, stretchInside, trimWithSound } from "../../scripts/studio/Clips.js";
import { findRuns, Shifter } from "../../scripts/studio/Shifter.js";
import { areSameDetection, changeDetection, isDetection, PitchDetection } from "../../scripts/studio/PitchDetection.js";
import { Crossfades, findCrossfades, findEdges, findFades, getClipSound, getCorners, getGains, getNaturalMiddle, moveFade, moveFadeMiddles, moveFades, resetFade, setFadeMiddle } from "../../scripts/studio/Crossfades.js";
import { PlaybackSettings } from "../../scripts/studio/PlaybackSettings.js";
import { drawSpectrum, Fourier, getScaleLines, LOWEST, HIGHEST, toFrequency, toHeight } from "../../scripts/audio/Spectrum.js";
import { getMoments } from "../../scripts/studio/Spectrogram.js";
import { NoteEditing } from "../../scripts/studio/NoteEditing.js";
import { applyChanges, areEdges, changeEdges, createMove, createShift, cropChanges, findNotes, findUnpitched, measureGlide, mergeEdges, planChanges, resizeGlide, toFrequency as toNoteFrequency, toNumber } from "../../scripts/studio/Notes.js";
import { slideChanges, slideNotes } from "../../scripts/studio/NoteSlides.js";
import { createVoice, findPeaks, findPlace } from "../../scripts/studio/NotePreview.js";
import { PianoRoll } from "../../scripts/studio/PianoRoll.js";
import { getNoteName, isBlackKey, isSameScale, isTuning, parseScala, Rows, simplify, STANDARD, TUNINGS } from "../../scripts/studio/Tunings.js";
import { findReach, PitchLines } from "../../scripts/studio/PitchLines.js";
import { VoiceWorker } from "../../scripts/studio/VoiceWorker.js";
import { detectionDefaults } from "../../scripts/psola/Detection.js";
import { formatPitch, formatStretch, parsePitch, parseStretch, ShiftControls } from "../../scripts/studio/MixControls.js";
import { createHiss, createVowel, join as joinSamples } from "../psola/Checks.js";
import { VoiceRegions } from "../../scripts/psola/VoiceRegions.js";
import { addClip, addGroup, addTrack, overwriteClips, canRippleCutRange, canSplit, canTrim, clipEnd, findSnap, moveClips, moveTrack, copyClips, linkClips, LOUDEST, unlinkClips, trimLinked, removeClips, detachRange, pasteClips, pasteOnRow, placeSources, removeGroup, reverseClips, setTempo, rippleCutRange, rippleEdit, ripplePasteClips, ripplePasteOnRow, rippleRemoveClips, rippleTrim, slipClips, splitClips, trimEnd, trimStart, closeGap, cutRange, findGap, getHeight, getRangeClips, getScaleLimits, rowToY, scaleHeights, setHeight, toRecordingTime, yToRow } from "../../scripts/studio/Clips.js";
import { canUngroup, ungroupClips } from "../../scripts/studio/ClipParts.js";
import { COMMANDS, isAvailable } from "../../scripts/studio/Commands.js";
import { gainFromDecibels, Engine, MASTER, scheduleClips } from "../../scripts/studio/Engine.js";
import { findSnapSize, formatBeats, getBand, getBar, getBeat, getTicks, parseSignature, parseTempo, snapToGrid, SNAPS } from "../../scripts/studio/Grid.js";
import { addLabel, deleteLabels, emptyTranscript, areSameTiers, canMoveLabel, findBlock, findEdge, moveBlock, moveBoundary, moveLabel, renameLabel, resetLabel, stretchWords } from "../../scripts/studio/Labels.js";
import { followGroups, getFileUses, getClipFiles } from "../../scripts/studio/Recordings.js";
import { COLUMNS, FileColumns, getCellText, sortGroups } from "../../scripts/studio/FileColumns.js";
import { getFileRows } from "../../scripts/studio/FileRows.js";
import { confirmWithEnter } from "../../scripts/studio/Controls.js";
import { createNameBox } from "../../scripts/studio/Page.js";
import { FileGroups } from "../../scripts/studio/FileGroups.js";
import { FileHistory } from "../../scripts/studio/FileHistory.js";
import { DecodedAudio } from "../../scripts/studio/DecodedAudio.js";
import { Files } from "../../scripts/studio/Files.js";
import { Library } from "../../scripts/studio/Library.js";
import { GrowingPeaks, Peaks } from "../../scripts/studio/Peaks.js";
import { createSession, createState, isUnsaved, Project } from "../../scripts/studio/Project.js";
import { createProjectFile, readProjectFile } from "../../scripts/studio/ProjectFile.js";
import { readKeys, Shortcuts } from "../../scripts/studio/Shortcuts.js";
import { MOUSE, watchMouseKeys, mouseMatches } from "../../scripts/studio/MouseBindings.js";
import { addNumberEditing, formatOffset } from "../../scripts/studio/NumberEditing.js";
import { formatTime, parseTime } from "../../scripts/studio/Time.js";
import { formatPeak, toDecibels } from "../../scripts/studio/Meter.js";
import { createSound, getBeats, Metronome, SOUNDS } from "../../scripts/studio/Metronome.js";
import { MixControls, parsePan, parseVolume } from "../../scripts/studio/MixControls.js";
import { RecordingSettings } from "../../scripts/studio/RecordingSettings.js";
import { createTranscript, findFirstLabel, findRecording, readEmbedded, readTranscript } from "../../scripts/studio/Transcripts.js";
import { FrameCache } from "../../scripts/studio/FrameCache.js";
import { IMAGE_LENGTH, ImageCache, isImage, readImage } from "../../scripts/studio/Image.js";
import { isVideo, readVideo } from "../../scripts/studio/Video.js";
import { isBuffering } from "../../scripts/studio/VideoCell.js";
import { getGrid, getPicture, getPictures, getVideoTracks, VideoPanel } from "../../scripts/studio/VideoPanel.js";
import { VideoReader } from "../../scripts/studio/VideoReader.js";
import { SectionDrag, TimingDrag } from "../../scripts/studio/TimelineDrags.js";
import { TimelineInput } from "../../scripts/studio/TimelineInput.js";
import { duplicateRange } from "../../scripts/studio/Clips.js";
import { stretchSection, trimSection } from "../../scripts/studio/Sections.js";
import { ClipSplitting } from "../../scripts/studio/SplitTool.js";
import { ClipEditing } from "../../scripts/studio/ClipEditing.js";
import { Downloads } from "../../scripts/studio/Downloads.js";
import { FileFolders } from "../../scripts/studio/FileFolders.js";
import { PresetFiles } from "../../scripts/studio/PresetFiles.js";
import { createFileTab } from "../../scripts/studio/Tab.js";
import { Docking } from "../../scripts/studio/Docking.js";
import { Spinners } from "../../scripts/studio/Spinners.js";
import { Menus } from "../../scripts/studio/Menus.js";
import { Tabs } from "../../scripts/studio/Tabs.js";
import { addTap, getTappedTempo, TempoTapper } from "../../scripts/studio/TempoTapper.js";
import { followTiming } from "../../scripts/studio/ClipTiming.js";
import { Timing } from "../../scripts/studio/Timing.js";
import { TimelineView } from "../../scripts/studio/TimelineView.js";
import { carriesOn, getContinuedPart, editBoundaries, isJoined, findContinued, findJoinable, findJoinableAt, mergeClips, moveEdge, slideEdge, splitJunction } from "../../scripts/studio/Neighbours.js";
import { moveNoteAlone, planStretch, stretchNote } from "../../scripts/studio/NoteTiming.js";
import { createInterpolator } from "../../scripts/audio/Resample.js";
import { planAudio, renderAudio } from "../../scripts/studio/AudioExport.js";
import { createWav } from "../../scripts/studio/Wav.js";
import { readAdpcm } from "../../scripts/studio/WavReader.js";
import { HandleHistory } from "../../scripts/studio/HandleHistory.js";
import { KeptFiles } from "../../scripts/studio/KeptFiles.js";
import { MissingSearch } from "../../scripts/studio/MissingSearch.js";
import { Saving } from "../../scripts/studio/Saving.js";
import { Folders } from "../../scripts/studio/Folders.js";
import { countExisting, describeRecording, planFiles, writePreset } from "../../scripts/studio/PresetExport.js";
import { PresetWindow } from "../../scripts/studio/PresetWindow.js";
import { checkLink, describeContents, download, findIndex, isFromPreset, readIndex, readPresets } from "../../scripts/studio/Presets.js";
import { getFileName, isSameLength, rankMatches, readFolder } from "../../scripts/studio/FileFinder.js";
import { checkMixing } from "./MixingChecks.js";
import { checkPage } from "./PageChecks.js";
import { loadSetting, loadText, saveSetting, saveText } from "../../scripts/studio/Storage.js";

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

function checkStretching() {
	let state = createExample();
	let clip = state.clips[0];
	stretchEdge(state, clip, 21, false);
	check("Stretching the end keeps the start and the recording", isClose(clip.start, 1) && isClose(clip.duration, 20) && isClose(clip.stretch, 2) && isClose(getSourceEnd(clip), 10));
	check("Stretched clips convert times both ways", isClose(toRecordingTime(clip, 11), 5) && isClose(fromRecordingTime(clip, 5), 11));
	const [right] = splitClips(state, idsOf(state.clips), 5);
	check("Splitting a stretched clip joins up exactly", isClose(right.offset, 2) && isClose(getSourceEnd(clip), 2) && isClose(clipEnd(right), 21));
	trimEnd(state, clip, 9);
	check("Trimming a stretched clip reveals more at the same stretch", isClose(clip.duration, 8) && isClose(getSourceEnd(clip), 4));
	trimEnd(state, clip, 99);
	check("Stretched clips can't be trimmed past the recording", isClose(clip.duration, 20));
	trimStart(state, right, 3);
	check("Trimming the start of a stretched clip keeps the sound in place", isClose(right.start, 3) && isClose(right.offset, 1));
	slipClips(state, idsOf([right]), -2);
	check("Slipping stops at the end of a stretched recording", isClose(right.offset, 1) && isClose(getSourceEnd(right), 10));
	slipClips(state, idsOf([right]), 1);
	check("Slipping follows the mouse in a stretched clip", isClose(right.offset, 0.5));
	stretchEdge(state, clip, 11, false);
	check("Stretching back to the original length leaves nothing to process", clip.stretch === undefined && isClose(clip.duration, 10));
	stretchEdge(state, clip, 6, true);
	check("Stretching the start keeps the end", isClose(clip.start, 6) && isClose(clipEnd(clip), 11) && isClose(clip.stretch, 0.5) && clip.offset === 0);
	stretchEdge(state, clip, 99, true);
	check("Stretching has a limit", isClose(clip.stretch, 0.1) && isClose(clipEnd(clip), 11), clip.stretch);

	state = createExample();
	clip = state.clips[0];
	clip.reversed = true;
	stretchEdge(state, clip, 21, false);
	trimStart(state, clip, 5);
	check("Reversed clips can be stretched and trimmed", isClose(clip.offset, 0) && isClose(getSourceEnd(clip), 8) && isClose(toRecordingTime(clip, 5), 8));

	state = createExample();
	const [second] = splitClips(state, idsOf(state.clips), 4);
	stretchClips(state, idsOf(state.clips), 1.5);
	check("Stretching several clips keeps them touching", isClose(state.clips[0].duration, 4.5) && isClose(second.start, 5.5) && isClose(clipEnd(second), 16));
	shiftPitch(state, idsOf([second]), 2);
	check("Changing the pitch keeps the length", second.pitch === 2 && state.clips[0].pitch === undefined && isClose(clipEnd(second), 16));
	shiftPitch(state, idsOf([second]), 1);
	check("The original pitch isn't saved", !("pitch" in second));

	state = createExample();
	const other = { ...state.clips[0], id: state.nextId++, track: state.tracks[1].id };
	state.clips.push(other);
	linkClips(state, idsOf(state.clips));
	stretchEdge(state, state.clips[0], 6, false);
	check("Linked clips stretch together", isClose(other.duration, 5) && isClose(other.stretch, 0.5));

	const controls = new ShiftControls({}, () => {});
	controls.show([2], [1.5], [0.5]);
	check("Pitch shows semitones and stretch shows a percentage", controls.pitch.number.value === "+12 st" && controls.stretch.number.value === "150%" && controls.formants.number.value === "-12 st");
	shiftPitch(state, idsOf(state.clips), 2 ** 5);
	shiftFormants(state, idsOf(state.clips), 2 ** -5);
	controls.show([state.clips[0].pitch], [1], [state.clips[0].formants]);
	check("Pitch and formants stop at four octaves", controls.pitch.number.value === "+48 st" && controls.formants.number.value === "-48 st" && controls.pitch.limit(100) === 48 && controls.formants.limit(-100) === -48);
	check("Reads typed pitches and stretches", parsePitch("-3.5 st") === -3.5 && parsePitch(formatPitch(7)) === 7 && parsePitch("up") === null && parseStretch("80%") === -20 && parseStretch(formatStretch(5)) === 5 && parseStretch("-5") === null);
}

// Clips which touch: moving the edge they share, and joining them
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

function checkTouching() {
	// Everything has to agree on how close clips are when they touch
	for (const [gap, touching] of [[0.0008, true], [0.0012, false]]) {
		const state = createExample();
		const [first] = state.clips;
		trimEnd(state, first, 3);
		const second = addClip(state, state.groups[0], first.track, 3 + gap);
		const joins = findJoinable(state, idsOf([first, second])).length === 1;
		stretchClips(state, idsOf([first, second]), 2);
		const follows = Math.abs(second.start - clipEnd(first)) < 0.01;
		check(`Joining and stretching agree that clips ${gap * 1000} ms apart ${touching ? "touch" : "don't touch"}`, joins === touching && follows === touching, `${joins} ${follows}`);
	}
}

function checkNeighbours() {
	// The recording is 10 seconds, from 1 to 11, and it's split at 5
	const create = (edit = () => {}) => {
		const state = createExample();
		edit(state);
		splitClips(state, idsOf([state.clips[0]]), 5);
		return state;
	};
	const describe = (state) => [...state.clips].sort((a, b) => a.track - b.track || a.start - b.start).map((clip) => [clip.start, clipEnd(clip), clip.offset, getSourceEnd(clip)].map((value) => Number(value.toFixed(4))).join(" ")).join(", ");
	const move = (state, time, isStart, options) => {
		moveEdge(state, state.clips.find((clip) => isClose(isStart ? clip.start : clipEnd(clip), 5)), time, isStart, options);
		return describe(state);
	};
	const expect = (name, found, wanted) => check(name, found === wanted, found);
	expect("Dragging an edge only trims that clip, even if it's dotted", [move(create(), 7, false), move(create(), 3, false), move(create(), 3, true)].join(" / "), "1 7 0 6, 5 11 4 10 / 1 3 0 2, 5 11 4 10 / 1 5 0 4, 3 11 2 10");
	const createSolid = () => {
		const state = create();
		slipClips(state, idsOf([state.clips[1]]), 1);
		return state;
	};
	expect("It's the same for any other shared edge", [move(createSolid(), 7, false), move(createSolid(), 3, true)].join(" / "), "1 7 0 6, 5 11 3 9 / 1 5 0 4, 3 11 1 9");
	expect("Stretching a solid edge changes only that side", move(createSolid(), 7, false, { isStretching: true }), "1 7 0 4, 5 11 3 9");
	const chosen = createSolid();
	chosen.clips[1].group = addGroup(chosen, "Other", { audio: "audio2" }, 10).id;
	const change = (state, action) => editBoundaries(state, idsOf(state.clips), action);
	change(chosen, "join");
	change(chosen, "join");
	check("J joins unrelated recordings but never merges them", chosen.clips.length === 2 && isJoined(...chosen.clips));
	expect("A manual join stretches both sides", move(structuredClone(chosen), 7, false, { isStretching: true }), "1 7 0 4, 7 11 3 9");
	const project = new Project();
	project.open(chosen);
	project.change((state) => state.clips[1].start++);
	project.change((state) => state.clips[1].start--);
	check("Moving away breaks a manual join even after moving back", !isJoined(...project.state.clips));
	project.undo();
	project.undo();
	check("Undo restores a manual join", isJoined(...project.state.clips));
	const pasted = pasteClips(chosen, chosen.clips, 12);
	check("Pasted joins are independent", isJoined(...pasted) && pasted[0].joinOut !== chosen.clips[0].joinOut);
	const part = pasteClips(chosen, [pasted[0]], 24);
	check("Copying one side leaves the join behind", !part[0].joinOut);
	const steps = create();
	change(steps, "separate");
	check("Separating overrides a continuous recording", !isJoined(...steps.clips) && carriesOn(...steps.clips) && !findContinued(steps).size);
	change(steps, "join");
	check("The first J restores the dotted line", steps.clips.length === 2 && isJoined(...steps.clips));
	change(steps, "join");
	check("The next J merges", steps.clips.length === 1);
	const slide = (state, distance) => {
		const [first, second] = [...state.clips].sort((a, b) => a.start - b.start);
		slideEdge(state, first.id, second.id, distance);
		return describe(state);
	};
	expect("Sliding a dotted edge only moves the split", [slide(create(), 2), slide(create(), -2), slide(create(), 20)].join(" / "), "1 7 0 6, 7 11 6 10 / 1 3 0 2, 3 11 2 10 / 1 10.999 0 9.999, 10.999 11 9.999 10");
	const overlapping = create();
	moveEdge(overlapping, overlapping.clips[0], 6, false, { isAlone: true });
	expect("Sliding a crossfade keeps how long it is", slide(overlapping, 2), "1 8 0 7, 7 11 6 10");
	for (const reversed of [false, true]) {
		const state = create((state) => { if (reversed) state.clips[0].reversed = true; });
		move(state, 7, false, { isStretching: true });
		const getRatio = () => state.clips[0].stretch / state.clips[1].stretch;
		const before = getRatio();
		slide(state, -1);
		check(`Sliding keeps different speeds in proportion${reversed ? " when reversed" : ""}`, isClose(getRatio(), before) && findContinued(state).size === 1 && isClose(state.clips[0].start, 1) && isClose(clipEnd(state.clips[0]), 6) && isClose(clipEnd(state.clips[1]), 11), describe(state));
	}
	expect("Stretching a shared edge stretches both, and keeps the outer ends", [move(create(), 7, false, { isStretching: true }), move(create(), 3, true, { isStretching: true })].join(" / "), "1 7 0 4, 7 11 4 10 / 1 3 0 4, 3 11 4 10");
	expect("Either clip can be changed by itself", [move(create(), 4, false, { isAlone: true }), move(create(), 7, false, { isStretching: true, isAlone: true })].join(" / "), "1 4 0 3, 5 11 4 10 / 1 7 0 4, 5 11 4 10");
	expect("Sliding an edge stops before either clip disappears", slide(createSolid(), 15), "1 10.999 0 9.999, 10.999 11 8.999 9");
	expect("Stretching a shared edge stops at the limit of either clip", move(create(), 20, false, { isStretching: true }), "1 10.4 0 4, 10.4 11 4 10");
	const whole = createExample();
	addClip(whole, whole.groups[0], whole.tracks[0].id, 11);
	moveEdge(whole, whole.clips[0], 8, false);
	expect("A clip beside a whole recording can still be trimmed", describe(whole), "1 8 0 7, 11 21 0 10");
	const linked = create((state) => {
		state.clips.push({ ...state.clips[0], id: state.nextId++, track: state.tracks[1].id });
		linkClips(state, idsOf(state.clips));
	});
	const pair = idsOf([linked.clips[0], linked.clips[2]]);
	editBoundaries(linked, pair, "separate");
	check("K separates both linked tracks", findContinued(linked).size === 0 && linked.clips.length === 4);
	editBoundaries(linked, pair, "join");
	check("J restores both linked timing joins", findContinued(linked).size === 2 && linked.clips.length === 4);
	expect("Linked clips on other tracks share their edges too", move(linked, 7, false, { isStretching: true }), "1 7 0 4, 7 11 4 10, 1 7 0 4, 7 11 4 10");
	expect("Joining linked clips joins those on every track", (mergeClips(linked, idsOf([linked.clips[0], linked.clips[2]])), `${describe(linked)} ${linked.clips[0].link === linked.clips[1].link}`), "1 11 0 10, 1 11 0 10 true");

	const plain = create();
	const before = JSON.stringify(createExample().clips);
	mergeClips(plain, idsOf(plain.clips));
	check("Joining undoes a split exactly", JSON.stringify(plain.clips) === before, JSON.stringify(plain.clips));
	const backwards = create((state) => { state.clips[0].reversed = true; });
	check("Reversed clips carry on from each other too", findContinued(backwards).size === 1);
	mergeClips(backwards, idsOf(backwards.clips));
	expect("Reversed clips can be joined", describe(backwards), "1 11 0 10");
	const different = create();
	move(different, 9, false, { isStretching: true });
	Object.assign(different.clips[0], { pitch: 2, volume: -6, fadeIn: 0.5, fadeOut: 0.5 });
	const [joined] = mergeClips(different, idsOf(different.clips));
	check("Joining uneven clips keeps both ends, and uses the settings of the longest", describe(different) === "1 11 0 10" && joined.stretch === undefined && joined.pitch === 2 && joined.volume === -6 && joined.fadeIn === 0.5 && joined.fadeOut === undefined, JSON.stringify(joined));
	const moved = create();
	const right = idsOf([moved.clips[1]]);
	moveClips(moved, right, 1, 0);
	const isApart = findJoinable(moved, idsOf(moved.clips)).length === 0 && findContinued(moved).size === 0;
	moveClips(moved, right, -1, 0);
	check("Moving a clip away separates it, and putting it back continues it", isApart && findContinued(moved).has([...right][0]));
	slipClips(moved, right, 1);
	check("Clips which play something else can't be merged", !carriesOn(...moved.clips) && mergeClips(moved, idsOf(moved.clips)).length === 0 && moved.clips.length === 2);

	const unsplit = createExample();
	const junction = { clip: unsplit.clips[0], start: 3, time: 5, end: 6, isStart: false };
	moveEdge(unsplit, splitJunction(unsplit, junction), 4, false, { isStretching: true });
	expect("Stretching between two words only changes those", describe(unsplit), "1 3 0 2, 3 4 2 4, 4 6 4 5, 6 11 5 10");

	// The timing of notes. There's one from 2 to 4, from 5 to 7 and from 9 to 10
	const all = [[1, 2, false], [2, 4, true], [4, 5, false], [5, 7, true], [7, 9, false], [9, 10, true], [10, 11, false]].map(([start, end, isNote]) => ({ start, end, isNote }));
	const getPieces = (clip) => all.map(({ start, end, isNote }) => ({ start: Math.max(start, clip.start), end: Math.min(end, clipEnd(clip)), isNote })).filter(({ start, end }) => end - start > 1e-6);
	const pull = (i, isStart, distance, edit = () => {}) => {
		const state = createExample();
		edit(state);
		const held = all[i];
		const clip = state.clips.find((clip) => clip.start <= held.start && clipEnd(clip) >= held.end);
		stretchNote(state, planStretch(state, clip, held, isStart, getPieces), distance);
		return describe(state);
	};
	expect("What's between notes is squashed in one piece, and the next note stays still", pull(1, false, 0.5), "1 2 0 1, 2 4.5 1 3, 4.5 5 3 4, 5 11 4 10");
	expect("It's stretched if the next note starts later", pull(3, true, 1), "1 4 0 3, 4 6 3 4, 6 7 4 6, 7 11 6 10");
	expect("The next note does the rest once it can't be squashed any more", pull(1, false, 1), "1 2 0 1, 2 5 1 3, 5 5.1 3 4, 5.1 7 4 6, 7 11 6 10");
	expect("The end of a clip stays still", pull(5, false, 0.5), "1 9 0 8, 9 10.5 8 9, 10.5 11 9 10");
	expect("Unless there's no more room", pull(1, true, -1.5), "0.4 0.5 0 1, 0.5 4 1 3, 4 11 3 10");
	expect("Notes stretch across a split", pull(1, false, 0.5, (state) => splitClips(state, idsOf(state.clips), 5)), "1 2 0 1, 2 4.5 1 3, 4.5 5 3 4, 5 11 4 10");
	const pullAlone = (isStart, distance, options) => {
		const state = createExample();
		moveNoteAlone(state, { clip: state.clips[0], held: all[3], isStart: isStart }, distance, options);
		return describe(state);
	};
	expect("One note can be cut or stretched by itself", [pullAlone(false, -1), pullAlone(false, -1, { isStretching: true })].join(" / "), "1 6 0 5, 7 11 6 10 / 1 5 0 4, 5 6 4 6, 7 11 6 10");
	expect("Rippling moves everything after it", [pullAlone(false, -1, { isRipple: true }), pullAlone(false, 1, { isRipple: true, isStretching: true }), pullAlone(true, 1, { isRipple: true })].join(" / "), "1 6 0 5, 6 10 6 10 / 1 5 0 4, 5 8 4 6, 8 12 6 10 / 1 5 0 4, 5 10 5 10");
	check("Stretching two words keeps the surrounding audio in one render without fades", findFades(unsplit).length === 0 && new Set(findRuns(unsplit).values()).size === 1 && findRuns(unsplit).size === 4);
	const faded = structuredClone(unsplit);
	moveFade(faded, faded.clips.find((clip) => clip.start === 4).id, true, 4.01);
	check("An explicit fade still separates different stretches", findFades(faded).length === 1 && new Set(findRuns(faded).values()).size === 2);

	// Ripple stretching, with a clip on another track from 1 to 11 as well
	const ripple = (time, isStart, allTracks, edit = () => {}) => {
		const state = create((state) => { addClip(state, state.groups[0], state.tracks[1].id, 1); });
		edit(state);
		rippleEdit(state, state.clips.find((clip) => clip.track === state.tracks[0].id && isClose(isStart ? clip.start : clipEnd(clip), 5)), time, isStart, { allTracks, isStretching: true });
		return `${describe(state)} ${findContinued(state).size}`;
	};
	expect("Ripple stretching the end moves what's after it, which still carries on", ripple(7, false, false), "1 7 0 4, 7 13 4 10, 1 11 0 10 1");
	expect("Ripple stretching the start keeps the clip where it is", ripple(8, true, false), "1 5 0 4, 5 8 4 10, 1 11 0 10 1");
	expect("It adds or cuts time on every track if they all ripple", [ripple(7, false, true), ripple(3, false, true)].join(" / "), "1 7 0 4, 7 13 4 10, 1 5 0 4, 7 13 4 10 1 / 1 3 0 4, 3 9 4 10, 1 3 0 2, 3 9 4 10 1");
	expect("Ripple stretching stops at the limit", ripple(1.1, false, false), "1 1.4 0 4, 1.4 7.4 4 10, 1 11 0 10 1");
	const linkedRipple = create((state) => {
		state.clips.push({ ...state.clips[0], id: state.nextId++, track: state.tracks[1].id });
		linkClips(state, idsOf(state.clips));
	});
	const splitLinked = JSON.stringify(linkedRipple);
	const rippled = [false, true].map((allTracks) => {
		const state = JSON.parse(splitLinked);
		trimLinked(state, state.clips[0], 7, false, { isRipple: true, allTracks, isStretching: true });
		return describe(state);
	});
	check("Linked clips ripple stretch together", rippled.every((found) => found === "1 7 0 4, 7 13 4 10, 1 7 0 4, 7 13 4 10"), rippled.join(" / "));

	// A sentence whose clip was split between its parts
	const spoken = createExample();
	Object.assign(spoken.clips[0], { sentence: 50, parts: [1, 2] });
	spoken.sentences.push({ id: 50, words: [{ parts: [{ id: 1, joins: false }] }, { parts: [{ id: 2, joins: false }] }] });
	splitClips(spoken, idsOf(spoken.clips), 5);
	Object.assign(spoken.clips[0], { parts: [1] });
	Object.assign(spoken.clips[1], { parts: [2] });
	mergeClips(spoken, idsOf(spoken.clips));
	check("Joining a sentence keeps what it says", spoken.clips[0].sentence === 50 && spoken.clips[0].parts.join() === "1,2" && spoken.sentences[0].words[1].parts[0].joins);
}

function checkSpectrogram() {
	const size = 2048;
	const tone = Float32Array.from({ length: RATE }, (_, i) => Math.sin(2 * Math.PI * 1000 * i / RATE));
	const powers = new Float64Array(size / 2);
	new Fourier(size).addPowers(tone, 1000, powers);
	const loudest = powers.indexOf(Math.max(...powers));
	check("Spectrograms find the frequency of a tone", Math.abs(loudest * RATE / size - 1000) < RATE / size && powers[loudest] > 0.5 && powers[loudest] <= 1.01, `${(loudest * RATE / size).toFixed(0)} Hz, ${powers[loudest].toFixed(2)}`);
	const rows = 200;
	const getRows = (samples, sampleRate, moments) => {
		const pixels = drawSpectrum(samples, sampleRate, moments, moments.length, rows);
		return moments.map((_, column) => Array.from({ length: rows }, (_, row) => [0, 1, 2].reduce((sum, part) => sum + pixels[(row * moments.length + column) * 4 + part], 0)));
	};
	const places = [8000, 22050, 44100, 48000, 96000].flatMap((sampleRate) => [100, 300, 1000, 3000, 7000, 15000].filter((pitch) => pitch < sampleRate * 0.45).map((pitch) => {
		const [column] = getRows(Float32Array.from({ length: sampleRate }, (_, i) => 0.1 * Math.sin(2 * Math.PI * pitch * i / sampleRate)), sampleRate, [sampleRate / 2]);
		const most = Math.max(...column);
		return { error: (column.indexOf(most) + column.lastIndexOf(most)) / 2 - rows * (1 - toHeight(pitch)), brightness: most };
	}));
	const brightness = places.map(({ brightness }) => brightness);
	check("Tones are level with the pitch line at every sample rate", places.every(({ error }) => Math.abs(error) < 4), places.map(({ error }) => error.toFixed(1)).join());
	check("Tones are as bright at every frequency", Math.max(...brightness) - Math.min(...brightness) < 60, brightness.join());
	const notes = getScaleLines("cents", 0.05);
	check("The musical scale has a line on every C", notes.length === 9 && notes[2].label === "C4" && Math.abs(notes[2].frequency - 261.63) < 0.01);
	check("Notes are never too close together", [0.03, 0.1, 0.3, 0.6].every((gap) => getScaleLines("cents", gap).every(({ frequency }, i, lines) => i === 0 || toHeight(frequency) - toHeight(lines[i - 1].frequency) >= gap - 1e-9)));
	const click = new Float32Array(RATE);
	click[RATE / 2] = 1;
	const hop = RATE / 1000;
	const clicks = getRows(click, RATE, Array.from({ length: 81 }, (_, i) => RATE / 2 + (i - 40) * hop));
	const [high, low] = [10000, 100].map((pitch) => clicks.filter((column) => column[Math.round(rows * (1 - toHeight(pitch)))] > 0).length);
	check("High sounds are sharper in time than low ones", high <= 8 && low > 30 && low < 60, `${high} and ${low} ms`);
	check("The bottom is the lowest frequency, and the top is the highest", isClose(toHeight(LOWEST), 0) && isClose(toHeight(HIGHEST), 1) && isClose(toFrequency(toHeight(440)), 440));
	// Every sample is its own number, to see where moments were read from
	const count = Float32Array.from({ length: 3000000 }, (_, i) => i);
	const isRead = [32, 256, 4096].every((hop) => {
		const { samples, moments } = getMoments([count], 1, hop, 1000);
		const perColumn = moments.length / 256;
		return [0, 100, 255].every((column) => {
			const middle = samples[moments[column * perColumn]];
			return middle >= (256 + column) * hop && middle < (257 + column) * hop;
		});
	});
	check("Each column is read from its own time at every zoom", isRead);
	const view = Object.assign(Object.create(TimelineView.prototype), {
		isSingle: true, showsSpectrogram: true, spectrogramShare: 0.5, scroller: { clientHeight: 500 },
		project: { state: { clips: [{ id: 1 }] } }, getFiles: () => ({ audio: "a" }), getAudio: () => ({ isMissing: false })
	});
	const getHeights = (...shares) => shares.map((share) => Object.assign(view, { spectrogramShare: share }).spectrogramHeight);
	const heights = getHeights(0, 0.5, 1);
	check("Neither the waveform or spectrogram can be resized away", heights[0] > 0 && heights[1] === 250 && heights[2] < 500, heights.join());
	const context = new OffscreenCanvas(100, 100).getContext("2d");
	const searched = [];
	Object.assign(view, { showsPitch: true, spectrogramScale: "cents", scroll: 0, library: { spectrogram: { draw() {} }, pitchLines: { find: () => [searched.push(view.zoom)].slice(1) } } });
	for (const zoom of [0.01, 0.4]) Object.assign(view, { zoom: zoom }).drawSpectrogram(context, { start: 0, offset: 0, duration: 100 }, {}, "#ffffff", 0, 100, 0, 100);
	check("The pitch line is hidden when it's too squashed to read", searched.join() === "0.01", searched.join());
	check("Only single view has a spectrogram, and it can be hidden", Object.assign(view, { isSingle: false }).spectrogramHeight === 0 && Object.assign(view, { isSingle: true, showsSpectrogram: false }).spectrogramHeight === 0);
}

// The peaks of a voice whose pitch is a function of the time, in note numbers. It's silent where that's null
function createLine(seconds, getNumber) {
	const line = { times: [], pitches: [] };
	for (let time = 0; time < seconds;) {
		const number = getNumber(time);
		const pitch = number === null ? 100 : toNoteFrequency(number);
		if (number !== null) {
			line.times.push(time);
			line.pitches.push(pitch);
		}
		time += 1 / pitch;
	}
	return line;
}

function checkPianoRoll() {
	const find = (seconds, getNumber, boundaries) => {
		const { times, pitches } = createLine(seconds, getNumber);
		return findNotes(times, pitches, boundaries);
	};
	const describe = (notes) => notes.map(({ start, end, pitch }) => `${start.toFixed(2)}-${end.toFixed(2)} ${toNumber(pitch).toFixed(1)}`).join(", ");
	const isNear = (a, b) => Math.abs(a - b) < 0.02;
	const steady = find(1, () => 50);
	check("A steady voice is one note", steady.length === 1 && isNear(toNumber(steady[0].pitch), 50) && isNear(steady[0].end, 1), describe(steady));
	const steps = find(1, (time) => time < 0.5 ? 50 : 54);
	check("Notes divide where the pitch settles somewhere new", steps.length === 2 && isNear(steps[0].end, 0.5) && steps[0].end === steps[1].start && isNear(toNumber(steps[1].pitch), 54), describe(steps));
	const back = find(1.2, (time) => time < 0.4 || time >= 0.8 ? 50 : 54);
	check("Notes divide again when it goes back", back.length === 3, describe(back));
	const glide = find(1, (time) => time < 0.4 ? 50 : time > 0.6 ? 57 : 50 + 35 * (time - 0.4));
	check("A glide between two notes is shared halfway", glide.length === 2 && isNear(glide[0].end, 0.5), describe(glide));
	const slide = find(0.4, (time) => 50 + 30 * time);
	check("A glide which never settles is one note", slide.length === 1 && Math.abs(toNumber(slide[0].pitch) - 56) < 0.6, describe(slide));
	const vibrato = find(1, (time) => 50 + 0.45 * Math.sin(time * 2 * Math.PI * 6));
	check("Vibrato is one note", vibrato.length === 1, describe(vibrato));
	const wrong = find(1, (time) => time > 0.5 && time < 0.52 ? 62 : 50);
	check("A short mistake in the pitch doesn't divide a note", wrong.length === 1 && isNear(toNumber(wrong[0].pitch), 50), describe(wrong));
	const apart = find(1, (time) => time > 0.4 && time < 0.6 ? null : 50);
	check("Silence divides notes", apart.length === 2 && apart[1].start - apart[0].end > 0.15, describe(apart));
	const words = find(1, () => 50, [0, 0.3, 0.31, 0.7, 0.99, 1]);
	check("Words divide notes, unless that would leave tiny ones", words.length === 3 && isNear(words[0].end, 0.3) && isNear(words[1].end, 0.7) && isNear(words[2].end, 1), describe(words));
	const divide = (edges) => findNotes(...Object.values(createLine(1, (time) => time < 0.5 ? 50 : 54)), [], edges).map(({ start, end }) => `${start.toFixed(1)}-${end.toFixed(1)}`).join();
	const cut = changeEdges(undefined, 0.3, true);
	check("Notes can be split", divide(cut) === "0.0-0.3,0.3-0.5,0.5-1.0", divide(cut));
	check("Splitting never leaves tiny notes", divide(changeEdges(undefined, 0.01, true)) === "0.0-0.5,0.5-1.0");
	const joined = changeEdges(cut, 0.5, false);
	check("Notes can be joined, even where the pitch moves", divide(joined) === "0.0-0.3,0.3-1.0", divide(joined));
	check("Joining a split or splitting a join leaves nothing to store", changeEdges(cut, 0.305, false) === undefined && JSON.stringify(changeEdges(joined, 0.495, true)) === JSON.stringify(cut) && areEdges(joined) && !areEdges({ cuts: [], joins: [] }) && !areEdges({ cuts: [NaN], joins: [] }));
	const [loud, high] = [createLine(0.5, () => 50), createLine(0.5, () => 54)];
	const separate = [[...loud.times, ...high.times.map((time) => time + 0.7)], [...loud.pitches, ...high.pitches]];
	const across = findNotes(...separate, [], changeEdges(undefined, 0.6, false));
	check("Notes can be joined across a gap", findNotes(...separate).length === 2 && across.length === 1 && across[0].gaps.length === 1 && across[0].end > 1.1);
	check("Splitting in the gap takes them apart", changeEdges(changeEdges(undefined, 0.6, false), 0.6, true) === undefined);
	check("Silence has no notes", findNotes([], [], [1]).length === 0 && findUnpitched([], 0, 1).length === 0);
	const twoVowels = [{ start: 0.1, end: 0.4, pitch: 200 }, { start: 0.9, end: 1.1, pitch: 300 }];
	const pause = [{ start: 0.7, end: 0.8 }];
	const longTail = findUnpitched([twoVowels[0]], 0, 10, [], [{ start: 0.6, end: 10 }]);
	check("A long pause leaves room between words", isClose(longTail.at(-1).end, 0.85));
	const byPause = findUnpitched(twoVowels, 0, 1.2, [], pause);
	const byWord = findUnpitched(twoVowels, 0, 1.2, [{ start: 0, end: 0.6 }, { start: 0.6, end: 1.2 }], pause);
	check("A pause divides unpitched audio unless word timing gives the boundary", isClose(byPause[1].end, 0.75) && isClose(byWord[1].end, 0.6));
	const testing = [{ start: 0, end: 0.4, pitch: 200 }, { start: 0.5, end: 0.8, pitch: 220 }, { start: 0.9, end: 1, pitch: 240 }];
	const releases = [0.42, 0.82];
	const attacks = findUnpitched(testing, 0, 1, [], [], [], releases);
	check("Both T sounds in hello Testing Testing stay with the following vowel", isClose(attacks[1].start, 0.42) && isClose(attacks[3].start, 0.82));
	const corrected = findUnpitched(testing, 0, 1, [], [], [{ gap: true, at: 0.42, time: 0.47 }], releases);
	check("A manual slip takes priority over a burst", isClose(corrected[1].start, 0.47));
	const finalStop = findUnpitched(testing, 0, 1, [], [{ start: 0.44, end: 0.49 }], [], releases);
	check("A release before a pause stays with the preceding word", isClose(finalStop[1].start, 0.465));
	// Three vowels with two short closures and releases. A pitch peak can land inside the attack.
	const vowel = createVowel(0.25, () => 150);
	const hiss = createHiss(0.065, 0.4).map((value, i) => value * (0.2 + 0.8 * Math.exp(-i / 300)));
	for (const ms of [5, 10, 15, 20, 40]) {
		const closure = new Float32Array(Math.round(ms * 44.1));
		const samples = joinSamples(vowel, closure, hiss, vowel, closure, hiss, vowel);
		const analysis = new VoiceRegions([samples], 44100).findPitch([samples], 0, { start: 0, end: samples.length });
		const voiced = findNotes(analysis.times, analysis.pitches, []);
		const sounds = findUnpitched(voiced, 0, samples.length / 44100, [], analysis.silence, [], analysis.bursts);
		const starts = [0.25 + ms / 1000, 0.565 + 2 * ms / 1000];
		check("Both releases attach to the following vowels after " + ms + " ms closures", voiced.length === 3 && starts.every((at, i) =>
			sounds.some((part) => part.start <= at + 0.01 && part.end === voiced[i + 1].start)), analysis.bursts.join());
	}
	const unpitched = findUnpitched(apart, 0, 1.2);
	check("Sounds without a pitch are beside the closest note", unpitched.length >= 3 && unpitched.every(({ start, end }) => end > start) && isNear(unpitched[unpitched.length - 1].end, 1.2), describe(unpitched));

	check("Keys have the same names as the spectrogram", getNoteName(60) === "C4" && getNoteName(69) === "A4" && getScaleLines("cents", 0.05).every(({ frequency, label }) => getNoteName(Math.round(toNumber(frequency))) === label));
	check("There are 5 black keys in each octave", Array.from({ length: 12 }, (_, i) => 60 + i).filter(isBlackKey).map(getNoteName).join() === "C#4,D#4,F#4,G#4,A#4");

	// Pressing the keys beside them
	const keyboard = Object.assign(Object.create(PianoRoll.prototype), { view: { project: { state: {} } }, rowHeight: 16, pianoRoll: { scrollTop: 1200, clientHeight: 300 }, pianoKeys: { clientWidth: 200 } });
	const findKey = (x, number) => {
		const key = keyboard.findKey(x, keyboard.toY(number));
		return key ? getNoteName(key.number) : "none";
	};
	const keys = [findKey(100, 60), findKey(100, 61), findKey(190, 60.8), findKey(190, 61.2), findKey(190, 64), findKey(50, 60)].join();
	check("Piano keys are pressed where they're drawn, including beside the black ones", keys === "C4,C#4,C4,D4,E4,none", keys);

	// Every clip has its own pitch, and can be trimmed, stretched or reversed
	const project = { state: { tracks: [{ id: 1 }, { id: 2 }], clips: [] } };
	const view = Object.assign(Object.create(TimelineView.prototype), {
		project, scroll: 0, zoom: 0.01, lanes: { clientWidth: 400 }, activeTrack: 1, blankRow: null, selection: new Set(), range: null, isRangeSelected: false, gap: null, getFiles: () => ({ audio: "a" }), isClipMissing: () => false
	});
	const file = {};
	const pieces = [{ start: 0, end: 1, ...createLine(1, (time) => time < 0.5 ? 50 : 54) }];
	const roll = Object.assign(Object.create(PianoRoll.prototype), { view, editing: { heldTracks: [] }, known: new WeakMap(), rowHeight: 16, pianoRoll: { scrollTop: 1000, clientHeight: 300 }, studio: { library: { get: () => file, pitchLines: { getLine: () => ({ pieces }) } } } });
	const show = (clip) => {
		project.state.clips = [{ track: 1, start: 1, offset: 0, duration: 1, ...clip }];
		return roll.getShown().flatMap(({ notes }) => notes.map(({ from, to, pitch }) => `${Math.round(from)}-${Math.round(to)} ${toNumber(pitch).toFixed(0)}`)).join();
	};
	const shown = [{}, { pitch: 2 }, { duration: 2, stretch: 2 }, { reversed: true }, { offset: 0.6, duration: 0.4 }, { track: 2 }].map(show);
	const wanted = ["100-150 50,150-200 54", "100-150 62,150-200 66", "100-200 50,200-300 54", "150-200 50,100-150 54", "90-140 54", ""];
	// The last peak is slightly before the end
	const isSame = (a, b) => a.split(/[-, ]/).every((value, i) => Math.abs(value - b.split(/[-, ]/)[i]) <= 2);
	check("Notes follow their clip, and only the selected track has them", shown.every((text, i) => text.length === 0 ? wanted[i] === "" : isSame(text, wanted[i])), shown.join(" | "));
	project.state.clips = [{ id: 1, track: 1, start: 1, offset: 0, duration: 1 }, { id: 2, track: 2, start: 1, offset: 0, duration: 1, pitch: 2 }];
	const press = (selected, track, number) => {
		Object.assign(view, { activeTrack: track, selection: new Set(selected) });
		const found = roll.findNote(120, roll.toY(number));
		return found ? found.clip.id : "none";
	};
	const pressed = [[], [1, 2]].map((selected) => [press(selected, 1, 50), press(selected, 1, 62), press(selected, 2, 62), press(selected, 1, 56)].join());
	check("Notes of other tracks can only be pressed if clips on both are selected", pressed.join(" | ") === "1,none,2,none | 1,2,2,none", pressed.join(" | "));
	project.state.clips[1].pitch = 1;
	check("Where notes overlap, the selected track is in front", press([1, 2], 1, 50) === 1 && press([1, 2], 2, 50) === 2);
	roll.showsGhosts = true;
	const silence = (changes) => {
		changes.forEach((change, i) => Object.assign(project.state.tracks[i], change));
		const layers = roll.getLayers().map(({ track, isGhost }) => `${isGhost ? "ghost " : ""}${track.id}`).join();
		return `${press([1, 2], 1, 50)} ${layers}`;
	};
	press([1, 2], 1, 50);
	const silenced = [silence([{ muted: true }, {}]), silence([{ muted: false }, { solo: true }]), silence([{}, { solo: false }])].join(" | ");
	check("Notes of silenced tracks are behind the others, even if theirs is selected", silenced === "2 2,1,ghost 2,ghost 1 | 2 2,1,ghost 2,ghost 1 | 1 1,2,ghost 1,ghost 2", silenced);
	// What's shown for a range, or with nothing selected
	const list = (range, showsGhosts = true) => {
		Object.assign(view, { activeTrack: 1, selection: new Set(), range: range, isRangeSelected: range !== null });
		Object.assign(roll, { showsGhosts });
		const notes = roll.editable.map((track) => `${track.id}: ${roll.getShown(track).flatMap(({ notes }) => notes.map(({ from, to }) => `${Math.round(from / 10)}-${Math.round(to / 10)}`)).join()}`).join("; ");
		return `${notes} / ${roll.ghosts.map(({ id }) => id).join()}`;
	};
	const unselected = [list(null), list(null, false)].join(" | ");
	check("Ghost notes can be turned off", unselected === "1: 10-15,15-20 / 2 | 1: 10-15,15-20 / ", unselected);
	const ranges = [{ top: 0, bottom: 1, start: 1.1, end: 1.3 }, { top: 0, bottom: 1, start: 1.4, end: 1.6 }, { top: 0, bottom: 0, start: 1.6, end: 1.7 }, { top: 0, bottom: 4, start: 3, end: 4 }].map((range) => list(range)).join(" | ");
	check("A range shows whole notes it covers on all of its tracks, and the other tracks are ghosts", ranges === "1: 10-15; 2: 10-15 /  | 1: 10-15,15-20; 2: 10-15,15-20 /  | 1: 15-20 / 2 | 1: ; 2:  / ", ranges);
	const slight = list({ top: 0, bottom: 0, start: 1, end: 1.505 });
	const tiny = list({ top: 0, bottom: 0, start: 1.6, end: 1.601 });
	check("Reaching slightly into the next note doesn't count, but tiny ranges do", slight === "1: 10-15 / 2" && tiny === "1: 15-20 / 2", `${slight} | ${tiny}`);
	const layer = (range, showsGhosts) => {
		list(range, showsGhosts);
		return roll.getLayers().map(({ track, items, isGhost }) => `${isGhost ? "ghost " : ""}${track.id}: ${items.flatMap(({ notes }) => notes.map(({ from, to }) => `${Math.round(from / 10)}-${Math.round(to / 10)}`)).join()}`).join("; ");
	};
	const early = { top: 0, bottom: 0, start: 1.1, end: 1.3 };
	const layered = [layer(early, true), layer(early, false), layer(null, true)].join(" | ");
	project.state.clips.push({ id: 3, track: 1, start: 2, offset: 0, duration: 1 });
	const choose = (selected, range = null) => {
		Object.assign(view, { activeTrack: 1, selection: new Set(selected), range: range, isRangeSelected: range !== null });
		return roll.getLayers().map(({ track, items, isGhost }) => `${isGhost ? "ghost " : ""}${track.id}: ${items.flatMap(({ notes }) => notes.map(({ from, to }) => `${Math.round(from / 10)}-${Math.round(to / 10)}`)).join()}`).join("; ");
	};
	roll.showsGhosts = true;
	const chosen = [choose([1]), choose([3, 2]), choose([3], early)].join(" | ");
	check("Notes of clips which aren't selected are ghosts, unless a range is", chosen === "1: 10-15,15-20; ghost 1: 20-25,25-30; ghost 2: 10-15,15-20 | 1: 20-25,25-30; 2: 10-15,15-20; ghost 1: 10-15,15-20; ghost 2:  | 1: 10-15; ghost 1: 15-20,20-25,25-30; ghost 2: 10-15,15-20", chosen);
	choose([1]);
	check("Only notes of selected clips can be changed", roll.getAllNotes(project.state.tracks[0]).every(({ clip }) => clip.id === 1) && roll.findNote(220, roll.toY(50)) === null && roll.findNote(120, roll.toY(50)) !== null);
	project.state.clips.pop();
	check("Notes outside a range are ghosts, unless those are turned off", layered === "1: 10-15; ghost 1: 15-20; ghost 2: 10-15,15-20 | 1: 10-15 | 1: 10-15,15-20; ghost 2: 10-15,15-20", layered);
	project.state.clips[0].offset = 0.3;
	project.state.clips[0].duration = 0.5;
	const trimmed = [list({ top: 0, bottom: 0, start: 0.8, end: 0.95 }), list({ top: 0, bottom: 0, start: 1, end: 1.1 })].join(" | ");
	check("Ranges only count the part of a note which wasn't trimmed off", trimmed === "1:  / 2 | 1: 7-12 / 2", trimmed);
	const all = roll.getAllNotes(project.state.tracks[0]).length;
	list(null);
	check("Hidden notes can't be changed", all === 1 && roll.getAllNotes(project.state.tracks[0]).length === 2, all);
	const tiers = [{ labels: [{ label: "ball", start: 0, end: 1 }] }, { labels: [{ label: "b", start: 0, end: 0.2 }, { label: "ao", start: 0.2, end: 1 }] }];
	const spoken = Object.assign(Object.create(PianoRoll.prototype), { view: { getFiles: () => ({ transcript: "t" }) }, studio: { library: { get: () => ({ tiers }) } } });
	check("Notes are cut at words, not phonemes", spoken.getLabels({}) === tiers[0].labels);
	// Auto-Fit, with a screen 400 pixels tall
	const fitRoll = Object.assign(Object.create(PianoRoll.prototype), {
		view: { project: { state: {}, isChanging: false }, scroll: 0, zoom: 1, width: 400, queueDraw() {} }, studio: { tabs: { current: 1 } }, editing: { drag: null },
		rowHeight: 16, fitsNotes: true, fitted: null, fitGlide: null, pianoRoll: { scrollTop: 1000, clientHeight: 400 }, pianoRows: { style: {} }
	});
	Object.defineProperty(fitRoll, "editable", { value: [{ id: 1 }] });
	const fit = (numbers, now) => {
		fitRoll.updateFit([{ notes: numbers.map((number) => ({ pitch: 440 * Math.pow(2, (number - 69) / 12) })) }], now);
		return [0, 400].map((y) => fitRoll.toNumber(y).toFixed(1)).join();
	};
	const fitted = [fit([50, 65], 0), fit([60], 0)];
	check("Auto-Fit shows every note, even if more are found", fitted[0] === "67.5,47.5" && fitted[1] === "67.5,47.5" && fit([60], 1e5) === "66.0,54.0", fitted.join(" | "));
	fitRoll.pianoRoll.scrollTop += 50;
	const byHand = fit([60], 2e5);
	check("Moving up or down by hand stays until something else is on screen", byHand !== "66.0,54.0" && fit([60], 3e5) === byHand, byHand);
	fitRoll.view.scroll = 1;
	fit([60], 4e5);
	const halfway = fit([60], 4e5 + 50);
	check("It glides back after moving sideways", halfway !== byHand && halfway !== "66.0,54.0" && fit([60], 5e5) === "66.0,54.0", halfway);
	fitRoll.view.project.state = {};
	const edited = fit([62], 6e5);
	fitRoll.view.project = { state: {}, isChanging: true };
	const dragged = fit([80], 7e5);
	fitRoll.view.project.isChanging = false;
	fit([80], 8e5);
	check("Edits only move it once a note no longer fits, after dragging", edited === "66.0,54.0" && dragged === edited && fit([80], 9e5) === "86.0,74.0", `${edited} | ${dragged}`);
	fitRoll.view.scroll = 2;
	fit([12, 143], 10e5);
	check("It can't make the rows too small, and nothing moves without notes", fit([12, 143], 11e5) === fit([], 12e5) && isClose(fitRoll.rowHeight, 6), fitRoll.rowHeight);

	check("Heights on the piano roll convert both ways", [12, 60.5, 143].every((number) => isClose(roll.toNumber(roll.toY(number)), number)));
	const rows = roll.getRows();
	check("Rows have no gaps between them", rows.length > 18 && rows.every(({ y, height }, i) => i === 0 || y === rows[i - 1].y + rows[i - 1].height));
}

function checkNotePreview() {
	const times = Array.from({ length: 51 }, (_, i) => 0.2 + i / 100);
	const pieces = [{ times: times, pitches: times.map(() => 100) }];
	const note = { start: 0, end: 0.7 };
	const clip = { start: 0, duration: 1, offset: 0, pitch: 2, notes: [{ ...note, shift: 1.5 }] };
	const peaks = findPeaks(clip, note, pieces);
	const place = findPlace(clip, note, peaks, 0.453);
	check("Held notes have every change to their pitch", isClose(place.pitch, 300) && isClose(place.time, 0.453));
	const [first, second] = [{ start: 0.2, end: 0.4 }, { start: 0.4, end: 0.7 }];
	const beside = { ...clip, pitch: 1, notes: [{ ...first, shift: 2 }, { ...second, shift: 1 }] };
	const places = [0.3, 0.4, 0.6].map((time) => findPlace(beside, first, findPeaks(beside, first, pieces), time));
	check("Past the end of a held note, it's still that note at its full pitch", places.every(({ pitch, time }) => isClose(pitch, 200) && time < 0.395), places.map(({ pitch, time }) => `${pitch.toFixed(0)} Hz at ${time.toFixed(2)}`).join());
	check("Only peaks with voice on both sides are heard", peaks.length === 49 && isClose(findPlace(clip, note, peaks, 0.05).time, 0.21) && findPeaks(clip, note, []).length === 0);
	const gap = [{ times: times.filter((time) => time < 0.395 || time > 0.495), pitches: Array(41).fill(100) }];
	check("In the noise inside a joined note it stays on the closest peak", isClose(findPlace(clip, note, findPeaks(clip, note, gap), 0.42).time, 0.38));
	check("Peaks which were trimmed off aren't heard", isClose(findPeaks({ ...clip, duration: 0.255 }, note, pieces).at(-1).time, 0.25) && findPeaks({ ...clip, offset: 0.75 }, note, pieces).length === 0);
	const buffer = new AudioBuffer({ length: 48000, sampleRate: 48000 });
	buffer.getChannelData(0).forEach((_, i, samples) => samples[i] = i);
	const areRight = [false, true].map((reversed) => {
		const { channels: [samples], first, marks } = createVoice({ ...clip, reversed }, peaks, buffer, "linear");
		const expected = peaks.map(({ time }) => time * 48000);
		if (reversed) expected.reverse();
		return marks.every(({ source, before, after }, i) => Math.abs(samples[Math.round(source)] - expected[i]) < 1 && Math.abs(Math.abs(first + source) - expected[i]) < 1e-6 && Math.abs(before - 480) < 1 && Math.abs(after - 480) < 1);
	});
	check("Peaks are sent along with their sound, backwards if the clip is", areRight.join() === "true,true", areRight.join());
}

async function checkTunings() {
	const standard = new Rows();
	const numbers = Array.from({ length: 132 }, (_, i) => i + 12);
	check("The standard tuning has a row for each semitone", numbers.every((number) => standard.getNumber(number - 60) === number && standard.find(number) === number - 60 && standard.getName(number - 60) === getNoteName(number) && standard.isBlack(number - 60) === isBlackKey(number)));
	check("Pitches between rows belong to the closest", standard.find(60.49) === 0 && standard.find(60.51) === 1 && standard.find(59.51) === 0 && standard.describe(60.3) === "C4 +30 cents");
	check("Every tuning in the list can be saved", TUNINGS.every((tuning) => isTuning(JSON.parse(JSON.stringify(tuning)))) && new Set(TUNINGS.map(({ name }) => name)).size === TUNINGS.length);
	const wrong = TUNINGS.filter((tuning) => {
		const rows = new Rows({ ...tuning, root: 7, a4: 432 });
		return !Array.from({ length: 300 }, (_, i) => i - 150).every((index) => {
			const [below, above] = rows.getEdges(index);
			const middle = rows.getNumber(index);
			const inside = [below + 1e-6, middle, above - 1e-6];
			return inside.every((number) => rows.find(number) === index) && [-40, -1, 1, 13].every((size) => inside.every((number) => isClose(rows.move(rows.move(number, size), -size), number)) && isClose(rows.move(middle, size), rows.getNumber(index + size)));
		});
	}).map(({ name }) => name);
	check("Rows meet, and moving up then down gives the same pitch in every tuning", wrong.length === 0, wrong.join());
	const find = (name) => TUNINGS.find((tuning) => tuning.name.startsWith(name));
	const getRatio = (tuning, step) => Math.pow(2, tuning.steps[step] / 1200);
	check("Just and Pythagorean fifths are 3:2, and meantone thirds are 5:4", isClose(getRatio(find("Just"), 7), 1.5) && isClose(getRatio(find("Pythagorean"), 7), 1.5) && isClose(getRatio(find("Quarter-comma"), 4), 1.25));
	check("Tunings with the usual 12 notes keep their names from any first note", ["Just", "Pythagorean", "Quarter-comma"].every((name) => {
		const rows = new Rows({ ...find(name), root: 2 });
		return rows.isNamed && rows.getName(0) === "D4" && rows.getName(-2) === "C4" && rows.isMarked(-2) && rows.isBlack(1);
	}));
	const keys = [19, 24, 31, 53].map((count) => new Rows(TUNINGS.find(({ steps }) => steps.length === count))).map((rows) => Array.from({ length: rows.count }, (_, i) => rows.isBlack(i)).filter((isBlack) => !isBlack).length);
	check("Other octaves still have 7 white keys", keys.join() === "7,7,7,7", keys.join());
	const bohlen = new Rows(find("Bohlen"));
	check("Tunings don't have to repeat at the octave", isClose(bohlen.getNumber(13) - bohlen.getNumber(0), 12 * Math.log2(3)) && bohlen.describe(bohlen.getNumber(14)) === "Step 2 of 13");
	check("A4 moves every row", isClose(new Rows({ ...STANDARD, a4: 432 }).getNumber(9), toNumber(432)));

	const scala = parseScala("! test.scl\r\n!\r\nA scale\r\n 4\r\n!\r\n 3/2 fifth\r\n 203.91\r\n 5/4\r\n 2/1\r\n");
	check("Scala files can have ratios, cents, comments and any order", scala.name === "A scale" && scala.repeat === 1200 && scala.steps.map(Math.round).join() === "0,204,386,702" && isTuning(scala));
	check("A Scala file without a description is named after the file", parseScala("\n1\n2", "File").name === "File");
	const fails = (text) => {
		try {
			parseScala(text);
			return false;
		} catch (error) {
			return true;
		}
	};
	check("Damaged Scala files aren't imported", ["", "Name", "Name\n2\n3/2", "Name\n1\nx", "Name\n1\n1/0", "Name\n1\n1/1", "Name\n0", "{\n\"a\": 1\n}"].every(fails));
	check("Nothing is stored for the standard tuning", simplify({ ...STANDARD, root: 5 }) === undefined && simplify({ ...STANDARD, a4: 432 }).a4 === 432 && simplify({ ...find("Just"), root: 5 }).root === 5 && !isSameScale(STANDARD, find("Just")));
	const library = { get: () => null };
	const read = (tuning) => readProjectFile(createProjectFile({ ...createState(), tuning: tuning }, library)).then(({ state }) => state.tuning, () => "damaged");
	check("Sessions keep their tuning", JSON.stringify(await read(scala)) === JSON.stringify(scala) && await read(undefined) === undefined && await read({ ...scala, steps: [0, 5, 3] }) === "damaged" && await read({ ...scala, a4: 0 }) === "damaged");
}

function checkGlides() {
	// Slides up from 50 to 55 between 0.96 and 1.04, with some vibrato
	const ease = (x) => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
	const wobble = (time) => 0.2 * Math.sin(time * 35);
	const line = createLine(2, (time) => 50 + 5 * ease((time - 0.96) / 0.08) + wobble(time));
	const [first, second] = [{ start: 0, end: 1, pitch: toNoteFrequency(50) }, { start: 1, end: 2, pitch: toNoteFrequency(55) }];
	const recorded = measureGlide(line.times, line.pitches, first, second);
	check("How long the pitch takes between two notes is measured", Math.abs(recorded.start - 0.96) < 0.015 && Math.abs(recorded.end - 1.04) < 0.015, `${recorded.start.toFixed(3)}-${recorded.end.toFixed(3)}`);
	const hear = (length, wanted = new Map()) => {
		const glides = new Map(length === null ? [] : [[second, resizeGlide(recorded, length, first, second)]]);
		const changes = applyChanges(undefined, planChanges([first, second], undefined, wanted, glides));
		const getShift = createShift(changes);
		return { changes, numbers: line.times.map((time, i) => toNumber(line.pitches[i] * getShift(time, line.pitches[i])) - wobble(time)) };
	};
	const original = hear(null).numbers;
	const same = hear(recorded.end - recorded.start).numbers;
	check("A glide as long as it was recorded sounds the same", same.every((number, i) => Math.abs(number - original[i]) < 1e-6));
	const countBetween = (numbers) => numbers.filter((number) => number > 51 && number < 54).length;
	const instant = hear(0).numbers;
	check("Instant glides leave almost nothing between the notes", countBetween(instant) <= 1 && countBetween(original) >= 4, `${countBetween(original)} to ${countBetween(instant)}`);
	const long = hear(0.6).numbers;
	const getNumber = (numbers, time) => numbers[line.times.findIndex((other) => other >= time)];
	check("Long glides are gradual, and leave the rest of the notes alone", Math.abs(getNumber(long, 0.85) - 50.8) < 0.4 && Math.abs(getNumber(long, 1.15) - 54.2) < 0.4 && isClose(getNumber(long, 0.6), 50) && isClose(getNumber(long, 1.4), 55), `${getNumber(long, 0.85).toFixed(2)}, ${getNumber(long, 1.15).toFixed(2)}`);
	const jumps = long.slice(1).map((number, i) => Math.abs(number - long[i]));
	check("They have no sudden jumps", Math.max(...jumps) < 0.5, Math.max(...jumps).toFixed(2));
	const moved = hear(0.6, new Map([[second, { shift: 2 }]])).numbers;
	check("Notes which were moved use the same glide", Math.abs(getNumber(moved, 1) - 58.5) < 0.6 && isClose(getNumber(moved, 1.4), 67), getNumber(moved, 1).toFixed(2));
	const most = resizeGlide(recorded, 99, first, second);
	check("They stop at the middle of each note", isClose(most.start, 0.5) && isClose(most.end, 1.5));
	const { changes } = hear(0.3);
	const later = applyChanges(changes, planChanges([first, second], changes, new Map([[first, { shift: 2 }]])));
	check("Moving a note keeps its glides", changes.length === 2 && later.length === 2 && later[1].glide.end === changes[1].glide.end);
	check("Trimming away the edge between notes takes its glide too", cropChanges(changes, 0, 1.5)[1].glide && !cropChanges(changes, 1.2, 2)[0].glide);
	check("Resetting a glide leaves nothing to save", applyChanges(changes, planChanges([first, second], changes, new Map(), new Map([[second, null]]))) === undefined);
}

function checkSlides() {
	// Three notes with vibrato. There's noise between the last two
	const wobble = (time) => 0.2 * Math.sin(time * 35);
	const ease = (x) => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
	const low = createLine(1, (time) => 50 + 5 * ease((time - 0.46) / 0.08) + wobble(time));
	const high = createLine(0.5, (time) => 60 + wobble(time + 1.2));
	const [times, pitches] = [[...low.times, ...high.times.map((time) => time + 1.2)], [...low.pitches, ...high.pitches]];
	const getNotes = (edges) => findNotes(times, pitches, [], edges).map((note) => ({ ...note, piece: 0 }));
	const slide = (edges, index, time, canPass = false) => {
		const notes = getNotes(edges);
		const { slides } = edges || {};
		const moved = pitches.map((pitch, i) => pitch * createMove(slides)(times[i]));
		return slideNotes(notes, edges, index, time, { getNotes, measure: (i) => measureGlide(times, moved, notes[i - 1], notes[i]), canPass });
	};
	const hear = ({ noteEdges }) => pitches.map((pitch, i) => toNumber(pitch * createMove(noteEdges && noteEdges.slides)(times[i])) - wobble(times[i]));
	const at = (numbers, time) => numbers[times.findIndex((other) => other >= time)];
	const show = ({ notes }) => notes.map(({ start, end, pitch }) => `${start.toFixed(1)}-${end.toFixed(1)} ${toNumber(pitch).toFixed(0)}`).join();
	const left = slide(undefined, 1, 0.25);
	const heard = hear(left);
	check("Sliding an edge changes the pitch of what crosses it, and keeps its vibrato", [[0.1, 50], [0.35, 55], [0.5, 55], [0.9, 55]].every(([time, number]) => Math.abs(at(heard, time) - number) < 0.35), [0.1, 0.35, 0.5, 0.9].map((time) => at(heard, time).toFixed(2)).join());
	const inside = heard.filter((_, i) => times[i] > 0.32 && times[i] < 1);
	check("There's no bump left where the edge was", Math.max(...inside) - Math.min(...inside) < 0.8, (Math.max(...inside) - Math.min(...inside)).toFixed(2));
	check("The notes keep their pitch", show(left) === "0.0-0.2 50,0.2-1.0 55,1.2-1.7 60" || show(left) === "0.0-0.3 50,0.3-1.0 55,1.2-1.7 60", show(left));
	check("Sliding it back in steps gives the recording", slide(slide(left.noteEdges, 1, 0.7).noteEdges, 1, 0.5).noteEdges === undefined);
	const across = slide(undefined, 2, 0.8);
	check("Edges can slide past noise, which stays where it is", show(across) === "0.0-0.5 50,0.5-0.8 55,0.8-1.7 60" && Math.abs(at(hear(across), 0.95) - 60) < 0.1 && Math.abs(at(hear(across), 1.4) - 60) < 0.01, show(across));
	check("Sliding back into the noise leaves nothing to save", slide(across.noteEdges, 2, 1.1).noteEdges === undefined);
	const past = slide(undefined, 1, 1.4, true);
	check("Clips can slide past whole notes, which all take the same pitch", show(past) === "0.0-1.4 50,1.4-1.7 60" && Math.abs(at(hear(past), 0.9) - 50) < 0.1 && Math.abs(at(hear(past), 1.3) - 50) < 0.1, show(past));
	const everything = slide(undefined, 1, 1.75, true);
	check("They can also take the last one", show(everything) === "0.0-1.7 50" && hear(everything).every((number) => Math.abs(number - 50) < 0.35), show(everything));
	const chained = slide(slide(undefined, 2, 1.45).noteEdges, 1, 1.35);
	check("Slides can go over each other", show(chained) === "0.0-1.4 50,1.4-1.5 55,1.5-1.7 60" || (Math.abs(at(hear(chained), 1.3) - 50) < 0.1 && Math.abs(at(hear(chained), 1.4) - 55) < 0.1 && Math.abs(at(hear(chained), 1.6) - 60) < 0.1), show(chained));
	const recorded = getNotes();
	const shifted = slideChanges(applyChanges(undefined, planChanges(recorded, undefined, new Map([[recorded[1], { shift: 2 }]]))), slide(undefined, 1, 0.25));
	check("It gets the shift of the note it joins too", createShift(shifted)(0.35, 200) === 2 && createShift(shifted)(0.1, 200) === 1, JSON.stringify(shifted));
	const parts = [{ edges: left.noteEdges, start: -Infinity, end: 0.6 }, { edges: left.noteEdges, start: 0.6, end: Infinity }];
	check("Joining clips keeps slides once, and sessions can save them", JSON.stringify(mergeEdges(parts)) === JSON.stringify(left.noteEdges) && areEdges(left.noteEdges) && !areEdges({ ...left.noteEdges, slides: [{}] }) && !areEdges({ ...left.noteEdges, slides: [null] }));
	const half = mergeEdges([{ edges: left.noteEdges, start: -Infinity, end: 0.35 }, { start: 0.35, end: Infinity }]);
	const joined = hear({ noteEdges: half });
	check("Joining a clip which slid to one which didn't keeps both pitches", Math.abs(at(joined, 0.33) - 55) < 0.35 && Math.abs(at(joined, 0.4) - 50) < 0.35, `${at(joined, 0.33)}, ${at(joined, 0.4)}`);
}

function checkMovingNotes() {
	const show = (changes) => (changes || []).map(({ start, end, shift }) => `${start}-${end} ${shift}`).join();
	const notes = [[0, 1], [1, 2], [2.5, 3], [3, 4]].map(([start, end]) => ({ start, end }));
	const move = (changes, shifts) => applyChanges(changes, planChanges(notes, changes, new Map(shifts.map(([i, shift]) => [notes[i], { shift }]))));
	const first = move(undefined, [[1, 2]]);
	check("Moving a note also stores the one it touches, to glide to", show(first) === "0-1 1,1-2 2", show(first));
	const second = move(first, [[3, 0.5]]);
	check("Notes which were moved earlier stay moved", show(second) === "0-1 1,1-2 2,2.5-3 1,3-4 0.5", show(second));
	check("Moving notes back leaves nothing to save", move(second, [[1, 1], [3, 1]]) === undefined && show(move(second, [[1, 1]])) === "2.5-3 1,3-4 0.5");
	check("Notes moved together are stored as one", show(move(undefined, [[0, 2], [1, 2]])) === "0-2 2");
	const half = applyChanges([{ start: 0, end: 2, shift: 2 }], [{ start: 0.5, end: 1, shift: 3 }]);
	check("Changing part of a note leaves the rest", show(half) === "0-0.5 2,0.5-1 3,1-2 2", show(half));
	const getShift = createShift(second);
	check("Notes glide into those they touch, but not across silence", isClose(getShift(1), Math.SQRT2) && getShift(0.9) === 1 && getShift(1.1) === 2 && getShift(1.999) === 2 && getShift(2.2) === 1 && getShift(5) === 1 && getShift(-1) === 1);
	check("The last peak of a note moves with it", getShift(2) === 2 && getShift(4) === 0.5);
	let jump = 0;
	for (let time = 0; time < 1.9; time += 0.001) jump = Math.max(jump, getShift(time + 0.001) / getShift(time));
	check("The glide has no sudden jumps", jump < 1.06, jump.toFixed(3));

	const flat = createShift([{ start: 0, end: 1, shift: 2, drift: 0, center: 100 }, { start: 1, end: 2, shift: 1, drift: 2, center: 200 }]);
	check("Drift goes from flat to exaggerated, around the middle of each note", [90, 100, 130].every((pitch) => isClose(pitch * flat(0.5, pitch), 200)) && isClose(220 * flat(1.5, 220), 242) && isClose(200 * flat(1.5, 200), 200));
	const inverted = createShift([{ start: 0, end: 1, shift: 1, drift: -1, center: 200 }]);
	check("Negative drift turns the pitch upside down", isClose(400 * inverted(0.5, 400), 100) && isClose(100 * inverted(0.5, 100), 400) && isClose(200 * inverted(0.5, 200), 200));

	checkGlides();
	checkSlides();

	// Dragging them with the mouse
	const state = createState();
	addTrack(state);
	const clip = addClip(state, addGroup(state, "Voice", { audio: "a" }, 1), state.tracks[0].id, 1);
	const project = new Project();
	project.open(state);
	const view = Object.assign(Object.create(TimelineView.prototype), { project, scroll: 0, zoom: 0.01, lanes: { clientWidth: 400 }, activeTrack: state.tracks[0].id, blankRow: null, selection: new Set(), range: null, isRangeSelected: false, gap: null, getFiles: () => ({ audio: "a" }), isClipMissing: () => false, queueDraw() {} });
	const pieces = [{ start: 0, end: 1, ...createLine(1, (time) => time < 0.5 ? 50.3 : 54) }];
	const notePreview = { calls: [], update(id, note, time) { this.calls.push([id, note.start.toFixed(1), time.toFixed(2)].join(" ")); }, stop() { this.calls.push("stop"); } };
	const studio = { project, view, notePreview, tabs: { current: 1 }, input: { snapTime: (time) => time }, activeRow: 0, playback: { seek(time) { studio.sought = time; } }, area: "clips", setArea(area) { this.area = area; }, activateTrack() {}, setStatus() {}, select(ids) { view.selection = ids; }, clearRange() { this.cleared = (this.cleared || 0) + 1; }, library: { get: () => ({}), pitchLines: { getLine: () => ({ pieces }) } } };
	const pianoNotes = Object.assign(document.createElement("canvas"), { setPointerCapture() {} });
	const pianoRoll = Object.assign(document.createElement("div"), {});
	const roll = Object.assign(Object.create(PianoRoll.prototype), { studio, view, showsGhosts: true, known: new WeakMap(), rowHeight: 16, pianoRoll, pianoNotes });
	const editing = new NoteEditing(roll);
	roll.editing = editing;
	editing.scrollNearEdges = () => {};
	const at = (x, number, keys) => ({ button: 0, pointerId: 1, clientX: x, clientY: roll.toY(number), ...keys });
	studio.getItem = (id, changes) => ({ label: id, ...changes });
	const noteMenu = roll.getMenu(at(120, 50.3, { target: pianoNotes })).map((item) => item?.label);
	check("A note offers pitch edits without piano roll settings", noteMenu.includes("Split note here") && noteMenu.includes("snapNotes") && !noteMenu.includes("autoFit") && noteMenu.slice(-2).join() === "delete,rippleDelete", noteMenu.join());
	editing.hover = null;
	const drag = (from, to, keys) => {
		editing.press(at(...from, keys));
		editing.move(at(...to, keys));
	};
	const pitches = () => roll.getAllNotes(state.tracks[0]).map(({ note }) => toNumber(note.pitch).toFixed(1)).join();
	drag([120, 50.3], [120, 52.4]);
	check("Dragging a note moves it by whole semitones", pitches() === "52.3,54.0" && project.isChanging, pitches());
	const held = notePreview.calls.splice(0);
	editing.cancel();
	check("A note is heard while it's held", held.join() === [1.2, 1.2].map((time) => `${clip.id} 0.0 ${time.toFixed(2)}`).join() && notePreview.calls.join() === "stop", held.join());
	check("Cancelling puts notes back", pitches() === "50.3,54.0" && project.undoStack.length === 0 && !project.state.clips[0].notes);
	drag([120, 50.3], [120, 52.4], { altKey: true });
	editing.release();
	check("Holding Alt ignores the keys, and a drag is one undo", pitches() === "52.4,54.0" && project.undoStack.length === 1, pitches());
	project.undo();
	check("Moving notes can be undone", pitches() === "50.3,54.0", pitches());
	drag([101, 57], [199, 48]);
	editing.release();
	const boxed = editing.selected.length;
	drag([120, 50.3], [120, 51.9]);
	editing.release();
	check("Notes selected with a box move together, and stay as far apart", boxed === 2 && pitches() === "52.3,56.0", `${boxed}: ${pitches()}`);
	drag([120, 52.3], [170, 52.3]);
	editing.release();
	check("Moving sideways listens to the note which was pressed without changing anything", notePreview.calls.at(-2) === `${clip.id} 0.0 1.70` && notePreview.calls.at(-1) === "stop" && editing.selected.length === 2 && pitches() === "52.3,56.0", pitches());
	const doubleClick = (x, number) => {
		for (let i = 0; i < 2; i++) {
			editing.press(at(x, number));
			editing.release();
		}
		editing.doubleClick(at(x, number));
	};
	project.change((state) => shiftPitch(state, idsOf(state.clips), Math.pow(2, 0.3 / 12)));
	const before = pitches();
	doubleClick(120, 52.6);
	check("Double clicking snaps every selected note to its closest key", before === "52.6,56.3" && pitches() === "53.0,56.0" && editing.selected.length === 2, `${before} to ${pitches()}`);
	project.undo();
	check("Snapping is one undo", pitches() === before, pitches());
	const countLit = () => roll.getAllNotes(state.tracks[0]).filter(({ clip, note }) => editing.looksSelected(clip, note)).length;
	const lit = [];
	for (let i = 0; i < 2; i++) {
		editing.press(at(120, 52.6));
		lit.push(countLit());
		editing.release();
		lit.push(countLit());
	}
	const narrowed = editing.selected.length;
	editing.doubleClick(at(120, 52.6));
	lit.push(countLit());
	check("Every note looks selected throughout a double click", lit.join() === "2,2,2,2,2" && narrowed === 1 && editing.selected.length === 2, `${lit.join()}, ${narrowed}`);
	project.undo();
	editing.press(at(120, 52.6));
	editing.release();
	editing.stopLingering();
	check("After a single click only that note does", countLit() === 1, countLit());
	editing.clear();
	doubleClick(170, 56.3);
	check("Double clicking a note which wasn't selected only snaps that one", pitches() === "52.6,56.0" && editing.selected.length === 1, pitches());
	project.undo();
	project.undo();
	const cleared = (x, number, keys, moveTo) => {
		const before = [editing.selection, studio.cleared || 0];
		editing.press(at(x, number, keys));
		if (moveTo) editing.move(at(...moveTo, keys));
		editing.release();
		editing.selection = before[0];
		return (studio.cleared || 0) > before[1];
	};
	const clears = [cleared(350, 60), cleared(120, 52), cleared(350, 60, { ctrlKey: true }), cleared(350, 60, {}, [380, 70])].join();
	check("Nothing pressed on the piano roll clears the time selection", clears === "false,false,false,false", clears);
	const seek = (x, number, moveTo) => {
		studio.sought = null;
		cleared(x, number, {}, moveTo);
		return studio.sought;
	};
	const sought = [seek(350, 60), seek(120, 52), seek(350, 60, [380, 70])];
	check("Clicking nothing moves the playhead, but clicking a note or dragging a box doesn't", isClose(sought[0], 3.5) && sought[1] === null && sought[2] === null, sought.join());
	editing.press(at(120, 52));
	editing.release();
	const single = editing.selected.length;
	editing.press(at(170, 55.7, { ctrlKey: true }));
	editing.release();
	const both = editing.selected.length;
	editing.press(at(170, 55.7, { ctrlKey: true }));
	editing.release();
	check("Clicking selects one note, and Ctrl adds or removes others", [single, both, editing.selected.length].join() === "1,2,1", [single, both, editing.selected.length].join());
	editing.step(12);
	check("The arrow keys move the selected notes", pitches() === "64.3,56.0", pitches());
	studio.area = "clips";
	editing.step(12);
	check("They only work if notes were used last", pitches() === "64.3,56.0");
	studio.area = "notes";
	for (let i = 0; i < 20; i++) editing.step(12);
	check("Notes can't leave the piano roll", toNumber(roll.getAllNotes(state.tracks[0])[0].note.pitch) <= 143.001, pitches());
	editing.reset();
	check("Resetting notes goes back to the recording", pitches() === "50.3,56.0", pitches());
	// Other tunings have rows of different sizes. Changing it doesn't move any notes
	const just = TUNINGS.find(({ name }) => name === "Just intonation");
	const untuned = project.state;
	project.change((state) => state.tuning = just);
	const isNear = (a, b, most) => Math.abs(a - b) < most;
	const getNumbers = () => roll.getAllNotes(state.tracks[0]).map(({ note }) => toNumber(note.pitch));
	check("Changing the tuning leaves notes where they are", pitches() === "50.3,56.0", pitches());
	editing.selectAll();
	editing.snap();
	const snapped = getNumbers();
	check("Notes snap to the rows of the tuning", isNear(snapped[0], 50.039, 0.001) && isNear(snapped[1], 56.137, 0.001), snapped.join());
	studio.area = "notes";
	editing.step(1);
	const stepped = getNumbers();
	check("Each note moves to the next row, however far it is", isNear(stepped[0], 51.156, 0.001) && isNear(stepped[1], 56.844, 0.001), stepped.join());
	editing.step(-1);
	editing.stepOctave(1);
	check("Octaves move by every step of the tuning", getNumbers().every((number, i) => isNear(number, snapped[i] + 12, 0.001)), getNumbers().join());
	for (let i = 0; i < 20; i++) editing.stepOctave(-1);
	check("Notes stay on the piano roll in other tunings", getNumbers().every((number) => number >= 11.99), getNumbers().join());
	const tall = roll.getRows();
	check("Uneven rows have no gaps between them", tall.every(({ y, height }, i) => i === 0 || y === tall[i - 1].y + tall[i - 1].height));
	while (project.state !== untuned) project.undo();
	check("Changing the tuning can be undone", !project.state.tuning && pitches() === "50.3,56.0", pitches());
	const separate = [[0, 0.3], [0.6, 1]].map(([start, end]) => ({ start, end }));
	const inside = editing.edges.getPieces.call({ roll: { getFile: () => ({}), getClipNotes: () => separate, isHeard: () => true }, getPlace: editing.edges.getPlace }, { start: 1, offset: 0, duration: 2 });
	check("Everything between two notes is one piece", inside.map(({ start, end, isNote }) => `${start}-${end} ${isNote}`).join() === "1-1.3 true,1.3-1.6 false,1.6-2 true,2-3 false", inside.map(({ start, end, isNote }) => `${start}-${end} ${isNote}`).join());
	// Dragging the edges of notes. They meet halfway through the clip
	const untimed = project.state;
	Object.assign(studio.input, { chosenTool: "select", snapsTo: {}, ripplesAllTracks: true, getBoundaries: () => [], getSnap: () => 0 });
	Object.assign(view, { edges: new Map(), playhead: 0 });
	const describeClips = () => [...project.state.clips].sort((a, b) => a.start - b.start).map((clip) => [clip.start, clipEnd(clip), clip.offset].map((value) => value.toFixed(1)).join(" ")).join(", ");
	const dragTiming = (number, keys, tool = "select", to = 170) => {
		studio.input.chosenTool = tool;
		const [first] = roll.getAllNotes(state.tracks[0]);
		const x = view.toX(fromRecordingTime(first.clip, first.note.end));
		editing.press(at(number < 53 ? x - 1 : x + 1, number, keys));
		editing.move(at(to, number, keys));
		const during = describeClips();
		editing.release();
		studio.input.chosenTool = "select";
		return during;
	};
	view.selection = idsOf(project.state.clips);
	// A vowel between a quiet lead and a trailing consonant.
	const withEnds = [{ start: 0, end: 1, silence: [{ start: 0, end: 0.2 }], times: Array.from({ length: 101 }, (_, i) => 0.2 + i / 200), pitches: Array(101).fill(200) }];
	const originalLine = studio.library.pitchLines.getLine;
	studio.library.pitchLines.getLine = () => ({ pieces: withEnds });
	const row = toNumber(200);
	const grab = (x, to, keys = { shiftKey: true }) => {
		drag([x, row], [to, row], keys);
		editing.release();
	};
	const rewind = () => {
		while (project.state !== untimed && project.undoStack.length) project.undo();
		view.selection = idsOf(project.state.clips);
		editing.clear();
	};
	studio.editing = {};
	const sound = roll.findNote(185, roll.toY(row));
	const paint = document.createElement("canvas").getContext("2d");
	const painter = Object.assign(Object.create(roll), { toY: () => 60, pianoRoll: { clientHeight: 120 } });
	paint.fillStyle = "#ff8833";
	painter.drawBlob(paint, sound.note, 100, 200, (x) => x < 120 ? 0 : 0.8);
	const pixels = (x) => paint.getImageData(x, 60, 1, 1).data[0];
	check("The body stays solid, the consonant is striped and silence is visible", pixels(151) === pixels(153) && pixels(171) < pixels(173) && pixels(113) < pixels(111) && pixels(111) > 0, [111, 113, 151, 153, 171, 173].map(pixels).join());
	check("The consonant and leading silence belong to the same vowel", sound && sound.note.sections.length === 3 && roll.findNote(110, roll.toY(row))?.note.start === sound.note.start);
	editing.select([sound]);
	editing.copy();
	check("Copy takes the unpitched ends too", isClose(studio.editing.copied.clips[0].duration, 1));
	editing.delete();
	check("Deleting the vowel takes the consonant and silence", project.state.clips.length === 0);
	rewind();
	grab(199, 249);
	check("A whole note stretches proportionally including its ends", project.state.clips.length === 1 && isClose(project.state.clips[0].stretch, 1.5), describeClips());
	rewind();
	studio.input.chosenTool = "slip";
	grab(169, 159, {});
	const corrected = roll.getClipNotes(project.state.clips[0])[0];
	check("Slip corrects where the stripe begins without changing pitch or timing", isClose(corrected.sections.at(-1).start, 0.6) && isClose(corrected.end, 0.7) && project.state.clips.length === 1);
	rewind();
	studio.input.chosenTool = "select";
	grab(171, 181, { shiftKey: true, ctrlKey: true });
	check("Ctrl and Shift stretch just the consonant", describeClips() === "1.0 1.7 0.0, 1.8 2.0 0.7", describeClips());
	rewind();
	grab(119, 129);
	check("Silence stretches against its vowel", describeClips() === "1.0 1.3 0.0, 1.3 1.7 0.2, 1.7 2.0 0.7", describeClips());
	rewind();
	project.change((state) => state.clips[0].reversed = true);
	grab(131, 141);
	check("The attachment follows a reversed note", describeClips() === "1.0 1.4 0.7, 1.4 1.8 0.2, 1.8 2.0 0.0", describeClips());
	rewind();
	grab(169, 179);
	check("An internal stretch redistributes duration between voice and consonant", project.state.clips.length === 3 && describeClips() === "1.0 1.2 0.0, 1.2 1.8 0.2, 1.8 2.0 0.7", describeClips());
	const tail = roll.findNote(190, roll.toY(row));
	if (tail) editing.select([tail]);
	check("The retimed consonant still selects and copies with its note", tail && editing.selected.length === 1 && editing.selectedParts.length === 3, editing.selectedParts.length);
	grab(199, 249);
	check("Stretching after an internal edit keeps the new proportions", describeClips() === "1.0 1.3 0.0, 1.3 2.2 0.2, 2.2 2.5 0.7", describeClips());
	rewind();
	studio.input.chosenTool = "split";
	editing.press(at(170, row));
	editing.release();
	check("The split tool detaches the striped tail", project.state.clips.length === 2 && !findContinued(project.state).size, describeClips());
	studio.input.chosenTool = "select";
	const detached = roll.findNote(185, roll.toY(row));
	if (detached) editing.select([detached]);
	check("The detached tail can be copied by itself", detached && editing.selectedParts.length === 1 && isClose(editing.selectedParts[0].start, 1.7));
	studio.editing = Object.assign(Object.create(ClipEditing.prototype), { studio, project, view });
	Object.defineProperty(studio, "selected", { get: () => project.state.clips, configurable: true });
	editing.hover = { x: 170, y: roll.toY(row) };
	editing.join();
	check("J reattaches it", project.state.clips.length === 2 && findContinued(project.state).size === 1);
	rewind();
	studio.library.pitchLines.getLine = originalLine;
	editing.hover = null;
	const timed = [dragTiming(50.3, { shiftKey: true }), dragTiming(56, { shiftKey: true }, "select", 150)];
	check("Shift+dragging the edge between two notes stretches both, and it can be done again", timed.join(" / ") === "1.0 1.7 0.0, 1.7 2.0 0.5 / 1.0 1.5 0.0, 1.5 2.0 0.5", timed.join(" / "));
	check("Both pieces stay selected, so neither becomes a ghost", view.selection.size === 2 && roll.getAllNotes(state.tracks[0]).length === 2 && studio.area === "notes", view.selection.size);
	check("They still have a dotted line", roll.findClipCuts(roll.getShown(state.tracks[0]))[0]?.joined);
	project.change((state) => editBoundaries(state, idsOf(state.clips), "separate"));
	const alone = dragTiming(50.3, { shiftKey: true }, "select", 130);
	check("Shift stops at a solid boundary on the piano roll", alone === "1.0 1.3 0.0, 1.5 2.0 0.5", alone);
	while (project.state !== untimed) project.undo();
	const cutNotes = [[130], [170], [60], [130, { ctrlKey: true }], [130, { shiftKey: true, ctrlKey: true }]].map(([to, keys = {}]) => {
		const during = dragTiming(50.3, keys, "select", to);
		project.undo();
		return during;
	});
	check("Dragging the edge of a note only trims that one, like a clip", cutNotes.slice(0, 2).join(" / ") === "1.0 1.3 0.0, 1.5 2.0 0.5 / 1.0 1.7 0.0, 1.5 2.0 0.5", cutNotes.join(" / "));
	check("Trimming a note stops before it disappears", cutNotes[2] === "1.0 1.0 0.0, 1.5 2.0 0.5", cutNotes[2]);
	check("Ctrl only changes one note, even while stretching", cutNotes[3] === cutNotes[0] && cutNotes[4] === cutNotes[0], cutNotes.slice(3).join(" / "));
	const rippled = dragTiming(50.3, {}, "ripple", 130);
	project.undo();
	check("The ripple edit tool cuts a note and moves the rest", rippled === "1.0 1.3 0.0, 1.3 1.8 0.5", rippled);
	const slid = dragTiming(50.3, {}, "slip", 130);
	const slidNotes = roll.getAllNotes(state.tracks[0]).map(({ note }) => note.end.toFixed(1)).join();
	check("What crosses over takes the pitch of the note it joins", pitches() === "50.3,56.0" && isClose(12 * Math.log2(createMove(project.state.clips[0].noteEdges.slides)(0.4)), 3.7), pitches());
	dragTiming(50.3, {}, "slip", 150);
	check("Sliding it back leaves nothing to save", project.state.clips[0].noteEdges === undefined && pitches() === "50.3,56.0", `${JSON.stringify(project.state.clips[0].noteEdges)} ${pitches()}`);
	while (project.state !== untimed) project.undo();
	// Several notes change together from their outer edges. There are three here, which meet at 1.3 and 1.6
	const three = [{ start: 0, end: 1, ...createLine(1, (time) => time < 0.3 ? 50 : time < 0.6 ? 54 : 58) }];
	const getTwo = studio.library.pitchLines.getLine;
	const [selectedBefore, undosBefore] = [view.selection, project.undoStack.length];
	studio.library.pitchLines.getLine = () => ({ pieces: three });
	const dragGroup = (chosen, [index, side], distance, keys = {}, tool = "select") => {
		while (project.state !== untimed) project.undo();
		view.selection = idsOf(project.state.clips);
		const all = roll.getAllNotes(state.tracks[0]);
		editing.select(chosen.map((i) => all[i]));
		studio.input.chosenTool = tool;
		const { clip, note } = all[index];
		const number = toNumber(note.pitch);
		const x = view.toX(fromRecordingTime(clip, side === "start" ? note.start : note.end)) + (side === "start" ? 1 : -1);
		editing.press(at(x, number, keys));
		editing.move(at(x + distance * 100, number, keys));
		editing.release();
		studio.input.chosenTool = "select";
		return describeClips();
	};
	const shift = { shiftKey: true };
	const grouped = (name, found, wanted) => check(name, found === wanted, found);
	grouped("Shift+dragging the end of several notes stretches them all, and the next note makes up for it", dragGroup([0, 1], [1, "end"], 0.2, shift), "1.0 1.8 0.0, 1.8 2.0 0.6");
	check("Stretching several notes is one undo, and they stay selected", project.undoStack.length === undosBefore + 1 && editing.selected.length === 2, `${project.undoStack.length - undosBefore} ${editing.selected.length}`);
	grouped("It works from the start too", dragGroup([1, 2], [1, "start"], -0.1, shift), "1.0 1.2 0.0, 1.2 2.0 0.3");
	grouped("Notes between the selected ones stretch with them", dragGroup([0, 2], [2, "end"], 0.5, shift), "1.0 2.5 0.0");
	grouped("An edge in the middle of several notes only changes the two beside it", dragGroup([0, 1, 2], [0, "end"], 0.1, shift), "1.0 1.4 0.0, 1.4 1.6 0.3, 1.6 2.0 0.6");
	grouped("Dragging the end of several notes trims them like one, past whole notes", dragGroup([0, 1], [1, "end"], -0.4), "1.0 1.2 0.0, 1.6 2.0 0.6");
	grouped("The ripple edit tool trims several notes and moves the rest", dragGroup([0, 1], [1, "end"], -0.4, {}, "ripple"), "1.0 1.2 0.0, 1.2 1.6 0.6");
	grouped("It stretches several notes and moves the rest", dragGroup([0, 1], [1, "end"], 0.6, shift, "ripple"), "1.0 2.2 0.0, 2.2 2.6 0.6");
	grouped("A note which isn't selected still changes alone", dragGroup([0, 1], [2, "end"], -0.2), "1.0 1.8 0.0");
	while (project.state !== untimed) project.undo();
	view.selection = selectedBefore;
	editing.clear();
	studio.library.pitchLines.getLine = getTwo;
	// These notes rise, so the middle of what's inside them changes as their edge slides
	const { getLine } = studio.library.pitchLines;
	const rising = [{ start: 0, end: 1, ...createLine(1, (time) => (time < 0.5 ? 50 : 55) + time * 1.8) }];
	studio.library.pitchLines.getLine = () => ({ pieces: rising });
	studio.input.chosenTool = "slip";
	const heights = [pitches()];
	const edgeX = view.toX(1 + roll.getAllNotes(state.tracks[0])[0].note.end);
	editing.press(at(edgeX - 1, toNumber(roll.getAllNotes(state.tracks[0])[0].note.pitch)));
	for (const x of [130, 115]) {
		editing.move(at(x, 50.3));
		heights.push(pitches());
	}
	editing.release();
	heights.push(pitches());
	const [ends] = roll.getAllNotes(state.tracks[0]);
	check("Notes stay at the same height while their edge slides, and are updated afterwards", ends.note.end < 0.2 && heights[1] === heights[0] && heights[2] === heights[0] && heights[3] !== heights[0], heights.join(" / "));
	while (project.state !== untimed) project.undo();
	// Cutting part of a note off leaves its box beside the line which is left. The first note rises from 50 to 50.9
	const fullHeights = pitches();
	const trimTo = (state, time) => {
		state.clips[0].duration = time;
	};
	project.begin();
	project.update((state) => trimTo(state, 0.1));
	const trimming = pitches();
	project.commit();
	const trimmed = pitches();
	check("Trimming a note moves its box to the middle of what's left, once the drag is finished", fullHeights.startsWith("50.4") && trimming === "50.4" && trimmed === "50.1", [fullHeights, trimming, trimmed].join(" / "));
	project.change((state) => {
		state.clips[0].notes = [{ start: 0, end: 0.5, shift: 2, drift: 0, center: rising[0].pitches[50] }];
	});
	const [flatBox] = roll.getAllNotes(state.tracks[0]);
	const flatLine = () => toNumber(rising[0].pitches[5] * createShift(project.state.clips[0].notes)(0.03, rising[0].pitches[5]));
	check("The box of a flattened note stays on its line after trimming", Math.abs(toNumber(flatBox.note.pitch) - flatLine()) < 0.01, `${toNumber(flatBox.note.pitch)} ${flatLine()}`);
	editing.select([flatBox]);
	const [lineBefore, boxBefore] = [flatLine(), toNumber(flatBox.note.pitch)];
	project.change((state) => editing.shift(state, editing.plan(), () => 1));
	check("Moving a trimmed note moves its box and line by the same amount", Math.abs(flatLine() - lineBefore - 1) < 0.01 && Math.abs(toNumber(roll.getAllNotes(state.tracks[0])[0].note.pitch) - boxBefore - 1) < 0.01);
	while (project.state !== untimed) project.undo();
	project.change((state) => trimTo(state, 0.1));
	editing.select(roll.getAllNotes(state.tracks[0]));
	editing.snap();
	editing.toggleDrift();
	check("Snapping and flattening a trimmed note puts its line on the key", Math.abs(flatLine() - 50) < 0.01 && pitches() === "50.0", `${flatLine()} ${pitches()}`);
	while (project.state !== untimed) project.undo();
	project.change((state) => splitClips(state, idsOf(state.clips), 1.25));
	const pieceHeights = pitches();
	check("Each side of a split clip has its own height", pieceHeights.split(",").length === 3 && pieceHeights.startsWith("50.2,50.7,"), pieceHeights);
	editing.clear();
	studio.library.pitchLines.getLine = getLine;
	studio.input.chosenTool = "select";
	while (project.state !== untimed) project.undo();
	// Slip across a consonant and a pause that were timed separately.
	const selectionBeforeSlip = view.selection;
	const interrupted = [{ start: 0, end: 1, silence: [{ start: 0.45, end: 0.6 }],
		times: [...Array.from({ length: 61 }, (_, i) => i / 200), ...Array.from({ length: 101 }, (_, i) => 0.6 + i / 250)],
		pitches: [...Array(61).fill(200), ...Array(101).fill(250)] }];
	studio.library.pitchLines.getLine = () => ({ pieces: interrupted });
	const makeGap = (reversed = false) => {
		project.change((state) => {
			for (const time of [1.3, 1.45, 1.6]) splitClips(state, idsOf(state.clips), time);
			state.clips[0].pitch = 2;
			if (reversed) {
				for (const clip of state.clips) {
					clip.reversed = true;
					clip.start = 3 - clipEnd(clip);
				}
				state.clips.reverse();
			}
		});
		view.selection = idsOf(project.state.clips);
	};
	makeGap();
	const through = (i, distance) => {
		let moved;
		project.change((state) => {
			moved = editing.edges.slideClips(state, state.clips[i].id, state.clips[i + 1].id, distance);
		});
		return moved;
	};
	const acrossGap = through(0, 0.5);
	check("One slip passes multiple unpitched clips and carries the earlier pitch", isClose(acrossGap, 0.5) && isClose(project.state.clips[3].start, 1.8) && project.state.clips[2].noteEdges?.slides?.length > 0, describeClips());
	project.undo();
	const backAcross = through(2, -0.5);
	check("Slipping left passes the same pause and consonant", isClose(backAcross, -0.5) && isClose(clipEnd(project.state.clips[0]), 1.1), describeClips());
	rewind();
	makeGap();
	project.change((state) => editBoundaries(state, idsOf(state.clips.slice(1, 3)), "separate"));
	const blocked = through(0, 0.5);
	check("A solid edge stops a slip through a consonant", blocked < 0.15 && isClose(project.state.clips[2].start, 1.45), describeClips());
	rewind();
	makeGap();
	studio.input.chosenTool = "slip";
	const beforeGap = project.state;
	const highRow = toNumber(400);
	drag([129, highRow], [179, highRow], { altKey: true });
	check("One piano roll drag reaches the voice beyond a pause", isClose(project.state.clips[3].start, 1.8), describeClips());
	editing.move(at(134, highRow, { altKey: true }));
	check("Dragging back restores the far edge", isClose(project.state.clips[3].start, 1.6) && isClose(clipEnd(project.state.clips[0]), 1.35), describeClips());
	editing.cancel();
	check("Cancelling restores all the crossed clips", project.state === beforeGap);
	drag([151.5, highRow], [111.5, highRow], { altKey: true });
	check("A slip starting inside the pause can reach the earlier voice", isClose(clipEnd(project.state.clips[0]), 1.125), describeClips());
	editing.release();
	project.undo();
	check("One undo restores the whole slip", project.state === beforeGap);
	studio.input.chosenTool = "select";
	rewind();
	makeGap();
	project.change(({ clips }) => {
		clips[1].duration *= 2;
		clips[1].stretch = 2;
		for (const clip of clips.slice(2)) clip.start += 0.15;
	});
	const pastStretch = through(0, 0.65);
	check("Slipping past a stretched consonant preserves its timing", isClose(pastStretch, 0.65) && isClose(project.state.clips[3].start, 1.95) && isClose(project.state.clips[1].duration, 0.3) && project.state.clips[1].stretch === 2, describeClips());
	rewind();
	makeGap();
	studio.library.pitchLines.getLine = () => ({ pieces: [] });
	check("A slip doesn't skip clips where pitch detection hasn't finished", through(0, 0.5) < 0.15, describeClips());
	studio.library.pitchLines.getLine = () => ({ pieces: interrupted });
	rewind();
	makeGap(true);
	const reversedSlip = through(2, -0.5);
	check("Slipping across reversed unpitched clips follows timeline order", isClose(reversedSlip, -0.5) && isClose(clipEnd(project.state.clips[0]), 1.2), describeClips());
	rewind();
	studio.library.pitchLines.getLine = getLine;
	view.selection = selectionBeforeSlip;
	// The same between clips, where the second one was moved up after they were split
	project.change((state) => {
		const [half] = splitClips(state, idsOf(state.clips), 1.5);
		half.pitch = 2;
	});
	const halved = project.state;
	const slideHalves = (distance) => {
		project.change((state) => {
			const [first, second] = [...state.clips].sort((a, b) => a.start - b.start);
			editing.edges.slideClips(state, first.id, second.id, distance);
		});
		const heard = roll.getAllNotes(state.tracks[0]).map(({ note }) => toNumber(note.pitch).toFixed(1)).join();
		project.undo();
		return heard;
	};
	const halves = [slideHalves(-0.2), slideHalves(0.2)];
	check("Sliding the edge between clips does too", halves.join(" / ") === "50.3,68.0 / 50.3,68.0", halves.join(" / "));
	check("Undoing that puts the clips back", project.state === halved);
	while (project.state !== untimed) project.undo();
	check("The slip tool moves where one note becomes the next, without changing the timing", slid === "1.0 2.0 0.0" && slidNotes === "0.3,1.0", `${slid}: ${slidNotes}`);
	editing.press(at(149, 50.3));
	editing.move(at(170, 50.3));
	editing.cancel();
	check("Cancelling puts the timing back", project.state === untimed && describeClips() === "1.0 2.0 0.0");
	dragTiming(50.3, {}, "drift");
	check("The pitch tools don't change the timing", describeClips() === "1.0 2.0 0.0", describeClips());
	while (project.state !== untimed) project.undo();
	view.selection = new Set();
	// The split tool. The notes meet at 150
	studio.input.chosenTool = "split";
	editing.clear();
	const clickNote = (x, number, { keys, to = x, isQuick = false } = {}) => {
		if (!isQuick) editing.splitting.guard.last = null;
		editing.press(at(x, number, keys));
		if (to !== x) editing.move(at(to, number, keys));
		editing.release();
		return roll.getAllNotes(state.tracks[0]).length;
	};
	const clickedNotes = [clickNote(125, 50.3), clickNote(125, 50.3, { isQuick: true }), clickNote(126, 50.3), clickNote(110, 50.3, { to: 130 }), clickNote(150, 52)];
	const mergedNote = roll.getAllNotes(state.tracks[0]).find(({ note }) => note.start < 0.5 && note.end > 0.5);
	clickedNotes.push(clickNote(150, toNumber(mergedNote.note.pitch))); // Merging them moved one to the other's pitch
	check("The split tool merges notes when they're clicked again, and splits them after that", project.state.clips.length === 1 && clickedNotes.join() === "3,3,2,3,2,3", clickedNotes.join());
	while (project.state !== untimed) project.undo();
	project.change((state) => {
		splitClips(state, idsOf(state.clips), 1.25);
		editBoundaries(state, idsOf(state.clips), "separate");
	});
	const clickedClips = [0, 1].map(() => {
		clickNote(125, 50.3);
		return `${project.state.clips.length} ${findContinued(project.state).size}`;
	});
	check("Clicking where a clip was split joins it, then merges it", clickedClips.join() === "2 1,1 0", clickedClips.join());
	while (project.state !== untimed) project.undo();
	const planned = editing.splitting.find({ x: 130, y: roll.toY(50.3) });
	clickNote(130, 50.3);
	const placed = roll.getAllNotes(state.tracks[0])[0].note.end;
	check("It's drawn exactly where the note will be split", planned.type === "split" && isClose(planned.cuts[0].time, placed), `${planned.cuts[0].time} ${placed}`);
	while (project.state !== untimed) project.undo();
	check("It says when a note can't be split", editing.splitting.find({ x: 102, y: roll.toY(50.3) }).type === "none" && editing.splitting.find({ x: 350, y: roll.toY(50.3) }) === null);
	editing.selectAll();
	clickNote(125, 50.3);
	check("Selected notes stay selected once they're split", editing.selected.length === 3, editing.selected.length);
	while (project.state !== untimed) project.undo();
	editing.clear();
	studio.input.chosenTool = undefined;
	project.change((state) => splitClips(state, idsOf(state.clips), 1.5));
	editing.select([roll.getAllNotes(state.tracks[0]).at(-1)]);
	studio.area = "notes";
	editing.step(1);
	const [left, right] = project.state.clips;
	check("Split clips have their own notes", JSON.stringify(left.notes) !== JSON.stringify(right.notes));
	project.change((state) => mergeClips(state, idsOf(state.clips)));
	const undone = project.state;
	project.change((state) => splitClips(state, idsOf(state.clips), 1.25));
	const findCuts = () => roll.findClipCuts(roll.getShown(state.tracks[0]));
	const [cutAt] = findCuts();
	check("Notes show where their clip was split", findCuts().length === 1 && isClose(cutAt.x, 125) && cutAt.notes.length === 2, findCuts().length);
	editing.hover = { x: 122, y: roll.toY(50.3) };
	const closeToCut = editing.joinableCuts.length;
	editing.hover = null;
	editing.select(cutAt.notes);
	const bothSides = editing.joinableCuts.length;
	studio.editing = Object.assign(Object.create(ClipEditing.prototype), { studio, project, view });
	Object.defineProperty(studio, "selected", { get: () => project.state.clips, configurable: true });
	studio.pianoRoll = roll;
	doubleClick(125, 50.3);
	check("They can be joined from the piano roll, which joins the clips", closeToCut === 1 && bothSides === 1 && project.state.clips.length === 1 && findCuts().length === 0 && editing.selected.length === 1, [closeToCut, bothSides, project.state.clips.length, editing.selected.length].join());
	project.change((state) => splitClips(state, idsOf(state.clips), 1.25));
	project.change((state) => state.clips[1].start += 0.1);
	check("Clips which were moved apart have no line", findCuts().length === 0);
	while (project.state !== undone) project.undo();
	check("Joining clips keeps the notes of each", project.state.clips.length === 1 && roll.getAllNotes(state.tracks[0]).length === 2 && pitches() === "50.3,57.0", pitches());
	const spans = () => roll.getAllNotes(state.tracks[0]).map(({ note }) => `${note.start.toFixed(1)}-${note.end.toFixed(1)}`).join();
	const beforeSplit = project.state;
	editing.hover = null;
	view.playhead = 1.25;
	editing.split();
	editing.split();
	check("K at the playhead can separate the note it just split", project.state.clips.length === 2 && !findContinued(project.state).size);
	editing.join();
	editing.join();
	check("J at the playhead merges the same note again", project.state.clips.length === 1 && roll.getAllNotes(state.tracks[0]).length === 2);
	while (project.state !== beforeSplit) project.undo();
	view.playhead = 0;
	editing.hover = { x: 125, y: roll.toY(50.3) };
	editing.split();
	editing.split();
	check("K twice separates the note into independent clips", project.state.clips.length === 2 && !findContinued(project.state).size);
	editing.join();
	check("J rejoins the clips from the piano roll", project.state.clips.length === 2 && findContinued(project.state).size === 1);
	editing.join();
	check("J again restores one note and one clip", project.state.clips.length === 1 && roll.getAllNotes(state.tracks[0]).length === 2);
	while (project.state !== beforeSplit) project.undo();
	editing.hover = null;
	editing.clear();
	const original = JSON.stringify(project.state);
	editing.hover = { x: 125, y: roll.toY(50.3) };
	editing.split();
	check("Splitting a note selects nothing new", spans().startsWith("0.0-0.2") && roll.getAllNotes(state.tracks[0]).length === 3 && editing.selected.length === 0, spans());
	const indexes = () => editing.selected.map(({ note }) => note.index).join();
	editing.join();
	check("J at the same place only joins that note, and selects nothing", roll.getAllNotes(state.tracks[0]).length === 2 && editing.selected.length === 0, indexes());
	editing.selectAll();
	editing.split();
	const keptHalves = indexes();
	editing.join();
	check("K and J keep several notes selected, and J only joins the one under the mouse", keptHalves === "0,1,2" && indexes() === "0,1" && roll.getAllNotes(state.tracks[0]).length === 2, `${keptHalves} ${indexes()}`);
	// Splitting the clip through a note on the tracks
	editing.hover = null;
	const wereSelected = view.selection;
	view.selection = new Set();
	const clipEditing = Object.assign(Object.create(ClipEditing.prototype), { studio, project, view, input: {} });
	const beforeRoll = studio.pianoRoll;
	studio.pianoRoll = roll;
	studio.area = "notes";
	editing.select([roll.getAllNotes(state.tracks[0])[0]]);
	clipEditing.split({ time: 1.25, clips: project.state.clips });
	const acrossClips = editing.selected.map(({ clip, note }) => `${clip.start.toFixed(2)} ${note.index}`).join();
	check("Splitting a clip keeps both halves of a selected note, without selecting clips", acrossClips === "1.00 0,1.25 0" && view.selection.size === 0 && studio.area === "notes", `${acrossClips} ${view.selection.size} ${studio.area}`);
	studio.editing = clipEditing;
	clipEditing.join(idsOf(project.state.clips));
	check("Merging the clips keeps the note selected", project.state.clips.length === 1 && editing.selected.length === 1 && view.selection.size === 0, `${project.state.clips.length} ${editing.selected.length}`);
	studio.pianoRoll = beforeRoll;
	view.selection = wereSelected;
	while (JSON.stringify(project.state) !== original) project.undo();
	editing.clear();
	editing.hover = { x: 125, y: roll.toY(50.3) };
	editing.split();
	editing.select([roll.getAllNotes(state.tracks[0])[1]]);
	editing.hover = null;
	editing.step(2);
	check("Parts of a note can be moved by themselves", pitches() === "50.3,52.3,57.0", pitches());
	const getPair = () => editing.joinable.map(({ notes }) => notes.map(({ index }) => index).join()).join(" ");
	check("One note joins the one before it", getPair() === "0,1", getPair());
	editing.hover = { x: view.toX(1 + editing.selected[0].note.end) - 1, y: -1000 };
	check("It joins the other way if the mouse is closer to that", getPair() === "1,2", getPair());
	editing.clear();
	check("Joining needs a selected note or the mouse", editing.joinable.length === 0);
	editing.hover = { x: view.toX(1.05), y: roll.toY(50.3) };
	check("The note under the mouse can be joined without selecting it", getPair() === "0,1", getPair());
	editing.hover = null;
	editing.selectAll();
	check("Selected notes which touch can be joined", editing.joinable.length === 1 && editing.joinable[0].notes.length === 3);
	const edge = view.toX(1 + roll.getAllNotes(state.tracks[0])[0].note.end);
	doubleClick(edge, 51);
	check("Double clicking the edge between two notes joins them", roll.getAllNotes(state.tracks[0]).length === 2 && editing.selected.length === 1, spans());
	project.undo();
	project.undo();
	project.undo();
	check("Splitting and joining can be undone", JSON.stringify(project.state) === original);
	// Deleting them cuts their clip
	const describe = () => [...project.state.clips].sort((a, b) => a.start - b.start).map((clip) => `${clip.start.toFixed(1)}-${clipEnd(clip).toFixed(1)}`).join();
	const remove = (indexes, isRipple) => {
		const notes = roll.getAllNotes(state.tracks[0]);
		editing.select(indexes.map((i) => notes[i]));
		editing.delete(isRipple);
		const result = `${describe()} (${roll.getAllNotes(state.tracks[0]).length})`;
		project.undo();
		return result;
	};
	const whole = describe();
	const removed = [remove([0], false), remove([0], true), remove([1], false)].join(" | ");
	check("Deleting notes cuts them out of their clip, and ripple deleting closes the gap", removed === "1.5-2.0 (1) | 1.0-1.5 (1) | 1.0-1.5 (1)", removed);
	editing.hover = { x: 125, y: roll.toY(50.3) };
	editing.split();
	editing.hover = null;
	const uncut = JSON.stringify(project.state);
	view.selection = idsOf(state.clips);
	editing.select([roll.getAllNotes(state.tracks[0])[1]]);
	editing.delete();
	check("Both sides of a deleted note stay selected, so neither becomes a ghost", project.state.clips.length === 2 && roll.getAllNotes(state.tracks[0]).length === 2, roll.getAllNotes(state.tracks[0]).length);
	project.undo();
	view.selection = new Set();
	studio.area = "notes";
	studio.editing = Object.assign(Object.create(ClipEditing.prototype), { studio, project, input: studio.input, copied: null });
	studio.pianoRoll = roll;
	roll.editing = editing;
	const pickUp = (indexes, run) => {
		const notes = roll.getAllNotes(state.tracks[0]);
		editing.select(indexes.map((i) => notes[i]));
		run();
		const { clips, rows } = studio.editing.copied;
		return `${clips.map((clip) => `${clip.start.toFixed(1)}-${clipEnd(clip).toFixed(1)} from ${clip.offset.toFixed(1)}`).sort().join()} on ${rows.join()}`;
	};
	const copied = [pickUp([1], () => studio.editing.copy()), pickUp([0, 2], () => studio.editing.copy())].join(" | ");
	check("Notes are copied as clips", copied === "1.2-1.5 from 0.2 on 0 | 1.0-1.2 from 0.0,1.5-2.0 from 0.5 on 0,0" && JSON.stringify(project.state) === uncut, copied);
	const taken = [() => studio.editing.cut(), () => studio.editing.rippleCut()].map((run) => {
		const result = `${pickUp([1], run)}, leaving ${describe()}`;
		project.undo();
		return result;
	}).join(" | ");
	check("Cutting notes copies and deletes them", taken === "1.2-1.5 from 0.2 on 0, leaving 1.0-1.2,1.5-2.0 | 1.2-1.5 from 0.2 on 0, leaving 1.0-1.2,1.2-1.7", taken);
	const lastCopied = studio.editing.copied;
	editing.clear();
	studio.editing.cut();
	check("Nothing is cut without selected notes, even if a clip is selected", studio.editing.copied === lastCopied && JSON.stringify(project.state) === uncut);
	studio.editing.duplicate();
	check("Nothing is duplicated without selected notes, even if a clip is selected", !studio.editing.canDuplicate && JSON.stringify(project.state) === uncut);
	const showChosen = () => editing.selected.map(({ clip, note }) => `${fromRecordingTime(clip, note.start).toFixed(1)}-${fromRecordingTime(clip, note.end).toFixed(1)}`).join();
	const repeat = (times, isRipple, selectClips) => {
		const saved = JSON.stringify(project.state);
		selectClips();
		editing.select([roll.getAllNotes(state.tracks[0])[1]]);
		for (let i = 0; i < times; i++) studio.editing.duplicate(isRipple);
		const result = `${describe()} with ${showChosen()}, ${studio.area}, ${view.selection.size}`;
		for (let i = 0; i < times; i++) project.undo();
		const isSame = JSON.stringify(project.state) === saved;
		Object.assign(view, { selection: new Set(), range: null, isRangeSelected: false });
		return isSame ? result : "Not undone";
	};
	const selectNone = () => {};
	const selectClips = () => { view.selection = idsOf(project.state.clips); };
	const [once, again, clipsToo] = [repeat(1, false, selectNone), repeat(2, false, selectNone), repeat(1, false, selectClips)];
	check("Duplicating notes puts them after the last one, and selects them", once === "1.0-2.0,1.5-1.8 with 1.5-1.8, notes, 0", once);
	check("Doing it again carries on from there", again === "1.0-2.0,1.5-1.8,1.8-2.0 with 1.8-2.0, notes, 0", again);
	check("The copies don't become ghosts if clips were selected", clipsToo === "1.0-2.0,1.5-1.8 with 1.5-1.8, notes, 2", clipsToo);
	const madeRoom = repeat(1, true, selectClips);
	check("Ripple duplicating notes makes room for them", madeRoom === "1.0-1.5,1.5-1.8,1.8-2.3 with 1.5-1.8, notes, 3", madeRoom);
	const fromRange = repeat(1, false, () => {
		selectClips();
		Object.assign(view, { range: { top: 0, bottom: 0, start: 1, end: 1.5 }, isRangeSelected: true });
		studio.select = (ids) => Object.assign(view, { selection: ids, isRangeSelected: false });
	});
	studio.select = (ids) => { view.selection = ids; };
	check("Nor if time was selected", fromRange === clipsToo, fromRange);
	studio.input.overwrites = true;
	const replaced = repeat(1, false, selectClips);
	studio.input.overwrites = false;
	check("With Overwrite on they replace what they land on", replaced === "1.0-1.5,1.5-1.8,1.8-2.0 with 1.5-1.8, notes, 3", replaced);
	editing.clear();
	const inner = [remove([1], false), remove([1], true), remove([0, 2], true)].join(" | ");
	check("Only the selected notes of a clip are deleted", inner === "1.0-1.2,1.5-2.0 (2) | 1.0-1.2,1.2-1.7 (2) | 1.0-1.3 (1)", inner);
	project.undo();
	check("Deleting notes is one undo", describe() === whole && JSON.stringify(project.state) === original);
	editing.clear();
	check("Nothing is deleted without selected notes", !editing.canDelete);
	view.playhead = 1.25;
	editing.select([roll.getAllNotes(state.tracks[0])[0]]);
	check("Without the mouse, notes are split at the playhead", editing.cut !== null && isClose(editing.cut.cuts[0].time, 0.25));
	view.playhead = 0.5;
	check("The playhead has to be inside a note to split it", editing.cut === null);
	editing.clear();
	view.playhead = 1.1;
	check("Notes at the playhead can be split without selecting them", editing.cut !== null && isClose(editing.cut.cuts[0].time, 0.1));
	check("They can be joined too", getPair() === "0,1", getPair());
	editing.split();
	check("Joining after splitting at the playhead puts the note back", getPair() === "0,1", getPair());
	project.undo();
	project.change((state) => { state.clips[0].notes = [{ start: 0, end: 1, shift: 1, drift: 0, center: toNoteFrequency(52) }]; });
	check("Part of a note which was flat is still level with its line", pitches() === "52.0,52.0", pitches());
	project.undo();
	studio.input.chosenTool = "drift";
	const last = () => roll.getAllNotes(state.tracks[0]).at(-1).note;
	const number = () => toNumber(last().pitch);
	const height = number();
	drag([170, height], [170, height - 2.5]); // 40 pixels
	check("The drift tool changes the drift of a note, not its pitch", isClose(last().drift, 0.6) && isClose(number(), height) && last().shift !== 1, last().drift);
	editing.move(at(170, height - 20));
	check("Dragging past flat turns the drift upside down", isClose(last().drift, -2.2) && isClose(number(), height), last().drift);
	const furthest = [-200, 200].map((rows) => {
		editing.move(at(170, height + rows));
		return last().drift;
	}).join();
	check("Drift goes up to 1000% either way", furthest === "-10,10", furthest);
	editing.move(at(170, height - 6.25)); // 100 pixels
	check("Notes can be dragged to exactly flat", last().drift === 0, last().drift);
	editing.release();
	studio.input.chosenTool = "select";
	editing.step(1);
	check("Moving a note keeps its drift", last().drift === 0 && isClose(number(), height + 1));
	editing.step(-1);
	studio.input.chosenTool = "drift";
	doubleClick(170, height);
	const isBack = last().drift === 1;
	doubleClick(170, height);
	check("Double clicking with the drift tool puts a flat note back, or makes it flat", isBack && last().drift === 0);
	doubleClick(170, height);
	drag([170, height], [170, height - 2.5]);
	editing.release();
	const partly = last().drift;
	doubleClick(170, height);
	check("A note which was only partly flattened becomes flat", isClose(partly, 0.6) && last().drift === 0, `${partly} to ${last().drift}`);
	studio.input.chosenTool = "select";
	const beforeFlattening = project.state;
	const flattenClick = (keys) => {
		for (let i = 0; i < 2; i++) {
			editing.press(at(170, height, keys));
			editing.release();
		}
		editing.doubleClick(at(170, height, keys));
		return last().drift;
	};
	const altClicks = [flattenClick({ altKey: true }), flattenClick({ altKey: true })];
	check("Alt+double click flattens notes or puts them back with the select tool", altClicks.join() === "1,0" && isClose(number(), height), altClicks.join());
	editing.clear();
	editing.hover = null;
	const beforeKeys = project.state;
	editing.flattenChosen();
	editing.snapChosen();
	check("The keys for flattening and snapping do nothing without a note", project.state === beforeKeys && !editing.canTune);
	editing.hover = { x: 170, y: roll.toY(height) };
	editing.flattenChosen();
	const byKey = [last().drift];
	editing.hover = null;
	editing.flattenChosen();
	byKey.push(last().drift);
	check("The key for flattening uses the note under the mouse, then the selected one", byKey.join() === "1,0" && editing.selected.length === 1, byKey.join());
	editing.snapChosen();
	check("The key for snapping keeps a note flat", last().drift === 0 && isClose(number(), Math.round(number())), number());
	while (project.state !== beforeFlattening) project.undo();
	studio.input.chosenTool = "drift";
	editing.reset();
	// Several at once
	const drifts = () => roll.editable.flatMap((track) => roll.getAllNotes(track)).map(({ note }) => note.drift.toFixed(2)).join();
	const clickTwice = (x, number, shakes) => {
		for (const shake of shakes) {
			editing.press(at(x, number));
			editing.move(at(x, number - shake / roll.rowHeight));
			editing.release();
		}
		editing.doubleClick(at(x, number));
		return drifts();
	};
	const [low] = roll.getAllNotes(state.tracks[0]).map(({ note }) => toNumber(note.pitch));
	editing.selectAll();
	const shaken = [[0, 0], [0, 0], [4, 0], [0, 4], [0, 4], [-4, -4], [4, 4]].map((shakes) => clickTwice(120, low, shakes)).join(" | ");
	check("Double clicking changes every selected note, even if the mouse moves slightly", shaken === ["0.00,0.00", "1.00,1.00", "0.00,0.00", "1.00,1.00", "0.00,0.00", "1.00,1.00", "0.00,0.00"].join(" | "), shaken);
	const undos = project.undoStack.length;
	clickTwice(120, low, [4, 4]);
	check("Moving slightly isn't another undo", project.undoStack.length === undos + 1);
	const pulled = clickTwice(120, low, [0, 30]);
	check("A click and then a drag isn't a double click", pulled === "0.70,1.00", pulled);
	project.undo();
	const between = view.toX(1 + roll.getAllNotes(state.tracks[0])[0].note.end);
	editing.selectAll();
	const atEdge = clickTwice(between - 1, low, [0, 0]);
	check("Double clicking several selected notes where two meet changes all of them", atEdge === "0.00,0.00", atEdge);
	clickTwice(between - 1, low, [0, 0]);
	editing.select([roll.getAllNotes(state.tracks[0])[0]]);
	const joinedThere = clickTwice(between - 1, low, [0, 0]);
	check("With only one selected it still joins them", joinedThere === "1.00", joinedThere);
	project.undo();
	// Clips on both tracks are selected, and pressing a note brings its track to the front
	project.change((state) => { state.clips.push({ ...structuredClone(state.clips[0]), id: 1000, track: addTrack(state).id, start: 2.5 }); });
	const activate = studio.activateTrack;
	studio.activateTrack = (id) => { view.activeTrack = id; };
	view.selection = idsOf(project.state.clips);
	editing.selectAll();
	const onBoth = [clickTwice(270, low, [0, 0]), clickTwice(270, low, [0, 0])].join(" | ");
	check("Notes on several tracks all change, whichever is double clicked", onBoth === "0.00,0.00,0.00,0.00 | 1.00,1.00,1.00,1.00" && view.activeTrack === project.state.tracks[1].id, onBoth);
	editing.press(at(270, low));
	editing.release();
	view.selection = new Set(); // Selected notes keep their tracks without the clips
	const whileWaiting = roll.editable.length;
	editing.stopLingering();
	check("After a single click only its track can be changed", whileWaiting === 2 && roll.editable.length === 1);
	studio.activateTrack = activate;
	Object.assign(view, { activeTrack: state.tracks[0].id, selection: new Set() });
	project.undo();
	project.undo();
	project.undo();
	editing.selectAll();
	editing.reset();
	check("Resetting a note also resets its drift", last().drift === 1 && last().shift === 1);
	// The glide tool
	studio.input.chosenTool = "glide";
	const { glides } = editing;
	const getLength = () => Math.round(glides.shown[0].length * 1000);
	const untouched = JSON.stringify(project.state);
	const getEdge = () => {
		const { left, right, top, bottom } = glides.shown[0];
		return { button: 0, pointerId: 1, clientX: (left + right) / 2, clientY: (top + bottom) / 2 };
	};
	const edgePoint = getEdge();
	const shortest = getLength();
	editing.clear();
	editing.move(edgePoint);
	check("Glides light up under the mouse", glides.lit !== null && glides.shown.length === 1, glides.shown.length);
	editing.press(edgePoint);
	editing.move({ ...edgePoint, clientY: edgePoint.clientY - 50 });
	const longer = getLength();
	editing.release();
	check("Dragging a glide up makes it longer", Math.abs(longer - shortest - 100) <= 1 && editing.selected.length === 0, `${shortest} to ${longer}`);
	editing.press(edgePoint);
	editing.move({ ...edgePoint, clientY: edgePoint.clientY + 500 });
	check("Dragging it down makes it instant, but never shorter", getLength() === 0);
	editing.cancel();
	check("Cancelling puts a glide back", getLength() === longer, getLength());
	project.undo();
	check("Changing a glide is one undo", JSON.stringify(project.state) === untouched);
	const press = () => {
		for (let i = 0; i < 2; i++) {
			editing.press(edgePoint);
			editing.release();
		}
		editing.doubleClick(edgePoint);
		return getLength();
	};
	const pressedTwice = [press(), press()].join();
	check("Double clicking a glide makes it instant, or puts it back", pressedTwice === `0,${shortest}` && JSON.stringify(project.state) === untouched && roll.getAllNotes(state.tracks[0]).length === 2, pressedTwice);
	editing.selectAll();
	drag([120, toNumber(roll.getAllNotes(state.tracks[0])[0].note.pitch)], [120, toNumber(roll.getAllNotes(state.tracks[0])[0].note.pitch) + 2.5]); // 40 pixels
	editing.release();
	check("Dragging selected notes changes the glides between them, not their pitch", Math.abs(getLength() - shortest - 80) <= 1 && editing.selected.every(({ note }) => note.shift === 1 && note.drift === 1), getLength());
	editing.reset();
	check("Resetting notes also resets their glides", JSON.stringify(project.state) === untouched);
	editing.stopLingering();
	// Splitting one gives another glide
	editing.hover = { x: 125, y: roll.toY(toNumber(roll.getAllNotes(state.tracks[0])[0].note.pitch)) };
	studio.input.chosenTool = "select";
	editing.split();
	studio.input.chosenTool = "glide";
	editing.selectAll();
	const getLengths = () => glides.selected.map(({ length }) => length * 1000);
	const beforeBoth = getLengths();
	const firstNumber = toNumber(roll.getAllNotes(state.tracks[0])[0].note.pitch);
	drag([110, firstNumber], [110, firstNumber + 1.25]); // 20 pixels
	editing.release();
	const added = getLengths().map((length, i) => Math.round(length - beforeBoth[i]));
	check("Every selected glide gets longer by the same time", added.join() === "40,40", added.join());
	project.undo();
	project.undo();
	check("A clip without words remembers its notes", roll.getClipNotes(project.state.clips[0]) === roll.getClipNotes(project.state.clips[0]));
	studio.input.chosenTool = "select";
	editing.move(edgePoint);
	check("Other tools ignore glides", glides.find({ x: edgePoint.clientX, y: edgePoint.clientY }) === null);
	editing.clear();
	check("Deselecting leaves nothing to move", !editing.canStep && clip.notes === undefined);
	// Between two clips it's how long they fade into each other for. The first is from the second note, and the other way around
	studio.input.chosenTool = "glide";
	const place = (start, edit = () => {}) => {
		const state = createState();
		addTrack(state);
		const group = addGroup(state, "Voice", { audio: "a" }, 1);
		Object.assign(addClip(state, group, state.tracks[0].id, 1), { offset: 0.6, duration: 0.3 });
		Object.assign(addClip(state, group, state.tracks[0].id, start), { offset: 0.1, duration: 0.3 });
		edit(state.clips);
		project.open(state);
		view.activeTrack = state.tracks[0].id;
		editing.checkTab();
		editing.clear();
	};
	const getSpan = () => glides.shown.map(({ start, end }) => `${start.toFixed(3)}-${end.toFixed(3)}`).join();
	const dragEdge = (pixels) => {
		const point = getEdge();
		editing.press(point);
		editing.move({ ...point, clientY: point.clientY - pixels });
		editing.release();
		return getSpan();
	};
	const getClips = () => project.state.clips.map((clip) => `${clip.start.toFixed(3)}-${clipEnd(clip).toFixed(3)}`).join();
	place(1.2);
	const overlapped = [getSpan(), dragEdge(20), getClips(), dragEdge(-45), getClips()].join(" ");
	check("The glide tool changes how long overlapping clips fade for", overlapped === "1.200-1.300 1.180-1.320 1.000-1.320,1.180-1.500 1.225-1.275 1.000-1.275,1.225-1.500", overlapped);
	const meeting = [dragEdge(-500), getClips(), dragEdge(20), getClips()].join(" ");
	check("Clips which stop overlapping meet in the middle, and can fade again", meeting === "1.250-1.250 1.000-1.250,1.250-1.500 1.230-1.270 1.000-1.250,1.250-1.500" && findFades(project.state).length === 1, meeting);
	project.undo();
	project.undo();
	check("Each drag of a crossfade is one undo", getSpan() === "1.225-1.275", getSpan());
	place(1.2);
	const most = dragEdge(5000);
	check("Crossfades stop when a clip has no more to use", most === "1.100-1.400", most);
	place(1.3, (clips) => clips.forEach((clip) => { clip.sentence = 9; }));
	const pressBetween = () => {
		const point = getEdge();
		editing.pressed = [];
		editing.doubleClick(point);
		return getSpan();
	};
	const usual = project.state;
	const joined = [getSpan(), pressBetween(), findFades(project.state).length, pressBetween(), JSON.stringify(project.state) === JSON.stringify(usual)].join(" ");
	check("Double clicking a crossfade in a sentence turns it off, or puts it back", joined === "1.285-1.315 1.300-1.300 0 1.285-1.315 true", joined);
	place(1.3);
	const unfaded = [getSpan(), pressBetween(), pressBetween()].join(" ");
	check("Clips which don't usually fade can be too", unfaded === "1.300-1.300 1.285-1.315 1.300-1.300", unfaded);
	pressBetween();
	editing.selectAll();
	editing.reset();
	const keptFade = getSpan();
	glides.reset(glides.selected);
	check("Only resetting glides removes crossfades, not resetting the pitch of notes", keptFade === "1.285-1.315" && getSpan() === "1.300-1.300", keptFade);
	editing.selectAll();
	const [{ x: noteX, number: noteNumber }] = roll.getAllNotes(project.state.tracks[0]).map(({ note }) => ({ x: 110, number: toNumber(note.pitch) }));
	drag([noteX, noteNumber], [noteX, noteNumber + 1.25]); // 20 pixels
	editing.release();
	check("Dragging selected notes changes crossfades beside them", getSpan() === "1.280-1.320", getSpan());
	// Dragging either side
	const dragSide = (side, pixels) => {
		const { left, right, top, bottom } = glides.shown[0];
		const point = { button: 0, pointerId: 1, clientX: side === "left" ? left : right, clientY: (top + bottom) / 2 };
		editing.press(point);
		editing.move({ ...point, clientX: point.clientX + pixels });
		editing.release();
		return getSpan();
	};
	place(1.2);
	const sides = [dragSide("left", 4), dragSide("left", -500), dragSide("right", -3), getClips(), dragSide("right", 500), dragSide("left", 500), getClips()].join(" ");
	check("Dragging a side of a crossfade only moves that one", sides === "1.240-1.300 1.100-1.300 1.100-1.270 1.000-1.270,1.100-1.500 1.100-1.400 1.400-1.400 1.000-1.400,1.400-1.500", sides);
	place(1.3);
	const joinSides = [dragEdge(30), dragSide("left", -3), dragSide("right", -500), dragSide("left", 500), getClips()].join(" ");
	check("Sides of crossfades between clips which touch stop where they meet", joinSides === "1.270-1.330 1.240-1.330 1.240-1.300 1.300-1.300 1.000-1.300,1.300-1.600", joinSides);
	for (const reversed of [false, true]) {
		place(1.2, (clips) => {
			clips.pop();
			Object.assign(clips[0], { offset: 0, duration: 1, reversed: reversed });
		});
		const getSides = () => [glides.shown[0].left, glides.shown[0].right];
		dragEdge(30); // Wide enough to have sides
		const old = getSides();
		dragSide("left", -5);
		const wider = getSides();
		dragSide("right", 5);
		const widest = getSides();
		const differences = [wider[0] - old[0], wider[1] - old[1], widest[0] - wider[0], widest[1] - wider[1]].map((value) => Math.round(value)).join();
		check(`Dragging a side of a glide only moves that one${reversed ? ", even if it's reversed" : ""}`, differences === "-5,0,0,5", differences);
		dragEdge(-5);
		const centred = getSides();
		check("Its length then changes around where it is", isClose(centred[0] + centred[1], widest[0] + widest[1]), centred.join());
	}
	// Two apart which each have a glide inside, and a third which isn't selected
	const placeSeveral = (edit = () => {}) => {
		place(3, (clips) => {
			for (const clip of clips) Object.assign(clip, { offset: 0, duration: 1 });
			edit(clips);
		});
		const third = structuredClone(project.state);
		addClip(third, third.groups[0], third.tracks[0].id, 5);
		project.open(third);
		editing.checkTab();
		view.scroll = 0;
		view.selection = idsOf(project.state.clips.slice(0, 2));
	};
	const getEach = () => project.state.clips.map((clip) => {
		const { start, end } = glides.get(clip, 1);
		return [start, end].map((time) => fromRecordingTime(clip, time) - clip.start);
	});
	const getChanges = (edit) => {
		const before = getEach();
		edit();
		return getEach().map((place, i) => place.map((time, j) => Math.round((time - before[i][j]) * 1000)).join(" ")).join();
	};
	const selectionBefore = view.selection;
	const getNotes = (...range) => roll.getAllNotes(project.state.tracks[0]).slice(...range);
	placeSeveral();
	editing.clear();
	const withClips = getChanges(() => dragEdge(20));
	check("Selecting clips doesn't make more glides change", withClips.split(",").filter((change) => change === "-20 20").length === 1 && withClips.split(",").filter((change) => change === "0 0").length === 2, withClips);
	project.undo();
	view.range = { top: 0, bottom: 0, start: 0, end: 10 };
	view.isRangeSelected = true;
	const inRange = getChanges(() => dragEdge(20));
	check("Nor does selecting time", view.isRangeActive && inRange === withClips, inRange);
	view.range = null;
	view.isRangeSelected = false;
	project.undo();
	placeSeveral();
	editing.select(getNotes(0, 4));
	const together = getChanges(() => dragEdge(20));
	check("Dragging a glide changes those of every selected note", together === "-20 20,-20 20,0 0", together);
	project.undo();
	placeSeveral((clips) => {
		clips[1].reversed = true;
	});
	editing.select(getNotes(0, 4));
	dragEdge(30);
	const leftSides = getChanges(() => dragSide("left", -4));
	check("Dragging a side does too, even if one is reversed", leftSides.split(",").map((list) => list.split(" ").filter((value) => value !== "0").length).join() === "1,1,0" && (leftSides.match(/-40/g) || []).length === 2, leftSides);
	placeSeveral();
	editing.select(getNotes(0, 4));
	const instantPoint = getEdge();
	editing.pressed = [];
	editing.doubleClick(instantPoint);
	const instant = project.state.clips.map((clip) => glides.get(clip, 1).length < 1e-6).join();
	editing.pressed = [];
	editing.doubleClick(instantPoint);
	check("Double clicking one changes them all, and puts them back", instant === "true,true,false" && project.state.clips.every((clip) => !clip.notes), instant);
	// The glide in front is the second one
	view.selection = idsOf(project.state.clips);
	editing.select(getNotes(2, 4));
	const onlyNotes = getChanges(() => dragEdge(20));
	check("Only the glides of selected notes change, even if more clips are selected", onlyNotes === "0 0,-20 20,0 0", onlyNotes);
	editing.select(getNotes(0, 2));
	const notBeside = getChanges(() => dragEdge(20));
	check("A glide which isn't beside them changes by itself", notBeside === "0 0,-20 20,0 0", notBeside);
	// Crossfades which share a clip limit each other
	place(1.2, (clips) => clips.push({ ...clips[0], id: 99, start: 1.4 }));
	view.selection = idsOf(project.state.clips);
	editing.selectAll();
	const pairBefore = getSpan();
	const pairAfter = dragEdge(10);
	const fadesAfter = findCrossfades(project.state);
	check("Crossfades between selected notes change together", pairBefore === "1.200-1.300,1.400-1.500" && pairAfter === "1.190-1.310,1.390-1.510", `${pairBefore} ${pairAfter}`);
	dragEdge(500);
	const grown = findCrossfades(project.state);
	check("They never grow into each other", fadesAfter.length === 2 && grown.length === 2 && grown[0].end <= grown[1].start + 1e-9, grown.map(({ start, end }) => `${start}-${end}`).join());
	view.selection = selectionBefore;
	// All of a long crossfade can be pressed, even if the notes in it are short
	const wide = glides.place({ first: { pitch: 100 }, second: { pitch: 120 } }, [1, 2], 150, [3, 3]);
	check("Long glides beside short notes can be pressed anywhere", wide.from <= wide.left && wide.to >= wide.right && [wide.left, 150, wide.right].map((x) => glides.findSide(wide, x)).join() === "left,,right");
	place(1.3, ([first, second]) => Object.assign(second, { offset: first.offset + first.duration, duration: 0.1 }));
	check("Clips which were only split have no glide between them", glides.shown.length === 0, getSpan());
	checkSplittingSeveral({ project, view, studio, roll, editing });
}

// K and J with several selected notes. The notes of each clip meet halfway through it
function checkSplittingSeveral({ project, view, studio, roll, editing }) {
	studio.input.chosenTool = "select";
	studio.area = "notes";
	studio.pianoRoll = roll;
	studio.editing = Object.assign(Object.create(ClipEditing.prototype), { studio, project, view, input: {} });
	const place = (edit = () => {}) => {
		const state = createState();
		addTrack(state);
		addTrack(state);
		const group = addGroup(state, "Voice", { audio: "a" }, 1);
		for (const { id } of state.tracks) addClip(state, group, id, 1);
		edit(state);
		project.open(state);
		view.activeTrack = state.tracks[0].id;
		view.selection = idsOf(state.clips);
		view.playhead = 0;
		editing.checkTab();
		editing.hover = null;
		editing.selectAll();
	};
	const describe = () => project.state.tracks.map((track) => {
		const clips = project.state.clips.filter((clip) => clip.track === track.id);
		return clips.map((clip) => roll.getHeardNotes(clip).length).join("+");
	}).join();
	const getTotal = () => `${describe()} ${editing.selected.length}`;
	place();
	view.playhead = 1.25;
	editing.split();
	const once = getTotal();
	const undos = project.undoStack.length;
	editing.split();
	check("K splits every selected note at the playhead, then separates them all", once === "3,3 6" && undos === 1 && getTotal() === "1+2,1+2 6" && findContinued(project.state).size === 0, `${once} ${getTotal()}`);
	editing.join();
	const rejoined = `${getTotal()} ${findContinued(project.state).size}`;
	check("J joins every selected clip, along with the notes inside them", rejoined.startsWith("1+1,1+1 4"), rejoined);
	place();
	editing.hover = { x: 125, y: roll.toY(50.3) };
	editing.split();
	const atMouse = getTotal();
	editing.join();
	check("K over a selected note splits the others too, and J puts them all back", atMouse === "3,3 6" && getTotal() === "2,2 4", `${atMouse} ${getTotal()}`);
	editing.select([roll.getAllNotes(project.state.tracks[1])[0]]);
	editing.split();
	check("K over a note which isn't selected only splits that one", describe() === "3,2" || describe() === "2,3", describe());
	// The first clip was already split at the playhead, and the second wasn't
	place((state) => splitClips(state, idsOf(state.clips.slice(0, 1)), 1.25));
	view.playhead = 1.25;
	editing.split();
	check("Clips and notes at the same time are split together, as one undo", getTotal() === "1+2,3 6" && findContinued(project.state).size === 0 && project.undoStack.length === 1, `${getTotal()} ${project.undoStack.length}`);
	// A dotted line inside the first note, with everything selected
	place((state) => {
		state.tracks.pop();
		state.clips.pop();
		splitClips(state, idsOf(state.clips), 1.25);
	});
	editing.join();
	check("J merges the clips and joins the notes at once", getTotal() === "1 1" && project.state.clips.length === 1 && project.undoStack.length === 1, getTotal());
	// The same word twice in a row mustn't merge, even though the notes have the same index
	place((state) => {
		addClip(state, state.groups[0], state.tracks[0].id, 2);
		state.tracks.pop();
		state.clips.splice(1, 1);
		editBoundaries(state, idsOf(state.clips), "join");
	});
	editing.join();
	check("Clips which don't carry on keep their own notes", project.state.clips.length === 2 && describe() === "1+1", describe());
	place((state) => splitClips(state, idsOf(state.clips.slice(1)), 1.25));
	editing.select(roll.getAllNotes(project.state.tracks[0]));
	view.playhead = 1.25;
	editing.join();
	check("J uses selected notes before a cut at the playhead", describe() === "1,1+2", describe());
}

function checkDetection() {
	const part = changeDetection([], { method: "yin" }, 1, 2, 5);
	check("Pitch detection can change for part of a recording", part.length === 3 && part[1].start === 1 && part[1].end === 2 && part[1].settings.method === "yin" && part[2].settings.method === "pyin" && part[2].end === 5);
	check("Resetting pitch detection leaves nothing to save", changeDetection(part, detectionDefaults, 0, Infinity, 5).length === 0);
	const [pushed] = changeDetection([], { minPitch: 500 }, 0, Infinity, 5);
	const [lowered] = changeDetection([pushed], { maxPitch: 90 }, 0, Infinity, 5);
	check("The lowest and highest pitch push each other", pushed.settings.maxPitch === 750 && lowered.settings.minPitch === 60 && lowered.settings.maxPitch === 90);
	const broken = [{ start: 0, end: 1, settings: { ...detectionDefaults, method: "guess" } }];
	// Opening sessions which use the same audio. What's already loaded is only replaced if it has no changes
	const library = new Library(new OfflineAudioContext(1, 1, RATE));
	const file = library.addAudio("Voice.wav", new Blob(), new AudioBuffer({ length: 5 * RATE, sampleRate: RATE }));
	file.isListed = true;
	const tab = createFileTab(library.getSource(file), undefined, file);
	const studio = { library: library, project: null, view: {}, files: { markUnsaved() {} }, fileGroups: { apply() {} }, tabs: { getFileTabs: () => [tab], getProject: (tab) => new Project(tab.session) } };
	studio.pitch = Object.assign(Object.create(PitchDetection.prototype), { studio: studio });
	const saving = Object.assign(Object.create(Saving.prototype), { studio: studio, library: library });
	const open = (detection) => saving.addSessionFiles(createState(), new Map([["a", { kind: "audio", path: "Voice.wav", duration: 5, detection: detection }]]));
	const added = open(part);
	check("Opening a session brings its pitch detection", !added.isChanged && areSameDetection(file.detection, part) && !library.isEditUnsaved(file) && tab.session.state.detection === file.detection && tab.session.undoStack.length === 1);
	check("Opening the same session again changes nothing", !open(structuredClone(part)).isChanged && tab.session.undoStack.length === 1);
	const clash = open(changeDetection([], { method: "dio" }, 0, 5, 5));
	check("Pitch detection which is already loaded is kept", clash.isChanged && clash.different.join() === "Voice.wav" && areSameDetection(file.detection, part));

	check("Impossible pitch detection is refused", isDetection(part) && isDetection([]) && !isDetection(broken) && !isDetection([part[0], part[2]]) && !isDetection([{ start: 0, end: 1 }].map((item) => ({ ...item, settings: { method: "yin" } }))));
}

async function checkCrossfades() {
	const place = (...clips) => {
		const state = createState();
		const group = addGroup(state, "Voice", { audio: "audio1" }, 10);
		addTrack(state);
		addTrack(state);
		for (const [start, duration, track = 0] of clips) addClip(state, group, state.tracks[track].id, start).duration = duration;
		return state;
	};
	const describe = (state) => findFades(state).map(({ first, second, start, end }) => `${state.clips.indexOf(first)}-${state.clips.indexOf(second)} ${start}-${end}`).join();
	check("Overlapping clips fade into each other", describe(place([0, 3], [2, 3])) === "0-1 2-3" && describe(place([2, 3], [0, 3])) === "1-0 2-3");
	check("Clips which touch, or are on different tracks, don't", describe(place([0, 2], [2, 3], [1, 3, 1])) === "");
	check("A clip inside another one plays on top", describe(place([0, 5], [1, 2], [4, 3])) === "0-2 4-5" && describe(place([0, 2], [0, 3])) === "");
	check("Only two clips fade at once", describe(place([0, 4], [1, 5], [2, 6])) === "0-1 1-3,1-2 3-6", describe(place([0, 4], [1, 5], [2, 6])));
	const silenced = place([0, 3], [2, 3]);
	silenced.clips[1].volume = -40;
	check("Silent clips don't fade others", describe(silenced) === "");
	const powers = [0, 0.3, 1].flatMap((match) => [0.1, 0.5, 0.8].map((progress) => {
		const [a, b] = getGains(progress, getNaturalMiddle(match), match);
		return a * a + b * b + 2 * match * a * b;
	}));
	const steps = Array.from({ length: 101 }, (_, i) => i / 100);
	check("Fades are flat for half of their length at the highest and lowest", steps.every((step) => step > 0.5 || (getGains(step, 1)[0] === 1 && isClose(getGains(step, 0)[1], 0))) && getGains(0.75, 1)[0] < 0.9);
	check("Fades never go back up, and have no corners in the middle", [0, 0.1, 0.5, 0.6, 0.9, 1].every((middle) => {
		const falls = steps.map((step) => getGains(step, middle)[0]);
		const slopes = falls.slice(1).map((fall, i) => fall - falls[i]);
		return slopes.every((slope) => slope < 1e-9) && Math.abs(slopes[50] - slopes[49]) < 0.002;
	}));
	check("Fades keep the same power, however alike the clips are", powers.every((power) => Math.abs(power - 1) < 0.03) && isClose(getGains(0.5, 0.3)[0], 0.3) && getGains(0, 0.5).join() === "1,0" && getGains(1, 0.5).join() === "0,1");

	const dots = [0, 0.1, 0.3, 0.5, 0.71, 0.9, 1];
	check("Moving the dot never changes the total of two clips", dots.every((middle) => [0, 0.3, 1].every((match) => isClose(getGains(0.5, middle, match)[1], middle) && steps.every((step) => {
		const [a, b] = getGains(step, middle, match);
		return isClose(a * a + b * b + 2 * match * a * b, 1) && (match < 1 || isClose(a + b, 1));
	}))));
	check("Both clips only ever fade one way, without corners", dots.every((middle) => [0, 0.3, 1].every((match) => [0, 1].every((side) => {
		const slopes = steps.slice(1).map((step, i) => (getGains(step, middle, match)[side] - getGains(steps[i], middle, match)[side]) * (side ? 1 : -1));
		return slopes.every((slope) => slope > -1e-9) && Math.abs(slopes[50] - slopes[49]) < 0.004;
	}))));

	const voice = Float32Array.from([...createVowel(1.5, () => 120), ...createVowel(1.5, () => 165)]);
	const createBuffer = (samples) => {
		const buffer = new AudioBuffer({ length: samples.length, sampleRate: RATE });
		buffer.copyToChannel(samples, 0);
		return buffer;
	};
	const file = { name: "Voice", kind: "audio", status: "ready", buffer: createBuffer(voice), blob: {}, duration: 3 };
	const library = { get: () => file, isMissing: () => false };
	const voices = new VoiceWorker();
	library.shifter = new Shifter(library, voices);
	library.crossfades = new Crossfades(library, voices);
	library.pitchLines = new PitchLines(voices);
	const { signal } = new AbortController();
	const play = async (state) => {
		if (findRuns(state).size > 0) await library.shifter.prepare(state, signal);
		await library.crossfades.prepare(state, signal);
		const context = new OfflineAudioContext(1, 3 * RATE, RATE);
		scheduleClips(context, state, library, 0, 0);
		return (await context.startRendering()).getChannelData(0);
	};
	const getLevels = (samples, from, to) => {
		const levels = [];
		for (let start = from; start < to; start += 0.03) levels.push(Math.sqrt(samples.subarray(Math.round(start * RATE), Math.round((start + 0.03) * RATE)).reduce((total, value) => total + value * value, 0)));
		return levels;
	};
	const overlap = (offsets, starts, duration = 1) => {
		const state = place(...starts.map((start) => [start, duration]));
		state.groups[0].duration = 3;
		state.clips.forEach((clip, i) => { clip.offset = offsets[i]; });
		return state;
	};
	const untouched = await play(overlap([0.2, 1], [0.2, 1]));
	check("Overlapping the same part of a recording sounds the same as not cutting it", largestDifference(untouched.subarray(Math.round(0.2 * RATE), 2 * RATE), voice, Math.round(0.2 * RATE)) < 1e-5, largestDifference(untouched.subarray(Math.round(0.2 * RATE), 2 * RATE), voice, Math.round(0.2 * RATE)));
	const adjusted = [];
	for (const middle of [0, 0.25, 0.8, 1]) {
		const state = overlap([0.2, 1], [0.2, 1]);
		moveFade(state, state.clips[0].id, false, 0.9);
		setFadeMiddle(state, state.clips[1].id, true, middle);
		adjusted.push(largestDifference((await play(state)).subarray(Math.round(0.2 * RATE), Math.round(1.9 * RATE)), voice, Math.round(0.2 * RATE)));
	}
	check("It still does after changing the fade", Math.max(...adjusted) < 1e-5, adjusted.join(", "));
	const turned = overlap([0.5, 0.2], [0.2, 0.9]);
	turned.clips.forEach((clip) => { clip.reversed = true; });
	turned.clips[0].offset = 1;
	turned.clips[1].offset = 0.3;
	const backwards = await play(turned);
	const mirrored = voice.slice().reverse();
	check("Reversed clips do too", largestDifference(backwards.subarray(Math.round(0.2 * RATE), Math.round(1.9 * RATE)), mirrored, Math.round(3 * RATE) - Math.round(2.2 * RATE) + Math.round(0.2 * RATE)) < 2e-2, largestDifference(backwards.subarray(Math.round(0.2 * RATE), Math.round(1.9 * RATE)), mirrored, Math.round(3 * RATE) - Math.round(2.2 * RATE) + Math.round(0.2 * RATE)));

	// Clips in a sentence touch instead
	const say = (state) => {
		state.clips.forEach((clip) => { clip.sentence = 99; });
		return state;
	};
	const spans = (state) => findFades(state).map(({ start, end }) => `${start.toFixed(3)}-${end.toFixed(3)}`).join();
	const touching = say(overlap([0.2, 1.7], [0, 1]));
	check("A sentence has automatic timing joins", isJoined(...touching.clips));
	const manual = overlap([0.2, 1.7], [0, 1]);
	editBoundaries(manual, idsOf(manual.clips), "join");
	check("Manual joins get the same crossfade", spans(manual) === "0.985-1.015");
	editBoundaries(manual, idsOf(manual.clips), "separate");
	check("Separating removes the crossfade", !isJoined(...manual.clips) && spans(manual) === "", spans(manual));
	editBoundaries(manual, idsOf(manual.clips), "join");
	check("Joining again brings back the usual crossfade", spans(manual) === "0.985-1.015", spans(manual));
	const spokenApart = new Project(createSession(say(overlap([0.2, 1.7], [0, 1]))));
	spokenApart.change((state) => Object.assign(state.clips[0], { tail: 0.1, fadeIn: 0.05 }) && Object.assign(state.clips[1], { lead: 0.2, fadeInMiddle: 0.3, fadeOut: 0.05 }));
	const fadesBefore = JSON.stringify(findFades(spokenApart.state));
	spokenApart.change((state) => editBoundaries(state, idsOf(state.clips), "separate"));
	const [apartFirst, apartSecond] = spokenApart.state.clips;
	check("Separating a sentence forgets changes to the crossfade, but keeps the outer fades", spans(spokenApart.state) === "0.000-0.050,1.950-2.000" &&
		[apartFirst.tail, apartSecond.lead, apartSecond.fadeInMiddle].every((value) => value === undefined), spans(spokenApart.state));
	spokenApart.undo();
	check("Undoing puts the changed crossfade back", JSON.stringify(findFades(spokenApart.state)) === fadesBefore);
	spokenApart.redo();
	spokenApart.change((state) => moveFade(state, state.clips[1].id, true, 1.1));
	check("Separated clips can still be given a crossfade by dragging", spans(spokenApart.state).includes("1.000-1.100"), spans(spokenApart.state));
	check("Clips which touch in a sentence fade where they meet", spans(touching) === "0.985-1.015" && findFades(overlap([0.2, 1.7], [0, 1])).length === 0, spans(touching));
	check("Carrying on in the same recording isn't a join", spans(say(overlap([0.2, 1.2], [0, 1]))) === "");
	check("Joins only use sound which is there", spans(say(overlap([1.995, 1], [0, 1]))) === "0.995-1.005" && spans(say(overlap([0.2, 0], [0, 1]))) === "");
	check("Joins never meet in a short clip", spans(say(overlap([0.2, 1.7, 0.9], [0, 0.02, 0.04], 0.02))) === "0.010-0.030,0.030-0.050", spans(say(overlap([0.2, 1.7, 0.9], [0, 0.02, 0.04], 0.02))));
	const spoken = await play(touching);
	const cut = await play(overlap([0.2, 1.7], [0, 1]));
	const isUntouched = [[0, 0.984], [1.016, 2]].every(([from, to]) => largestDifference(spoken.subarray(Math.round(from * RATE), Math.round(to * RATE)), cut, Math.round(from * RATE)) < 1e-6);
	check("Nothing else in the sentence changes", isUntouched && largestDifference(spoken, cut, 0) > 0.01);
	const moved = say(overlap([0.2, 1.7], [0, 1]));
	shiftPitch(moved, idsOf(moved.clips), 1.3);
	stretchClips(moved, idsOf(moved.clips), 1.2);
	moved.clips[1].reversed = true;
	const [early, later] = moved.clips.map((clip) => findRuns(moved).get(clip.id));
	check("Shifted clips are made with enough to join", isClose(early.start, 0.2) && isClose(early.end, 1.2 + 0.015 / 1.2) && isClose(later.at, 1.2 - 0.015) && isClose(later.start, 1.7) && isClose(later.end, 2.7 + 0.015 / 1.2), JSON.stringify([early, later].map(({ start, end, at }) => [start, end, at])));
	const louder = getLevels(await play(moved), 1.05, 1.35);
	check("Their joins can be heard", Math.min(...louder) > Math.max(...louder) * 0.6, `${Math.min(...louder).toFixed(2)} to ${Math.max(...louder).toFixed(2)}`);
	for (const end of [0.995, 1.5]) {
		const part = [];
		for await (const chunk of renderAudio(planAudio(touching, library, { start: 0, end: end, rate: RATE, outputRate: RATE, isFloat: true, mode: "left", quality: "sinc16" }), library, signal)) part.push(chunk);
		const samples = new Float32Array(await new Blob(part.slice(1)).arrayBuffer());
		check(`Exporting until ${end} seconds keeps the join`, largestDifference(samples, spoken, 0) < 1e-6, largestDifference(samples, spoken, 0));
	}

	// Joining and separating clips which overlap
	const places = (state) => state.clips.map((clip) => `${clip.start.toFixed(3)}-${clipEnd(clip).toFixed(3)}`).join();
	const faded = overlap([0.2, 1.7], [0, 0.7]);
	const fadedBefore = await play(faded);
	setFadeMiddle(faded, faded.clips[1].id, true, 0.3);
	const bentBefore = await play(faded);
	editBoundaries(faded, idsOf(faded.clips), "join");
	check("Joining an overlap makes the clips touch in the middle, and keeps the crossfade", places(faded) === "0.000-0.850,0.850-1.700" && isJoined(...faded.clips) && spans(faded) === "0.700-1.000", `${places(faded)} ${spans(faded)}`);
	const bentAfter = await play(faded);
	check("Joining an overlap sounds the same", largestDifference(bentAfter, bentBefore, 0) < 1e-5 && largestDifference(bentBefore, fadedBefore, 0) > 0.01, largestDifference(bentAfter, bentBefore, 0));
	editBoundaries(faded, idsOf(faded.clips), "join");
	check("Joined overlaps of unrelated sound don't merge", faded.clips.length === 2 && isJoined(...faded.clips));
	check("Joined overlaps can be saved", new Project(createSession(faded)).state.clips[0].tail === faded.clips[0].tail && isClose(faded.clips[0].tail, 0.15));
	editBoundaries(faded, idsOf(faded.clips), "separate");
	check("Separating them afterwards removes the crossfade", places(faded) === "0.000-0.850,0.850-1.700" && !isJoined(...faded.clips) && spans(faded) === "", spans(faded));
	for (const [time, wanted] of [[undefined, "0.000-0.850,0.850-1.700"], [0.8, "0.000-0.800,0.800-1.700"], [5, "0.000-1.000,1.000-1.700"]]) {
		const parted = overlap([0.2, 1.7], [0, 0.7]);
		editBoundaries(parted, idsOf(parted.clips), "separate", { time });
		check(`Separating an overlap at ${time} cuts it there`, places(parted) === wanted && !isJoined(...parted.clips) && spans(parted) === "", `${places(parted)} ${spans(parted)}`);
	}
	const same = overlap([0.2, 0.9], [0, 0.7]);
	editBoundaries(same, idsOf(same.clips), "join");
	const sameCount = same.clips.length;
	editBoundaries(same, idsOf(same.clips), "join");
	check("Overlapping halves of a recording join, then merge", sameCount === 2 && places(same) === "0.000-1.700" && isClose(same.clips[0].offset, 0.2), places(same));
	const several = overlap([0.2, 1.7, 0.5], [0, 0.5, 0.9]);
	editBoundaries(several, idsOf(several.clips), "join");
	check("Three overlapping clips join in order", places(several) === "0.000-0.750,0.750-1.200,1.200-1.900" && isJoined(several.clips[0], several.clips[1]) && isJoined(several.clips[1], several.clips[2]), places(several));
	const inner = overlap([0.2, 1.7], [0, 0.3]);
	inner.clips[1].duration = 0.2;
	editBoundaries(inner, idsOf(inner.clips), "join");
	check("A clip inside another can't be joined to it", places(inner) === "0.000-1.000,0.300-0.500" && !inner.clips[0].joinOut, places(inner));
	for (const extra of [0, 0.02]) {
		const tied = overlap([0.2, 1.7, 0.2, 1.7], [0, 0.7, 0, 0.7]);
		tied.tracks.push({ ...tied.tracks[0], id: tied.nextId++ });
		tied.clips.slice(2).forEach((clip) => { clip.track = tied.tracks.at(-1).id; });
		tied.clips[2].duration += extra;
		linkClips(tied, idsOf([tied.clips[0], tied.clips[2]]));
		linkClips(tied, idsOf([tied.clips[1], tied.clips[3]]));
		editBoundaries(tied, idsOf(tied.clips.slice(0, 2)), "join");
		check(`Linked clips join on both tracks${extra ? ", even if one is longer" : ""}`, places(tied) === "0.000-0.850,0.850-1.700,0.000-0.850,0.850-1.700" && isJoined(tied.clips[2], tied.clips[3]), places(tied));
	}
	const lonely = overlap([0.2, 1.7, 0.2], [0, 0.7, 0]);
	lonely.tracks.push({ ...lonely.tracks[0], id: lonely.nextId++ });
	lonely.clips[2].track = lonely.tracks.at(-1).id;
	linkClips(lonely, idsOf([lonely.clips[0], lonely.clips[2]]));
	editBoundaries(lonely, idsOf(lonely.clips.slice(0, 2)), "separate");
	check("A linked clip with nothing to join is trimmed to match", places(lonely) === "0.000-0.850,0.850-1.700,0.000-0.850", places(lonely));

	// Changing them
	const change = (state, edit) => {
		const edited = structuredClone(state);
		edit(edited, edited.clips);
		return edited;
	};
	const crossing = overlap([0.2, 1.7], [0, 0.7]);
	const corner = change(crossing, (state, [first]) => moveFade(state, first.id, false, 0.5));
	check("Moving the corner of a crossfade trims the other clip", spans(corner) === "0.500-1.000" && isClose(corner.clips[1].start, 0.5) && isClose(corner.clips[1].offset, 1.5) && corner.clips[0].duration === 1);
	check("Both corners work, and stop where the clips no longer overlap", spans(change(crossing, (state, [, second]) => moveFade(state, second.id, true, 1.2))) === "0.700-1.200" && spans(change(crossing, (state, [, second]) => moveFade(state, second.id, true, 0))) === "");
	const beside = overlap([0.2, 1.7], [0, 1]);
	const opened = change(beside, (state, [first]) => moveFade(state, first.id, false, 0.8));
	check("Clips which touch can be faded without moving them", spans(opened) === "0.800-1.000" && opened.clips[1].start === 1 && spans(change(opened, (state, [, second]) => moveFade(state, second.id, true, 1.1))) === "0.800-1.100");
	check("A join in a sentence can be made longer, turned off and reset", spans(change(touching, (state, [first]) => moveFade(state, first.id, false, 0.9))) === "0.900-1.015" &&
		spans(change(touching, (state, [first, second]) => { moveFade(state, first.id, false, 1); moveFade(state, second.id, true, 1); })) === "" &&
		spans(change(touching, (state, [first]) => { moveFade(state, first.id, false, 0.9); resetFade(state, first.id, false); })) === "0.985-1.015");
	// How long they are by default, which sentences and words can change
	const talk = (settings, ...words) => change(overlap([0.2, 1.7, 0.9], [0, 1, 2]), (state) => {
		state.sentences = [{ id: 99, settings: settings, words: words.map((settings, i) => ({ settings: settings, parts: [{ id: i + 1 }] })) }];
		state.clips.forEach((clip, i) => Object.assign(clip, { sentence: 99, parts: [i + 1] }));
	});
	check("Sentences can change how long their joins are", spans(talk({}, {}, {}, {})) === "0.985-1.015,1.985-2.015" && spans(talk({ fade: 0.1 }, {}, {}, {})) === "0.950-1.050,1.950-2.050" && spans(talk({ fade: 0 }, {}, {}, {})) === "");
	check("Words can change the joins on both sides", spans(talk({}, {}, { fade: 0.1 }, {})) === "0.950-1.050,1.950-2.050" && spans(talk({}, {}, { fade: 0.1 }, { fade: 0 })) === "0.950-1.050" && spans(talk({}, { fade: 0.1 }, {}, {})) === "0.950-1.050,1.985-2.015");
	check("Joins changed by hand keep their length", spans(change(talk({ fade: 0.1 }, {}, {}, {}), (state, [first]) => moveFade(state, first.id, false, 0.9))) === "0.900-1.050,1.950-2.050");
	const alone = change(overlap([0.2], [0]), (state, [clip]) => { moveFade(state, clip.id, true, 0.3); moveFade(state, clip.id, false, 0.1); });
	check("A clip can fade in and out by itself, without them meeting", spans(alone) === "0.000-0.300,0.300-1.000", spans(alone));
	const quiet = await play(alone);
	const dry = await play(overlap([0.2], [0]));
	const middleAt = Math.round(0.15 * RATE);
	check("Fading in is halfway up in the middle", Math.abs(quiet[middleAt] - dry[middleAt] * 0.5) < 1e-4 && Math.abs(quiet[0]) < 1e-6 && Math.abs(quiet[RATE - 1]) < 1e-5);
	const bent = change(alone, (state, [clip]) => setFadeMiddle(state, clip.id, true, 0.8));
	check("The middle moves up and down, and can be reset", Math.abs((await play(bent))[middleAt] - dry[middleAt] * 0.8) < 1e-4 && change(bent, (state, [clip]) => setFadeMiddle(state, clip.id, true)).clips[0].fadeInMiddle === undefined && change(crossing, (state, [first]) => setFadeMiddle(state, first.id, false, 2)).clips[1].fadeInMiddle === 1);
	const halves = change(bent, (state) => splitClips(state, idsOf(state.clips), 0.5)).clips;
	check("Splitting a clip leaves its fades on the outside", isClose(halves[0].fadeIn, 0.3) && halves[0].fadeOut === undefined && halves[1].fadeIn === undefined && halves[1].fadeInMiddle === undefined && isClose(halves[1].fadeOut, 0.9), JSON.stringify(halves.map(({ fadeIn, fadeOut }) => [fadeIn, fadeOut])));

	// Softening the ends of clips
	const soften = async (state, isOn = true) => {
		library.softensCuts = isOn;
		const samples = await play(state);
		library.softensCuts = false;
		return samples;
	};
	const single = overlap([0.2], [0.5]);
	const [popping, soft] = [await soften(single, false), await soften(single)];
	const tiny = Math.round(0.003 * RATE);
	const [cutStart, cutEnd] = [0.5 * RATE, 1.5 * RATE];
	check("Cuts start and end quietly", Math.abs(soft[cutStart]) < 1e-3 && Math.abs(soft[cutEnd - 1]) < 1e-3 && soft[cutStart - 1] === 0 && soft[cutEnd] === 0);
	check("Only a tiny bit beside a cut changes", largestDifference(soft.subarray(cutStart + tiny, cutEnd - tiny), popping, cutStart + tiny) === 0 && largestDifference(soft.subarray(cutStart, cutStart + tiny), popping, cutStart) > 0);
	const inHalves = change(single, (state) => splitClips(state, idsOf(state.clips), 1));
	check("Splitting a clip changes nothing until the pieces do", largestDifference(await soften(inHalves), soft, 0) < 1e-6);
	const quieter = await soften(change(inHalves, (state, clips) => { clips[1].volume = -6; }));
	check("Pieces with different volumes are softened where they meet", Math.abs(quieter[RATE]) < 1e-3 && Math.abs(quieter[RATE - 1]) < 1e-3 && quieter[RATE - tiny - 1] === soft[RATE - tiny - 1]);
	const wholeClip = overlap([0], [0], 3);
	file.buffer = createBuffer(new Float32Array(3 * RATE).fill(0.5)); // As loud at both ends as anywhere else
	const [sharpWhole, softWhole] = [await soften(wholeClip, false), await soften(wholeClip)];
	const softReversed = await soften(change(wholeClip, (state, [clip]) => { clip.reversed = true; }));
	file.buffer = createBuffer(voice);
	const wholeEnd = 3 * RATE;
	check("The real start and end of a recording are softened too", sharpWhole[0] === 0.5 && sharpWhole[wholeEnd - 1] === 0.5 && [softWhole, softReversed].every((samples) => Math.abs(samples[0]) < 1e-3 && Math.abs(samples[wholeEnd - 1]) < 1e-3));
	check("The rest of an uncut recording isn't changed", largestDifference(softWhole.subarray(tiny, wholeEnd - tiny), sharpWhole, tiny) === 0);
	check("Crossfades aren't softened as well", largestDifference((await soften(crossing)).subarray(tiny, Math.round(1.7 * RATE) - tiny), await soften(crossing, false), tiny) === 0);
	const shortClip = await soften(overlap([0.2], [0.5], 0.002));
	check("Clips shorter than the fades still play", shortClip.some((value) => value !== 0) && shortClip.every(Number.isFinite));
	library.softensCuts = true;
	const cutChunks = [];
	for await (const chunk of renderAudio(planAudio(single, library, { start: 0, end: 3, rate: RATE, outputRate: RATE, isFloat: true, mode: "left", quality: "sinc16" }), library, signal)) cutChunks.push(chunk);
	library.softensCuts = false;
	check("Exports soften cuts too", largestDifference(new Float32Array(await new Blob(cutChunks.slice(1)).arrayBuffer()), soft, 0) < 1e-6);

	// Half a period late, and a different pitch
	const joined = overlap([0.2, 0.3 + 0.5 / 120], [0, 0.7]);
	const unready = library.crossfades.isReady(joined);
	const mix = await play(joined);
	const levels = getLevels(mix, 0.5, 1.2);
	check("Voices which were out of step don't cancel out", Math.min(...levels) > Math.max(...levels) * 0.85, `${Math.min(...levels).toFixed(2)} to ${Math.max(...levels).toFixed(2)}`);
	check("Peaks are found before they're lined up", library.crossfades.isReady(joined) && !unready);
	const view = Object.assign(Object.create(TimelineView.prototype), { project: { state: joined, isChanging: false }, library: library, recording: null, runs: findRuns(joined), edges: new Map(), matches: new Map(), mixes: new Map(), lastSounds: new Map(), scroll: 0, zoom: 0.001 });
	const [before] = findFades(joined);
	view.edges = new Map([[joined.clips[0].id, { after: before }], [joined.clips[1].id, { before: before }]]);
	const pieces = joined.clips.map((clip) => view.getWaves(clip, 0, 3000).filter(({ left, right }) => right - left > 1));
	const at = Math.round(0.85 * RATE);
	const sum = pieces.reduce((total, list) => {
		const { wave } = list.find(({ left, right }) => left <= 850 && right > 850);
		return total + wave.buffer.getChannelData(0)[Math.round(wave.toSample(at / RATE))];
	}, 0);
	check("Waveforms show both sides of a fade as they're heard", Math.abs(sum - mix[at]) < 1e-5 && pieces.every((list) => list.length === 2), `${sum.toFixed(4)} and ${mix[at].toFixed(4)}`);
	const together = joined.clips.map((clip) => view.getShownWaves(clip, 700, 1000));
	const mixed = together[0][0].wave;
	const mixStart = Math.round(0.7 * RATE);
	check("Clips which fade are drawn as one sound, which is what's heard", together.every((list) => list.length === 1 && list[0].wave.buffer === mixed.buffer) && largestDifference(mixed.buffer.getChannelData(0), mix, mixStart) < 1e-5 && mixed.marks.every((mark, i) => i === 0 || mark - mixed.marks[i - 1] > RATE / 200), `${mixed.marks.length} peaks`);
	// The dots on the waveform and the line on the piano roll
	const getDots = (clip) => [...new Set(view.getShownWaves(clip, clip.start * 1000, clipEnd(clip) * 1000).flatMap(({ wave, left, right }) => {
		const times = wave.marks ? wave.marks.map(wave.toTime) : library.pitchLines.find(file, toRecordingTime(clip, left / 1000), toRecordingTime(clip, right / 1000)).flatMap(({ times }) => times).map((time) => fromRecordingTime(clip, time));
		return times.filter((time) => time >= left / 1000 && time < right / 1000);
	}))];
	const getLine = (clip) => view.getHeardPitch(clip, file, 0, 3000, (pitch, time, { pitch: knob = 1 }) => pitch * knob);
	const findLines = async () => {
		library.pitchLines.begin();
		view.project.state.clips.forEach(getLine);
		while (library.pitchLines.wanted.length > 0) {
			library.pitchLines.search();
			await waitUntil(() => !library.pitchLines.isBusy);
			library.pitchLines.begin();
			view.project.state.clips.forEach(getLine);
		}
	};
	const followsDots = (clip) => {
		const line = getLine(clip);
		const dots = getDots(clip);
		const isSame = (a, b) => Math.abs(a - b) < 0.0003;
		const inside = line.filter(({ time }) => time > clip.start + 0.001 && time < clipEnd(clip) - 0.001);
		return dots.length > 50 && dots.filter((dot) => line.some(({ time }) => isSame(time, dot))).length >= dots.length - 2 && inside.every(({ time }) => dots.some((dot) => isSame(time, dot)));
	};
	await findLines();
	check("The pitch line goes through the dots, including in fades", joined.clips.every(followsDots));
	const spacing = getLine(joined.clips[0]).slice(1, -1).map(({ pitch }) => pitch);
	check("It's the pitch which the dots are apart", spacing.every((pitch) => pitch > 110 && pitch < 185), `${Math.min(...spacing).toFixed(1)} to ${Math.max(...spacing).toFixed(1)} Hz`);
	const describeLine = () => joined.clips.map((clip) => getLine(clip).map(({ time, pitch }) => `${time.toFixed(5)} ${pitch.toFixed(2)}`).join()).join();
	const straight = describeLine();
	const mixedFade = view.edges;
	const bentFade = { ...before, middle: 0.1 };
	view.edges = new Map([[joined.clips[0].id, { after: bentFade }], [joined.clips[1].id, { before: bentFade }]]);
	check("Changing a fade changes the line", describeLine() !== straight && joined.clips.every(followsDots));
	view.edges = mixedFade;
	const higher = change(joined, (state, [first]) => shiftPitch(state, idsOf([first]), 1.3));
	const showClips = (state) => Object.assign(view, { project: { state: state, isChanging: false }, runs: findRuns(state), edges: findEdges(findFades(state)) });
	showClips(higher);
	const getEarly = () => getLine(higher.clips[0]).filter(({ time }) => time > 0.05 && time < 0.65).map(({ pitch }) => pitch);
	const waiting = getEarly();
	const isMissing = !library.shifter.isReady(higher);
	await library.shifter.prepare(higher, signal);
	const finished = getEarly();
	check("The line already has its new pitch while the sound is being made", isMissing && waiting.length > 20 && finished.length > waiting.length && [...waiting, ...finished].every((pitch) => Math.abs(pitch / 156 - 1) < 0.02) && followsDots(higher.clips[0]), `${Math.min(...waiting, ...finished).toFixed(1)} to ${Math.max(...waiting, ...finished).toFixed(1)} Hz`);
	// The line goes from one clip to the other during a fade, even before either sound is ready
	const readLine = (clip) => getLine(clip).filter(({ time }) => time > 0.6 && time < 1.1);
	const getWorst = (a, b) => Math.max(...a.map(({ time, pitch }) => {
		const i = b.findIndex((other) => other.time >= time);
		if (i < 1) return 0;
		const [before, after] = [b[i - 1], b[i]];
		return Math.abs(12 * Math.log2(pitch / (before.pitch + (after.pitch - before.pitch) * (time - before.time) / (after.time - before.time))));
	}));
	const settledLine = readLine(higher.clips[0]);
	const raise = (pitch) => change(joined, (state, [first]) => shiftPitch(state, idsOf([first]), pitch));
	const nearly = raise(1.31);
	showClips(nearly);
	const isWaiting = !library.shifter.isReady(nearly);
	const midLines = nearly.clips.map(readLine);
	await library.shifter.prepare(nearly, signal);
	const madeLine = readLine(nearly.clips[0]);
	const offBy = midLines.map((line) => getWorst(line, madeLine));
	check("The line keeps gliding through a fade while the sound is being made", isWaiting && settledLine.length > 20 && midLines.every((line) => line.length > 20) && offBy.every((worst) => worst < 1), `off by ${offBy.map((worst) => worst.toFixed(2)).join()} semitones`);
	const unmade = raise(1.6);
	showClips(unmade);
	view.lastSounds.clear();
	const guessed = unmade.clips.map(readLine);
	await library.shifter.prepare(unmade, signal);
	const offByAlone = guessed.map((line) => getWorst(line, readLine(unmade.clips[0])));
	check("It does without an earlier sound too", guessed.every((line) => line.length > 20) && offByAlone.every((worst) => worst < 1.5), `off by ${offByAlone.map((worst) => worst.toFixed(2)).join()} semitones`);
	// Peaks from a sound can be right beside those from the recording, which are in other places
	const spliced = Object.assign(Object.create(Object.getPrototypeOf(view)), { zoom: 0.001, edges: new Map(), findHeardPeaks: () => [0, 0.01, 0.02, 0.0209, 0.0309, 0.0409].map((time, i) => ({ time: time, ...(i < 3 ? { pitch: 100, period: 0.01 } : {}) })) });
	const splicedLine = spliced.getHeardPitch({ id: 1 }, file, 0, 100);
	check("Peaks from the recording don't change the pitch of those from a sound", splicedLine.length === 6 && splicedLine.every(({ pitch }) => isClose(pitch, 100)) && splicedLine.filter(({ isStart }) => isStart).length === 1, splicedLine.map(({ pitch }) => pitch.toFixed(0)).join());
	showClips(joined);
	const turnedDown = change(joined, (state, [first, second]) => { first.volume = -6; second.volume = -6; });
	const quietMix = view.getMixedWave(findFades(turnedDown)[0]);
	const lowered = gainFromDecibels(-6);
	check("It has the volume of each clip", quietMix.buffer !== mixed.buffer && quietMix.buffer.getChannelData(0).every((value, i) => Math.abs(value - mixed.buffer.getChannelData(0)[i] * lowered) < 1e-6));
	const [firstClip, secondClip] = joined.clips;
	const shownAt = [0.5, 0.75, 0.84, 0.86, 1.2].map((time) => joined.clips.indexOf(view.findShown(time < 0.7 ? firstClip : secondClip, time))).join();
	check("Clicking a fade finds the clip which is drawn there", shownAt === "0,0,0,1,1" && view.findShown(firstClip, 0.9) === secondClip, shownAt);
	view.project.isChanging = true;
	const showFades = (state) => {
		view.project.state = state;
		view.runs = findRuns(state);
		view.edges = findEdges(findFades(state));
		return findFades(state)[0];
	};
	const { crossfades } = library;
	const { lines } = crossfades;
	crossfades.update(joined);
	crossfades.update(joined, true);
	const wasStill = lines.wanted.length === 0 && !lines.isBusy;
	const dragged = change(joined, (state, [first]) => moveFade(state, first.id, false, 0.6));
	crossfades.update(dragged, true);
	await waitUntil(() => !lines.isBusy && lines.wanted.length === 0);
	const further = change(joined, (state, [first]) => moveFade(state, first.id, false, 0.5));
	const nextFade = showFades(further);
	const made = view.getFade(nextFade);
	const aligned = made && made.marks[0].filter((mark) => made.marks[1].some((other) => Math.abs(other - mark) < 1)).length;
	check("Peaks line up while dragging a fade, and are found before it gets there", wasStill && aligned > 20, `${aligned} peaks`);
	view.project.isChanging = false;
	const exact = view.getFade(nextFade);
	view.project.isChanging = true;
	const roughness = largestDifference(made.sounds[0].getChannelData(0), exact.sounds[0].getChannelData(0), 0);
	check("They're drawn roughly until it's let go of, and look the same", exact !== made && made.marks.join() === exact.marks.join() && roughness > 0 && roughness < 0.05 && view.getFade(nextFade).sounds[0] === exact.sounds[0], `Largest difference ${roughness}`);
	const bending = change(further, (state, [first]) => setFadeMiddle(state, first.id, false, 0.3));
	check("They do while dragging its dot", Boolean(view.getFade(showFades(bending))) && isClose(view.getMiddle(findFades(bending)[0]), 0.3));
	const tuned = change(joined, (state, [first]) => shiftPitch(state, idsOf([first]), 1.2));
	showFades(tuned);
	await library.shifter.prepare(tuned, signal);
	view.getLastWave(tuned.clips[0]);
	const trimmed = change(tuned, (state, [, second]) => moveFade(state, second.id, true, 0.9));
	const trimmedFade = showFades(trimmed);
	const lastMade = view.getFade(trimmedFade);
	const isBehind = library.shifter.find(view.runs.get(trimmed.clips[0].id)) === null;
	await library.shifter.prepare(trimmed, signal);
	const nowMade = view.getFade(trimmedFade);
	const late = lastMade && largestDifference(lastMade.sounds[0].getChannelData(0).subarray(0, Math.round(0.1 * RATE)), nowMade.sounds[0].getChannelData(0), 0);
	check("Shifted clips use their last sound until the new one is made", isBehind && lastMade && lastMade.marks[0].length > 5 && late < 0.05, `Largest difference ${late}`);
	const raised = change(joined, (state) => shiftFormants(state, idsOf(state.clips), 1.5));
	const raisedFade = showFades(raised);
	await library.shifter.prepare(raised, signal);
	const { marks: raisedMarks, reaches: raisedReaches } = view.getFade(raisedFade);
	const shares = raisedReaches.flatMap((list, side) => list.slice(1, -1).map(([, right], i) => right / (raisedMarks[side][i + 2] - raisedMarks[side][i + 1])));
	check("Windows are as narrow inside fades as outside them", raisedReaches.every((list, side) => list.length === raisedMarks[side].length) && shares.length > 10 && shares.every((share) => Math.abs(share - 2 / 3) < 0.08) &&
		view.getMixedWave(raisedFade).reaches.length === view.getMixedWave(raisedFade).marks.length, `${Math.min(...shares).toFixed(2)} to ${Math.max(...shares).toFixed(2)}`);
	library.crossfades.update(joined);
	showFades(joined);
	view.getFade = () => null;
	const held = view.getWaves(joined.clips[0], 0, 1000).find(({ getVolume }) => getVolume);
	const unmixed = view.getShownWaves(joined.clips[0], 700, 850);
	check("Until they can be mixed, both are still drawn together", unmixed.length === 1 && unmixed[0].others.length === 1 && unmixed[0].others[0].getVolume(1) === 1);
	delete view.getFade;
	check("They still fade if the peaks aren't ready", held && isClose(held.getVolume(0.7), 1) && isClose(held.getVolume(1), 0) && held.wave.buffer === file.buffer);

	// Two copies of a flat note, with the second moved down. This is from a session where the line forked as the fade began, and jumped at both ends
	const flat = async (overlapped, shift) => {
		const state = overlap([0.2, 0.2], [0, 0.73 - overlapped], 0.73);
		state.clips.forEach((clip, i) => { clip.notes = [{ start: 0, end: 1.4, shift: i === 0 ? 1 : shift, drift: 0, center: 120 }]; });
		showClips(state);
		view.project.isChanging = false;
		await play(state);
		const lines = state.clips.map(getLine);
		const { start, end } = findFades(state)[0];
		const inside = lines.map((line) => line.filter(({ time }) => time >= start && time < end));
		const isSame = inside[0].length > 5 && inside[0].length === inside[1].length && inside[0].every(({ time, pitch }, i) => isClose(time, inside[1][i].time) && isClose(pitch, inside[1][i].pitch));
		const numbers = lines[0].filter(({ time }) => time > start - 0.05 && time < end + 0.05).map(({ pitch }) => toNumber(pitch));
		return { isSame: isSame, jump: Math.max(...numbers.slice(1).map((number, i) => Math.abs(number - numbers[i]))), past: Math.max(Math.max(...numbers) - toNumber(120), toNumber(120 * shift) - Math.min(...numbers)) };
	};
	const flats = [];
	for (const overlapped of [0.17, 0.174, 0.178, 0.181, 0.185]) flats.push(await flat(overlapped, 0.7937005259840997));
	check("Both clips of a fade have exactly the same pitch line", flats.every(({ isSame }) => isSame));
	check("The pitch never jumps or goes past either note in a fade", flats.every(({ jump, past }) => jump < 0.7 && past < 0.1), flats.map(({ jump, past }) => `${jump.toFixed(2)} and ${past.toFixed(2)} semitones`).join(", "));

	// From 120 to 165 Hz
	const glide = async (middle) => {
		const state = overlap([0.2, 1.7], [0, 0.7]);
		if (middle !== undefined) setFadeMiddle(state, state.clips[1].id, true, middle);
		const mix = await play(state);
		const [fade] = findFades(state);
		const runs = findRuns(state);
		const sounds = state.clips.map((clip) => getClipSound(clip, null, file.buffer, RATE));
		const { marks: [marks], match } = crossfades.make(state, fade, runs, sounds, RATE, library.shifter.interpolation);
		const errors = marks.slice(3, -3).map((mark, i) => {
			const position = (mark + marks[i + 4]) / 2 / RATE / (fade.end - fade.start);
			const [a, b] = getGains(position, middle ?? getNaturalMiddle(match), match);
			return Math.abs(RATE / (marks[i + 4] - mark) / (120 + 45 * b / (a + b)) - 1);
		});
		const halfway = marks.findIndex((mark) => mark > 0.15 * RATE);
		return { pitch: RATE / (marks[halfway] - marks[halfway - 1]), error: Math.max(...errors), levels: getLevels(mix, 0.5, 1.2) };
	};
	const glides = [];
	for (const middle of [0.05, undefined, 0.95]) glides.push(await glide(middle));
	check("The spacing of peaks follows the fade", glides.every(({ error }) => error < 0.03) && glides[0].pitch < 128 && Math.abs(glides[1].pitch - 142.5) < 4 && glides[2].pitch > 157, glides.map(({ pitch, error }) => `${pitch.toFixed(1)} Hz halfway, off by ${(error * 100).toFixed(1)}%`).join(", "));
	check("It stays as loud wherever the dot is", glides.every(({ levels }) => Math.min(...levels) > Math.max(...levels) * 0.75), glides.map(({ levels }) => (Math.min(...levels) / Math.max(...levels)).toFixed(2)).join(", "));

	const shifted = overlap([0.2, 1.7], [0, 0.7]);
	shiftPitch(shifted, idsOf([shifted.clips[0]]), 1.2);
	const plain = await play(shifted);
	const volumes = getLevels(plain, 0.5, 1.2);
	check("Shifted clips fade too", Math.min(...volumes) > Math.max(...volumes) * 0.75, `${Math.min(...volumes).toFixed(2)} to ${Math.max(...volumes).toFixed(2)}`);
	const plan = planAudio(shifted, library, { start: 0, end: 3, rate: RATE, outputRate: RATE, isFloat: true, mode: "left", quality: "sinc16" });
	const fresh = { get: library.get };
	fresh.shifter = new Shifter(fresh, voices);
	fresh.crossfades = new Crossfades(fresh, voices);
	fresh.crossfades.lines = library.crossfades.lines; // Shared in the editor too. Searching again can move peaks by a tiny amount
	const chunks = [];
	for await (const chunk of renderAudio(plan, fresh, signal)) chunks.push(chunk);
	const exported = new Float32Array(await new Blob(chunks.slice(1)).arrayBuffer());
	check("Exports have the same fades as playback", exported.length === plain.length && largestDifference(exported, plain, 0) < 1e-5, largestDifference(exported, plain, 0));

	file.buffer = createBuffer(createNoise(3 * RATE));
	file.blob = {};
	file.detection = [];
	const noise = getLevels(await play(overlap([0, 1.5], [0, 0.5])), 0, 1.47);
	check("Noise stays as loud through a fade", Math.min(...noise) > Math.max(...noise) * 0.85, `${Math.min(...noise).toFixed(2)} to ${Math.max(...noise).toFixed(2)}`);
}

async function checkShifting() {
	const voice = createVowel(3, () => 150);
	const buffer = new AudioBuffer({ length: voice.length, sampleRate: RATE });
	buffer.copyToChannel(Float32Array.from(voice), 0);
	const file = { name: "Voice", buffer: buffer, blob: {} };
	const library = { get: () => file, isMissing: () => false };
	const voices = new VoiceWorker();
	library.shifter = new Shifter(library, voices);
	const problems = [];
	library.shifter.onProblem = (file, problem) => problems.push(problem);
	const state = createState();
	addTrack(state);
	addClip(state, addGroup(state, "Voice", { audio: "audio1" }, 3), state.tracks[0].id, 0.5);
	check("Unchanged clips aren't processed", findRuns(state).size === 0);
	stretchClips(state, idsOf(state.clips), 2);
	shiftPitch(state, idsOf(state.clips), 1.5);
	const render = async (state) => {
		await library.shifter.prepare(state, new AbortController().signal);
		const context = new OfflineAudioContext(1, 7 * RATE, RATE);
		scheduleClips(context, state, library, 0, 0);
		return (await context.startRendering()).getChannelData(0);
	};
	check("It knows what still has to be made", !library.shifter.isReady(state) && library.shifter.countReady(state) === 0);
	const view = Object.assign(Object.create(TimelineView.prototype), { project: { state }, library: library, recording: null, runs: findRuns(state), edges: new Map(), matches: new Map(), mixes: new Map(), lastSounds: new Map(), scroll: 0, zoom: 0.01 });
	const early = view.getWave(state.clips[0]);
	const whole = await render(state);
	const ready = view.getWave(state.clips[0]);
	view.getWaves(state.clips[0], 0, 2000); // This remembers it
	ready.peaks.read(ready.toSample(3), ready.toSample(3.1));
	const loudest = whole.slice(3 * RATE, 3.1 * RATE).reduce((most, value) => Math.max(most, value), 0);
	check("Waveforms show the recording until the shifted sound is ready", early.buffer === buffer && isClose(early.toSample(2.5), RATE) && isClose(early.toTime(RATE), 2.5));
	check("Waveforms then show what's heard", ready.buffer !== buffer && Math.abs(ready.peaks.high - loudest) < 0.01 && Math.abs(ready.buffer.getChannelData(0)[Math.round(ready.toSample(3))] - whole[3 * RATE]) < 1e-6 && isClose(ready.toTime(ready.toSample(3)), 3), `${ready.peaks.high.toFixed(3)} and ${loudest.toFixed(3)}`);
	// Changing it again, before the new sound is ready
	const isSame = (wave, time, old) => isClose(wave.toTime(wave.toSample(time)), time) && Math.abs(wave.toSample(time) - ready.toSample(old)) < 1e-3;
	const edit = (change) => {
		const edited = structuredClone(state);
		change(edited, edited.clips[0]);
		Object.assign(view, { project: { state: edited, isChanging: true }, runs: findRuns(edited) });
		return view.getWaves(edited.clips[0], 0, 2000);
	};
	const pitched = edit((edited) => shiftPitch(edited, idsOf(edited.clips), 1.7)).find(({ wave }) => wave.buffer === ready.buffer);
	const longer = edit((edited) => stretchClips(edited, idsOf(edited.clips), 3)).find(({ wave }) => wave.buffer === ready.buffer);
	check("Changing a clip again shows its last sound until the new one is ready", pitched && isSame(pitched.wave, 3, 3) && longer && isSame(longer.wave, 3.5, 2.5) && longer.wave.marks === ready.marks);
	const turned = edit((edited, clip) => { clip.reversed = true; }).find(({ wave }) => wave.buffer === ready.buffer);
	check("It's turned around if the clip is reversed", turned && turned.wave.isBackwards && isSame(turned.wave, 1.5, 5.5));
	view.lastSounds.set(state.clips[0].id, [{ ...view.lastSounds.get(state.clips[0].id)[0], run: { ...findRuns(state).get(state.clips[0].id), end: 2 } }]);
	const pieces = edit((edited) => shiftPitch(edited, idsOf(edited.clips), 1.7));
	check("The recording fills in whatever the last sound didn't have", pieces.map(({ wave, left, right }) => `${wave.buffer === ready.buffer} ${Math.round(left)}-${Math.round(right)}`).join() === "false 0-50,true 50-450,false 450-2000", pieces.map(({ left, right }) => `${left}-${right}`).join());
	edit((edited) => { stretchClips(edited, idsOf(edited.clips), 1); shiftPitch(edited, idsOf(edited.clips), 1); });
	const isKept = view.lastSounds.size === 1;
	Object.assign(view.project, { isChanging: false });
	view.getWaves(view.project.state.clips[0], 0, 2000);
	check("It's forgotten once the clip is back to normal", isKept && view.lastSounds.size === 0);
	const tuned = structuredClone(state);
	Object.assign(tuned.clips[0], { stretch: undefined, pitch: undefined, duration: 3, notes: [{ start: 0, end: 1, shift: 1 }, { start: 1, end: 2, shift: 1.5 }] });
	delete tuned.clips[0].stretch;
	delete tuned.clips[0].pitch;
	await library.shifter.prepare(tuned, new AbortController().signal);
	const marks = library.shifter.getMarks(library.shifter.find(findRuns(tuned).get(tuned.clips[0].id)));
	const measure = (from, to) => {
		const inside = marks.filter((mark) => mark > from * RATE && mark < to * RATE);
		return (inside.length - 1) * RATE / (inside.at(-1) - inside[0]);
	};
	const heard = [measure(0.2, 0.9), measure(1.1, 1.9), measure(2.1, 2.8)];
	check("Only the notes which were moved sound different", [150, 225, 150].every((pitch, i) => Math.abs(heard[i] - pitch) < 1), heard.map((pitch) => pitch.toFixed(1)).join());
	const bend = createVowel(3, (time) => 150 * Math.pow(2, Math.sin(time * 5) / 4));
	const bent = { name: "Bend", buffer: new AudioBuffer({ length: bend.length, sampleRate: RATE }), blob: {} };
	bent.buffer.copyToChannel(Float32Array.from(bend), 0);
	const spread = async (notes) => {
		const { marks } = await voices.run("render", bent, 0, 3, { stretch: 1, pitch: 1, formants: 1, blend: true, window: "hann", interpolation: "linear", notes: notes });
		const found = marks.slice(1).map((mark, i) => RATE / (mark - marks[i])).filter((pitch, i) => marks[i] > 0.3 * RATE && marks[i] < 2.7 * RATE);
		return 12 * Math.log2(found.reduce((a, b) => Math.max(a, b)) / found.reduce((a, b) => Math.min(a, b)));
	};
	const spreads = [await spread(), await spread([{ start: 0, end: 3, shift: 1, drift: 0, center: 150 }]), await spread([{ start: 0, end: 3, shift: 1, drift: 2, center: 150 }])];
	check("Flat notes sound flat, and more drift spreads the pitch further", spreads[0] > 5.5 && spreads[1] < 0.3 && Math.abs(spreads[2] / spreads[0] - 2) < 0.1, spreads.map((value) => `${value.toFixed(2)} st`).join());
	const upsideDown = await spread([{ start: 0, end: 3, shift: 1, drift: -1, center: 150 }]);
	check("Upside down notes spread as far as the recording", Math.abs(upsideDown / spreads[0] - 1) < 0.1, `${upsideDown.toFixed(2)} st`);
	const extremes = [await spread([{ start: 0, end: 3, shift: 1, drift: 10, center: 150 }]), await spread([{ start: 0, end: 3, shift: 1, drift: -10, center: 150 }])];
	check("The most drift either way still makes a sound", extremes.every((value) => Number.isFinite(value) && value > spreads[2]), extremes.map((value) => `${value.toFixed(2)} st`).join());
	const saved = async (notes) => {
		const changed = structuredClone(tuned);
		changed.clips[0].notes = notes;
		return readProjectFile(new Blob([JSON.stringify({ format: "phomeme", state: changed, files: { audio1: { kind: "audio", path: "Voice.wav", duration: 3 } } })])).then(({ state }) => state.clips[0].notes.length, () => 0);
	};
	check("Sessions keep moved notes, and damaged ones aren't opened", await saved(tuned.clips[0].notes) === 2 && await saved([]) === 0 && await saved([{ start: 2, end: 1, shift: 1 }]) === 0 && await saved([{ start: 0, end: 1, shift: 99 }]) === 0 && await saved([{ start: 0, end: 1, shift: 1, drift: 0, center: 150 }]) === 1 && await saved([{ start: 0, end: 1, shift: 1, drift: 0 }]) === 0);
	const glide = { start: 0.9, end: 1.2, recordedStart: 0.95, recordedEnd: 1.05, from: 100, to: 150 };
	const savedGlides = [await saved([{ start: 0, end: 1, shift: 1 }, { start: 1, end: 2, shift: 1, glide }]), await saved([{ start: 0, end: 1, shift: 1, glide: { ...glide, end: 0.1 } }]), await saved([{ start: 0, end: 1, shift: 1, glide: null }])].join();
	check("Sessions keep glides, unless they're damaged", savedGlides === "2,0,0", savedGlides);
	const savedDrifts = [await saved([{ start: 0, end: 1, shift: 1, drift: -10, center: 150 }]), await saved([{ start: 0, end: 1, shift: 1, drift: -11, center: 150 }])].join();
	check("Sessions keep negative drift, up to the limit", savedDrifts === "1,0", savedDrifts);
	// Sounds are made during a drag, each after the clip has already changed again
	const dragged = structuredClone(state);
	const [track] = dragged.tracks;
	for (let i = 1; i < 3; i++) Object.assign(addClip(dragged, dragged.groups[0], track.id, i * 10), { duration: 1, offset: i, pitch: 1.5 });
	const made = [];
	const mover = new Shifter(library, { getSource: () => 1, run: (type, file, start, end, { pitch }) => {
		made.push(`${start.toFixed(0)}@${pitch}`);
		return new Promise((resolve) => { mover.release = () => resolve({ channels: [new Float32Array(10).fill(pitch)], marks: [] }); });
	} });
	const watching = Object.assign(Object.create(TimelineView.prototype), { project: { state: dragged, isChanging: true }, library: { ...library, shifter: mover }, recording: null, edges: new Map(), matches: new Map(), mixes: new Map(), lastSounds: new Map(), scroll: 0, zoom: 0.01 });
	const seen = [];
	for (const pitch of [2, 3, 4, 5]) {
		shiftPitch(dragged, idsOf(dragged.clips), pitch);
		mover.update(dragged);
		watching.runs = findRuns(dragged);
		dragged.clips.forEach((clip) => watching.getWaves(clip, 0, 5000));
		mover.release();
		await new Promise((resolve) => setTimeout(resolve));
		const [{ wave: shown }] = watching.getWaves(dragged.clips[0], 100, 200); // Inside the clip
		seen.push(shown.buffer.getChannelData(0)[0]);
	}
	check("Dragging skips to the latest change, and takes turns between clips", made.slice(0, 4).join() === "0@2,1@2,2@3,0@4", made.join());
	check("A sound which is finished during a drag is shown, even if it's already out of date", seen.join() === "2,2,2,4" && [...watching.lastSounds.values()].every((asked) => asked.length <= 3), seen.join());
	// Dots have to be on the peaks, so they're higher than the sound a quarter of a period away
	const isOnPeaks = ({ buffer, marks }) => {
		const samples = buffer.getChannelData(0);
		const quarter = Math.round(RATE / 225 / 4);
		const inside = marks.filter((mark) => mark > RATE / 10 && mark < samples.length - RATE / 10);
		return inside.length > 500 && inside.every((mark) => [-quarter, quarter].every((by) => Math.abs(samples[Math.round(mark)]) > Math.abs(samples[Math.round(mark) + by])));
	};
	check("Shifted clips know where their new peaks are", isOnPeaks(ready), ready.marks.length);
	// Any further would let in the peaks beside it
	const isReaching = ({ marks, reaches }) => reaches.length === marks.length && reaches.every(([left, right], i) => left > 0 && right > 0 &&
		(i === 0 || left <= marks[i] - marks[i - 1] + 1e-6) && (i === marks.length - 1 || right <= marks[i + 1] - marks[i] + 1e-6));
	check("Shifted clips know how far their windows reach", isReaching(ready), ready.reaches.length);
	check("Other windows reach the peaks beside them, unless there's a gap", [0, 1, 2, 3, 4].map((i) => String(findReach([100, 200, 310, 900, 5000], i, 1000))).join(" ") === "100,100 100,110 110,110 590,590 null",
		[0, 1, 2, 3, 4].map((i) => String(findReach([100, 200, 310, 900, 5000], i, 1000))).join(" "));
	const canvas = new OffscreenCanvas(400, 100).getContext("2d", { willReadFrequently: true });
	const countPixels = (zoom) => {
		canvas.clearRect(0, 0, 400, 100);
		Object.assign(view, { project: { state, isChanging: false }, runs: findRuns(state), scroll: 3, zoom: zoom }).drawWindows(canvas, state.clips[0], file, 0, 400, 0, 100);
		return canvas.getImageData(0, 0, 400, 100).data.filter((value, i) => i % 4 === 3 && value > 0).length;
	};
	const shown = [1 / RATE, 40 / RATE].map(countPixels);
	check("Windows are only drawn when zoomed in", shown[0] > 400 && shown[1] === 0, shown.join());
	const backwards = structuredClone(state);
	backwards.clips[0].reversed = true;
	await library.shifter.prepare(backwards, new AbortController().signal);
	check("Reversed clips do too", isOnPeaks(Object.assign(Object.create(TimelineView.prototype), { project: { state: backwards }, library: library, recording: null, runs: findRuns(backwards), edges: new Map(), matches: new Map(), mixes: new Map(), lastSounds: new Map() }).getWave(backwards.clips[0])));
	// The closest match of the sound with itself, moved by about one period
	const match = (samples, start, length) => {
		let best = 0;
		let lowest = Infinity;
		for (let lag = Math.round(RATE / 400); lag < RATE / 100; lag++) {
			let difference = 0;
			for (let i = start; i < start + length; i++) difference += Math.abs(samples[i] - samples[i + lag]);
			if (difference < lowest * 0.9) [lowest, best] = [difference, lag];
		}
		return RATE / best;
	};
	const pitch = match(whole, 3 * RATE, 4000);
	const last = whole.findLastIndex((value) => Math.abs(value) > 0.001) / RATE;
	check("Shifted clips play higher and for longer", Math.abs(pitch - 225) < 3 && last > 6.4 && last <= 6.5 && problems.length === 0 && library.shifter.isReady(state), `${pitch.toFixed(1)} Hz until ${last.toFixed(2)} s ${problems}`);
	splitClips(state, idsOf(state.clips), 2.345);
	const split = await render(state);
	check("Splitting a shifted clip can't be heard", findRuns(state).size === 2 && split.every((value, i) => Math.abs(value - whole[i]) < 1e-6));
	state.clips.forEach((clip) => clip.reversed = true);
	check("Reversed clips only join if they carry on backwards", new Set(findRuns(state).values()).size === 2);

	const mono = { start: 0, end: 7, rate: RATE, outputRate: RATE, isFloat: true, mode: "left" };
	state.clips.forEach((clip) => delete clip.reversed);
	const fresh = { get: library.get };
	fresh.shifter = new Shifter(fresh, new VoiceWorker());
	const plan = planAudio(state, { get: () => ({ ...file, status: "ready" }) }, mono);
	const chunks = [];
	for await (const chunk of renderAudio(plan, fresh, new AbortController().signal)) chunks.push(chunk);
	const exported = new Float32Array(await new Blob(chunks.slice(1)).arrayBuffer());
	const difference = exported.reduce((most, value, i) => Math.max(most, Math.abs(value - whole[i])), 0);
	check("Exporting waits for shifted clips, and matches playback", exported.length === whole.length && difference < 1e-5, difference);

	// The unchanged middle of a vowel shares its grain phase with both stretched ends.
	const varying = structuredClone(state);
	const base = varying.clips[0];
	varying.clips = [0, 1, 2].map((offset) => {
		const clip = { ...base, id: varying.nextId++, offset, start: [0.5, 1.803, 2.803][offset], duration: [1.303, 1, 0.697][offset] };
		delete clip.pitch;
		if (offset === 1) delete clip.stretch;
		else clip.stretch = clip.duration;
		return clip;
	});
	const varied = await render(varying);
	const variedRuns = findRuns(varying);
	const shared = library.shifter.find(variedRuns.values().next().value);
	check("Three stretch rates share a buffer of the right length", new Set(variedRuns.values()).size === 1 && variedRuns.size === 3 && shared.length === RATE * 3, shared.length);
	check("Playback reads continuously across both rate changes", [1.803, 2.803].every((time) => {
		const i = Math.round(time * RATE);
		return varied.subarray(i - 500, i + 500).every((value, j) => Math.abs(value - shared.getChannelData(0)[i - 500 + j - RATE / 2]) < 1e-5) && Math.abs(match(varied, i - 2000, 4000) - 150) < 3;
	}));
	const reversedRates = structuredClone(varying);
	for (const clip of reversedRates.clips) {
		clip.start = 4 - clipEnd(clip);
		clip.reversed = true;
	}
	const backwardsRates = await render(reversedRates);
	check("Reversing a run reverses the rate changes with it", backwardsRates.subarray(RATE, 3 * RATE).every((value, i) => Math.abs(value - varied[3 * RATE - 1 - i]) < 1e-5));
	const variableChunks = [];
	for await (const chunk of renderAudio(planAudio(varying, { get: () => ({ ...file, status: "ready" }) }, mono), fresh, new AbortController().signal)) variableChunks.push(chunk);
	const variableExport = new Float32Array(await new Blob(variableChunks.slice(1)).arrayBuffer());
	check("Variable stretch exports match playback", variableExport.length === varied.length && variableExport.every((value, i) => Math.abs(value - varied[i]) < 1e-5));
	const better = planAudio(state, { get: () => ({ ...file, status: "ready" }) }, { ...mono, quality: "sinc64" });
	const used = [];
	const spy = { get: library.get, shifter: { prepare: (state, signal, interpolation) => {
		used.push(interpolation);
		return library.shifter.prepare(state, signal, interpolation);
	} } };
	for await (const chunk of renderAudio(better, spy, new AbortController().signal)) chunks.push(chunk);
	const [run] = findRuns(state).values();
	check("Exports have their own interpolation", used.join() === "sinc64" && library.shifter.find(run, "sinc64") && library.shifter.find(run) !== library.shifter.find(run, "sinc64"));
	const memory = new Map();
	const storage = { getItem: (key) => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) };
	new PlaybackSettings(storage, "quality").setInterpolation("linear");
	const remembered = new PlaybackSettings(storage, "quality").interpolation;
	memory.set("quality", '{"interpolation":"magic"}');
	memory.delete("quality");
	const isSoft = new PlaybackSettings(storage, "quality").softensCuts;
	new PlaybackSettings(storage, "quality").setSoftensCuts(false);
	check("Softening cuts is on by default, and turning it off is remembered", isSoft && !new PlaybackSettings(storage, "quality").softensCuts && new PlaybackSettings(storage, "quality").interpolation === "sinc16");
	memory.set("quality", '{"interpolation":"magic"}');
	check("Playback quality is remembered, and damage is ignored", remembered === "linear" && new PlaybackSettings(storage, "quality").interpolation === "sinc16");
	const crowded = new Shifter(library, voices, 1);
	const waiting = crowded.prepare(state, new AbortController().signal, "sinc64");
	const finish = crowded.finish;
	crowded.finish = function(...details) {
		finish.apply(this, details);
		this.update(state);
	};
	check("Sounds for an export aren't forgotten before it's done", (await waiting).size === 2 && crowded.exporting.size === 0);

	const limited = new Shifter(library, voices, 1);
	await limited.prepare(state, new AbortController().signal);
	limited.update(state);
	const kept = limited.made.size;
	stretchClips(state, idsOf(state.clips), 1);
	shiftPitch(state, idsOf(state.clips), 1);
	limited.update(state);
	check("Sounds which aren't used any more are forgotten", kept === 1 && limited.made.size === 0, `${kept}, ${limited.made.size}`);

	// The other settings. Each changes the sound, and only if something else is shifted
	const sounds = structuredClone(state);
	setSoundOption(sounds, idsOf(sounds.clips), "blend", false);
	setSoundOption(sounds, idsOf(sounds.clips), "window", "triangle");
	check("Smoothing and windows do nothing to unchanged clips", findRuns(sounds).size === 0);
	shiftFormants(sounds, idsOf(sounds.clips), 1.2);
	const sound = [...findRuns(sounds).values()][0];
	check("Changing formants uses every setting", sound.formants === 1.2 && sound.blend === false && sound.window === "triangle" && sound.pitch === 1);
	const keys = new Set([library.shifter.getKey(sound), ...[["formants", 1.3], ["blend", true], ["window", "hann"]].map(([name, value]) => library.shifter.getKey({ ...sound, [name]: value })), library.shifter.getKey(sound, "linear")]);
	check("Each setting makes a new sound", keys.size === 5);
	const rough = await render(sounds);
	check("Clips with other settings can be heard", rough.some((value) => Math.abs(value) > 0.01) && problems.length === 0, problems.join());
	setSoundOption(sounds, idsOf(sounds.clips), "blend", true);
	setSoundOption(sounds, idsOf(sounds.clips), "window", "hann");
	shiftFormants(sounds, idsOf(sounds.clips), 1);
	check("The usual settings aren't saved", JSON.stringify(sounds) === JSON.stringify(state));

	// Changing how the pitch is found for part of the recording only affects clips which use it
	const shiftedPart = { ...sound, start: 0, end: 1 };
	const plain = library.shifter.getKey(shiftedPart);
	file.detection = changeDetection([], { method: "yin" }, 2, 3, 3);
	const elsewhere = library.shifter.getKey(shiftedPart);
	file.detection = changeDetection([], { method: "yin" }, 0.5, 3, 3);
	check("Changing the detection of one part keeps the sound of the others", plain === elsewhere && library.shifter.getKey(shiftedPart) !== plain);
	file.detection = [];

	const lines = new PitchLines(voices);
	const line = { ...file, duration: 3 };
	const findAll = async (start, end) => {
		for (let i = 0; i < 20; i++) {
			lines.begin();
			const found = lines.find(line, start, end);
			if (lines.wanted.length === 0) return found;
			await lines.search();
		}
		return null;
	};
	const first = await findAll(1, 1.2);
	check("The pitch line is the pitch of the voice", first.length === 1 && first[0].pitches.length > 25 && first[0].pitches.every((pitch) => Math.abs(pitch - 150) < 2), first[0].pitches.length);
	check("Only what's on screen is searched", lines.getLine(line).pieces.length === 1 && isClose(lines.getLine(line).pieces[0].end, 1.2));
	const all = await findAll(0, 9);
	const gaps = all.flatMap(({ times }) => times.slice(1).map((time, i) => time - times[i]));
	check("Pieces of the pitch line join", all.length === 1 && lines.getLine(line).pieces.length === 1 && Math.max(...gaps) < 1.6 / 150, `${all.length} pieces, longest gap ${Math.max(...gaps).toFixed(4)}`);
	const growing = new PitchLines(voices);
	const grow = async (start, end) => {
		growing.begin();
		growing.find(line, start, end);
		await growing.search();
	};
	// Dragging an edge outwards, in both directions
	for (let i = 0; i <= 100; i++) await grow(1.5 - i * 0.004, 1.7 + i * 0.004);
	const known = all[0].times.filter((time) => time >= 1.1 && time < 2.1);
	const grown = growing.find(line, 1.1, 2.1).flatMap(({ times }) => times).filter((time) => time >= 1.1 && time < 2.1);
	check("Peaks aren't lost when slightly more is shown each time", known.length > 140 && grown.length === known.length && grown.every((time, i) => Math.abs(time - known[i]) < 0.001), `${grown.length} of ${known.length}`);
	line.detection = changeDetection([], { minPitch: 200 }, 0, 3, 3);
	lines.begin();
	check("Changing the detection finds the line again", lines.find(line, 0, 1).length === 0 && lines.wanted.length === 1);

	// Playing while a clip's sound isn't ready
	const engine = { plays: 0 };
	const project = { state: state, isChanging: false, onChange() {} };
	const realContext = new OfflineAudioContext(2, 1, RATE);
	realContext.resume = () => {};
	const real = new Engine(realContext, project, library);
	real.play = (from) => {
		engine.plays++;
		return from;
	};
	real.stop = () => {};
	Engine.prototype.play.call(real, 0);
	const next = structuredClone(state);
	project.state = next;
	stretchClips(next, idsOf(next.clips), 1.25);
	real.update();
	const playsBefore = engine.plays;
	await library.shifter.prepare(next, new AbortController().signal);
	real.update();
	check("Playback carries on until a change is ready to be heard", playsBefore === 0 && engine.plays === 1, `${playsBefore}, ${engine.plays}`);
	library.shifter.interpolation = "linear";
	real.update();
	const playsWaiting = engine.plays;
	await library.shifter.prepare(next, new AbortController().signal);
	real.update();
	check("Changing the playback quality works while playing", playsWaiting === 1 && engine.plays === 2, `${playsWaiting}, ${engine.plays}`);
}

function checkSplittingAtMouse() {
	const { clips } = createExample();
	const [clip, other] = [clips[0], { ...clips[0], id: 99 }];
	const view = { playhead: clip.start + 2, selection: new Set(), findClip: (x) => x < 0 ? null : { clip: clip }, toTime: (x) => x, toRow: () => 0 };
	const input = { hover: null, isDragging: false, snapTime: (time) => Math.round(time) };
	const studio = { area: "clips", selected: [] };
	const editing = Object.assign(Object.create(ClipEditing.prototype), { studio, view, input, project: { state: { clips: [clip, other] } } });
	const describe = () => `${editing.splitPlace.time - clip.start} ${editing.splitPlace.clips.map(({ id }) => id === 99 ? "other" : "clip").join()}`;
	check("Without the mouse, clips are split at the playhead", describe() === "2 clip,other", describe());
	input.hover = { x: clip.start + 3.2, y: 0 };
	check("The clip under the mouse is split there, and it snaps", describe() === "3 clip", describe());
	studio.selected = [other];
	view.selection = new Set([99]);
	check("Selected clips are left alone if the mouse is over another", describe() === "3 clip", describe());
	studio.selected = [clip, other];
	view.selection = new Set([clip.id, 99]);
	check("Everything selected is split if the mouse is over one of them", describe() === "3 clip,other", describe());
	input.hover = { x: clip.start + 0.3, y: 0 };
	check("Close to an edge, splitting doesn't snap to it", editing.splitPlace.clips.length === 2 && isClose(editing.splitPlace.time, clip.start + 0.3));
	const halves = createExample();
	halves.clips = [halves.clips[0]];
	const [right] = splitClips(halves, idsOf(halves.clips), halves.clips[0].start + 3);
	check("Clips which meet at the playhead can be joined", findJoinableAt(halves, right.start).size === 2 && findJoinableAt(halves, right.start + 0.5).size === 0);
	studio.area = "notes";
	check("The mouse over a clip splits it even if notes were used last", !editing.splitsNotes);
	input.isDragging = true;
	check("Splitting while dragging is at the playhead", describe() === "2 clip,other", describe());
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
	scaleHeights(state.tracks, 0.5);
	const scaled = state.tracks.map(getHeight).join();
	const limits = getScaleLimits(state.tracks);
	scaleHeights(state.tracks, limits.high);
	check("Every track can be resized together, until none can go further", scaled === "58,400,58" && state.tracks.every(({ height }) => height === 800), scaled);
	for (const track of state.tracks) delete track.height;
	scaleHeights(state.tracks, 1);
	check("Not resizing them leaves nothing to save", state.tracks.every(({ height }) => height === undefined));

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

async function checkAudioExport() {
	const state = createExample();
	const samples = createNoise(6 * RATE);
	const buffer = new AudioBuffer({ numberOfChannels: 1, sampleRate: RATE, length: samples.length });
	buffer.copyToChannel(samples, 0);
	const files = new Map([["audio1", { buffer }]]);
	const options = { start: 0, end: 7, rate: RATE, outputRate: RATE, quality: "sinc64", isFloat: true };
	const clip = state.clips[0];
	clip.duration = 6;
	const render = async (changes = {}) => {
		const plan = planAudio(state, files, { ...options, ...changes });
		const chunks = [];
		for await (const chunk of renderAudio(plan, files, new AbortController().signal)) chunks.push(chunk);
		const data = await new Blob(chunks).arrayBuffer();
		if (plan.format === "wav" && data.byteLength !== plan.size) throw new Error("WAV size differs from export estimate");
		if (plan.format === "mp3") {
			const header = new Uint8Array(data, 0, 4);
			check(`MP3 header at ${plan.bitrate} kbps`, header[0] === 255 && header[1] === 251 &&
				[44100, 48000][(header[2] >> 2) & 3] === plan.outputRate &&
				[128, 160, 192, 224, 256, 320][(header[2] >> 4) - 9] === plan.bitrate);
		}
		return new OfflineAudioContext(2, 1, plan.outputRate).decodeAudioData(data);
	};
	const mix = await render();
	check("Stereo WAV keeps leading silence and exact samples across blocks", mix.numberOfChannels === 2 && mix.length === 7 * RATE &&
		[0, 1].every((i) => largestDifference(mix.getChannelData(i), samples, -RATE) === 0));
	const start = 1 + 17 / RATE;
	const end = 1 + 1001 / RATE;
	const pcm = await render({ start, end, isFloat: false });
	check("PCM export starts and stops at the selected samples", pcm.length === 984 && largestDifference(pcm.getChannelData(0), samples, 17) <= 1 / 32768);
	const converted = await render({ start: 1, outputRate: 48000 });
	const sinc = createInterpolator("sinc64", RATE / 48000);
	const seam = converted.getChannelData(0).slice(240000 - 64, 240000 + 64);
	check("Sinc export reads across render block boundaries", converted.length === 288000 && seam.every((value, i) =>
		Math.abs(value - sinc.read(samples, (240000 - 64 + i) * (RATE / 48000))) < 1e-6));
	const mp3 = await render({ format: "mp3", bitrate: 192, start: 1, outputRate: 48000 });
	check("Stereo MP3 runs across blocks and flushes the last frame", mp3.numberOfChannels === 2 &&
		mp3.duration >= 6 && mp3.duration < 6.06 && mp3.getChannelData(1).slice(250000).some((sample) => Math.abs(sample) > 0.01));
	clip.reversed = true;
	clip.pan = -100;
	const other = addClip(state, state.groups[0], state.tracks[1].id, 1);
	other.pan = 100;
	other.volume = -6;
	const stereo = await render({ start, end });
	check("Overlapping clips keep direction, gain and stereo position", largestDifference(stereo.getChannelData(0), samples.slice().reverse(), 17) < 1e-6 &&
		stereo.getChannelData(1).every((value, i) => Math.abs(value - samples[i + 17] * 10 ** (-6 / 20)) < 1e-6));
	const left = stereo.getChannelData(0);
	const right = stereo.getChannelData(1);
	for (const mode of ["left", "right", "merged"]) {
		const mono = await render({ start, end, mode });
		check(`Mono WAV (${mode}) uses the panned mix`, mono.numberOfChannels === 1 && mono.length === stereo.length &&
			mono.getChannelData(0).every((value, i) => {
				const expected = mode === "merged" ? (left[i] + right[i]) / 2 : mode === "left" ? left[i] : right[i];
				return Math.abs(value - expected) < 1e-6;
			}));
	}
	const monoMp3 = await render({ format: "mp3", bitrate: 128, start, end, mode: "left" });
	check("Short mono MP3 selection decodes", monoMp3.numberOfChannels === 1 && monoMp3.duration < 0.09 &&
		monoMp3.getChannelData(0).some((sample) => Math.abs(sample) > 0.01));
	const monoPcm = await render({ start, end, mode: "right", isFloat: false, outputRate: 48000 });
	check("Resampled mono PCM preserves the right channel", monoPcm.numberOfChannels === 1 &&
		monoPcm.getChannelData(0).every((value, i) => Math.abs(value - sinc.read(right, i * (RATE / 48000))) <= 1 / 32768));
	state.tracks[1].solo = true;
	state.tracks[1].pan = -100;
	const solo = await render({ start, end });
	check("Track solo and panning affect WAV export", [0, 1].every((i) => solo.getChannelData(i).every((value) => Math.abs(value) < 1e-6)));
	state.tracks[1].solo = false;
	state.tracks[1].muted = true;
	other.group = addGroup(state, "Missing", { audio: "missing" }, 10).id;
	files.set("missing", { name: "missing.wav", status: "missing" });
	const plan = planAudio(state, files, options);
	check("Muted missing audio is skipped", plan.files.size === 1 && plan.state.clips.length === 1);
	state.tracks[1].muted = false;
	let problem = "";
	try {
		planAudio(state, files, options);
	} catch (error) {
		problem = error.message;
	}
	check("Missing audio is reported before writing", problem.includes("missing.wav"));
	const controller = new AbortController();
	const chunks = renderAudio(plan, files, controller.signal);
	await chunks.next();
	controller.abort();
	check("A cancelled render stops before the next block", await chunks.next().then(() => false, (error) => error.name === "AbortError"));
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

	linkClips(state, idsOf(state.clips));
	difference = largestDifference(await render(state, samples, 2.5), samples, shift);
	check("Linking can't be heard", state.clips.length === 5 + 1 && state.clips.some((clip) => clip.link) && difference === 0, `Largest difference ${difference}`);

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

	// Clips are scheduled a few seconds ahead. This steps through 12 seconds, looking ahead only at the times it's given
	const wide = createTimeline();
	const [pattern] = wide.clips;
	wide.groups[0].duration = 100;
	wide.clips = Array.from({ length: 60 }, (_, i) => ({ ...pattern, id: 1000 + i, start: i * 0.2, offset: 0.1 + i % 7 * 0.1, duration: 0.15 }));
	wide.nextId = 2000;
	const sound = { get: () => ({ buffer: buffer }) };
	const wideContext = () => new OfflineAudioContext(1, RATE * 12, RATE);
	const allAtOnce = wideContext();
	scheduleClips(allAtOnce, wide, sound, 0, 0.03);
	const expected = (await allAtOnce.startRendering()).getChannelData(0);
	const step = async (times, edit = () => {}) => {
		const stepping = wideContext();
		const project = new Project();
		project.open(structuredClone(wide));
		const engine = new Engine(stepping, project, sound);
		stepping.resume = () => {};
		engine.play(0);
		engine.lookAhead = () => {}; // Its timer doesn't know how fast this renders
		const counts = [engine.playing.passes[0].clips.size];
		for (const time of times) stepping.suspend(time).then(() => {
			edit(project, time);
			Engine.prototype.lookAhead.call(engine);
			counts.push(engine.playing.passes[0].clips.size);
			OfflineAudioContext.prototype.resume.call(stepping);
		});
		const samples = (await stepping.startRendering()).getChannelData(0);
		engine.stop();
		return { samples, counts };
	};
	const steps = await step(Array.from({ length: 11 }, (_, i) => i + 1));
	check("Scheduling a few seconds ahead sounds the same as scheduling everything", largestDifference(steps.samples, expected, 0) === 0, largestDifference(steps.samples, expected, 0));
	check("Only clips which are about to play are scheduled, and finished ones are removed", steps.counts.every((count) => count <= 17) && steps.counts[0] >= 15, steps.counts.join());
	const late = await step([6]);
	const resumed = Math.round(6.01 * RATE);
	check("Clips scheduled late stay in time", late.samples.subarray(Math.round(3.5 * RATE), Math.round(5.9 * RATE)).every((value) => value === 0) && largestDifference(late.samples.subarray(resumed, Math.round(8.9 * RATE)), expected, resumed) === 0);
	const turnedDown = await step([1, 3, 5, 7, 9, 11], (project, time) => {
		if (time === 1) project.change((state) => state.clips.forEach((clip) => { clip.volume = -20; }));
	});
	const from = 2 * RATE;
	check("Clips use the volume from when they're scheduled", turnedDown.samples.subarray(from).every((value, i) => Math.abs(value - expected[from + i] * 0.1) < 1e-6));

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
	const loud = Math.pow(gainFromDecibels(LOUDEST), 2);
	check("The loudest clip on the loudest track still fits in the browser's audio", Number.isFinite(Math.fround(loud * 1000)), loud);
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

	Files.prototype.keep.call({ studio: { missing: second.search } }, [other, null, { name: "Words.json" }, { name: "Session.phomeme" }]);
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

async function checkRecent() {
	const name = "phomeme-check-recent";
	const root = await navigator.storage.getDirectory();
	const folder = await root.getDirectoryHandle(name, { create: true });
	const first = await folder.getFileHandle("one.phomeme", { create: true });
	const second = await folder.getFileHandle("two.phomeme", { create: true });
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

	const project = new Project();
	project.change((state) => { addTrack(state); });
	const mix = new MixControls(project, (state, name, edit) => { state.tracks[0][name] = edit(state.tracks[0][name]); });
	const update = () => mix.show([project.state.tracks[0].volume], [project.state.tracks[0].pan]);
	project.onChange(update);
	update();
	document.body.append(mix.element);
	const { knob, number, needle } = mix.volume;
	knob.setPointerCapture = () => {};
	const point = (type, y, x = 0, target = knob) => target.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true }));
	point("pointerdown", 0);
	for (const y of [-40, -200, -800]) point("pointermove", y);
	point("pointerup", -800);
	check("Volume knobs keep turning past 12 dB, as one undo", project.state.tracks[0].volume === 200 && number.value === "+200 dB" && project.undoStack.length === 2, number.value);
	check("Knobs draw more than a whole turn", !/NaN/.test(mix.volume.fill.getAttribute("d") + needle.getAttribute("d")) && mix.volume.fill.getAttribute("d").split("A").length === 3);
	project.undo();
	check("Undo turns a knob back", number.value === "0 dB" && mix.volume.fill.getAttribute("d") === "");
	const drag = function(target, x, y) {
		target.setPointerCapture = () => {};
		point("pointerdown", 0, 0, target);
		point("pointermove", y, x, target);
		point("pointerup", y, x, target);
		target.blur(); // Numbers which didn't move count as clicked, so they're ready for typing
		const value = project.state.tracks[0].volume;
		mix.volume.reset();
		return value;
	};
	const dragged = [knob, number].map((target) => [drag(target, 0, -20), drag(target, 0, 20), drag(target, 50, 0)].join());
	check("Knobs and numbers go up and down with the mouse, and ignore sideways", dragged.every((values) => values === "5,-5,0"), dragged.join(" and "));
	mix.pan.set(-250);
	check("Panning still has ends", mix.pan.number.value === "L100");
	mix.pan.reset();
	const scroll = (target, deltaY, count = 1) => {
		for (let i = 0; i < count; i++) target.dispatchEvent(new WheelEvent("wheel", { deltaY: deltaY, bubbles: true, cancelable: true }));
		return project.state.tracks[0].pan;
	};
	const undos = project.undoStack.length;
	const turned = [scroll(mix.pan.knob, -100), scroll(mix.pan.number, -100), scroll(mix.pan.knob, 100, 3), scroll(mix.pan.knob, -100, 30), scroll(mix.pan.knob, 100)];
	window.dispatchEvent(new PointerEvent("pointerdown"));
	check("Scrolling up turns knobs right and down turns them left, without getting stuck at the ends", turned.join() === "10,20,-10,100,90", turned.join());
	check("Scrolling a knob and its number is one undo", project.undoStack.length === undos + 1);
	check("Resetting is first in a knob's menu", [mix.volume, mix.pan].map((knob) => knob.getMenuItems()[0].label).join() === "Reset volume,Reset panning");
	mix.show([0, 3], [0, 0]);
	check("Knobs are blank when clips have different values", number.value === "" && mix.volume.element.title === "Volume: Varies");
	mix.element.remove();
}

// Controls for several things which are different change them all by the same amount
function checkSeveral() {
	const state = createExample();
	splitClips(state, idsOf([state.clips[0]]), 5);
	const project = new Project(createSession(state));
	const get = (name, usual) => project.state.clips.map((clip) => clip[name] ?? usual);
	const describe = (values) => values.map((value) => Number(value.toFixed(3))).join();
	project.change((state) => state.clips.forEach((clip, i) => Object.assign(clip, { volume: [-3, -38][i], pitch: [1.5, 2][i], pan: 20 })));
	const mix = new MixControls(project, (state, name, edit) => { for (const clip of state.clips) clip[name] = edit(clip[name]); });
	const shift = new ShiftControls(project, (state, name, edit) => ({ pitch: shiftPitch, stretch: stretchClips, formants: shiftFormants })[name](state, idsOf(state.clips), edit));
	const update = () => {
		mix.show(get("volume"), get("pan"));
		shift.show(get("pitch", 1), get("stretch", 1), get("formants", 1));
	};
	project.onChange(update);
	update();
	document.body.append(mix.element, shift.pitch.element, shift.stretch.element);
	const point = (target, type, y) => {
		target.setPointerCapture = () => {};
		target.dispatchEvent(new PointerEvent(type, { clientY: y, bubbles: true }));
	};
	const { volume, pan } = mix;
	const undos = project.undoStack.length;
	point(volume.knob, "pointerdown", 0);
	point(volume.knob, "pointermove", -20);
	check("Turning a knob moves different values by the same amount, and shows how much", describe(get("volume")) === "2,-33" && volume.number.value === "+5 dB" && !volume.element.classList.contains("mixed"), `${describe(get("volume"))} ${volume.number.value}`);
	point(volume.knob, "pointermove", 20);
	const stopped = describe(get("volume"));
	point(volume.knob, "pointermove", 0);
	check("Each stops at the end by itself, and turning back brings back the difference", stopped === "-8,-40" && describe(get("volume")) === "-3,-38", stopped);
	point(volume.knob, "pointermove", 4000);
	const lowest = describe(get("volume"));
	point(volume.knob, "pointermove", 3980);
	check("Going past the end for all of them doesn't count", lowest === "-40,-40" && describe(get("volume")) === "-35,-40", `${lowest} ${describe(get("volume"))}`);
	point(volume.knob, "pointermove", 3840);
	point(volume.knob, "pointerup", 3840);
	check("Letting go is blank again, and is one undo", describe(get("volume")) === "0,-35" && volume.number.value === "" && project.undoStack.length === undos + 1, `${describe(get("volume"))} ${volume.number.value}`);
	volume.knob.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
	check("Arrow keys do the same", describe(get("volume")) === "0.5,-34.5", describe(get("volume")));
	volume.number.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, bubbles: true, cancelable: true }));
	window.dispatchEvent(new PointerEvent("pointerdown"));
	check("So does scrolling", describe(get("volume")) === "1.5,-33.5", describe(get("volume")));
	point(volume.knob, "pointerdown", 0);
	point(volume.knob, "pointermove", -20);
	volume.cancel();
	check("Cancelling puts them back", describe(get("volume")) === "1.5,-33.5" && volume.number.value === "");
	volume.number.dispatchEvent(new FocusEvent("focus")); // Browsers don't send these while the page is in the background
	volume.number.value = "-6";
	volume.number.blur();
	volume.number.dispatchEvent(new FocusEvent("blur"));
	check("Typing makes them the same", describe(get("volume")) === "-6,-6" && volume.number.value === "-6 dB", describe(get("volume")));
	point(pan.knob, "pointerdown", 0);
	point(pan.knob, "pointermove", -8);
	check("Values which are the same still show what they are", pan.number.value === "R30" && describe(get("pan")) === "30,30", pan.number.value);
	point(pan.knob, "pointerup", -8);
	const turn = (knob, pixels) => {
		for (const [type, y] of [["pointerdown", 0], ["pointermove", -pixels], ["pointerup", -pixels]]) point(knob.knob, type, y);
	};
	turn(shift.pitch, 120);
	check("Pitches keep their interval", describe(get("pitch")) === "3,4", describe(get("pitch")));
	project.change((state) => stretchClips(state, idsOf([state.clips[1]]), 1.5));
	turn(shift.stretch, 20);
	const [first, second] = project.state.clips;
	check("Stretches keep their difference, and clips stay touching", describe(get("stretch")) === "1.1,1.6" && isClose(clipEnd(first), second.start), describe(get("stretch")));
	for (const element of [mix.element, shift.pitch.element, shift.stretch.element]) element.remove();

	// Boxes without a knob
	const input = document.createElement("input");
	document.body.append(input);
	addNumberEditing(input, () => {}, { getScale: () => 1, step: 1, start() {}, move: (amount) => formatOffset(amount, "%"), end() {}, cancel() {} });
	point(input, "pointerdown", 0);
	point(input, "pointermove", -7);
	check("Blank boxes can show how much they've changed by", input.value === "+7%", input.value);
	point(input, "pointerup", -7);
	input.remove();

	const parts = changeDetection(changeDetection([], { minPitch: 100 }, 1, 2, 5), { minPitch: 980 }, 3, 4, 5);
	const raised = changeDetection(parts, { minPitch: (before) => Math.min(1000, before + 50) }, 1, 5, 5);
	check("Parts of a recording with different pitch detection keep their differences", raised.map((part) => part.settings.minPitch).join() === [detectionDefaults.minPitch, 150, detectionDefaults.minPitch + 50, 1000, detectionDefaults.minPitch + 50].join(), raised.map((part) => part.settings.minPitch).join());

	const faded = createState();
	const group = addGroup(faded, "Voice", { audio: "audio1" }, 10);
	addTrack(faded);
	for (const start of [0, 20, 40]) addClip(faded, group, faded.tracks[0].id, start);
	Object.assign(faded.clips[0], { fadeIn: 1, fadeInMiddle: 0.4 });
	Object.assign(faded.clips[1], { fadeIn: 3, fadeInMiddle: 0.9 });
	const moveCorners = (clips, seconds) => moveFades(faded, getCorners(faded, idsOf(clips), true), true, seconds);
	moveCorners(faded.clips.slice(0, 2), 0.5);
	const lengths = faded.clips.map((clip) => clip.fadeIn).join();
	moveCorners(faded.clips, -2);
	check("Fades of several clips move by the same amount", lengths === "1.5,3.5," && faded.clips.map((clip) => clip.fadeIn).join() === ",1.5,", lengths);
	Object.assign(faded.clips[0], { fadeIn: 1 });
	moveFadeMiddles(faded, new Map([[faded.clips[0].id, 0.4], [faded.clips[1].id, 0.9]]), true, 0.2);
	check("So do their middles", describe(faded.clips.slice(0, 2).map((clip) => clip.fadeInMiddle)) === "0.6,1");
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

function checkOverwriting() {
	// Two clips which fade into each other, then a gap, and another track which has one clip
	const create = () => {
		const state = createState();
		const group = addGroup(state, "Noise", { audio: "audio1" }, 4);
		const [top, bottom] = [addTrack(state).id, addTrack(state).id];
		for (const [track, start] of [[top, 0], [top, 3], [top, 8], [bottom, 2]]) addClip(state, group, track, start);
		return state;
	};
	const describe = (state) => state.tracks.map((track) => state.clips.filter((clip) => clip.track === track.id).sort((a, b) => a.start - b.start).map((clip) => [clip.start, clipEnd(clip)].map((time) => Number(time.toFixed(6))).join("-")).join(" ")).join(" / ");
	const test = (name, edit, expected, prepare = () => {}) => {
		const state = create();
		prepare(state, state.clips);
		const before = structuredClone(state);
		edit(state, state.clips);
		overwriteClips(state, before);
		check(name, describe(state) === expected, describe(state));
		return state;
	};
	test("Overwriting leaves overlaps which were already there", () => {}, "0-4 3-7 8-12 / 2-6");
	const pasted = test("Pasting inside a clip cuts a hole in it", (state, clips) => pasteClips(state, [{ ...clips[0], duration: 1 }], 9), "0-4 3-7 8-9 9-10 10-12 / 2-6");
	const left = pasted.clips.find((clip) => clip.start === 8);
	trimEnd(pasted, left, 12);
	check("What was overwritten can be trimmed back out", isClose(clipEnd(left), 12) && isClose(left.offset, 0));
	test("Moving over a whole clip removes it, and cuts part of the next", (state, clips) => moveClips(state, idsOf([clips[0]]), 2.5, 0), "2.5-6.5 6.5-7 8-12 / 2-6");
	test("Moving to another track only cuts what's there", (state, clips) => moveClips(state, idsOf([clips[2]]), -5, 1), "0-4 3-7 / 2-3 3-7");
	test("Clips which move together keep the fade between them", (state, clips) => moveClips(state, idsOf(clips.slice(0, 2)), 4, 0), "4-8 7-11 11-12 / 2-6");
	test("Making a clip longer only cuts at the end which moved", (state, clips) => trimEnd(state, clips[1], 9), "0-4 3-9 9-12 / 2-6", (state, clips) => {
		clips[1].duration = 3.5;
		clips[1].stretch = 2;
	});
	test("Making a clip shorter cuts nothing", (state, clips) => trimEnd(state, clips[1], 5), "0-4 3-5 8-12 / 2-6");
	test("Clips which only touch aren't cut", (state, clips) => moveClips(state, idsOf([clips[1]]), 1 + 1e-9, 0), "0-4 4-8 8-12 / 2-6");
	test("Overwriting a linked clip cuts the others too", (state, clips) => moveClips(state, idsOf([clips[0]]), 4, 0), "3-4 4-8 8-12 / 2-4", (state, clips) => linkClips(state, idsOf([clips[1], clips[3]])));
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

function checkStretchingInside() {
	const run = (ratio, isStartStill, isReversed = false) => {
		const state = createExample(); // It plays from 3 to 7 in the recording, between 4 and 8
		const [clip] = state.clips;
		trimStart(state, clip, 4);
		trimEnd(state, clip, 8);
		reverseClips(state, idsOf(state.clips), isReversed);
		stretchInside(state, idsOf(state.clips), ratio, isStartStill);
		return [clip.start, clip.duration, clip.offset, getSourceEnd(clip), clip.stretch ?? 1].map((value) => Number(value.toFixed(4))).join(" ");
	};
	const slower = [run(2, true), run(2, false), run(2, true, true), run(2, false, true)];
	check("Stretching inside a clip keeps its ends, and the sound at one of them", slower.join() === "4 4 3 5 2,4 4 5 7 2,4 4 5 7 2,4 4 3 5 2", slower.join());
	const faster = [run(0, true), run(0, false), run(0, true, true), run(0, false, true)];
	check("Speeding up inside a clip stops where its recording does", faster.join() === "4 4 3 10 0.5714,4 4 0 7 0.5714,4 4 0 7 0.5714,4 4 3 10 0.5714", faster.join());
	check("Slowing down inside a clip stops at the longest stretch", run(99, true) === "4 4 3 3.4 10", run(99, true));
	const state = createExample();
	const [clip] = state.clips;
	stretchInside(state, idsOf(state.clips), 0.5, true);
	const fast = getSourceEnd(clip);
	stretchInside(state, idsOf(state.clips), 2, true);
	check("A clip using its whole recording can only slow down inside", fast === 10 && getSourceEnd(clip) === 5 && clip.duration === 10);
	const linked = createExample();
	addClip(linked, linked.groups[0], linked.tracks[1].id, 1);
	trimEnd(linked, linked.clips[0], 6);
	linkClips(linked, idsOf(linked.clips));
	stretchInside(linked, idsOf(linked.clips), 0.5, true);
	check("Linked clips stop stretching together", linked.clips.every((clip) => (clip.stretch ?? 1) === 1));
	const held = { start: 4, duration: 4 };
	const snaps = [snapInside(held, [6], 1.9, true, 0.3), snapInside(held, [6], 1.9, false, 0.3), snapInside(held, [6], 1.5, true, 0.3), snapInside(held, [2, 4], 1, true, 0.3)];
	check("Words snap to the end which isn't still", snaps.join() === "2,2,,", snaps.join());
}

function checkTrimmingWithSound() {
	const run = (time, isStart, isReversed = false) => {
		const state = createExample(); // It plays from 3 to 7 in the recording, between 4 and 8
		const [clip] = state.clips;
		trimStart(state, clip, 4);
		trimEnd(state, clip, 8);
		reverseClips(state, idsOf(state.clips), isReversed);
		trimWithSound(state, clip, time, isStart);
		return [clip.start, clipEnd(clip), clip.offset, getSourceEnd(clip)].map((value) => Number(value.toFixed(4))).join(" ");
	};
	const shorter = [run(5, true), run(7, false), run(5, true, true), run(7, false, true)];
	check("Moving an end with its sound locks the other end", shorter.join() === "5 8 3 6,4 7 4 7,5 8 4 7,4 7 3 6", shorter.join());
	const longer = [run(2, true), run(-9, true), run(99, false), run(99, false, true)];
	check("It stops where the recording does", longer.join() === "2 8 3 9,1 8 3 10,4 11 0 7,4 11 3 10", longer.join());
	check("It leaves something of the clip", run(99, true) === "7.999 8 3 3.001", run(99, true));
	const linked = createExample();
	addClip(linked, linked.groups[0], linked.tracks[1].id, 1);
	trimEnd(linked, linked.clips[0], 6);
	linkClips(linked, idsOf(linked.clips));
	trimWithSound(linked, linked.clips[0], 3, true);
	check("Linked clips move their ends together", linked.clips.map((clip) => `${clip.start}-${clipEnd(clip)}`).join() === "3-6,3-11");
}

// Shift+dragging inside clips with the slip tool, on clips from 1 to 11
function checkInsideDrags(lanes) {
	const example = createExample();
	addClip(example, example.groups[0], example.tracks[1].id, 1);
	const project = new Project(createSession(example));
	const library = { get: () => null };
	const view = Object.assign(Object.create(TimelineView.prototype), { project, library, edges: new Map(), matches: new Map(), mixes: new Map(), lanes, scroll: 0, zoom: 0.01, scroller: { scrollTop: 0 }, queueDraw() {}, isClipMissing: () => false, range: null, selection: new Set([example.clips[1].id]), playhead: 0, getFiles: () => ({}) });
	const actions = { activateRow() {}, activateTrack() {}, seek() {}, finishRange() {}, clearRange() {}, slide() {}, select: (ids) => { view.selection = ids; } };
	const input = Object.assign(Object.create(TimelineInput.prototype), { project, view, actions, chosenTool: "slip", snapsTo: {}, canSnap: false, drag: null, rulerDrag: null });
	input.scrollNearEdges = () => {};
	const send = (x, keys = { shiftKey: true }) => ({ button: 0, clientX: x, clientY: 60, pointerId: 1, ...keys });
	const describe = () => project.state.clips.map((clip) => [clip.start, clip.duration, clip.offset, clip.stretch ?? 1].map((value) => Number(value.toFixed(3))).join(" ")).join();
	const shown = (x, keys) => {
		input.hover = input.getPoint(send(x, keys));
		const edges = input.findTrimEdge()?.edges || [];
		input.hover = null;
		return edges.map(({ isStart, isFaint }) => `${isStart ? "start" : "end"}${isFaint ? " faint" : ""}`).join(" ");
	};
	const handles = [shown(600), shown(102), shown(1098), shown(600, {}), shown(102, {}), shown(1098, {})];
	check("Holding Shift with the slip tool shows a handle at both ends, and only the pointed one without it", handles.join() === "start faint end faint,start end faint,start faint end,,start,end", handles.join());
	input.press(send(1098));
	input.move(send(1198));
	const right = describe();
	const label = view.dragLabel && view.dragLabel.text;
	input.move(send(998, {}));
	const plain = describe();
	input.move(send(1198));
	input.release();
	check("Dragging the right handle stretches inside only the pressed clip", right === "1 10 0 1.1,1 10 0 1" && describe() === right, right);
	check("The stretch is shown while dragging, and not afterwards", label === "110%" && view.dragLabel === null, label);
	check("Letting go of Shift moves the end and its sound instead", plain === "1 9 1 1,1 10 0 1", plain);
	check("Stretching inside is one undo", project.undoStack.length === 1);
	input.press(send(600));
	input.move(send(500));
	input.release();
	check("Shift+dragging the middle only slides it", describe() === "1 10 0.909 1.1,1 10 0 1", describe());
	while (project.undoStack.length) project.undo();
	input.press(send(102));
	input.move(send(2));
	input.release();
	check("Dragging the left handle keeps the sound at the right end", describe() === "1 10 0.909 1.1,1 10 0 1", describe());
	project.undo();
	project.change((state) => splitClips(state, idsOf([state.clips[0]]), 6));
	input.press(send(598));
	input.move(send(548));
	input.release();
	check("Handles work at dotted lines, without changing the other clip", describe() === "1 5 0 0.9,1 10 0 1,6 5 5 1", describe());
	project.undo();
	input.press(send(598, {}));
	input.move(send(548, {}));
	const isSliding = input.drag.type === "slide";
	input.cancel();
	check("Without Shift, dotted lines still slide", isSliding);
	while (project.undoStack.length) project.undo();
	input.press(send(102, {}));
	input.move(send(302, {}));
	input.release();
	check("Dragging the left end moves the start and the sound, and the right end is locked", describe() === "3 8 0 1,1 10 0 1" && project.undoStack.length === 1, describe());
	input.press(send(302, {}));
	input.move(send(202, {}));
	input.interrupt(() => {});
	input.move(send(2, {}));
	input.release();
	check("It can be pulled back as far as the recording goes", describe() === "1 10 0 1,1 10 0 1", describe());
}

function checkZoom() {
	const view = Object.assign(Object.create(TimelineView.prototype), {
		project: new Project(), lanes: { clientWidth: 800 }, scroll: 4, zoom: 0.01, lastLength: 30,
		playhead: 8, queueDraw() {}, onGlide() {}
	});
	const anchor = view.toTime(240);
	view.zoomAt(240, 0.5);
	view.zoomAt(240, 0.5);
	const start = view.glide.time;
	view.stepGlide(start + 16);
	check("Successive zoom steps ease towards their combined target under the pointer", view.zoom > 0.0025 && view.zoom < 0.01 && isClose(view.toTime(240), anchor));
	view.stepGlide(start + 1000);
	check("Zoom finishes exactly at the target without drifting", !view.glide && isClose(view.zoom, 0.0025) && isClose(view.toTime(240), anchor));
	view.isCentring = true;
	view.zoomBy(2);
	view.playhead += 0.5;
	view.centre(view.playhead);
	view.stepGlide(view.glide.time + 1000);
	check("Continuous scrolling keeps the moving playhead centred through a zoom", isClose(view.zoom, 0.005) && isClose(view.toX(view.playhead), 400));
	view.glideTo(0.75, 2);
	view.stepGlide(view.glide.time + 1000);
	check("Overview zoom positions the visible window proportionally", !view.isCentring && isClose(view.scroll, (30 - 800 * 0.01) * 0.75));
	view.isCentring = true;
	const before = view.scroll;
	view.scrollByPixels(-100);
	view.scrollByPixels(-100);
	view.stepGlide(view.glide.time + 16);
	check("Horizontal wheel steps glide left and pause centring", !view.isCentring && view.scroll < before && view.scroll > before - 2);
	view.stepGlide(view.glide.time + 500);
	check("Repeated steps cover the full distance without zooming", !view.glide && isClose(view.scroll, before - 2) && isClose(view.zoom, 0.01));
	view.scrollByPixels(500);
	view.stepGlide(view.glide.time + 16);
	const turning = view.scroll;
	view.scrollByPixels(-50);
	view.stepGlide(view.glide.time + 16);
	check("Reversing the wheel immediately changes direction", view.scroll < turning);
	view.scrollByPixels(-5000);
	view.stepGlide(view.glide.time + 500);
	check("Scrolling stops at the start of the timeline", !view.glide && view.scroll === 0);
	view.zoomAt(200, 0.5);
	view.showAll();
	check("Fitting the timeline cancels an unfinished zoom", !view.glide && view.scroll === 0 && isClose(view.zoom * view.width, view.length));
}

function checkTempo() {
	const state = createExample();
	const [clip] = state.clips;
	const early = { ...clip, id: state.nextId++, start: -9 };
	state.clips.push(early);
	const project = new Project(createSession(state));
	const view = Object.assign(Object.create(TimelineView.prototype), {
		project, lanes: { clientWidth: 800 }, bpm: 120, scroll: 0.5, zoom: 0.01, lastLength: 30, playhead: 1, range: { top: 0, bottom: 0, start: 1, end: 3 },
		glide: null, recording: null, isSingle: false, onRetime() {}
	});
	project.onChange(() => view.followTempo());
	const x = view.toX(clip.start);
	project.change((state) => setTempo(state, 60));
	const [slower, slowerEarly] = project.state.clips;
	check("Clips stay on their beat and stretch to match when the tempo changes", isClose(slower.start, 2) && isClose(slower.duration, 20) && isClose(slower.stretch, 2) && slower.offset === 0, slower.start);
	check("Slowing down never hides a clip before the start", clipEnd(slowerEarly) > 0.09, clipEnd(slowerEarly));
	check("Clips, the playhead and range stay still on screen when the tempo changes", isClose(view.toX(slower.start), x) && isClose(view.toX(view.playhead), x) && isClose(view.range.end, 6));
	project.undo();
	check("Undoing a tempo change restores the clips and view", project.state.clips[0].start === 1 && isClose(view.scroll, 0.5) && isClose(view.zoom, 0.01) && isClose(view.playhead, 1) && isClose(view.range.end, 3));

	// The view only covers 8 of the 30 seconds
	const lengths = [60, 90, 150, 240, 120].map((bpm) => {
		project.change((state) => setTempo(state, bpm));
		return view.length * bpm / 120;
	});
	check("The timeline keeps its length in beats when the tempo changes", lengths.every((length) => isClose(length, 30)), lengths.join(", "));
	view.lastLength = 0;
	const fitted = view.length;
	project.change((state) => setTempo(state, 480));
	const fits = view.length >= clipEnd(project.state.clips[0]);
	project.change((state) => setTempo(state, 120));
	check("Speeding up makes room for clips, and going back removes it", fits && isClose(view.length, fitted), `${fitted}, ${view.length}`);
	project.change((state) => { state.clips = []; });
	view.lastLength = 0;
	const empty = view.length;
	project.change((state) => setTempo(state, 240));
	check("An empty timeline keeps its length in beats", isClose(view.length, empty / 2), view.length);
}

// How much of the timeline is showing after adding a clip to an empty session
function checkFirstClip() {
	const add = (duration, zoom) => {
		const project = new Project(createSession(createState()));
		const view = Object.assign(Object.create(TimelineView.prototype), {
			project, lanes: { clientWidth: 1000 }, scroll: 0, zoom: zoom, lastLength: 0, lastWidth: 1000, showsAll: false, range: null, recording: null, isSingle: false, selection: new Set(), queueDraw() {}
		});
		const studio = { activateTrack() {}, get selected() { return project.state.clips; } };
		const editing = Object.assign(Object.create(ClipEditing.prototype), { studio, project, view, changeAndSelect: (change) => project.change(change) });
		view.setLimits();
		editing.place([{ name: "Voice.wav", files: { audio: "audio1" }, duration: duration }], 0, 0);
		view.setLimits();
		return [view.length, view.zoom * view.width].map((time) => time.toFixed(1)).join(" ");
	};
	const short = add(5, 0.03);
	check("Adding a short clip never shortens the timeline", short === "30.0 30.0", short);
	const long = add(100, 0.03);
	check("Adding a long one zooms out to show all of it", long === "110.0 110.0", long);
	const zoomed = add(100, 0.01);
	check("Adding one while zoomed in leaves the zoom alone", zoomed === "110.0 10.0", zoomed);

	const state = createExample();
	const view = Object.assign(Object.create(TimelineView.prototype), {
		project: new Project(createSession(state)), lanes: { clientWidth: 1000 }, scroll: 20, zoom: 0.01, lastLength: 60, range: null, recording: null, isSingle: false, queueDraw() {}
	});
	view.showAll();
	check("Fit to window shows the clips without changing the timeline's length", view.length === 60 && view.scroll === 0 && isClose(view.zoom * view.width, 12.1), `${view.zoom * view.width} of ${view.length}`);
}

// 30 seconds, with the last 8 of them visible
function checkScrollingPast() {
	const create = (isSingle = false) => Object.assign(Object.create(TimelineView.prototype), {
		project: new Project(), lanes: { clientWidth: 800 }, scroll: 22, zoom: 0.01, lastLength: 30, lastWidth: 800, isPast: false, isSingle: isSingle,
		playhead: 0, range: null, recording: null, glide: null, queueDraw() {}, onGlide() {}
	});
	const finish = (view) => {
		view.stepGlide(view.glide.time + 1000);
		view.setLimits();
	};
	const view = create();
	view.scrollByPixels(1000);
	finish(view);
	check("Scrolling carries on past the end, without making the timeline longer", isClose(view.scroll, 32) && view.length === 30 && isClose(view.reach, 40), `${view.scroll}, ${view.length}, ${view.reach}`);
	view.zoomAt(400, 0.5);
	finish(view);
	check("Zooming in there stays there", isClose(view.zoom, 0.005) && isClose(view.toTime(400), 36), view.scroll);
	view.zoomAt(400, 100);
	for (let i = 0; i < 200 && view.glide; i++) view.stepGlide(view.glide.time + 16);
	view.setLimits();
	check("Zooming all the way out shows the whole timeline again", view.scroll === 0 && isClose(view.zoom * view.width, 30) && view.reach === 30 && view.showsAll, `${view.scroll}, ${view.zoom * view.width}`);
	const playing = create();
	playing.setView(28, 0.01);
	check("Following the playhead still stops at the end", isClose(playing.scroll, 22) && !playing.isPast, playing.scroll);
	const single = create(true);
	single.lastLength = 30;
	single.scrollByPixels(1000);
	finish(single);
	check("Recordings still stop at their end", isClose(single.scroll, 22), single.scroll);
	const grown = create();
	grown.scrollByPixels(1000);
	finish(grown);
	grown.lastLength = 60;
	grown.setLimits();
	check("It isn't past the end once the timeline reaches it", !grown.isPast && isClose(grown.scroll, 32) && grown.reach === 60);
}

function checkConfirming() {
	confirmWithEnter();
	const dialog = document.createElement("dialog");
	dialog.innerHTML = `<button class="other"></button><input type="checkbox"><form><input type="text"><button></button></form><button class="main primary"></button>`;
	document.body.append(dialog);
	const [other, box, text, main] = [".other", "[type=checkbox]", "[type=text]", ".main"].map((name) => dialog.querySelector(name));
	let confirmed = 0;
	main.addEventListener("click", () => confirmed++);
	const press = (element, key = "Enter", options = {}) => element.dispatchEvent(new KeyboardEvent("keydown", { key: key, bubbles: true, cancelable: true, ...options }));
	const confirms = (...args) => {
		const before = confirmed;
		press(...args);
		return confirmed > before;
	};
	const closed = confirms(document.body);
	dialog.showModal();
	other.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
	check("Enter confirms the open window, even after clicking something in it", !closed && confirms(document.body) && confirms(other) && confirms(box) && confirms(text));
	text.value = "link";
	const typed = confirms(text);
	const held = confirms(box, "Enter", { repeat: true });
	press(box, "Tab");
	const reached = confirms(other);
	check("Enter is left to text boxes with their own button, and buttons reached with Tab", !typed && !reached && confirms(box));
	main.disabled = true;
	check("Holding Enter or a disabled button doesn't confirm", !held && !confirms(box) && dialog.open);
	main.remove();
	press(box);
	check("Enter closes windows with nothing to confirm", !dialog.open);
	dialog.remove();
}

function checkTapping() {
	const tap = (times) => times.reduce(addTap, []);
	const steady = Array.from({ length: 8 }, (value, i) => 1000 + i * 500);
	const uneven = steady.map((time, i) => time + [12, -15, 8, -6, 14, -9, 5, -11][i]);
	check("Tapping finds the tempo", getTappedTempo(tap(steady)) === 120 && getTappedTempo(tap(uneven)) === 120, getTappedTempo(tap(uneven)));
	check("One tap isn't a tempo", getTappedTempo([]) === null && getTappedTempo(tap([5])) === null && getTappedTempo([5, 5]) === null);
	const later = tap([...steady, 20000, 20400, 20800]);
	check("Tapping after a pause starts again", later.length === 3 && getTappedTempo(later) === 150, getTappedTempo(later));
	const panel = document.createElement("dialog");
	panel.innerHTML = "<button class=\"tap\"></button><button class=\"apply\"></button><button class=\"reset\"></button>";
	const counts = [];
	const tapper = new TempoTapper(panel, { onTap: (count) => counts.push(count), onApply() {} });
	for (let i = 0; i < 40; i++) tapper.tap(i * 500);
	tapper.tap(30000);
	tapper.tap(30500);
	tapper.reset();
	tapper.tap(31000);
	check("Taps are counted for the time signature until they start again", counts.slice(0, 40).every((count, i) => count === i) && counts.slice(40).join() === "0,1,0", counts.join());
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
		rippleEdit(state, clips[1], 2.5, false, { allTracks: true });
	}, "0-2 2-2.5 2.5-4.5 6.5-8.5 / 1-2.5");
	test("Ripple editing the start can cut every track", function(state, clips) {
		music(state);
		rippleEdit(state, clips[1], 2.5, true, { allTracks: true });
	}, "0-2 2-3.5 3.5-5.5 7.5-9.5 / 1-2 2-2.5");
	test("Ripple editing can add time to every track", function(state, clips) {
		clips[4].start = 2;
		trimEnd(state, clips[1], 3);
		rippleEdit(state, clips[1], 4, false, { allTracks: true });
	}, "0-2 2-4 5-7 9-11 / 2-3 4-5");
	test("Ripple editing the start can add time to every track", function(state, clips) {
		music(state);
		trimStart(state, clips[1], 3);
		rippleEdit(state, clips[1], 2.5, true, { allTracks: true });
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

// Trimming and stretching everything in the selected time at once
function checkSections() {
	// The first track has clips which touch, then a gap. Each has 1 second hidden at both ends. The second has one which ends in the same place, and the third has one which carries on
	const create = () => {
		const state = createState();
		const group = addGroup(state, "Noise", { audio: "audio1" }, 10);
		const [top, middle, bottom] = [addTrack(state).id, addTrack(state).id, addTrack(state).id];
		for (const [track, start, duration] of [[top, 1, 2], [top, 3, 1], [top, 8, 1], [middle, 2, 2], [bottom, 1, 8]]) Object.assign(addClip(state, group, track, start), { offset: 1, duration });
		return state;
	};
	const describe = (state) => state.tracks.map((track) => state.clips.filter((clip) => clip.track === track.id).sort((a, b) => a.start - b.start).map((clip) => `${Number(clip.start.toFixed(4))}-${Number(clipEnd(clip).toFixed(4))}`).join(" ")).join(" / ");
	const range = { top: 0, bottom: 2, start: 1, end: 4 };
	const test = (name, edit, expected, prepare = () => {}) => {
		const state = create();
		prepare(state);
		const result = edit(state);
		const { start, end } = result.range || result;
		const found = `${describe(state)} | ${Number(start.toFixed(4))}-${Number(end.toFixed(4))}`;
		check(name, found === expected, found);
		return state;
	};
	const ripple = { isRipple: true };
	const all = { isRipple: true, allTracks: true };
	test("Trimming the end of a section cuts every track, and keeps what's past it", (state) => trimSection(state, range, 3.5, false), "1-3 3-3.5 8-9 / 2-3.5 / 1-3.5 4-9 | 1-3.5");
	test("Trimming a section past a whole clip removes it", (state) => trimSection(state, range, 2.5, false), "1-2.5 8-9 / 2-2.5 / 1-2.5 4-9 | 1-2.5");
	test("Trimming the start of a section cuts clips which begin later too", (state) => trimSection(state, range, 2.5, true), "2.5-3 3-4 8-9 / 2.5-4 / 2.5-9 | 2.5-4");
	test("Trimming a section outwards reveals more of the clips which end there", (state) => trimSection(state, range, 5, false), "1-3 3-5 8-9 / 2-5 / 1-9 | 1-5");
	test("Each clip is only revealed as far as its recording goes", (state) => trimSection(state, range, 6, false), "1-3 3-4.5 8-9 / 2-6 / 1-9 | 1-6", (state) => { state.clips[1].offset = 8.5; });
	test("Ripple trimming a section closes the gap", (state) => trimSection(state, range, 3.5, false, ripple), "1-3 3-3.5 7.5-8.5 / 2-3.5 / 1-3.5 3.5-8.5 | 1-3.5");
	test("Ripple trimming the start of a section leaves it where it is", (state) => trimSection(state, range, 1.5, true, ripple), "1-2.5 2.5-3.5 7.5-8.5 / 1.5-3.5 / 1-8.5 | 1-3.5");
	test("Ripple trimming a section outwards makes room", (state) => trimSection(state, range, 5, false, ripple), "1-3 3-5 9-10 / 2-5 / 1-4 5-10 | 1-5");
	test("Ripple trimming the start of a section outwards makes room", (state) => trimSection(state, { ...range, bottom: 1 }, 0.5, true, ripple), "1-3.5 3.5-4.5 8.5-9.5 / 2.5-4.5 / 1-9 | 1-4.5");
	test("Ripple trimming a section can move every track", (state) => trimSection(state, { ...range, bottom: 0 }, 3, false, all), "1-3 7-8 / 2-3 / 1-3 3-8 | 1-3");
	const faded = test("A section can't be trimmed to nothing", (state) => trimSection(state, { ...range, bottom: 1, start: 2 }, -5, false), "1-2.002 8-9 / 2-2.002 / 1-9 | 2-2.002", (state) => { state.clips[3].fadeOut = 0.5; });
	check("Trimming a section keeps the fades of its clips", faded.clips.find((clip) => clip.track === faded.tracks[1].id).fadeOut === 0.5);

	test("Stretching a section scales its clips and gaps", (state) => stretchSection(state, { top: 0, bottom: 1, start: 1, end: 9 }, 17, false), "1-5 5-7 15-17 / 3-7 / 1-9 | 1-17");
	test("Stretching the start of a section keeps its end still", (state) => stretchSection(state, { ...range, bottom: 1 }, 2.5, true), "2.5-3.5 3.5-4 8-9 / 3-4 / 1-9 | 2.5-4");
	test("A clip which carries on past a section makes up for stretching it", (state) => stretchSection(state, range, 5.5, false), "1-4 4-5.5 8-9 / 2.5-5.5 / 1-5.5 5.5-9 | 1-5.5");
	test("Only the next word makes up for it", (state) => stretchSection(state, range, 5.5, false, { limits: [{ id: state.clips[4].id, time: 6 }] }), "1-4 4-5.5 8-9 / 2.5-5.5 / 1-5.5 5.5-6 6-9 | 1-5.5");
	test("Before a section, only the word beside it does", (state) => stretchSection(state, { top: 2, bottom: 2, start: 5, end: 7 }, 4, true, { limits: [{ id: state.clips[4].id, time: 3 }] }), "1-3 3-4 8-9 / 2-4 / 1-3 3-4 4-7 7-9 | 4-7");
	test("Nothing makes up for stretching a section alone", (state) => stretchSection(state, range, 5.5, false, { isAlone: true }), "1-4 4-5.5 8-9 / 2.5-5.5 / 1-5.5 4-9 | 1-5.5");
	test("Ripple stretching a section makes room", (state) => stretchSection(state, range, 5.5, false, ripple), "1-4 4-5.5 9.5-10.5 / 2.5-5.5 / 1-5.5 5.5-10.5 | 1-5.5");
	test("Ripple squashing a section closes the gap", (state) => stretchSection(state, range, 2.5, false, ripple), "1-2 2-2.5 6.5-7.5 / 1.5-2.5 / 1-2.5 2.5-7.5 | 1-2.5");
	test("Ripple stretching the start of a section leaves it where it is", (state) => stretchSection(state, range, -0.5, true, ripple), "1-4 4-5.5 9.5-10.5 / 2.5-5.5 / 1-5.5 5.5-10.5 | 1-5.5");
	for (const [time, expected] of [[5.5, "1-4 4-5.5 9.5-10.5 / 2.5-5.5 / 1-4 5.5-10.5 | 1-5.5"], [2.5, "1-2 2-2.5 6.5-7.5 / 1.5-2.5 / 1-2.5 2.5-7.5 | 1-2.5"]]) {
		test("Ripple stretching a section can move every track", (state) => stretchSection(state, { ...range, bottom: 1 }, time, false, all), expected);
	}
	const limited = test("A section stops stretching when any clip can't go further", (state) => stretchSection(state, { ...range, bottom: 1 }, 100, false, { isAlone: true }), "1-5 5-7 8-9 / 3-7 / 1-9 | 1-7", (state) => { state.clips[3].stretch = 5; });
	check("Everything in a section stretches by the same ratio", isClose(limited.clips[0].stretch, 2) && isClose(limited.clips[1].stretch, 2) && isClose(limited.clips[3].stretch, 10));

	// The last clip on the first track fades in from the one before, which ends where the range does
	const fade = (state) => { Object.assign(state.clips[2], { start: 3.5, duration: 3 }); };
	const top = { ...range, bottom: 0 };
	test("Clips which fade in at the end of a section aren't cut", (state) => trimSection(state, top, 3.8, false), "1-3 3-3.8 3.5-6.5 / 2-4 / 1-9 | 1-3.8", fade);
	test("They aren't stretched either", (state) => stretchSection(state, top, 5.5, false), "1-4 3.5-6.5 4-5.5 / 2-4 / 1-9 | 1-5.5", fade);
	test("They move whole when rippling", (state) => stretchSection(state, top, 5.5, false, ripple), "1-4 4-5.5 5-8 / 2-4 / 1-9 | 1-5.5", fade);

	// Duplicating only copies what's inside. From 1.5 to 5, which has silence at the end on the first two tracks
	const part = { ...range, bottom: 1, start: 1.5, end: 5 };
	const duplicate = (...args) => (state) => { duplicateRange(state, part, ...args); return part; };
	test("Duplicating the selected time only copies the parts inside, and keeps the silence", duplicate(), "1-3 3-4 5-6.5 6.5-7.5 8-9 / 2-4 5.5-7.5 / 1-9 | 1.5-5");
	test("Ripple duplicating it makes room for all of it", duplicate(true), "1-3 3-4 5-6.5 6.5-7.5 11.5-12.5 / 2-4 5.5-7.5 / 1-9 | 1.5-5");
	test("Ripple duplicating it can add time to every track", duplicate(true, true), "1-3 3-4 5-6.5 6.5-7.5 11.5-12.5 / 2-4 5.5-7.5 / 1-5 8.5-12.5 | 1.5-5");
	const twice = create();
	const copied = duplicateRange(twice, { ...range, top: 2, start: 2, end: 3 });
	check("Duplicated parts sound the same", copied.length === 1 && isClose(copied[0].start, 3) && isClose(copied[0].offset, 2) && isClose(copied[0].duration, 1));

	const linked = (state) => linkClips(state, idsOf([state.clips[1], state.clips[3]]));
	test("Linked clips on other tracks are trimmed once", (state) => trimSection(state, { ...range, bottom: 1 }, 5, false), "1-3 3-5 8-9 / 2-5 / 1-9 | 1-5", linked);

	// With the mouse, where 100 pixels are a second
	const project = new Project(createSession(create()));
	project.state.tracks.forEach((track) => { track.height = 100; });
	const view = Object.assign(Object.create(TimelineView.prototype), { project, library: new Library(null), edges: new Map(), matches: new Map(), mixes: new Map(), lanes: { style: {}, setPointerCapture() {}, getBoundingClientRect: () => ({ left: 0, top: 0 }) }, scroll: 0, zoom: 0.01, scroller: { scrollTop: 0, scrollHeight: 300 }, queueDraw() {}, isClipMissing: () => false, gap: null, range: null, selection: new Set(), playhead: 0 });
	Object.defineProperty(view, "reach", { value: 20 });
	const setRange = (range) => Object.assign(view, { range, isRangeSelected: range !== null });
	const actions = { activateRow() {}, activateTrack() {}, seek() {}, finishRange() {}, clearRange: () => setRange(null), setRange: (range) => { view.range = range; }, selectRange: setRange, select: (ids) => Object.assign(view, { selection: ids, isRangeSelected: false }) };
	const input = Object.assign(Object.create(TimelineInput.prototype), { project, view, actions, chosenTool: "select", snapsTo: {}, canSnap: false, overwrites: false, ripplesAllTracks: false, drag: null, rulerDrag: null });
	input.scrollNearEdges = () => {};
	const send = (x, y, keys = {}) => ({ button: 0, clientX: x, clientY: y, pointerId: 1, ...keys });
	const shift = { shiftKey: true };
	const look = () => `${describe(project.state)} | ${Number(view.range.start.toFixed(4))}-${Number(view.range.end.toFixed(4))}`;
	const drag = (from, to, y, keys) => {
		setRange(range);
		input.press(send(from, y, keys));
		input.move(send(to, y, keys));
		input.release();
		const found = look();
		if (project.undoStack.length) project.undo();
		return found;
	};
	const original = describe(project.state);
	const trimmed = drag(400, 350, 60);
	check("Dragging the end of the selected time on the edge of a clip trims every track", trimmed === "1-3 3-3.5 8-9 / 2-3.5 / 1-3.5 4-9 | 1-3.5", trimmed);
	const resized = drag(400, 350, 260);
	check("Anywhere else it only changes the selected time", resized === `${original} | 1-3.5`, resized);
	const stretched = [60, 260].map((y) => drag(400, 550, y, shift));
	check("Shift+dragging it stretches every track from anywhere", stretched.every((found) => found === "1-4 4-5.5 8-9 / 2.5-5.5 / 1-5.5 5.5-9 | 1-5.5"), stretched.join(", "));
	input.chosenTool = "ripple";
	const rippled = [drag(400, 350, 60), drag(400, 550, 60, shift), drag(100, 150, 60)];
	input.chosenTool = "select";
	check("The ripple edit tool moves what's after the section", rippled.join(", ") === "1-3 3-3.5 7.5-8.5 / 2-3.5 / 1-3.5 3.5-8.5 | 1-3.5, 1-4 4-5.5 9.5-10.5 / 2.5-5.5 / 1-5.5 5.5-10.5 | 1-5.5, 1-2.5 2.5-3.5 7.5-8.5 / 1.5-3.5 / 1-8.5 | 1-3.5", rippled.join(", "));
	setRange(range);
	input.press(send(400, 60));
	const switched = [{}, shift, {}].map((keys) => { input.move(send(350, 60, keys)); return look(); });
	input.cancel();
	check("Shift can be pressed and let go of while dragging a section", switched[0] === trimmed && switched[1] !== trimmed && switched[2] === trimmed, switched.join(", "));
	check("Escape puts back the section and the selected time", look() === `${original} | 1-4` && project.undoStack.length === 0 && view.isRangeActive, look());
	input.press(send(400, 60, shift));
	input.release();
	check("Clicking the end of a section changes nothing", look() === `${original} | 1-4`, look());
	input.press(send(400, 60));
	input.move(send(350, 60));
	input.interrupt(() => project.change((state) => { state.clips[0].volume = -3; }));
	input.move(send(300, 60));
	input.release();
	check("Other edits can happen while dragging a section", look() === "1-3 8-9 / 2-3 / 1-3 4-9 | 1-3" && project.undoStack.length === 3, `${look()} ${project.undoStack.length}`);
	while (project.undoStack.length) project.undo();
	const brackets = (y, keys) => {
		setRange(range);
		input.hover = input.getPoint(send(400, y, keys));
		const found = input.findTrimEdge();
		input.hover = null;
		return found ? found.edges.length : 0;
	};
	const counts = [brackets(60), brackets(260), brackets(260, shift), brackets(260, { ...shift, ctrlKey: true })];
	check("Every edge of a section which would move has a bracket", counts.join() === "2,0,4,3", counts.join());
	const studio = { selectRange: setRange, finishRange() {}, select: actions.select, get copyable() { return getRangeClips(project.state, view.range); }, get selected() { return project.state.clips.filter(({ id }) => view.selection.has(id)); } };
	const editing = Object.assign(Object.create(ClipEditing.prototype), { project, view, input, studio });
	setRange({ ...range, top: 1, bottom: 1, start: 3, end: 4 });
	editing.duplicate();
	editing.duplicate();
	check("Duplicating the selected time again carries on from the copy", look() === "1-3 3-4 8-9 / 2-4 4-5 5-6 / 1-9 | 5-6" && project.undoStack.length === 2, look());
	while (project.undoStack.length) project.undo();
	Object.assign(view, { isRangeSelected: false, selection: idsOf([project.state.clips[3]]) });
	editing.duplicate();
	check("With clips selected instead, all of them is duplicated", describe(project.state) === "1-3 3-4 8-9 / 2-4 4-6 / 1-9", describe(project.state));
	project.undo();
	studio.setStatus = () => {};
	setRange(range);
	const cuts = editing.rangeCuts.length;
	editing.splitRange();
	const chosen = () => project.state.clips.filter(({ id }) => view.selection.has(id)).map((clip) => `${clip.start}-${clip.start + clip.duration}`).join(" ");
	check("Splitting at the selection's ends cuts only what they go through", cuts === 1 && look() === "1-3 3-4 8-9 / 2-4 / 1-4 4-9 | 1-4" && project.undoStack.length === 1, `${cuts} ${look()}`);
	check("The pieces inside are selected instead of the time", chosen() === "1-3 3-4 2-4 1-4" && !view.isRangeActive, chosen());
	setRange(range);
	editing.splitRange();
	check("Doing it again has nothing to split", editing.rangeCuts.length === 0 && project.undoStack.length === 1 && chosen() === "1-3 3-4 2-4 1-4", chosen());
	project.undo();
	setRange({ ...range, top: 2, start: 2, end: 3 });
	editing.splitRange();
	const middle = project.state.clips.find(({ id }) => view.selection.has(id));
	check("One clip can be split at both ends", look() === "1-3 3-4 8-9 / 2-4 / 1-2 2-3 3-9 | 2-3" && chosen() === "2-3" && isClose(middle.offset, 2), `${look()} ${chosen()}`);
	project.undo();
	Object.assign(project.state.clips[0], { start: -1, duration: 4 });
	setRange({ ...range, bottom: 0, start: 0, end: 2 });
	editing.splitRange();
	check("It never splits at 0:00", look().startsWith("-1-2 2-3 3-4 8-9 /") && chosen() === "-1-2", `${look()} ${chosen()}`);
	project.undo();
	Object.assign(project.state.clips[0], { start: 1, duration: 2 });
	setRange(range);
	view.isRangeSelected = false;
	check("A dimmed selection leaves clips to be changed by themselves", input.findSectionEnd(input.getPoint(send(400, 60))) === null);
	setRange(range);
	check("Shift in the middle of the selected time still splits it out", input.findPiece(input.getPoint(send(250, 60, shift))) !== null && input.findPiece(input.getPoint(send(398, 60, shift))) === null);
	const tiers = [{ name: "words", labels: [{ start: 1, end: 3.98, label: "a" }, { start: 4.02, end: 5, label: "b" }, { start: 5, end: 9, label: "c" }] }];
	const limiter = new SectionDrag({ view: { getFiles: () => ({ transcript: true }), getTiers: () => tiers } }, { section: { range: { top: 2, bottom: 2, start: 1, end: 3.98 }, isStart: false }, prepared: { tracks: project.state.tracks, clips: [{ ...project.state.clips[4], offset: 1 }] } });
	const limits = limiter.findLimits();
	check("A short pause beside a section counts as part of the next word", limits.length === 1 && isClose(limits[0].time, 5), JSON.stringify(limits));
	input.overwrites = true;
	const over = drag(400, 850, 60, shift);
	check("Stretching a section can overwrite what it lands on", over === "1-6 6-8.5 8.5-9 / 3.5-8.5 / 1-8.5 8.5-9 | 1-8.5", over);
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
	check("Reads keys", keys.join(" ") === "Space Ctrl+Z Ctrl+Shift+Z + Shift+Delete Shift", keys.join(" "));
	check("Modifiers can stand alone", read("Control", { ctrlKey: true }) === "Ctrl" && read("Alt", { altKey: true }) === "Alt" && read("Meta", { metaKey: true }) === "Ctrl");
	check("Modifier shortcuts use the same order either way", read("Control", { shiftKey: true }) === "Ctrl+Shift" && read("Shift", { ctrlKey: true }) === "Ctrl+Shift");
	check("Lock keys can be mapped", ["CapsLock", "NumLock", "ScrollLock"].every((key) => read(key) === key));

	const stored = new Map();
	const storage = { getItem: (key) => stored.has(key) ? stored.get(key) : null, setItem: (key, value) => stored.set(key, value) };
	const shortcuts = new Shortcuts(storage, "keys");
	shortcuts.set("fit", ["K"]);
	const moved = shortcuts.find("K") === "fit" && !shortcuts.get("split").includes("K");
	const reopened = new Shortcuts(storage, "keys");
	check("Shortcuts are remembered, and only do one thing", moved && reopened.find("K") === "fit" && !reopened.get("split").includes("K"));
	reopened.reset("split");
	check("Resetting a shortcut takes its keys back", reopened.find("K") === "split" && reopened.get("fit").length === 0);
	reopened.set("redo", ["Ctrl+Y"]);
	reopened.set("save", []);
	const removed = reopened.find("Ctrl+Shift+Z") === null && reopened.find("Ctrl+S") === null;
	reopened.resetAll();
	check("Shortcuts can be removed and reset", removed && reopened.find("Ctrl+S") === "save" && stored.get("keys") === "{}");
	reopened.set("splitPiece", ["Ctrl+K"]);
	reopened.set("stretchWord", ["K"]);
	const mouse = new Shortcuts(storage, "keys");
	watchMouseKeys(mouse, readKeys);
	const ctrl = { ctrlKey: true };
	check("Mouse bindings persist separately from keyboard commands", mouse.find("K") === "split" &&
		mouse.find("K", "stretchWord") === "stretchWord" && mouse.getFirst("splitPiece") === "Ctrl+K");
	document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "k", code: "KeyK", ctrlKey: true, bubbles: true }));
	check("A letter can be held with Ctrl for a drag", mouseMatches("splitPiece", ctrl) && !mouseMatches("splitPiece", {}));
	document.body.dispatchEvent(new KeyboardEvent("keyup", { key: "k", code: "KeyK", ctrlKey: true, bubbles: true }));
	check("Releasing the letter ends its drag binding", !mouseMatches("splitPiece", ctrl) && mouseMatches("fineDrag", ctrl));
	mouse.set("scrollAcross", ["Alt"]);
	check("A wheel binding only replaces a conflicting wheel action", mouseMatches("scrollAcross", { altKey: true }) &&
		!mouseMatches("scrollTracks", { altKey: true }) && mouseMatches("ignoreSnap", { altKey: true }));
	mouse.set("save", ["F8"]);
	mouse.resetAll(MOUSE);
	const wheel = (keys, deltas, overrides = {}, isCtrlHeld = Boolean(keys.ctrlKey)) => {
		const calls = [];
		const scroller = { scrollTop: 0 };
		const lanes = { getBoundingClientRect: () => ({ left: 100 }) };
		const view = { scroller, lanes, overview: {}, scroll: 0, zoom: 1, isSingle: false, setView: (scroll) => calls.push(`across ${scroll}`), scrollByPixels: (pixels) => calls.push(`across ${pixels}`), zoomAt: (x, amount) => calls.push(`zoom ${x} ${amount < 1 ? "in" : "out"}`), ...overrides };
		const e = { clientX: 150, deltaX: 0, deltaY: 0, ...keys, ...deltas, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
		Object.assign(Object.create(TimelineInput.prototype), { view, drag: null, rulerDrag: null, isCtrlHeld, actions: { scaleTracks: () => calls.push("heights") } }).turnWheel(e, scroller);
		if (scroller.scrollTop) calls.push(`down ${scroller.scrollTop}`);
		return calls.join() || (e.defaultPrevented ? "nothing" : "browser");
	};
	const [down, sideways] = [{ deltaY: 100 }, { deltaX: 100 }];
	check("The wheel zooms, Shift moves sideways and Ctrl moves up and down", wheel({}, down) === "zoom 50 out" && wheel({}, { deltaY: -100 }) === "zoom 50 in" && wheel({ shiftKey: true }, down) === "across 100" && wheel({ shiftKey: true }, sideways) === "across 100" && wheel(ctrl, down) === "down 100");
	const overList = { clientX: 20 };
	check("The track list scrolls, and Ctrl changes the height of tracks", wheel({}, { ...down, ...overList }) === "browser" && wheel(ctrl, { ...down, ...overList }) === "heights");
	check("Pinching a trackpad zooms, but small scrolls with Ctrl held don't", wheel(ctrl, { deltaY: -5 }, {}, false) === "zoom 50 in" && wheel(ctrl, { deltaY: 5 }) === "down 5");
	check("Trackpads move sideways without keys, and so does Ctrl in single view", wheel({}, sideways) === "across 100" && wheel(ctrl, down, { isSingle: true }) === "across 100");
	mouse.set("scrollTracks", [""]);
	mouse.set("wheelZoom", ["Ctrl"]);
	check("What the wheel does can be swapped", wheel({}, down) === "browser" && wheel(ctrl, down) === "zoom 50 out" && wheel(ctrl, { ...down, ...overList }) === "heights");
	mouse.resetAll(MOUSE);
	check("Resetting mouse shortcuts keeps keyboard changes", mouse.getFirst("save") === "F8" && mouse.getFirst("stretchWord") === "Shift");
	check("Shift stretches words and Ctrl separates labels", mouseMatches("stretchWord", { shiftKey: true }) && !mouseMatches("stretchWord", ctrl) &&
		mouseMatches("separateLabels", ctrl) && !mouseMatches("separateLabels", { shiftKey: true }));
	check("Reset restores combined boundary gestures", ["stretchWord", "separateLabels"].every((id) =>
		mouseMatches(id, { ctrlKey: true, shiftKey: true })));
	const shift = { shiftKey: true };
	check("Shift splits out words and the selected time, and Ctrl doesn't", ["splitWord", "splitPiece"].every((id) => mouseMatches(id, shift, true) && !mouseMatches(id, ctrl, true)) && !mouseMatches("splitWord", {}) && !mouseMatches("splitPiece", {}));
	mouse.set("splitWord", ["", "Ctrl"]);
	check("A key for splitting words is told apart from dragging alone", mouseMatches("splitWord", {}) && !mouseMatches("splitWord", {}, true) && mouseMatches("splitWord", ctrl, true) && mouse.getFirst("splitPiece") === "Shift");
	mouse.reset("splitWord");
	stored.set("keys", "{\"save\": 5, \"gone\": [\"Q\"]");
	check("Damaged shortcuts are ignored", new Shortcuts(storage, "keys").find("Ctrl+S") === "save");
}

async function checkCommands() {
	const ids = COMMANDS.map(({ id }) => id);
	const keys = COMMANDS.flatMap((command) => command.keys);
	check("Commands have different IDs and keys", new Set(ids).size === ids.length && new Set(keys).size === keys.length);
	const blocked = COMMANDS.filter((command) => ["Ctrl+N", "Ctrl+W", "Ctrl+T"].includes(command.keys[0])).map(({ id }) => id);
	check("Menus never show keys which browsers keep for themselves", blocked.length === 0, blocked.join());

	const isKnown = (value, options) => value === undefined || options.includes(value);
	const names = ["id", "group", "label", "name", "keys", "run", "canRun", "isChecked", "where", "usesFiles", "once", "hasButton", "dragging"];
	const wrong = COMMANDS.filter((command) => typeof command.run !== "function" || !Object.keys(command).every((name) => names.includes(name))
		|| !isKnown(command.where, ["session", "open", "anywhere"]) || !isKnown(command.dragging, ["edit", "wait", "never", "play", "zoom"]));
	check("Commands are described properly", wrong.length === 0, wrong.map(({ id }) => id).join());

	const list = (place) => COMMANDS.filter((command) => isAvailable(command, place)).map(({ id }) => id).join();
	const nothing = { hasSession: false, isFile: false, area: "clips" };
	check("Without a session, only commands which don't need one work", list(nothing) === "undo,redo,new,open,exportPreset,import,preferences" && list({ ...nothing, area: "files" }) === "undo,redo,delete,selectAll,group,ungroup,new,open,exportPreset,import,preferences");
	const file = list({ hasSession: true, isFile: true, area: "clips" }).split(",");
	check("Recordings can be played and copied, but not cut", ["playStop", "copy", "selectAll", "undo", "delete", "renameLabel", "join", "splitTool"].every((id) => file.includes(id)) && ["cut", "split", "record", "addTrack"].every((id) => !file.includes(id)));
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
	const files = Object.assign(Object.create(Files.prototype), { studio, library, view, engine: {} });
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
		session.saved = session.state;
		return { session: session };
	};
	const [other, deleted] = [createUse(), createUse()];
	const copied = structuredClone(other.session.state);
	const isUsing = (start, end) => [other.session.state, other.session.undoStack[0], deleted.session.state, copied].every(({ clips: [clip] }) => isClose(clip.offset, start) && isClose(getSourceEnd(clip), end) && isClose(clip.start, 4) && isClose(clip.duration, 1));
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
	check("Sliding a word slides what clips play, without stretching them", isUsing(1.2, 2.2) && other.session.state.clips[0].stretch === undefined && isUnsaved(other.session) && other.session.undoStack.length === 1);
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

// Presses and lets go of the mouse without moving it, on every kind of edge
function checkEdgeClicks() {
	const project = new Project(createSession(createExample()));
	const library = new Library(null);
	const tiers = [{ name: "words", labels: [{ start: 2, end: 4, label: "yes" }] }];
	const words = library.addTranscript("Yes.json", tiers);
	const audio = library.add("audio", "Yes.wav", { duration: 10 });
	library.group([audio, words]);
	project.state.groups[0].files = library.getGroupFiles(audio.id);
	project.state.tracks.forEach((track) => { track.height = 100; });
	const lanes = { style: {}, setPointerCapture() {}, getBoundingClientRect: () => ({ left: 0, top: 0 }) };
	const view = Object.assign(Object.create(TimelineView.prototype), { project, library, edges: new Map(), matches: new Map(), mixes: new Map(), lanes, scroll: 0, zoom: 0.01, scroller: { scrollTop: 0 }, queueDraw() {}, range: null, selection: new Set(), playhead: 0 });
	const calls = [];
	const actions = {
		activateRow() {}, select: (ids) => { view.selection = ids; },
		clearRange: () => { view.range = null; },
		seek: (time) => { calls.push(time); }
	};
	const input = Object.assign(Object.create(TimelineInput.prototype), { project, view, actions, chosenTool: "select", snapsTo: {}, canSnap: false, drag: null, rulerDrag: null });
	const click = (x, y, keys = {}) => {
		calls.length = 0;
		input.press({ button: 0, clientX: x, clientY: y, pointerId: 1, ...keys });
		input.release();
		return calls.join();
	};
	const clip = project.state.clips[0];
	check("Clicking an edge of a clip moves the playhead to it", click(102, 60) === "1" && click(1098, 60) === "11" && view.selection.has(clip.id));
	check("Clicking a clip's name only selects it", click(500, 5) === "" && view.selection.has(clip.id));
	check("Clicking an edge to select several clips leaves the playhead", click(102, 60, { shiftKey: true }) === "" && click(102, 60, { ctrlKey: true }) === "", calls.join());
	const keeps = (x, keys) => {
		const range = { top: 0, bottom: 0, start: 2, end: 4 };
		Object.assign(view, { range, selection: new Set([clip.id]), isRangeSelected: true, gap: null });
		const time = click(x, 60, keys);
		return `${time} ${view.range === range} ${view.selection.has(clip.id)}`;
	};
	const kept = [keeps(600, { ctrlKey: true }), keeps(600, { shiftKey: true }), keeps(600, {})];
	check("Clicking inside a clip with Ctrl or Shift moves the playhead and keeps the time selection", kept.join() === "6 true true,6 true true,6 false false", kept.join());
	Object.assign(view, { range: null, selection: new Set([clip.id]), isRangeSelected: false });

	// Deleting whole clips, whether the time selection is active or dimmed
	const deleting = new Project(createSession(createExample()));
	const ids = () => deleting.state.clips.map((item) => item.id);
	const first = deleting.state.clips[0];
	const all = ids();
	const others = all.filter((id) => id !== first.id).join();
	const editing = Object.assign(Object.create(ClipEditing.prototype), { project: deleting, view, studio: { area: "clips", get selected() { return deleting.state.clips.filter((item) => view.selection.has(item.id)); } } });
	const time = { top: 0, bottom: 0, start: first.start + 0.5, end: first.start + 1 };
	const deleted = [[true, new Set()], [false, new Set([first.id])]].map(([isRangeSelected, selection]) => {
		Object.assign(view, { range: time, isRangeSelected, selection, gap: null });
		editing.deleteWhole();
		const isRight = ids().join() === others && view.range === time;
		deleting.undo();
		return isRight && ids().join() === all.join();
	});
	check("Deleting whole clips ignores the time selection, keeps it, and is one undo", deleted.every(Boolean), deleted.join());
	view.selection = new Set([first.id]);
	editing.studio.area = "tracks";
	editing.deleteWhole();
	check("Deleting whole clips does nothing if tracks were clicked last", ids().join() === all.join());
	Object.assign(view, { range: null, selection: new Set([clip.id]), isRangeSelected: false });

	checkNeighbourDrags(project, library, lanes);
	checkInsideDrags(lanes);

	// Dragging the playhead past the edge, which waits for the next frame before scrolling
	const nextFrame = window.requestAnimationFrame;
	const frames = [];
	window.requestAnimationFrame = (step) => frames.push(step);
	const ruler = { setPointerCapture() {}, getBoundingClientRect: () => ({ left: 0 }) };
	const scrolling = Object.assign(Object.create(TimelineView.prototype), { project, library, lanes: { clientWidth: 800 }, ruler, scroll: 0, zoom: 0.01, lastLength: 30, lastWidth: 800, range: null, recording: null, isSingle: false, queueDraw() {} });
	const scrolled = [true, false].map((followsPlayhead) => {
		Object.assign(scrolling, { followsPlayhead, scroll: 0 });
		const dragger = Object.assign(Object.create(TimelineInput.prototype), { project, view: scrolling, actions: { startSeek() {}, endSeek() {}, seek: (time) => { calls.push(time); } }, snapsTo: {}, canSnap: false, drag: null, rulerDrag: null });
		dragger.pressRuler({ button: 0, clientX: 850, pointerId: 1 });
		frames.pop()();
		dragger.releaseRuler();
		return `${scrolling.scroll.toFixed(3)} ${calls.pop().toFixed(3)}`;
	});
	window.requestAnimationFrame = nextFrame;
	check("Dragging the playhead past the edge scrolls, even if the view doesn't follow it", scrolled[0] === "0.100 8.600" && scrolled[0] === scrolled[1], scrolled.join(", "));

	// Dragging fades, by the same functions as the mouse
	input.scrollNearEdges = () => {};
	view.isClipMissing = () => false;
	view.isSingle = false;
	const refresh = () => { view.edges = findEdges(findFades(project.state)); };
	const drag = (from, to) => {
		refresh();
		input.press({ button: 0, clientX: from[0], clientY: from[1], pointerId: 1 });
		input.move({ clientX: to[0], clientY: to[1] });
		input.release();
		refresh();
		return project.state.clips[0];
	};
	const corner = view.getFadeHandles(clip).find((handle) => !handle.isStart);
	check("Fades start right below the title of clips with a transcript, level with their corners", corner.y === view.nameHeight && corner.top === corner.y, `${corner.y} ${corner.top}`);
	const faded = structuredClone(drag([corner.x + 1, corner.y + 2], [corner.x - 199, corner.y + 2]));
	check("Dragging a corner fades the clip out, even from just outside it", isClose(faded.fadeOut, 2) && faded.duration === clip.duration, JSON.stringify(faded));
	const findShown = (point, drag = null) => { Object.assign(input, { hover: point, drag: drag }); return input.findFadeClips().length; };
	const shown = [findShown({ x: 500, y: 60 }), findShown({ x: 1500, y: 60 }), findShown({ x: 500, y: 160 }), findShown(null), findShown({ x: 500, y: 60 }, { type: "bar" }), findShown(null, { fade: {}, clip: clip })].join();
	findShown(null);
	check("Fades only have handles while the mouse is over the clip, or dragging one", shown === "1,0,0,0,0,1", shown);
	const dot = view.getFadeHandles(project.state.clips[0]).find((handle) => handle.part === "middle");
	const lowered = drag([dot.x, dot.y], [dot.x, dot.y + dot.height / 4]);
	check("Dragging the dot changes the middle", isClose(lowered.fadeOutMiddle, 0.25), lowered.fadeOutMiddle);
	input.getPoint = (e) => ({ x: e.clientX, y: e.clientY });
	const lower = view.getFadeHandles(lowered).find((handle) => handle.part === "middle");
	input.doubleClick({ clientX: lower.x, clientY: lower.y });
	refresh();
	input.doubleClick({ clientX: corner.x - 202, clientY: corner.y + 2 });
	refresh();
	check("Double clicking the dot and the corner resets them", project.state.clips[0].fadeOutMiddle === undefined && project.state.clips[0].fadeOut === undefined, JSON.stringify(project.state.clips[0]));
	delete input.getPoint;

	const range = { top: 0, bottom: 1, start: 5, end: 7 };
	view.range = range;
	const ends = [click(502, 60), click(698, 60), click(698, 160)].join(" ");
	check("Clicking an end of the range moves the playhead to it, and keeps the range", ends === "5 7 7" && view.range === range, ends);
	// Both ends of the range on the edges of the clip, like double clicking it. The clip is from 1 to 11
	Object.assign(actions, {
		setRange: (range) => { view.range = range; },
		selectRange: (range) => { view.range = range; view.isRangeSelected = true; },
		finishRange: () => { calls.push("finish"); },
		activateTrack() {}
	});
	const getSpans = () => [project.state.clips[0].start, clipEnd(project.state.clips[0]), view.range.start, view.range.end].map((time) => time.toFixed(2)).join(" ");
	const resize = (from, to, whole = { top: 0, bottom: 0, start: 1, end: 11 }, tool = "select") => {
		// It's dimmed, or dragging an end would change everything in it instead
		Object.assign(view, { range: whole, isRangeSelected: false, selection: new Set([clip.id]) });
		input.chosenTool = tool;
		calls.length = 0;
		input.press({ button: 0, clientX: from, clientY: 60, pointerId: 1 });
		input.move({ clientX: to, clientY: 60 });
		const spans = getSpans();
		input.cancel();
		input.chosenTool = "select";
		return `${spans}, ${getSpans()}`;
	};
	const unmoved = "1.00 11.00 1.00 11.00";
	const inside = [resize(1098, 898), resize(1104, 904), resize(102, 302), resize(97, 297)];
	check("Resizing a clip resizes a range on the same edge, from either side of it, and Escape puts both back", inside.join() === [
		`1.00 9.00 1.00 9.00, ${unmoved}`, `1.00 9.00 1.00 9.00, ${unmoved}`, `3.00 11.00 3.00 11.00, ${unmoved}`, `3.00 11.00 3.00 11.00, ${unmoved}`].join(), inside.join("; "));
	const partly = [resize(1098, 898, { top: 0, bottom: 0, start: 5, end: 11 }), resize(1098, 298, { top: 0, bottom: 0, start: 5, end: 11 }), resize(1098, 898, { top: 0, bottom: 0, start: 1, end: 7 })].map((spans) => spans.split(",")[0]);
	check("Ends of the range which aren't on the edge stay still", partly.join() === "1.00 9.00 5.00 9.00,1.00 3.00 5.00 5.00,1.00 9.00 1.00 7.00", partly.join());
	check("Rippling the start of a clip keeps the range around it", resize(102, 302, undefined, "ripple").startsWith("1.00 9.00 1.00 9.00"), resize(102, 302, undefined, "ripple"));
	view.range = { top: 0, bottom: 0, start: 1, end: 11 };
	check("Clicking a shared edge keeps the range", click(1098, 60) === "11" && view.range.end === 11, calls.join());
	view.range = range;
	check("Clicking anywhere else clears the range", click(600, 60) === "6" && view.range === null);

	project.switchTo(createFileTab({ name: audio.name, files: library.getGroupFiles(audio.id), duration: 10 }, words).session);
	view.isSingle = true;
	const edges = [click(203, 8), click(397, 8)].join(" ");
	check("Clicking an edge of a word moves the playhead to it", edges === "2 4" && project.undoStack.length === 0, edges);
	check("Clicking inside a word moves the playhead to the mouse", click(300, 8) === "3", calls.join());
	project.state.clips[0].reversed = true;
	check("Edges of reversed words are where they're drawn", click(602, 8) === "6", calls.join());
}

// The same as the mouse, on a clip from 1 to 11 which says "yes" from 3 to 5
function checkNeighbourDrags(example, library, lanes) {
	const project = new Project(createSession(structuredClone(example.state)));
	const view = Object.assign(Object.create(TimelineView.prototype), { project, library, edges: new Map(), matches: new Map(), mixes: new Map(), lanes, scroll: 0, zoom: 0.01, scroller: { scrollTop: 0 }, queueDraw() {}, isClipMissing: () => false, range: null, selection: new Set(), playhead: 0 });
	const actions = {
		activateRow() {}, activateTrack() {}, seek() {}, finishRange() {},
		clearRange: () => { view.range = null; }, setRange: (range) => { view.range = range; }, selectRange: (range) => { view.range = range; },
		select: (ids) => { view.selection = ids; }, join: (ids) => project.change((state) => mergeClips(state, ids))
	};
	const input = Object.assign(Object.create(TimelineInput.prototype), { project, view, actions, chosenTool: "select", snapsTo: {}, canSnap: false, overwrites: false, drag: null, rulerDrag: null });
	input.scrollNearEdges = () => {};
	const spans = () => [...project.state.clips].sort((a, b) => a.start - b.start).map((clip) => `${Number(clip.start.toFixed(2))}-${Number(clipEnd(clip).toFixed(2))}`).join(" ");
	const send = (x, keys = {}) => ({ button: 0, clientX: x, clientY: 60, pointerId: 1, ...keys });
	const drag = (from, to, keys, end = () => input.release()) => {
		input.press(send(from, keys));
		input.move(send(to, keys));
		end();
		return spans();
	};
	const shift = { shiftKey: true };
	const both = { shiftKey: true, ctrlKey: true };
	const cancelled = drag(302, 402, shift, () => input.cancel());
	check("Escape puts back a clip which was split by stretching its words", cancelled === "1-11" && project.undoStack.length === 0, cancelled);
	input.press(send(302, shift));
	input.release();
	check("Clicking a boundary without dragging doesn't split it", spans() === "1-11");
	const stretched = drag(302, 402, shift);
	check("Shift+dragging between words splits them out and stretches both", stretched === "1-4 4-5 5-11" && project.undoStack.length === 1, stretched);
	check("The middle of a word is still split out", input.findPiece({ ...input.getPoint(send(450, shift)) }) !== null && input.findJunction(input.getPoint(send(450, shift))) === null);
	const edges = (keys) => { input.hover = input.getPoint(send(398, keys)); const { edges } = input.findTrimEdge(); input.hover = null; return edges.length; };
	check("Both sides of a shared edge have brackets, unless only one would change", edges({}) === 1 && edges({ ctrlKey: true }) === 1 && edges(both) === 1 && edges(shift) === 2);
	const results = [drag(498, 448, shift), (project.undo(), drag(495, 445, {})), (project.undo(), drag(495, 445, { ctrlKey: true })), (project.undo(), drag(402, 442, both))];
	project.undo();
	check("Only Shift moves both sides of a shared edge, unless Ctrl is held too", results.join() === "1-4 4-4.5 4.5-11,1-4 4-4.5 5-11,1-4 4-4.5 5-11,1-4 4.4-5 5-11", results.join());
	input.press(send(495));
	const switched = [{}, shift, {}].map((keys) => { input.move(send(445, keys)); return spans(); });
	input.cancel();
	check("Shift can be pressed and let go of while dragging", switched.join() === "1-4 4-4.5 5-11,1-4 4-4.5 4.5-11,1-4 4-4.5 5-11", switched.join());
	input.press(send(398));
	input.move(send(348));
	input.interrupt(() => project.change((state) => splitClips(state, idsOf(state.clips), 2)));
	input.move(send(298));
	input.release();
	check("Splitting while dragging a shared edge keeps hold of it", spans() === "1-2 2-3 4-5 5-11", spans());
	while (project.undoStack.length > 1) project.undo();
	input.doubleClick(send(401));
	check("Double clicking the line between two clips joins them", spans() === "1-5 5-11", spans());
	view.range = { top: 0, bottom: 0, start: 1, end: 5 };
	const followed = drag(498, 598, shift);
	const followedEnd = view.range.end;
	project.undo();
	view.range = { top: 0, bottom: 0, start: 1, end: 5 };
	const within = drag(495, 595, shift);
	check("Shift+dragging an edge stretches it even inside the selected time", within === "1-6 6-11", within);
	project.undo();

	// The split tool
	view.range = null;
	while (project.undoStack.length > 0) project.undo();
	const editing = Object.assign(Object.create(ClipEditing.prototype), { project, view, input, studio: { area: "clips", get selected() { return project.state.clips.filter(({ id }) => view.selection.has(id)); }, select: actions.select, setStatus(text) { this.status = text; } } });
	actions.useSplitTool = (plan) => editing.useSplitTool(plan);
	Object.assign(input, { chosenTool: "split", splitting: new ClipSplitting(input) });
	const clickSplit = (x, keys, to = x, isQuick = false) => {
		if (!isQuick) input.splitting.guard.last = null;
		return drag(x, to, keys);
	};
	view.selection = new Set();
	const clicked = [clickSplit(700), clickSplit(702), clickSplit(600, {}, 800), clickSplit(803, {}, 803, true)];
	check("The split tool merges at a dotted edge, and dragging chooses where", findContinued(project.state).size === 1 && clicked.join() === "1-7 7-11,1-11,1-8 8-11,1-8 8-11" && project.undoStack.length === 3, clicked.join());
	check("The second click of a double click is ignored", clicked[3] === clicked[2]);
	check("Splitting with the tool selects nothing new", view.selection.size === 0, view.selection.size);
	const heldSplit = drag(400, 500, {}, () => input.cancel());
	check("Escape stops a split before the mouse is let go", heldSplit === "1-8 8-11" && !input.drag, heldSplit);
	while (project.undoStack.length > 0) project.undo();
	view.selection = idsOf(project.state.clips);
	const tooClose = clickSplit(101);
	check("Too close to the edge of a clip, it says so", tooClose === "1-11" && /too close/.test(editing.studio.status), `${tooClose} ${editing.studio.status}`);
	while (project.undoStack.length > 0) project.undo();
	clickSplit(700);
	check("Both halves of a selected clip stay selected", view.selection.size === 2, view.selection.size);
	view.selection = new Set([project.state.clips.find(({ start }) => start === 7).id]);
	clickSplit(700);
	check("Merging selects the whole clip if either side was", view.selection.size === 1 && view.selection.has(project.state.clips[0].id) && project.state.clips.length === 1, [...view.selection].join());
	project.undo();
	project.change((state) => editBoundaries(state, idsOf(state.clips), "separate"));
	const rejoined = clickSplit(700);
	check("Clicking a solid edge joins it without merging", rejoined === "1-7 7-11" && findContinued(project.state).size === 1, rejoined);
	project.change((state) => {
		const second = state.clips.find(({ start }) => start === 7);
		second.offset -= 1;
	});
	const unmerged = clickSplit(700);
	check("A dotted edge which can't merge is separated", unmerged === "1-7 7-11" && findContinued(project.state).size === 0, unmerged);
	while (project.undoStack.length > 1) project.undo();
	view.selection = idsOf(project.state.clips);
	input.chosenTool = "select";
	input.hover = { x: 701, y: 60 };
	editing.split();
	check("K and J keep the clips which were selected", view.selection.size === 2, view.selection.size);
	check("K at a dotted boundary separates without leaving a sliver", !findContinued(project.state).size && project.state.clips.length === 2 && !editing.canSplit);
	const oneSide = drag(699, 599, shift);
	check("Shift at a solid boundary only stretches one side", oneSide === "1-6 7-11", oneSide);
	project.undo();
	input.hover = { x: 701, y: 60 };
	editing.join();
	check("J at the same place restores the join", findContinued(project.state).size === 1);
	editing.join();
	check("Another J merges continuous clips", project.state.clips.length === 1);
	check("A merged clip stays selected", view.selection.size === 1, view.selection.size);
	const countSelected = (selection) => {
		view.selection = selection;
		editing.split();
		const split = view.selection.size;
		const left = project.state.clips.find(({ start }) => start === 1);
		if (split) view.selection = new Set([left.id]);
		editing.join();
		return `${split} ${view.selection.size}`;
	};
	const keptCounts = [countSelected(new Set()), countSelected(idsOf(project.state.clips))].join();
	check("K and J select nothing new, but merging includes the half which wasn't selected", keptCounts === "0 0,2 1" && project.state.clips.length === 1, keptCounts);
	// From 1 to 7 and 5 to 11, playing different sounds
	while (project.undoStack.length > 0) project.undo();
	project.change((state) => {
		const [second] = splitClips(state, idsOf(state.clips), 6);
		trimLinked(state, state.clips[0], 7, false);
		trimLinked(state, second, 5, true);
		second.offset -= 1;
	});
	const overlapped = spans();
	const useOverlap = (edit) => {
		edit();
		const found = `${spans()} ${findContinued(project.state).size}`;
		project.undo();
		return found;
	};
	view.selection = new Set();
	input.hover = { x: 650, y: 60, noSnap: true };
	const overMouse = [useOverlap(() => editing.join()), useOverlap(() => editing.split())];
	input.hover = { x: 300, y: 60, noSnap: true };
	const besideMouse = [editing.findMeeting(input.hover), useOverlap(() => editing.split())];
	input.hover = null;
	view.playhead = 5.5;
	const atPlayhead = [useOverlap(() => editing.join()), useOverlap(() => editing.split())];
	view.selection = idsOf(project.state.clips);
	view.playhead = 0;
	const fromSelection = useOverlap(() => editing.join());
	check("J joins and K cuts a crossfade under the mouse", overlapped === "1-7 5-11" && overMouse.join() === "1-6 6-11 1,1-6.5 6.5-11 0", `${overlapped}, ${overMouse.join()}`);
	check("Beside a crossfade they're the same as usual", besideMouse[0] === null && besideMouse[1] === "1-3 3-7 5-11 1", besideMouse.join());
	check("J joins and K cuts a crossfade at the playhead", atPlayhead.join() === "1-6 6-11 1,1-5.5 5.5-11 0", atPlayhead.join());
	check("J joins selected clips which overlap", fromSelection === "1-6 6-11 1", fromSelection);
	input.chosenTool = "split";
	const toolCut = clickSplit(600);
	check("The split tool cuts a crossfade, then joins the edge", toolCut === "1-6 6-11" && findContinued(project.state).size === 0 && clickSplit(600) === "1-6 6-11" && findContinued(project.state).size === 1, toolCut);
	input.hover = null;
	input.chosenTool = "split";
	while (project.undoStack.length > 0) project.undo();
	project.change((state) => {
		addTrack(state);
		const other = structuredClone(state.clips[0]);
		state.clips.push(Object.assign(other, { id: state.nextId++, track: state.tracks.at(-1).id }));
	});
	const counts = [clickSplit(700), clickSplit(900, shift), clickSplit(900, shift), clickSplit(900)].map((text) => text.split(" ").length);
	check("Shift splits and merges every track, and a plain click only one", counts.join() === "3,5,3,4", counts.join());
	input.chosenTool = "select";

	// The ripple edit tool
	view.range = null;
	while (project.undoStack.length > 0) project.undo();
	Object.assign(input, { chosenTool: "ripple", ripplesAllTracks: false });
	const moved = [drag(298, 398, shift), (project.undo(), drag(302, 402, shift)), (project.undo(), drag(498, 598, shift))];
	project.undo();
	check("Ripple stretching a word moves the rest of its clip along", moved.join() === "1-4 4-12,1-3 3-4 4-10,1-3 3-6 6-12", moved.join());
	input.hover = input.getPoint(send(298, shift));
	const bracket = input.findTrimEdge();
	input.hover = null;
	project.change((state) => splitClips(state, idsOf(state.clips), 5));
	const alone = ["select", "ripple"].map((tool) => {
		input.chosenTool = tool;
		const found = [drag(495, 395, { ctrlKey: true }), (project.undo(), drag(495, 595, both)), (project.undo(), drag(298, 398, both))];
		project.undo();
		return found.join();
	});
	check("Ctrl only changes one clip with the ripple edit tool, the same as the select tool", alone[0] === "1-4 5-11,1-6 5-11,1-4 3-5 5-11" && alone[0] === alone[1], alone.join(" / "));
	input.press(send(495));
	input.move(send(395));
	const rippling = spans();
	input.move(send(395, { ctrlKey: true }));
	const held = spans();
	input.move(send(395));
	check("Ctrl can be pressed and let go of while rippling", rippling === "1-4 4-10" && held === "1-4 5-11" && spans() === rippling, `${rippling}, ${held}, ${spans()}`);
	input.cancel();
	const places = [[495, 60], [503, 60], [300, 60], [450, 60], [110, 20], [490, 20], [450, 8]].flatMap(([x, y]) => [{}, shift, { ctrlKey: true }, both].flatMap((keys) => [null, { top: 0, bottom: 0, start: 1, end: 5 }, { top: 0, bottom: 0, start: 2, end: 4.96 }].map((range) => ({ x, y, keys, range }))));
	const differences = places.filter(({ x, y, keys, range }) => {
		view.range = range;
		const [select, ripple] = ["select", "ripple"].map((tool) => {
			input.chosenTool = tool;
			const point = input.getPoint({ ...send(x, keys), clientY: y });
			const { hit, fade, isShared } = input.findTarget(point);
			return JSON.stringify([hit && hit.clip.id, hit && hit.part, fade && fade.part, isShared, input.getRangeEnd(x, y), Boolean(input.findPiece(point)), Boolean(input.findJunction(point))]);
		});
		return select !== ripple;
	});
	view.range = null;
	input.chosenTool = "ripple";
	check("The ripple edit tool grabs the same things as the select tool everywhere", differences.length === 0, JSON.stringify(differences));
	input.hover = input.getPoint({ ...send(110), clientY: 30 });
	const fadeClips = input.findFadeClips().length;
	input.hover = null;
	check("Fades have handles with the ripple edit tool", fadeClips === 1, fadeClips);
	check("Ripple stretching has one sky blue bracket", bracket.isRipple && bracket.edges.length === 1 && !bracket.edges[0].isStart);
	input.chosenTool = "select";
	// Overwriting. Its key is Ctrl, which switches it
	view.range = null;
	while (project.undoStack.length > 0) project.undo();
	project.change((state) => {
		trimEnd(state, state.clips[0], 5);
		const other = { ...structuredClone(state.clips[0]), id: state.nextId++, start: 7 };
		state.clips.push(other);
	});
	const attempt = (...args) => {
		const found = drag(...args);
		project.undo();
		return found;
	};
	view.scroller.scrollHeight = 100; // Moving clips needs to know how far down they can go
	const title = { clientY: 4 };
	const ctrl = { ctrlKey: true };
	const overwriting = [false, true].map((isOn) => {
		input.overwrites = isOn;
		return [attempt(150, 450, title), attempt(150, 450, { ...title, ...ctrl }), attempt(497, 797), attempt(497, 797, ctrl), attempt(497, 797, both)].join();
	});
	const [fades, replaces] = ["4-8 7-11", "4-8 8-11"];
	const [longer, trims] = ["1-8 7-11", "1-8 8-11"];
	check("Moving or trimming over a clip fades into it, or cuts it with Overwrite or Ctrl", overwriting[0] === [fades, replaces, longer, trims, longer].join(), overwriting[0]);
	check("With Overwrite on, Ctrl fades instead, except while stretching", overwriting[1] === [replaces, fades, trims, longer, trims].join(), overwriting[1]);
	input.press(send(150, title));
	const passing = [750, 150].map((x) => { input.move(send(x, title)); return spans(); });
	input.release();
	check("Dragging past a clip and back leaves it alone", passing.join() === "7-11,1-5 7-11", passing.join());
	input.overwrites = false;
	check("A range on a shared edge follows it", followed === "1-6 6-11" && isClose(followedEnd, 6), followed);

	// Several selected clips, as lists of starts for each track. They're all 2 seconds long and play the recording from 3
	const look = () => project.state.tracks.map(({ id }) => project.state.clips.filter(({ track }) => track === id).sort((a, b) => a.start - b.start).map((clip) => `${Number(clip.start.toFixed(2))}-${Number(clipEnd(clip).toFixed(2))}`).join(" ")).filter(Boolean).join(" / ");
	const place = (...rows) => {
		while (project.undoStack.length > 0) project.undo();
		project.change((state) => {
			while (state.tracks.length < rows.length) addTrack(state);
			const [clip] = state.clips;
			state.clips = rows.flatMap((starts, row) => starts.map((start) => ({ ...structuredClone(clip), id: state.nextId++, track: state.tracks[row].id, start: start, offset: 3, duration: 2 })));
		});
		Object.assign(view, { range: null, gap: null, isRangeSelected: false, selection: idsOf(project.state.clips) });
	};
	const pull = (from, to, keys, { tool = "select", allTracks = false } = {}) => {
		Object.assign(input, { chosenTool: tool, ripplesAllTracks: allTracks });
		drag(from, to, keys);
		const found = look();
		project.undo();
		input.chosenTool = "select";
		return found;
	};
	const ripple = { tool: "ripple" };
	const tape = { tool: "ripple", allTracks: true };
	place([1, 5], [2]);
	input.hover = input.getPoint(send(298));
	const several = input.findTrimEdge().edges.length;
	input.hover = input.getPoint(send(298, both));
	const single = input.findTrimEdge().edges.length;
	input.hover = null;
	check("Every selected clip has a bracket if its edge would move", several === 3 && single === 1, `${several} ${single}`);
	const ends = [pull(298, 248), pull(298, 348), pull(102, 152)];
	check("Trimming an edge trims every selected clip by the same distance", ends.join() === "1-2.5 5-6.5 / 2-3.5,1-3.5 5-7.5 / 2-4.5,1.5-3 5.5-7 / 2.5-4", ends.join());
	const limited = pull(298, 1098);
	check("Each is trimmed as far as its own recording goes", limited === "1-8 5-12 / 2-9", limited);
	const stretches = [pull(298, 398, shift), pull(102, 202, shift), pull(298, 398, both)];
	check("Stretching an edge stretches every selected clip by the same ratio, unless Ctrl is held", stretches.join() === "1-4 5-8 / 2-5,2-3 6-7 / 3-4,1-4 5-7 / 2-4", stretches.join());
	const slipped = pull(298, 248, {}, { tool: "slip" });
	check("The slip tool moves the edges of every selected clip", slipped === "1-2.5 5-6.5 / 2-3.5", slipped);
	const rippled = [pull(298, 248, {}, ripple), pull(298, 348, {}, ripple), pull(298, 398, shift, ripple), pull(298, 248, {}, tape)];
	check("Rippling several clips moves what's after each of them", rippled.join() === "1-2.5 4.5-6 / 2-3.5,1-3.5 5.5-8 / 2-4.5,1-4 6-9 / 2-5,1-2.5 4-5.5 / 2-2.5 2.5-3", rippled.join());
	view.selection = idsOf(project.state.clips.slice(1));
	const other = pull(298, 248);
	check("An edge of a clip which isn't selected only changes that one, and selects it", other === "1-2.5 5-7 / 2-4" && view.selection.size === 1 && view.selection.has(project.state.clips[0].id), other);
	Object.assign(view, { range: { top: 0, bottom: 1, start: 0.5, end: 8 }, isRangeSelected: true, selection: idsOf(project.state.clips) });
	drag(298, 248, {}, () => input.cancel());
	const restored = view.range !== null && view.range.end === 8;
	Object.assign(view, { range: { top: 0, bottom: 1, start: 0.5, end: 8 }, isRangeSelected: true, selection: idsOf(project.state.clips) });
	input.hover = null;
	const ranged = pull(298, 248);
	check("Clips which were only selected by a range change one at a time", ranged === "1-2.5 5-7 / 2-4" && restored, ranged);

	place([1, 5], [1]);
	view.selection = idsOf(project.state.clips.filter(({ start }) => start === 1));
	const taped = [pull(298, 248, {}, tape), pull(298, 348, {}, tape), pull(102, 52, {}, tape), pull(102, 152, {}, tape), pull(298, 398, shift, tape), pull(298, 198, shift, tape)];
	check("Rippling every track counts time which several clips share once", taped.join() === "1-2.5 4.5-6.5 / 1-2.5,1-3.5 5.5-7.5 / 1-3.5,1-3.5 5.5-7.5 / 1-3.5,1-2.5 4.5-6.5 / 1-2.5,1-4 6-8 / 1-4,1-2 4-6 / 1-2", taped.join());

	place([1, 3]);
	const block = [pull(498, 698, shift), pull(298, 398, shift), pull(498, 698, shift, ripple)];
	check("Selected clips which touch stretch as one from their outer edges, but not where they touch", block.join() === "1-4 4-7,1-4 3-5,1-4 4-7", block.join());
	place([1, 3, 5]);
	project.change((state) => editBoundaries(state, idsOf(state.clips), "join"));
	view.selection = idsOf(project.state.clips.slice(0, 2));
	const shared = pull(498, 598, shift);
	check("What's joined after them makes up for it", shared === "1-3.5 3.5-6 6-7", shared);
	const line = pull(298, 248, shift);
	check("Stretching at a dotted line between two of them only moves that line", line === "1-2.5 2.5-5 5-7", line);

	place([1], [1]);
	project.change((state) => linkClips(state, idsOf(state.clips)));
	const linked = [pull(298, 248), pull(298, 398, shift), pull(298, 248, {}, ripple)];
	check("Linked clips which are both selected only change once", linked.join() === "1-2.5 / 1-2.5,1-4 / 1-4,1-2.5 / 1-2.5", linked.join());

	place([1, 5]);
	input.press(send(298));
	input.move(send(288));
	input.interrupt(() => {
		project.change((state) => splitClips(state, idsOf(state.clips), 2));
		view.selection = idsOf(project.state.clips);
	});
	input.move(send(248));
	input.release();
	check("Splitting while trimming several clips keeps hold of the same ends", look() === "1-2 2-2.5 5-6.5", look());

	place([1, 5]);
	project.change((state) => { for (const clip of state.clips) clip.fadeOut = 0.5; });
	const { findTarget } = input;
	view.getFiles = () => ({ audio: 1 });
	view.mixClip = null;
	const [faded] = project.state.clips;
	input.findTarget = () => ({ hit: { clip: faded, part: "fade" }, fade: { clip: faded, isStart: false, part: "corner", time: 2.5 } });
	input.press(send(250));
	input.release();
	const isKept = view.selection.size === 2;
	input.doubleClick(send(250));
	check("Double clicking a fade resets every selected clip", isKept && project.state.clips.every(({ fadeOut }) => fadeOut === undefined), `${isKept} ${project.state.clips.map(({ fadeOut }) => fadeOut).join()}`);
	input.findTarget = findTarget;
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

function describeKinds(state, clip) {
	return Object.keys(getClipFiles(state, clip)).join("+");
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

// The Files panel with two sessions which use the same recording. Only the parts which need a page are replaced
function createFileStudio() {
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
	const studio = { library, project, view: { queueDraw() {} }, update() {}, setStatus() {}, ask: async () => "delete", engine: {}, mixing: { followUndo: (undo) => undo() } };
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
	const editing = studio.editing = Object.assign(Object.create(ClipEditing.prototype), { studio, project, copied: createState() });
	project.onEdit = () => history.clearRedo();
	project.onChange(() => files.addUsed());
	const describe = ({ session }) => session.state.clips.map((clip) => describeKinds(session.state, clip)).join() || "none";
	return { studio, library, tiers, list, audio, words, spare, handle, first, second, project, tabs, files, groups, downloads, presets, history, editing, describe };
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

async function waitUntil(isReady) {
	for (let i = 0; i < 200 && !isReady(); i++) await new Promise((resolve) => setTimeout(resolve, 5));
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

function checkDocking() {
	const container = document.createElement("div");
	const parked = document.createElement("div");
	container.style.cssText = "display: flex; width: 1000px; height: 600px";
	parked.hidden = true;
	document.body.append(container, parked);
	const names = { files: "left", clip: "right", sentence: "right", video: "right", timeline: undefined };
	const panels = Object.fromEntries(Object.entries(names).map(([id, side]) => [id, { title: id, element: document.createElement("div"), side }]));
	const tabs = (size, ...ids) => ({ type: "tabs", panels: ids, active: ids[0], size });
	const usual = { type: "split", direction: "row", children: [tabs(250, "files"), tabs(undefined, "timeline"), { type: "split", direction: "column", size: 250, children: [tabs(400, "clip", "sentence"), tabs(200, "video")] }] };
	const key = "phomeme-check-layout";
	localStorage.removeItem(key);
	const docking = new Docking(container, parked, panels, "timeline", usual, key);
	const describe = (node = docking.layout) => node.type === "tabs" ? node.panels.join("+") : `${node.direction}(${node.children.map(describe).join(" ")})`;
	const whole = describe();
	const click = (...ids) => {
		for (const id of ids) docking.getMenuItems().find((item) => item && item.label === id).action();
		return describe();
	};
	const getTicks = () => docking.getMenuItems().filter((item) => item && item.checked).map(({ label }) => label).join();
	check("Panels behind another tab are still ticked in the Window menu", getTicks() === "files,clip,sentence,video" && !docking.isVisible("sentence"), getTicks());
	const getHeight = (id) => docking.elements.get(docking.findGroup(id)).offsetHeight;
	const usualHeight = getHeight("video");
	const closed = click("sentence");
	check("Unticking a panel behind another tab closes it", closed === "row(files timeline column(clip video))" && getTicks() === "files,clip,video", closed);
	check("Ticking it adds its tab back, in front", click("sentence") === whole && docking.isVisible("sentence"), describe());
	check("Tabs go back in their usual order", click("clip", "clip") === whole, describe());
	check("Video opens below the clip settings, as tall as usual", click("video", "video") === whole && Math.abs(getHeight("video") - usualHeight) < 5, `${describe()} ${getHeight("video")} ${usualHeight}`);
	check("It doesn't matter which of them is open", click("clip", "video", "video") === "row(files timeline column(sentence video))" && click("clip") === whole, describe());
	check("They open above the video if that's all there is", click("clip", "sentence", "sentence") === "row(files timeline column(sentence video))" && click("clip") === whole, describe());
	const alone = click("clip", "sentence", "video", "video");
	check("With none of them open, they use the side of the window", alone === "row(files timeline video)" && click("clip", "sentence") === whole, `${alone} ${describe()}`);
	docking.move("clip", { group: docking.findGroup("files"), index: 1 });
	check("Panels follow the ones they belong with if those were moved", click("sentence", "sentence") === "row(files+clip+sentence timeline video)", describe());
	localStorage.removeItem(key);
	container.remove();
	parked.remove();
}

function checkSpinners() {
	const box = document.createElement("div");
	const canvas = document.createElement("canvas");
	box.append(canvas);
	const spinners = new Spinners(canvas);
	spinners.show([{ key: "a", x: 10, y: 20 }, { key: "b", x: 30, y: 20, back: "#ffffff" }]);
	const [a, b] = spinners.element.children;
	spinners.show([{ key: "b", x: 50, y: 20, back: "#ffffff" }, { key: "c", x: 70, y: 20 }]);
	check("Spinners keep turning while they move, and go once they're not needed", !a.isConnected && a.parentElement === null && b.parentElement === spinners.element && b.style.left === "50px" && spinners.element.children.length === 2);
	spinners.show([]);
	check("There are none once everything is ready", spinners.element.children.length === 0);

	// Two clips of a sentence, one by itself and one on a muted track
	const state = createState();
	addTrack(state);
	addTrack(state);
	const group = addGroup(state, "Voice", { audio: "audio" }, 10);
	for (const [i, start] of [0, 1, 3].entries()) addClip(state, group, state.tracks[0].id, start, 1, i);
	addClip(state, group, state.tracks[1].id, 0, 1, 5);
	state.tracks[1].muted = true;
	state.clips.forEach((clip) => clip.duration = 1);
	state.clips[0].sentence = state.clips[1].sentence = 99;
	const file = { buffer: null, blob: {}, status: "ready" };
	const coming = new Set();
	const library = { get: () => file, isMissing: () => false, shifter: { getKey: (run) => run.key, isComing: (key) => coming.has(key) }, crossfades: { isKnown: (state, fade) => fade.isKnown }, pitchLines: { wanted: [] } };
	const view = Object.assign(Object.create(TimelineView.prototype), { project: { state }, library: library, recording: null, lanes: { clientWidth: 500 }, scroller: { clientHeight: 300 }, runs: new Map(), edges: new Map(), selection: new Set(), scroll: 0, zoom: 0.01, range: null, isSingle: false });
	const lanes = new Map(state.tracks.map((track, i) => [track.id, { track: track, y: i * 100, height: 99 }]));
	const find = () => view.getSpinners(lanes, 300);
	const decoding = find();
	const isInside = (places) => places.length === 4 && places.every(({ x, y, back }, i) => x === [50, 150, 350, 50][i] && !back && y % 100 > 40);
	check("Every clip has a spinner inside it while its recording is decoded, even in sentences", isInside(decoding), JSON.stringify(decoding));
	Object.assign(file, { status: "waiting", blob: null });
	const queued = find();
	file.status = "downloading";
	check("They have one from when their download is waiting", isInside(queued) && isInside(find()));
	Object.assign(file, { status: "ready", blob: {} });
	view.zoom = 0.06;
	const small = find();
	check("A sentence shares one if its clips are too small for their own", small.length === 1 && small[0].key.startsWith("sentence") && small[0].back === "#8a9199", JSON.stringify(small));
	view.zoom = 0.01;
	const canvas2d = Object.assign(document.createElement("canvas"), { width: 500 }).getContext("2d");
	Object.assign(view, { continued: new Set(), fittedText: new Map(), titles: new WeakMap(), textWidths: new Map(), drawRow() {} });
	const getColor = () => {
		view.drawClip(canvas2d, state.clips[2], lanes.get(state.tracks[0].id));
		return [...canvas2d.getImageData(350, 60, 1, 1).data.slice(0, 3)].join();
	};
	const grey = getColor();
	for (const status of ["failed", "missing"]) {
		file.status = status;
		check(`Recordings which are ${status} don't have one, and aren't grey`, find().length === 0 && getColor() !== grey);
	}
	Object.assign(file, { buffer: {}, status: "ready" });
	check("Clips which are ready don't have one, and have their track's colour", find().length === 0 && grey === "39,43,48" && getColor() === "23,64,60", `${grey} then ${getColor()}`);
	library.pitchLines.wanted = [{ file: file, start: 0.5, end: 0.8 }];
	const searching = find();
	library.pitchLines.wanted = [{ file: file, start: 5, end: 6 }];
	check("Clips have one on their name while their peaks are found, which sentences share", searching.length === 3 && searching.every(({ back }) => back) && find().length === 0, JSON.stringify(searching));
	library.pitchLines.wanted = [];
	const clip = state.clips[2];
	view.runs.set(clip.id, { key: "stretched" });
	coming.add("stretched");
	const stretching = find();
	coming.clear();
	check("Clips have one on their name while they're stretched", stretching.length === 1 && stretching[0].x === 390 && stretching[0].y < 17 && Boolean(stretching[0].back) && find().length === 0, JSON.stringify(stretching));
	view.edges.set(clip.id, { before: { isKnown: true }, after: { isKnown: false } });
	check("They have one until the peaks for their fades are known", find().length === 1);
	view.zoom = 0.1;
	check("Tiny clips have no room for one", find().length === 0);

	const files = new Library(null);
	const audio = Object.assign(files.add("audio", "a.wav", { duration: 1 }), { isListed: true, decoding: Promise.resolve() });
	const isDecoding = () => getFileRows(files, new Map(), [])[0].rows[0].isDecoding;
	const during = isDecoding();
	audio.decoding = null;
	check("The Files panel shows what's being decoded", during && !isDecoding());
}

function checkUngroupingClips() {
	const state = createState();
	const group = addGroup(state, "Voice", { audio: "a", transcript: "t", video: "v" }, 10);
	const [top, middle] = [addTrack(state), addTrack(state)];
	const [first, second] = [addClip(state, group, top.id, 0), addClip(state, group, top.id, 4)];
	Object.assign(first, { offset: 1, duration: 4, volume: -5, pitch: 2 });
	Object.assign(second, { offset: 2, duration: 4, stretch: 2, reversed: true });
	state.sentences.push({ id: state.nextId++, text: "", sources: null, settings: { fade: 0.05 }, nextPart: 3, words: [] });
	[first, second].forEach((clip, i) => Object.assign(clip, { sentence: state.sentences[0].id, parts: [i + 1] }));
	const busy = addClip(state, addGroup(state, "Other", { audio: "b" }, 10), middle.id, 6);
	const describeFades = () => findFades(state).map(({ first, second, start, end }) => `${first.id} ${second.id} ${start.toFixed(6)} ${end.toFixed(6)}`).join();
	const fades = describeFades();
	const ungrouped = ungroupClips(state, idsOf([first, second, busy]));
	const parts = state.clips.filter((clip) => ![first, second, busy].includes(clip));
	check("Ungrouping clips gives each file its own clip", ungrouped === 2 && state.clips.length === 7 && state.clips.every((clip) => !canUngroup(state, clip)) && describeKinds(state, first) === "audio" && parts.map((clip) => describeKinds(state, clip)).join() === "transcript,transcript,video,video");
	check("The parts stay where they were in time and in the recording", [first, second].every((clip, i) => [parts[i], parts[i + 2]].every((part) => ["start", "offset", "duration", "stretch", "reversed"].every((name) => part[name] === clip[name]))));
	check("The parts go on free tracks below, and each kind stays together", state.tracks.length === 4 && first.track === top.id && parts.map((clip) => state.tracks.findIndex(({ id }) => id === clip.track)).join() === "2,2,3,3" && busy.track === middle.id);
	check("Only the audio keeps its sound settings", first.volume === -5 && first.pitch === 2 && parts.every((clip) => clip.volume === 0 && clip.pitch === undefined));
	check("Ungrouped clips leave their sentence, but fade the same", !first.sentence && !second.parts && fades !== "" && describeFades() === fades, `${fades} became ${describeFades()}`);
	check("Ungrouping again does nothing", ungroupClips(state, idsOf(state.clips)) === 0 && state.clips.length === 7);
	moveClips(state, idsOf([parts[2]]), 1, 0);
	check("Ungrouped parts move by themselves", parts[2].start === 1 && first.start === 0 && parts[0].start === 0);
	const silent = createState();
	const clip = addClip(silent, addGroup(silent, "Silent", { transcript: "t", video: "v" }, 5), addTrack(silent).id, 0);
	ungroupClips(silent, idsOf([clip]));
	check("Without audio, the video stays and the transcript moves", silent.clips.map((clip) => describeKinds(silent, clip)).join() === "video,transcript" && silent.clips[1].track !== clip.track);
}

function checkTimelineLinks() {
	const state = createExample();
	const first = state.clips[0];
	const second = addClip(state, state.groups[0], state.tracks[1].id, 2);
	first.volume = -5;
	second.pan = 55;
	const ids = idsOf([first]);
	linkClips(state, idsOf(state.clips));
	check("Linking preserves positions, tracks and mix settings", first.start === 1 && second.start === 2 && first.track !== second.track && second.volume === 0 && first.pan === 0 && first.link === second.link);
	moveClips(state, ids, 1, 1);
	check("Linked clips move across tracks together", first.start === 2 && second.start === 3 && second.track === state.tracks[2].id);
	trimLinked(state, first, 3, true);
	check("Trimming linked clips keeps source alignment", first.start === 3 && second.start === 4 && first.offset === second.offset);
	const right = splitClips(state, ids, 6);
	check("Splitting creates two independent links", right.length === 2 && right[0].link === right[1].link && right[0].link !== first.link && first.link === second.link);
	const range = { top: 1, bottom: 1, start: 7, end: 8 };
	const cut = structuredClone(state);
	check("Range copies include linked clips on other tracks", getRangeClips(cut, range).length === 2);
	cutRange(cut, range);
	const tails = cut.clips.filter((clip) => clip.start === 8);
	check("Cutting a range leaves linked pairs on each side", tails.length === 2 && tails[0].link === tails[1].link && tails[0].link !== right[0].link);
	const copies = pasteClips(state, right, 20);
	check("Copies get their own links", copies[0].link === copies[1].link && copies[0].link !== right[0].link);
	unlinkClips(state, ids);
	moveClips(state, ids, 1, 0);
	check("Unlinking restores independent movement", !second.link && second.start === 4 && first.start === 4);
	removeClips(state, idsOf([copies[0]]));
	check("Deleting one linked clip removes the pair", state.clips.length === 4 && state.clips.includes(right[0]));
}

// In order, one at a time. If one of them breaks, that's a failure, but the rest still run
const everything = [
	checkSplittingAtMouse, checkEditing, checkFileGroups, checkFileHistory, checkDecodedAudio, checkMoreHistory, checkVideos, checkImages,
	checkDecodingAhead, checkColumns, checkSpinners, checkDocking, checkTimelineLinks, checkUngroupingClips, checkLabels,
	checkTimelineTiming, checkFollowing, checkEdgeClicks, checkReversing, checkCutting, checkOverwriting, checkStretching,
	checkStorage, checkTouching, checkNeighbours, checkDetection, checkSpectrogram, checkPianoRoll, checkMovingNotes, checkNotePreview, checkTunings,
	checkShifting, checkCrossfades, checkDetaching, checkPossible, checkBoundaries, checkSlipping, checkStretchingInside,
	checkTrimmingWithSound, checkGrid, checkTempo, checkFirstClip, checkScrollingPast, checkTapping, checkConfirming,
	checkZoom, checkRipples, checkSections, checkGaps, checkMeter, checkMeasuring, checkShortcuts, checkRenaming,
	checkCommands, checkTyping, checkSeveral, checkUndo, checkSessions, checkPeaks, checkTimes, checkPlayback,
	checkAudioExport, checkMetronome, checkRecording, checkFinding, checkFolders, checkKeptFiles, checkRecent, checkSaving, checkTranscripts,
	checkFacePoser, checkPresets, checkFileFolders, checkExporting, checkMixing, checkPage
];
for (const run of everything) {
	try {
		await run(check);
	} catch (error) {
		console.error(error);
		check(`${run.name} finishes`, false, error);
	}
}
document.getElementById("checksSummary").textContent = `${results.filter((result) => result.passed).length} of ${results.length} checks passed`;
document.getElementById("checks").append(...results.map(function(result) {
	const item = document.createElement("li");
	item.className = result.passed ? "passed" : "failed";
	const verdict = document.createElement("b");
	verdict.textContent = result.passed ? "Pass" : "Fail";
	item.append(verdict, `${result.name}. ${result.detail}`);
	return item;
}));
