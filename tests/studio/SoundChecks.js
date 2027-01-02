// Everything which is heard or measured: pitch, crossfades, playback, recording and exporting audio

import { setSoundOption, shiftFormants, fromRecordingTime, shiftPitch, stretchClips, addClip, addGroup, addTrack, clipEnd, moveClips, linkClips, LOUDEST, reverseClips, splitClips, trimStart, toRecordingTime } from "../../scripts/studio/Clips.js";
import { findRuns, Shifter } from "../../scripts/studio/Shifter.js";
import { areSameDetection, changeDetection, isDetection, PitchDetection } from "../../scripts/studio/PitchDetection.js";
import { Crossfades, findEdges, findFades, getClipSound, getGains, getNaturalMiddle, moveFade, resetFade, setFadeMiddle } from "../../scripts/studio/Crossfades.js";
import { PlaybackSettings } from "../../scripts/studio/PlaybackSettings.js";
import { drawSpectrum, Fourier, getScaleLines, LOWEST, HIGHEST, toFrequency, toHeight } from "../../scripts/audio/Spectrum.js";
import { getMoments } from "../../scripts/studio/Spectrogram.js";
import { toNumber } from "../../scripts/studio/Notes.js";
import { findReach, PitchLines } from "../../scripts/studio/PitchLines.js";
import { VoiceWorker } from "../../scripts/studio/VoiceWorker.js";
import { detectionDefaults } from "../../scripts/psola/Detection.js";
import { createVowel } from "../psola/Checks.js";
import { gainFromDecibels, Engine, MASTER, scheduleClips } from "../../scripts/studio/Engine.js";
import { Library } from "../../scripts/studio/Library.js";
import { GrowingPeaks, Peaks } from "../../scripts/studio/Peaks.js";
import { createSession, createState, Project } from "../../scripts/studio/Project.js";
import { readProjectFile } from "../../scripts/studio/ProjectFile.js";
import { formatPeak, toDecibels } from "../../scripts/studio/Meter.js";
import { createSound, getBeats, Metronome, SOUNDS } from "../../scripts/studio/Metronome.js";
import { RecordingSettings } from "../../scripts/studio/RecordingSettings.js";
import { createFileTab } from "../../scripts/studio/Tab.js";
import { TimelineView } from "../../scripts/studio/TimelineView.js";
import { editBoundaries, isJoined } from "../../scripts/studio/Neighbours.js";
import { createInterpolator } from "../../scripts/audio/Resample.js";
import { findBitrates } from "../../scripts/studio/BrowserEncoder.js";
import { planAudio, planExport, renderAudio } from "../../scripts/studio/AudioExport.js";
import { audition, convertPan, findShape } from "../../scripts/studio/Audition.js";
import { convertReaperPan, findCurvature, reaper } from "../../scripts/studio/Reaper.js";
import { buildExport, exportDefaults, getExportFiles, hasSession, writeSession } from "../../scripts/studio/SessionExport.js";
import { FlacEncoder, flacHeader, mostFlacSize } from "../../scripts/studio/Flac.js";
import { createWav } from "../../scripts/studio/Wav.js";
import { Saving } from "../../scripts/studio/Saving.js";
import { RATE, check, isClose, createExample, idsOf, createNoise, render, renderChannels, largestDifference, waitUntil } from "./Helpers.js";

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
		for await (const chunk of renderAudio(planAudio(touching, library, { start: 0, end: end, rate: RATE, outputRate: RATE, depth: 32, mode: "left", quality: "sinc16" }), library, signal)) part.push(chunk);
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
	for await (const chunk of renderAudio(planAudio(single, library, { start: 0, end: 3, rate: RATE, outputRate: RATE, depth: 32, mode: "left", quality: "sinc16" }), library, signal)) cutChunks.push(chunk);
	library.softensCuts = false;
	check("Exports soften cuts too", largestDifference(new Float32Array(await new Blob(cutChunks.slice(1)).arrayBuffer()), soft, 0) < 1e-6);

	// Half a period late, and a different pitch
	const joined = overlap([0.2, 0.3 + 0.5 / 120], [0, 0.7]);
	const unready = library.crossfades.isReady(joined);
	const mix = await play(joined);
	const levels = getLevels(mix, 0.5, 1.2);
	check("Voices which were out of step don't cancel out", Math.min(...levels) > Math.max(...levels) * 0.85, `${Math.min(...levels).toFixed(2)} to ${Math.max(...levels).toFixed(2)}`);
	check("Peaks are found before they're lined up", library.crossfades.isReady(joined) && !unready);
	const view = Object.assign(Object.create(TimelineView.prototype), { project: { state: joined, isChanging: false }, library: library, recording: null, runs: findRuns(joined), edges: new Map(), matches: new Map(), mixes: new Map(), mixSize: 0, playable: new Set(), lastSounds: new Map(), scroll: 0, zoom: 0.001 });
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
	const plan = planAudio(shifted, library, { start: 0, end: 3, rate: RATE, outputRate: RATE, depth: 32, mode: "left", quality: "sinc16" });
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
	const view = Object.assign(Object.create(TimelineView.prototype), { project: { state }, library: library, recording: null, runs: findRuns(state), edges: new Map(), matches: new Map(), mixes: new Map(), mixSize: 0, playable: new Set(), lastSounds: new Map(), scroll: 0, zoom: 0.01 });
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
	const watching = Object.assign(Object.create(TimelineView.prototype), { project: { state: dragged, isChanging: true }, library: { ...library, shifter: mover }, recording: null, edges: new Map(), matches: new Map(), mixes: new Map(), mixSize: 0, playable: new Set(), lastSounds: new Map(), scroll: 0, zoom: 0.01 });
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
	check("Reversed clips do too", isOnPeaks(Object.assign(Object.create(TimelineView.prototype), { project: { state: backwards }, library: library, recording: null, runs: findRuns(backwards), edges: new Map(), matches: new Map(), mixes: new Map(), mixSize: 0, playable: new Set(), lastSounds: new Map() }).getWave(backwards.clips[0])));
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

	const mono = { start: 0, end: 7, rate: RATE, outputRate: RATE, depth: 32, mode: "left" };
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

// Whether a decoded sample is the right whole number. Chrome divides 16-bit samples above zero by 32767 instead of 32768
function isExact(decoded, sample, depth) {
	const scale = 2 ** (depth - 1);
	const expected = Math.max(-scale, Math.min(scale - 1, Math.round(sample * scale)));
	return Math.abs(decoded * scale - expected) < 0.01 || (depth === 16 && decoded > 0 && Math.abs(decoded * (scale - 1) - expected) < 0.01);
}

async function checkAudioExport() {
	const state = createExample();
	const samples = createNoise(6 * RATE);
	const buffer = new AudioBuffer({ numberOfChannels: 1, sampleRate: RATE, length: samples.length });
	buffer.copyToChannel(samples, 0);
	const files = new Map([["audio1", { buffer }]]);
	const options = { start: 0, end: 7, rate: RATE, outputRate: RATE, quality: "sinc64", depth: 32 };
	const clip = state.clips[0];
	clip.duration = 6;
	const render = async (changes = {}) => {
		const plan = planAudio(state, files, { ...options, ...changes });
		const chunks = [];
		for await (const chunk of renderAudio(plan, files, new AbortController().signal)) chunks.push(chunk);
		const data = await new Blob(chunks).arrayBuffer();
		if (plan.format === "wav" && data.byteLength !== plan.size) throw new Error("WAV size differs from export estimate");
		if (plan.format === "flac" && data.byteLength > plan.size) throw new Error("FLAC is bigger than its most");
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
	const pcm = await render({ start, end, depth: 16 });
	check("PCM export starts and stops at the selected samples", pcm.length === 984 && largestDifference(pcm.getChannelData(0), samples, 17) <= 1 / 32768);
	const converted = await render({ start: 1, outputRate: 48000 });
	const sinc = createInterpolator("sinc64", RATE / 48000);
	const seam = converted.getChannelData(0).slice(240000 - 64, 240000 + 64);
	check("Sinc export reads across render block boundaries", converted.length === 288000 && seam.every((value, i) =>
		Math.abs(value - sinc.read(samples, (240000 - 64 + i) * (RATE / 48000))) < 1e-6));
	const mp3 = await render({ format: "mp3", bitrate: 192, start: 1, outputRate: 48000 });
	check("Stereo MP3 runs across blocks and flushes the last frame", mp3.numberOfChannels === 2 &&
		mp3.duration >= 6 && mp3.duration < 6.06 && mp3.getChannelData(1).slice(250000).some((sample) => Math.abs(sample) > 0.01));
	for (const depth of [16, 24]) {
		const flac = await render({ format: "flac", depth });
		check(`Stereo ${depth}-bit FLAC is lossless across blocks`, flac.numberOfChannels === 2 && flac.length === 7 * RATE && [0, 1].every((i) => {
			const expected = mix.getChannelData(i);
			return flac.getChannelData(i).every((value, j) => isExact(value, expected[j], depth));
		}));
	}
	const wav24 = await render({ depth: 24 });
	check("Stereo 24-bit WAV is exact across blocks", wav24.length === 7 * RATE && [0, 1].every((i) => {
		const expected = mix.getChannelData(i);
		return wav24.getChannelData(i).every((value, j) => isExact(value, expected[j], 24));
	}));
	const odd = await render({ start, end: end + 1 / RATE, depth: 24, mode: "left" }); // This also checks its size, which has to be even
	check("Mono 24-bit WAV with an odd number of samples is exact", odd.numberOfChannels === 1 && odd.length === 985 &&
		odd.getChannelData(0).every((value, i) => isExact(value, samples[i + 17], 24)));
	const loud = new DataView(await createWav([new Float32Array([2, -2, 0.5])], RATE, 24).arrayBuffer());
	check("24-bit WAV stops at full scale, and has an even size", loud.byteLength === 68 && loud.getUint32(4, true) === 60 && loud.getUint32(54, true) === 9 &&
		[58, 61, 64].map((place) => loud.getUint16(place, true) + loud.getInt8(place + 2) * 65536).join() === "8388607,-8388608,4194304");
	for (const [format, outputRate, tail] of [["opus", 48000, 960], ["m4a", 48000, 1024], ["m4a", 44100, 1024]]) {
		const name = `${format === "opus" ? "Opus" : "M4A"} at ${outputRate} Hz`;
		const [stereo, mono] = await Promise.all([2, 1].map((channels) => findBitrates(format, [128], outputRate, channels)));
		if (!stereo.length || !mono.length) {
			check(`${name} can't be made by this browser`, true);
			continue;
		}
		const whole = await render({ format, bitrate: 128, outputRate });
		const expected = await render({ outputRate });
		const [one, two] = [whole, expected].map((sound) => sound.getChannelData(1));
		// How alike they are around a seam between blocks, when one is moved by some samples
		const compare = (lag) => {
			let [both, first, second] = [0, 0, 0];
			for (let i = 5 * outputRate - 5000; i < 5 * outputRate + 5000; i++) {
				both += one[i + lag] * two[i];
				first += one[i + lag] ** 2;
				second += two[i] ** 2;
			}
			return both / Math.sqrt(first * second);
		};
		const lags = Array.from({ length: 101 }, (_, i) => i - 50);
		const best = lags.reduce((a, b) => compare(b) > compare(a) ? b : a);
		check(`${name} lines up with the WAV, and is as long`, whole.numberOfChannels === 2 && best === 0 && compare(0) > 0.5 &&
			whole.length >= expected.length && whole.length < expected.length + tail, `${best}, ${compare(0).toFixed(2)}, ${whole.length - expected.length}`);
		const short = await render({ format, bitrate: 128, outputRate, start, end, mode: "left" });
		check(`Short mono ${name} has sound`, short.numberOfChannels === 1 && short.duration < 0.05 && short.getChannelData(0).some((sample) => Math.abs(sample) > 0.01));
	}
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
	const monoFlac = await render({ format: "flac", depth: 16, start, end, mode: "left" });
	check("Short mono FLAC selection is exact", monoFlac.numberOfChannels === 1 && monoFlac.length === 984 &&
		largestDifference(monoFlac.getChannelData(0), left, 0) <= 1 / 32768);
	const monoPcm = await render({ start, end, mode: "right", depth: 16, outputRate: 48000 });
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

// Exporting tracks and clips as separate files
async function checkSeparateExport() {
	const samples = createNoise(3 * RATE);
	const buffer = new AudioBuffer({ numberOfChannels: 1, sampleRate: RATE, length: samples.length });
	buffer.copyToChannel(samples, 0);
	const file = { name: "Voice.wav", kind: "audio", status: "ready", buffer };
	const library = { get: () => file };
	const voices = new VoiceWorker();
	library.shifter = new Shifter(library, voices);
	library.crossfades = new Crossfades(library, voices);
	const state = createState();
	const group = addGroup(state, "Voice", { audio: "audio1" }, 3);
	const [first, second, third] = [addTrack(state), addTrack(state), addTrack(state)];
	Object.assign(first, { name: "Tom/1", volume: -6, pan: 30 });
	Object.assign(second, { name: "tom:1" });
	addClip(state, group, first.id, 1).duration = 1;
	Object.assign(addClip(state, group, second.id, 1.5), { offset: 1, duration: 2, fadeIn: 0.3 });
	Object.assign(addClip(state, group, third.id, 0.25), { duration: 0.5 });
	third.muted = true;
	const create = (changes = {}) => planExport(state, library, { name: "Mix", getClipTitle: () => "hello", start: 0, end: 4, rate: RATE, outputRate: RATE, quality: "sinc64", depth: 32, ...changes });
	const render = async ({ plan }) => {
		const chunks = [];
		for await (const chunk of renderAudio(plan, library, new AbortController().signal)) chunks.push(chunk);
		return new OfflineAudioContext(2, 1, RATE).decodeAudioData(await new Blob(chunks).arrayBuffer());
	};
	const describe = ({ parts }) => parts.map(({ name, plan }) => `${name} ${plan.first / RATE} ${plan.frames / RATE}`).join();
	const tracks = create({ split: "tracks" });
	check("Tracks are exported with the same length, without muted ones", describe(tracks) === "Mix - Tom_1.wav 0 4,Mix - tom_1 (2).wav 0 4", describe(tracks));
	const [mix, ...sounds] = await Promise.all([...create().parts, ...tracks.parts].map(render));
	check("Separate tracks add up to the whole mix", [0, 1].every((side) => {
		const [one, two] = sounds.map((sound) => sound.getChannelData(side));
		return mix.getChannelData(side).every((value, i) => Math.abs(value - one[i] - two[i]) < 1e-6);
	}));
	const trimmed = create({ split: "tracks", trims: true });
	check("Trimming takes the same amount from every track", trimmed.blank === 1 && describe(trimmed) === "Mix - Tom_1.wav 1 3,Mix - tom_1 (2).wav 1 3", describe(trimmed));
	check("Trimming works for one file, and only inside the range", describe(create({ trims: true })) === "Mix.wav 1 3" && describe(create({ trims: true, start: 1.25 })) === "Mix.wav 1.25 2.75");
	const clips = create({ split: "clips" });
	check("Clips are exported by themselves, with names which aren't taken", describe(clips) === "hello.wav 1 1,hello (2).wav 1.5 2", describe(clips));
	check("Clips are cut to the range", describe(create({ split: "clips", start: 1.25, end: 1.75 })) === "hello.wav 1.25 0.5,hello (2).wav 1.5 0.25");
	state.sentences.push({ id: 900, text: "good morning", words: [], settings: {} });
	for (const clip of state.clips) Object.assign(clip, { sentence: 900, parts: [] });
	check("Each sentence is one file, named by its text", describe(create({ split: "clips" })) === "good morning.wav 1 2.5", describe(create({ split: "clips" })));
	for (const clip of state.clips) delete clip.sentence;
	let problem = "";
	try {
		create({ split: "tracks", end: 0.5 });
	} catch (error) {
		problem = error.message;
	}
	check("Separate files still need something to hear", problem === "There's nothing to hear in this range");
}

// Mixes a session the way Audition was measured to, for clips which it doesn't stretch or shift
function mixAudition({ text, sounds }, length) {
	const session = new DOMParser().parseFromString(text, "text/xml");
	const mix = [new Float32Array(length), new Float32Array(length)];
	const get = (element, name) => Number(element.getAttribute(name));
	const getMixer = (element, prefix) => {
		const getValue = (id, index) => get(element.querySelector(`:scope > component[id=${id}] > parameter[index="${index}"]`), "parameterValue");
		const pan = getValue(`${prefix}Pan`, 0) / 100;
		const sides = [Math.min(1, 1 - pan), Math.min(1, 1 + pan)];
		const gain = getValue(prefix === "clip" ? "clipGain" : "trackFader", 0) * getValue(prefix === "clip" ? "clipGain" : "trackFader", 1) * (1 - getValue(`${prefix}Mute`, 1));
		return sides.map((side) => side * gain * (prefix === "clip" ? Math.SQRT2 : 1) / Math.hypot(...sides));
	};
	const master = getMixer(session.querySelector("masterTrack > trackAudioParameters"), "track");
	for (const track of session.querySelectorAll("audioTrack")) {
		const levels = getMixer(track.querySelector("trackAudioParameters"), "track");
		for (const clip of track.querySelectorAll("audioClip")) {
			const own = getMixer(clip, "clip");
			const { buffer, isBackwards } = sounds[get(clip, "fileID")];
			const samples = isBackwards ? buffer.getChannelData(0).slice().reverse() : buffer.getChannelData(0);
			const [start, end, source] = ["startPoint", "endPoint", "sourceInPoint"].map((name) => get(clip, name));
			const fades = [...clip.querySelectorAll("fadeIn, fadeOut")].map((fade) => ({ from: get(fade, "startPoint"), to: get(fade, "endPoint"), isIn: fade.tagName === "fadeIn" }));
			for (let i = 0; i < end - start; i++) {
				const fade = fades.reduce((total, { from, to, isIn }) => {
					const progress = Math.max(0, Math.min(1, (i - from) / (to - from)));
					return total * (0.5 + (isIn ? -0.5 : 0.5) * Math.cos(Math.PI * progress));
				}, 1);
				// The middle of the master is another pan, but it only counts once
				for (const side of [0, 1]) mix[side][start + i] += samples[source + i] * fade * own[side] * levels[side] * master[side] * Math.SQRT2;
			}
		}
	}
	return mix;
}

// A noisy session with volume, pan, fades and a reversed clip, for checking exports
function createExported() {
	const samples = createNoise(3 * RATE);
	const buffer = new AudioBuffer({ numberOfChannels: 1, sampleRate: RATE, length: samples.length });
	buffer.copyToChannel(samples, 0);
	const file = { name: "Voice <1>.wav", kind: "audio", status: "ready", buffer };
	const library = { get: () => file };
	const voices = new VoiceWorker();
	library.shifter = new Shifter(library, voices);
	library.crossfades = new Crossfades(library, voices);
	const state = createState();
	const group = addGroup(state, "Voice", { audio: "audio1" }, 3);
	const [first, second] = [addTrack(state), addTrack(state)];
	first.name = `Tom & "Jerry"`;
	Object.assign(addClip(state, group, first.id, 0.5), { offset: 0.25, duration: 1, volume: -6, pan: 40, fadeOut: 0.2 });
	Object.assign(addClip(state, group, second.id, 1), { offset: 0.5, duration: 1.25, reversed: true, volume: 20, fadeIn: 0.1 });
	Object.assign(second, { volume: -3, pan: -70 });
	return { state, library, file, buffer, group, first, second };
}

// The biggest difference between how a session sounds here and a mix of its export
async function compareExport({ state, library }, mixed) {
	const context = new OfflineAudioContext(2, 3 * RATE, RATE);
	scheduleClips(context, state, library, 0, 0);
	const heard = await context.startRendering();
	return Math.max(...[0, 1].map((side) => {
		const expected = heard.getChannelData(side);
		return mixed[side].reduce((most, value, i) => Math.max(most, Math.abs(value - expected[i])), 0);
	}));
}

async function checkAudition() {
	const { signal } = new AbortController();
	const exported = createExported();
	const { state, library, file, buffer, first } = exported;
	const create = (changes = {}) => buildExport(audition, state, library, { name: "Test", rate: RATE, options: { ...exportDefaults, ...changes }, signal });
	const session = await create();
	const difference = await compareExport(exported, mixAudition(session, 3 * RATE));
	// Fades here are measured between samples, which Audition doesn't do
	check("Audition sessions sound the same, with volume, pan, fades and reversed clips", difference < 0.002, difference.toFixed(4));
	const parse = ({ text }) => new DOMParser().parseFromString(text, "text/xml");
	const read = (made, selector, name) => [...parse(made).querySelectorAll(selector)].map((element) => element.getAttribute(name)).join();
	check("Names with any letters are safe in Audition sessions", parse(session).querySelector("audioTrack name").textContent === first.name && read(session, "file", "relativePath") === "Test audio/Voice _1_.wav,Test audio/Voice _1_ reversed.wav", read(session, "file", "relativePath"));
	const plain = await create({ fades: false, mix: false });
	check("Fades, volume and pan can be left out of Audition sessions", !/<fade/.test(plain.text) && read(plain, "audioClip > component[id=clipPan] > parameter, audioTrack component[id=trackPan] > parameter", "parameterValue") === "0,0,0,0" && parse(plain).querySelector("audioClip parameter[name=volume]").getAttribute("parameterValue") === "1");
	check("Pan is the same on both sides in Audition", convertPan(0).pan === 0 && Math.abs(convertPan(0).gain - 1) < 1e-12 && convertPan(100).pan > 99.999 && convertPan(-30).pan === -convertPan(30).pan);
	check("Fade shapes get louder with their middle", findShape(0.5) === 0 && findShape(0) === -100 && findShape(1) === 100 && findShape(0.598) === 8 && findShape(0.25) === -20);
	// Audition does these itself unless they're baked
	const [clip, other] = state.clips;
	Object.assign(clip, { stretch: 2, pitch: 2, fadeOut: 0 });
	Object.assign(other, { stretch: 0.5 });
	const places = ["startPoint", "endPoint", "sourceInPoint", "sourceOutPoint"];
	const describe = (made, i) => places.map((name) => Number(parse(made).querySelectorAll("audioClip")[i].getAttribute(name)) / RATE).join();
	const native = await create();
	check("Audition stretches and shifts clips itself", read(native, "clipStretch", "stretchRatio") === "2,0.5" && read(native, "clipStretch", "pitchAdjustment") === "12,0" && native.sounds.every(({ buffer: used }) => used === buffer));
	// Its source is in stretched time. The second is reversed, so it starts from the end of what it plays, which is 3 seconds
	check("Stretched clips start at the right sound in Audition", describe(native, 0) === "0.5,1.5,0.5,1.5" && describe(native, 1) === "1,2.25,0,1.25", `${describe(native, 0)} ${describe(native, 1)}`);
	const unstretched = await create({ stretch: false, pitch: false });
	check("Without stretching, clips keep their start and never get longer", read(unstretched, "clipStretch", "stretchRatio") === "1,1" && read(unstretched, "clipStretch", "pitchAdjustment") === "0,0" && describe(unstretched, 0) === "0.5,1,0.25,0.75" && describe(unstretched, 1) === "1,2.25,0,1.25", `${describe(unstretched, 0)} ${describe(unstretched, 1)}`);
	clip.pitch = undefined;
	clip.notes = [{ start: 0.25, end: 0.6, shift: 2 ** (3 / 12) }, { start: 0.6, end: 0.7, shift: 2 }];
	const notes = [Number(read(await create(), "clipStretch", "pitchAdjustment").split(",")[0])];
	clip.notes = clip.notes.slice(1);
	notes.push(Number(read(await create(), "clipStretch", "pitchAdjustment").split(",")[0]));
	check("Audition clips use the pitch of their longest note, if most of them was changed", Math.abs(notes[0] - 3) < 1e-9 && notes[1] === 0, notes.join());
	delete clip.notes;
	delete clip.pitch;
	const baked = await create({ bakes: true });
	const [made] = baked.sounds;
	check("Baking puts the stretch in the sound instead", read(baked, "clipStretch", "stretchRatio") === "1,1" && baked.sounds.length === 2 && made.buffer !== buffer && Math.abs(made.buffer.length - RATE) < 3 && describe(baked, 0) === "0.5,1.5,0,1" && /baked/.test(made.name), `${describe(baked, 0)} ${made.buffer.length}`);
	const folder = createFolder();
	const before = await hasSession(audition, folder, "Te:st");
	const fileName = await writeSession(audition, folder, "Te:st", await buildExport(audition, state, library, { name: "Te:st", rate: RATE, signal }), { isFloat: false, signal });
	const text = await folder.files.get(fileName).text();
	const paths = read({ text }, "file", "relativePath").split(",");
	check("Audition sessions are written beside their sounds", !before && fileName === "Te_st.sesx" && await hasSession(audition, folder, "Te:st") && paths.length === 2 && paths.every((path) => folder.folders.get(path.split("/")[0]).files.has(path.split("/")[1])), paths.join());
	file.buffer = null;
	file.status = "missing";
	let problem = "";
	try {
		getExportFiles(state, library);
	} catch (error) {
		problem = error.message;
	}
	check("Missing audio is reported before exporting to Audition", problem.includes(file.name));
}

// Reads a REAPER project, as { values, lines, blocks } for each block
function readReaper(text) {
	const root = { values: [], lines: new Map(), blocks: [] };
	const parents = [root];
	for (const line of text.trim().split("\n")) {
		const values = (line.match(/"[^"]*"|'[^']*'|`[^`]*`|\S+/g) || []).map((value) => /^["'`]/.test(value) ? value.slice(1, -1) : value);
		const parent = parents.at(-1);
		if (values[0] === ">") {
			parents.pop();
		} else if (values[0].startsWith("<")) {
			const block = { values: [values[0].slice(1), ...values.slice(1)], lines: new Map(), points: [], blocks: [] };
			parent.blocks.push(block);
			parents.push(block);
		} else if (values[0] === "PT") {
			parent.points.push(values.slice(1).map(Number));
		} else {
			parent.lines.set(values[0], values.slice(1));
		}
	}
	return { project: root.blocks[0], isClosed: parents.length === 1 && root.blocks.length === 1 };
}

// Mixes a project the way REAPER was measured to, for clips which it doesn't stretch or shift. Its fades are up to 1% different from ours, so this uses ours to compare the rest exactly
function mixReaper({ text, sounds }, length) {
	const mix = [new Float32Array(length), new Float32Array(length)];
	const getSides = ([volume, pan]) => [Math.min(1, 1 - pan) * volume, Math.min(1, 1 + Number(pan)) * volume];
	for (const track of readReaper(text).project.blocks) {
		const levels = getSides(track.lines.get("VOLPAN"));
		for (const { lines, blocks: [source] } of track.blocks) {
			const own = getSides(lines.get("VOLPAN"));
			const isBackwards = source.values[1] === "SECTION";
			const [path] = (isBackwards ? source.blocks[0] : source).lines.get("FILE");
			const recorded = sounds.find((sound) => sound.path === path).buffer.getChannelData(0);
			const samples = isBackwards ? recorded.slice().reverse() : recorded;
			const [start, size, offset] = ["POSITION", "LENGTH", "SOFFS"].map((name) => Math.round(Number(lines.get(name)[0]) * RATE));
			const [fadeIn, fadeOut] = ["FADEIN", "FADEOUT"].map((name) => Number(lines.get(name)[1]) * RATE);
			const rise = (progress) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, progress));
			for (let i = 0; i < size; i++) {
				const fade = rise(fadeIn ? i / fadeIn : 1) * rise(fadeOut ? (size - i) / fadeOut : 1);
				for (const side of [0, 1]) mix[side][start + i] += samples[offset + i] * fade * own[side] * levels[side];
			}
		}
	}
	return mix;
}

async function checkReaper() {
	const { signal } = new AbortController();
	const exported = createExported();
	const { state, library, buffer, first } = exported;
	first.name = `Tom "A" 'B'\nC`;
	const create = (changes = {}) => buildExport(reaper, state, library, { name: "Test", rate: RATE, options: { ...exportDefaults, ...changes }, signal });
	const getItems = ({ text }) => readReaper(text).project.blocks.flatMap((track) => track.blocks);
	const read = (made, name, index = 0) => getItems(made).map(({ lines }) => Number(lines.get(name)[index]));
	const isNear = (found, expected, most = 1e-6) => found.length === expected.length && found.every((value, i) => Math.abs(value - expected[i]) < most);
	const session = await create();
	const difference = await compareExport(exported, mixReaper(session, 3 * RATE));
	check("REAPER projects sound the same, with volume, pan, fades and reversed clips", difference < 0.002, difference.toFixed(4));
	const { project, isClosed } = readReaper(session.text);
	check("Names with quotes and new lines are safe in REAPER projects", isClosed && project.blocks.length === 2 && project.blocks[0].lines.get("NAME")[0] === `Tom "A" 'B' C`);
	check("REAPER plays recordings backwards by itself", session.sounds.length === 1 && getItems(session)[1].blocks[0].values[1] === "SECTION");
	check("Pan is the same on both sides in REAPER", convertReaperPan(0) === 0 && Math.abs(convertReaperPan(100) - 1) < 1e-9 && convertReaperPan(-30) === -convertReaperPan(30));
	check("REAPER fades curve both ways", findCurvature(0.5) === 0 && findCurvature(1) === 1 && findCurvature(0) === -1 && Math.abs(findCurvature(0.5929) - 0.25) < 1e-9 && Math.abs(findCurvature(0.3191) + 0.5) < 1e-9);
	const plain = await create({ fades: false, mix: false });
	check("Fades, volume and pan can be left out of REAPER projects", isNear([...read(plain, "FADEIN", 1), ...read(plain, "FADEOUT", 1), ...read(plain, "VOLPAN", 1)], [0, 0, 0, 0, 0, 0]) && isNear(read(plain, "VOLPAN"), [1, 1]));
	const [clip, other] = state.clips;
	Object.assign(clip, { stretch: 2, pitch: 2, fadeOut: 0 });
	Object.assign(other, { stretch: 0.5 });
	const native = await create();
	check("REAPER stretches and shifts clips itself", isNear(read(native, "PLAYRATE"), [0.5, 2]) && isNear(read(native, "PLAYRATE", 2), [12, 0]) && native.sounds[0].buffer === buffer);
	check("Stretched clips start at the right sound in REAPER", isNear([...read(native, "POSITION"), ...read(native, "SOFFS")], [0.5, 1, 0.25, 0], 1 / RATE), read(native, "SOFFS").join());
	// The notes start halfway through the clip, which is 0.25 seconds into what it plays of the recording
	clip.notes = [{ start: 0.5, end: 2, shift: 2 }];
	const [{ blocks }] = getItems(await create());
	const points = blocks.find(({ values }) => values[0] === "PITCHENV").points;
	check("Notes become pitch envelopes in REAPER, in the time of the recording", points.length < 8 && points[0][0] === 0 && points[0][1] === 0 && Math.abs(points.find(([, semitones]) => semitones > 6)[0] - 0.25) < 0.005 && Math.abs(points.at(-1)[0] - 0.5) < 1e-4 && Math.abs(points.at(-1)[1] - 12) < 1e-9, points.join(" "));
	check("Notes are left out with the pitch", getItems(await create({ pitch: false })).every((item) => item.blocks.length === 1));
	const baked = await create({ bakes: true });
	check("Baked REAPER clips aren't shifted again", isNear(read(baked, "PLAYRATE"), [1, 1]) && isNear(read(baked, "PLAYRATE", 2), [0, 0]) && baked.sounds.length === 2 && getItems(baked).every((item) => item.blocks.length === 1));
	check("Only formants need baking for REAPER", !reaper.needsBaking(clip) && reaper.needsBaking({ formants: 1.1 }));
}

// A folder on the user's computer, in memory
function createFolder() {
	const [files, folders] = [new Map(), new Map()];
	const find = (map, name, options, make) => {
		if (!map.has(name)) {
			if (!options || !options.create) throw new DOMException("Not found", "NotFoundError");
			map.set(name, make());
		}
		return map.get(name);
	};
	return {
		files, folders,
		getDirectoryHandle: async (name, options) => find(folders, name, options, createFolder),
		getFileHandle: async (name, options) => {
			find(files, name, options, () => new Blob());
			const parts = [];
			return { getFile: async () => files.get(name), createWritable: async () => ({ write: async (part) => parts.push(part), close: async () => files.set(name, new Blob(parts)) }) };
		}
	};
}

// Sounds which are stored in different ways
async function checkFlac() {
	const rate = 48000;
	const length = 3 * 4096 + 77;
	const create = (getSample) => Float32Array.from({ length }, (_, i) => getSample(i));
	const voice = (i) => 0.4 * Math.sin(i * 0.02) + 0.2 * Math.sin(i * 0.11);
	const noise = createNoise(length);
	const sounds = {
		"silence": [create(() => 0)],
		"a loud square wave": [create((i) => i % 200 < 100 ? 2 : -2)],
		"opposite channels at full volume": [create((i) => i % 2 ? 1 : -1), create((i) => i % 2 ? -1 : 1)],
		"full volume noise": [create(() => Math.random() * 2 - 1), create(() => Math.random() * 2 - 1)],
		"similar channels": [create(voice), create((i) => voice(i) * 0.9 + noise[i] * 0.001)],
		"a click in silence": [create((i) => i === 5000 ? 1 : 0)],
		"one sample": [Float32Array.of(0.5), Float32Array.of(-0.25)],
		"a few samples": [Float32Array.of(0.5, -1, 0.25, 0.1, 0, 0.3, 0.9)]
	};
	for (const depth of [16, 24]) {
		const wrong = [];
		let ratio;
		for (const [name, channels] of Object.entries(sounds)) {
			const count = channels[0].length;
			const encoder = new FlacEncoder(channels.length, rate, depth);
			const parts = [flacHeader(channels.length, count, rate, depth)];
			// Uneven blocks, which don't line up with the frames
			for (let i = 0; i < count; i += 5001) parts.push(encoder.encode(channels.map((channel) => channel.subarray(i, i + 5001))));
			parts.push(encoder.flush());
			const data = await new Blob(parts).arrayBuffer();
			const size = data.byteLength;
			if (name === "similar channels") ratio = size / (count * 2 * depth / 8);
			const result = await new OfflineAudioContext(2, 1, rate).decodeAudioData(data);
			const same = result.length === count && channels.every((channel, j) => {
				const decoded = result.getChannelData(j);
				return channel.every((value, i) => isExact(decoded[i], value, depth));
			});
			if (!same || size > mostFlacSize(channels.length, count, depth)) wrong.push(name);
		}
		check(`Every kind of sound is exact in ${depth}-bit FLAC`, wrong.length === 0, wrong.join(", "));
		check(`${depth}-bit FLAC is smaller than WAV`, ratio < 0.7, ratio.toFixed(2));
	}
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

	// Playing before the audio has loaded
	const joinIn = async (state) => {
		const context = new OfflineAudioContext(1, RATE * 2, RATE);
		const project = new Project();
		project.open(state);
		const file = { buffer: null };
		const engine = new Engine(context, project, { get: () => file, crossfades: { make: () => null, countReady: () => 0, isReady: () => true }, shifter: {} });
		context.resume = () => {};
		engine.play(0);
		const { passes: [pass] } = engine.playing;
		context.suspend(0.5).then(() => {
			engine.update();
			file.buffer = buffer;
			engine.update();
			OfflineAudioContext.prototype.resume.call(context);
		});
		const heard = (await context.startRendering()).getChannelData(0);
		const hasRestarted = engine.playing.passes[0] !== pass;
		engine.stop();
		return { heard, hasRestarted };
	};
	const loaded = await joinIn(createTimeline());
	const joined = Math.round(0.51 * RATE);
	check("Clips join in on time if they load while playing", !loaded.hasRestarted && loaded.heard.subarray(0, Math.floor(0.49 * RATE)).every((value) => value === 0) && loaded.heard.subarray(joined).some((value) => value !== 0) && loaded.heard.subarray(joined, RATE).every((value, i) => value === samples[joined + i - delay + shift]));
	const fading = createTimeline();
	fading.clips.push({ ...structuredClone(fading.clips[0]), id: fading.nextId++, start: fading.clips[0].start + 1 });
	check("Playback starts again for those which fade into others", (await joinIn(fading)).hasRestarted);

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
	// Only what's read is worked out, so it can't matter what was read before
	const partly = new Peaks([samples]);
	partly.read(200000, 210000);
	const count = partly.isKnown.filter(Boolean).length;
	const isSame = [[199000, 340000], [0, 500000], [65000, 66000], [499000, 500000]].every(([from, to]) => {
		partly.read(from, to);
		peaks.read(from, to);
		return partly.low === peaks.low && partly.high === peaks.high;
	});
	check("Waveforms are only worked out where they're drawn", count === 1 && isSame, count);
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

export const soundChecks = [
	checkDetection, checkSpectrogram, checkShifting, checkCrossfades, checkPeaks, checkMeter, checkMeasuring, checkPlayback,
	checkAudioExport, checkSeparateExport, checkAudition, checkReaper, checkFlac, checkMetronome, checkRecording
];
