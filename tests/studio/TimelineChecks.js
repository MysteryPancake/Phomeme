// Using the mouse on the timeline, and its zoom, scrolling, grid and tempo

import { addClip, addTrack, clipEnd, linkClips, trimLinked, setTempo, splitClips, trimEnd } from "../../scripts/studio/Clips.js";
import { NAME_HEIGHT } from "../../scripts/studio/ClipDrawing.js";
import { findEdges, findFades } from "../../scripts/studio/Crossfades.js";
import { findSnapSize, formatBeats, getBand, getBar, getBeat, getTicks, parseSignature, parseTempo, snapToGrid, SNAPS } from "../../scripts/studio/Grid.js";
import { Library } from "../../scripts/studio/Library.js";
import { createSession, createState, Project } from "../../scripts/studio/Project.js";
import { TimelineInput } from "../../scripts/studio/TimelineInput.js";
import { ClipSplitting } from "../../scripts/studio/SplitTool.js";
import { createFileTab } from "../../scripts/studio/Tab.js";
import { addTap, getTappedTempo, TempoTapper } from "../../scripts/studio/TempoTapper.js";
import { TimelineView } from "../../scripts/studio/TimelineView.js";
import { editBoundaries, findContinued, mergeClips } from "../../scripts/studio/Neighbours.js";
import { check, isClose, createExample, idsOf, createClipEditing } from "./Helpers.js";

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
		const editing = createClipEditing({ studio, project, view, changeAndSelect: (change) => project.change(change) });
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
	const editing = createClipEditing({ project: deleting, view, studio: { area: "clips", get selected() { return deleting.state.clips.filter((item) => view.selection.has(item.id)); } } });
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
	check("Fades start below the title, level with their corners", corner.y === NAME_HEIGHT && corner.top === NAME_HEIGHT && !view.findFadeHandle(corner.x - 2, corner.y - 1) && view.findFadeHandle(corner.x - 2, corner.y + 1), `${corner.y} ${corner.top}`);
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
	const editing = createClipEditing({ project, view, input, studio: { area: "clips", get selected() { return project.state.clips.filter(({ id }) => view.selection.has(id)); }, select: actions.select, setStatus(text) { this.status = text; } } });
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
	const outer = [pull(698, 798), pull(698, 1298, shift), pull(698, 248), pull(102, 152), pull(698, 398, {}, ripple), pull(698, 1298, shift, ripple)];
	check("The outer edges of several selected clips change them as one", outer.join() === "1-3 5-8 / 2-4,1-5 9-13 / 3-7,1-2.5 / 2-2.5,1.5-3 5-7 / 2-4,1-3 / 2-4,1-5 9-13 / 3-7", outer.join());
	const inner = [pull(298, 248), pull(298, 398, shift), pull(698, 798, both), pull(298, 248, {}, { tool: "slip" })];
	check("Other edges only change their own clip, and so does holding Ctrl and Shift", inner.join() === "1-2.5 5-7 / 2-4,1-4 5-7 / 2-4,1-3 5-8 / 2-4,1-2.5 5-7 / 2-4", inner.join());
	const countBrackets = (x, keys) => {
		input.hover = input.getPoint(send(x, keys));
		const { length } = input.findTrimEdge().edges;
		input.hover = null;
		return length;
	};
	const shown = [countBrackets(698), countBrackets(298), countBrackets(102)].join();
	check("Only the edges which reach the end of the selection have brackets", shown === "1,1,1", shown);
	place([1, 3.5, 6]);
	view.selection = idsOf(project.state.clips.filter(({ start }) => start !== 3.5));
	const middle = pull(798, 1498, shift);
	check("Clips between the selected ones stretch with them", middle === "1-5 6-10 11-15", middle);
	place([4], [1, 3]);
	project.change((state) => editBoundaries(state, idsOf(state.clips), "join"));
	view.selection = idsOf(project.state.clips.filter(({ start }) => start !== 3));
	const beside = pull(598, 848, shift);
	check("What's joined to them on other tracks makes up for stretching them", beside === "5.5-8.5 / 1-4 4-5", beside);
	place([1, 5]);
	input.press(send(698));
	input.move(send(708));
	input.interrupt(() => project.change((state) => splitClips(state, idsOf(state.clips), 6)));
	input.move(send(1298, shift));
	input.release();
	check("Splitting while changing several clips as one keeps all of them", look() === "1-4.93 8.87-10.84 10.84-13", look());

	// With Edit every edge on
	input.editsEveryEdge = true;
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

	input.editsEveryEdge = false;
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

export const timelineChecks = [
	checkEdgeClicks, checkGrid, checkTempo, checkTapping, checkFirstClip, checkScrollingPast, checkZoom
];
