// The piano roll: its notes, tools, tunings and previews

import { fromRecordingTime, shiftPitch, addClip, addGroup, addTrack, clipEnd, splitClips } from "../../scripts/studio/Clips.js";
import { findCrossfades, findFades } from "../../scripts/studio/Crossfades.js";
import { getScaleLines } from "../../scripts/audio/Spectrum.js";
import { NoteEditing } from "../../scripts/studio/NoteEditing.js";
import { applyChanges, areEdges, changeEdges, createMove, createShift, cropChanges, findNotes, findUnpitched, measureGlide, mergeEdges, planChanges, resizeGlide, toFrequency as toNoteFrequency, toNumber } from "../../scripts/studio/Notes.js";
import { slideChanges, slideNotes } from "../../scripts/studio/NoteSlides.js";
import { createVoice, findPeaks, findPlace } from "../../scripts/studio/NotePreview.js";
import { PianoRoll } from "../../scripts/studio/PianoRoll.js";
import { getNoteName, isBlackKey, isSameScale, isTuning, parseScala, Rows, simplify, STANDARD, TUNINGS } from "../../scripts/studio/Tunings.js";
import { createHiss, createVowel, join as joinSamples } from "../psola/Checks.js";
import { VoiceRegions } from "../../scripts/psola/VoiceRegions.js";
import { createState, Project } from "../../scripts/studio/Project.js";
import { createProjectFile, readProjectFile } from "../../scripts/studio/ProjectFile.js";
import { TimelineView } from "../../scripts/studio/TimelineView.js";
import { editBoundaries, findContinued, mergeClips } from "../../scripts/studio/Neighbours.js";
import { check, isClose, idsOf, createClipEditing } from "./Helpers.js";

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
	studio.editing = createClipEditing({ studio, project, view });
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
	grouped("Ctrl and Shift only stretch the one note", dragGroup([0, 1], [1, "end"], 0.1, { shiftKey: true, ctrlKey: true }), "1.0 1.3 0.0, 1.3 1.7 0.3, 1.6 2.0 0.6");
	studio.input.editsEveryEdge = true;
	const all = [0, 1, 2];
	grouped("Edit every edge trims the end of every selected note", dragGroup(all, [2, "end"], -0.1), "1.0 1.2 0.0, 1.3 1.5 0.3, 1.6 1.9 0.6");
	check("They all stay selected, and it's one undo", editing.selected.length === 3 && project.undoStack.length === undosBefore + 1, `${editing.selected.length} ${project.undoStack.length - undosBefore}`);
	grouped("It works from an edge in the middle too", dragGroup(all, [0, "end"], -0.1), "1.0 1.2 0.0, 1.3 1.5 0.3, 1.6 1.9 0.6");
	grouped("It trims every start", dragGroup(all, [1, "start"], 0.1), "1.1 1.3 0.1, 1.4 1.6 0.4, 1.7 2.0 0.7");
	grouped("Notes which aren't selected stay the same", dragGroup([0, 2], [0, "end"], -0.1), "1.0 1.2 0.0, 1.3 1.9 0.3");
	grouped("Each note stops before it disappears", dragGroup(all, [2, "end"], -0.35), "1.0 1.0 0.0, 1.3 1.3 0.3, 1.6 1.6 0.6");
	check("Notes stay selected after trimming off their middles", editing.selected.length === 3, editing.selected.length);
	grouped("Rippling every note closes each gap", dragGroup(all, [2, "end"], -0.1, {}, "ripple"), "1.0 1.2 0.0, 1.2 1.4 0.3, 1.4 1.7 0.6");
	grouped("Separate notes stretch by the same ratio, and what's between makes up for it", dragGroup([0, 2], [2, "end"], 4 / 15, shift), "1.0 1.5 0.0, 1.5 1.6 0.3, 1.6 2.3 0.6");
	grouped("Notes which touch stretch as one", dragGroup(all, [2, "end"], 0.5, shift), "1.0 2.5 0.0");
	grouped("Stretching where two of them touch only moves that line", dragGroup(all, [0, "end"], 0.1, shift), "1.0 1.4 0.0, 1.4 1.6 0.3, 1.6 2.0 0.6");
	grouped("Ctrl and Shift still only stretch one", dragGroup([0, 1], [1, "end"], 0.1, { shiftKey: true, ctrlKey: true }), "1.0 1.3 0.0, 1.3 1.7 0.3, 1.6 2.0 0.6");
	dragGroup(all, [0, "end"], 0); // Only puts everything back, and a click leaves one selected
	editing.select(roll.getAllNotes(state.tracks[0]));
	const bracketPlaces = (keys) => {
		const places = [];
		const last = roll.getAllNotes(state.tracks[0])[0];
		const point = { x: view.toX(1.3) - 1, y: roll.toY(toNumber(last.note.pitch)) };
		Object.assign(editing.edges, { lit: editing.edges.find(point), keys });
		const drag = editing.drag;
		editing.drag = null;
		editing.edges.draw({ fillRect: (x, y, width, height) => { if (height > width) places.push(Math.round(x / 10) * 10); } });
		editing.drag = drag;
		editing.edges.lit = null;
		return [...new Set(places)].sort((a, b) => a - b).join();
	};
	const bracketed = [bracketPlaces({}), bracketPlaces({ stretchClip: true }), bracketPlaces({ stretchClip: true, moveAlone: true })].join(" / ");
	check("Every note whose edge would move has a bracket", bracketed === "130,160,200 / 130 / 130", bracketed);
	studio.input.editsEveryEdge = false;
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
	studio.editing = createClipEditing({ studio, project, view });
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
	const clipEditing = createClipEditing({ studio, project, view, input: {} });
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
	studio.editing = createClipEditing({ studio, project, input: studio.input, copied: null });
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
	studio.editing = createClipEditing({ studio, project, view, input: {} });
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

export const pianoChecks = [
	checkPianoRoll, checkMovingNotes, checkNotePreview, checkTunings
];
