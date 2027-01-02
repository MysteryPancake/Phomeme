// Plays a note while the mouse holds it on the piano roll, by repeating the peak closest to the mouse at the pitch it has now. Moving sideways plays through the note.
// GrainWorklet.js makes the sound

import { findById, getSound, getSourceEnd, toRecordingTime } from "./Clips.js";
import { createPanner, gainFromDecibels, setPanner, setTrack } from "./Engine.js";
import { createMove, findChange, getRatio, isInsideVoice } from "./Notes.js";
import { findReach, LOWEST_PITCH } from "./PitchLines.js";

const MARGIN = 0.2; // Seconds of sound to send on each side of the note, as grains reach past their peaks
const FADE = 0.008; // Seconds to cover most of a fade, so starting and stopping don't pop
const FADED = 0.1; // Seconds until nothing is left

// The peaks of a note which can be played, as a list of { time, pitch, left, right }, from the pieces in PitchLines.js. The left and right are how far the window goes, and everything
// is from the recording. Only peaks with voice on both sides count, or the noise beside it would be heard too. Notes which touch share a peak, which is left out
// as it can have the pitch of the next one. The pitch is after sliding, see createMove in Notes.js
export function findPeaks(clip, note, pieces) {
	const [start, end] = [Math.max(clip.offset, note.start), Math.min(getSourceEnd(clip), note.end)];
	const getMove = createMove(clip.noteEdges && clip.noteEdges.slides);
	return pieces.flatMap(({ times, pitches }) => times.flatMap((time, i) => {
		if (time < start || time >= end || !isInsideVoice(times, pitches, i)) return [];
		const reach = findReach(times, i, 1 / LOWEST_PITCH);
		return reach ? [{ time: time, pitch: pitches[i] * getMove(time), left: reach[0], right: reach[1] }] : [];
	}));
}

// What to play at a time in the project, as { time, pitch }. The time is in the recording, and never leaves the peaks. The pitch has every change to the clip and the note,
// but doesn't glide into the notes beside it, or moving a short one would hardly be heard
export function findPlace(clip, note, peaks, time) {
	const wanted = Math.max(peaks[0].time, Math.min(peaks.at(-1).time, toRecordingTime(clip, time)));
	const closest = peaks.reduce((best, peak) => Math.abs(peak.time - wanted) < Math.abs(best.time - wanted) ? peak : best);
	const change = findChange(clip.notes, (note.start + note.end) / 2);
	return {
		// Between two peaks they can be blended, but in noise or silence it stays on the closest
		time: Math.abs(wanted - closest.time) < 1 / closest.pitch ? wanted : closest.time,
		pitch: closest.pitch * (clip.pitch ?? 1) * (change ? getRatio(change, closest.pitch) : 1)
	};
}

// Positions are samples in the recording. Reversed clips count backwards, so GrainLoop.js can play them the same way
function toPosition(clip, time, sampleRate) {
	return (clip.reversed ? -time : time) * sampleRate;
}

// The sound of some peaks, for GrainLoop.js
export function createVoice(clip, peaks, buffer, interpolation) {
	const { length, sampleRate } = buffer;
	const from = Math.max(0, Math.floor((peaks[0].time - MARGIN) * sampleRate));
	const to = Math.min(length, Math.ceil((peaks.at(-1).time + MARGIN) * sampleRate));
	const first = clip.reversed ? 1 - to : from;
	const channels = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, i) => buffer.getChannelData(i).slice(from, to));
	const marks = peaks.map(({ time, left, right }) => {
		const [before, after] = clip.reversed ? [right, left] : [left, right];
		return { source: toPosition(clip, time, sampleRate) - first, before: before * sampleRate, after: after * sampleRate };
	});
	if (clip.reversed) for (const list of [...channels, marks]) list.reverse();
	const { formants, window, blend } = getSound(clip);
	return { channels, first, marks, formants, window, blend, interpolation };
}

export class NotePreview {
	constructor(studio) {
		this.studio = studio;
		this.context = studio.context;
		this.playing = null; // { peaks, node, fade, clip, track }, where the last two are panners
		this.isReady = false;
		this.context.audioWorklet.addModule(new URL("GrainWorklet.js", import.meta.url)).then(() => this.isReady = true, (error) => console.warn("Notes can't be heard while they're held", error));
	}

	get isPlaying() {
		return this.playing !== null;
	}

	// Call this whenever the mouse or the note moves. It gets the ID of the clip, the note being held and the time at the mouse. It has to be stopped before another note.
	// The project is heard instead if it's playing
	update(id, note, time) {
		const { engine, pianoRoll, project: { state }, recording } = this.studio;
		const clip = findById(state.clips, id);
		const file = clip && pianoRoll.getFile(clip);
		if (!this.isReady || !file || !file.buffer || engine.playing || recording.isOn) {
			this.stop();
			return;
		}
		if (!this.isPlaying) this.start(clip, note, file);
		if (!this.isPlaying) return;
		const { playing } = this;
		const place = findPlace(clip, note, playing.peaks, time);
		playing.node.port.postMessage({ position: toPosition(clip, place.time, file.buffer.sampleRate), pitch: place.pitch });
		setPanner(playing.clip, gainFromDecibels(clip.volume), clip.pan);
		setTrack(playing.track, state, findById(state.tracks, clip.track));
	}

	// Does nothing if the note has no peaks to play
	start(clip, note, file) {
		const { context } = this;
		const { engine, library, meters } = this.studio;
		const peaks = findPeaks(clip, note, library.pitchLines.getLine(file).pieces);
		if (peaks.length === 0) return;
		context.resume();
		const voice = createVoice(clip, peaks, file.buffer, library.shifter.interpolation);
		const playing = {
			peaks: peaks, node: new AudioWorkletNode(context, "grains", { numberOfInputs: 0, outputChannelCount: [2], processorOptions: voice }),
			fade: new GainNode(context, { gain: 0 }), clip: createPanner(context), track: createPanner(context)
		};
		playing.node.connect(playing.fade).connect(playing.clip.input);
		playing.clip.output.connect(playing.track.input);
		playing.track.output.connect(engine.output);
		playing.fade.gain.setTargetAtTime(1, context.currentTime, FADE);
		this.playing = playing;
		meters.reset();
		meters.start();
	}

	stop() {
		if (!this.isPlaying) return;
		const { node, fade, track: { output } } = this.playing;
		this.playing = null;
		const now = this.context.currentTime;
		fade.gain.cancelScheduledValues(now);
		fade.gain.setTargetAtTime(0, now, FADE);
		setTimeout(() => {
			node.port.postMessage("stop");
			output.disconnect();
		}, FADED * 1000);
	}
}
