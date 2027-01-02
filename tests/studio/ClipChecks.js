// Editing clips: cutting, trimming, stretching, joining, ripples and sections

import { getBoundaries, snapInside, snapSlip } from "../../scripts/studio/Boundaries.js";
import { shiftFormants, fromRecordingTime, getSourceEnd, shiftPitch, stretchClips, stretchEdge, stretchInside, trimWithSound, addClip, addGroup, addTrack, overwriteClips, canRippleCutRange, canSplit, canTrim, clipEnd, findSnap, moveClips, moveTrack, copyClips, linkClips, unlinkClips, trimLinked, removeClips, detachRange, pasteClips, pasteOnRow, removeGroup, reverseClips, rippleCutRange, rippleEdit, ripplePasteClips, ripplePasteOnRow, rippleRemoveClips, rippleTrim, slipClips, splitClips, trimEnd, trimStart, closeGap, cutRange, findGap, getHeight, getRangeClips, getScaleLimits, rowToY, scaleHeights, setHeight, toRecordingTime, yToRow, duplicateRange } from "../../scripts/studio/Clips.js";
import { findRuns } from "../../scripts/studio/Shifter.js";
import { findFades, moveFade } from "../../scripts/studio/Crossfades.js";
import { formatPitch, formatStretch, parsePitch, parseStretch, ShiftControls } from "../../scripts/studio/MixControls.js";
import { canUngroup, ungroupClips } from "../../scripts/studio/ClipParts.js";
import { COMMANDS } from "../../scripts/studio/Commands.js";
import { Library } from "../../scripts/studio/Library.js";
import { createSession, createState, Project } from "../../scripts/studio/Project.js";
import { SectionDrag } from "../../scripts/studio/TimelineDrags.js";
import { TimelineInput } from "../../scripts/studio/TimelineInput.js";
import { stretchSection, trimSection } from "../../scripts/studio/Sections.js";
import { TimelineView } from "../../scripts/studio/TimelineView.js";
import { carriesOn, editBoundaries, isJoined, findContinued, findJoinable, findJoinableAt, mergeClips, moveEdge, slideEdge, splitJunction } from "../../scripts/studio/Neighbours.js";
import { moveNoteAlone, planStretch, stretchNote } from "../../scripts/studio/NoteTiming.js";
import { check, isClose, createExample, idsOf, describeKinds, createClipEditing } from "./Helpers.js";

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

// Clips which touch: moving the edge they share, and joining them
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

function checkSplittingAtMouse() {
	const { clips } = createExample();
	const [clip, other] = [clips[0], { ...clips[0], id: 99 }];
	const view = { playhead: clip.start + 2, selection: new Set(), findClip: (x) => x < 0 ? null : { clip: clip }, toTime: (x) => x, toRow: () => 0 };
	const input = { hover: null, isDragging: false, snapTime: (time) => Math.round(time) };
	const studio = { area: "clips", selected: [] };
	const editing = createClipEditing({ studio, view, input, project: { state: { clips: [clip, other] } } });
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
	const editing = createClipEditing({ project, view, input, studio });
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

export const clipChecks = [
	checkSplittingAtMouse, checkEditing, checkReversing, checkCutting, checkOverwriting, checkStretching, checkTouching,
	checkNeighbours, checkDetaching, checkPossible, checkBoundaries, checkSlipping, checkStretchingInside, checkTrimmingWithSound,
	checkRipples, checkSections, checkGaps, checkUngroupingClips, checkTimelineLinks
];
