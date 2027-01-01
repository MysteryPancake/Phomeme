// Plays the project

import { SILENT } from "./Clips.js";
import { findRuns } from "./Shifter.js";

const LOOK_AHEAD = 3; // Seconds of looping to schedule in advance. Browsers slow timers to one a second in hidden tabs
const SHORTEST_LOOP = 0.01; // Seconds

export const MASTER = "master"; // The key for the level of everything together

export function gainFromDecibels(decibels) {
	return decibels <= SILENT ? 0 : Math.pow(10, decibels / 20);
}

// Soloing a track silences the ones which aren't
export function isSilenced(state, track) {
	return track.muted || (!track.solo && state.tracks.some((other) => other.solo));
}

function getTrackGain(state, track) {
	return isSilenced(state, track) ? 0 : gainFromDecibels(track.volume);
}

// Panning turns down the opposite side, so it never gets louder than the original.
// The browser's own panner makes mono recordings quieter even in the middle, which would change unedited audio
function setPanner(nodes, gain, pan) {
	const quieter = pan === 0 ? 1 : Math.cos(Math.abs(pan) / 100 * Math.PI / 2);
	nodes.left.gain.value = gain * (pan > 0 ? quieter : 1);
	nodes.right.gain.value = gain * (pan < 0 ? quieter : 1);
}

function createPanner(context) {
	const input = context.createGain();
	// Always stereo, so mono recordings reach both sides
	input.channelCount = 2;
	input.channelCountMode = "explicit";
	const splitter = context.createChannelSplitter(2);
	const output = context.createChannelMerger(2);
	const nodes = { input: input, left: context.createGain(), right: context.createGain(), output: output };
	input.connect(splitter);
	splitter.connect(nodes.left, 0).connect(output, 0, 0);
	splitter.connect(nodes.right, 1).connect(output, 0, 1);
	return nodes;
}

function setTrack(nodes, state, track) {
	setPanner(nodes, getTrackGain(state, track), track.pan);
}

// There can be thousands of clips and few are panned, so they only get a panner once they need it
function setClip(nodes, clip) {
	nodes.gain.gain.value = gainFromDecibels(clip.volume);
	if (clip.pan !== 0 && !nodes.panner) {
		nodes.panner = createPanner(nodes.gain.context);
		nodes.gain.disconnect();
		nodes.gain.connect(nodes.panner.input);
		nodes.panner.output.connect(nodes.output);
	}
	if (nodes.panner) setPanner(nodes.panner, 1, clip.pan);
}

// Everything about the clips which can't be changed without starting them again
function getTiming(state) {
	return JSON.stringify(state.clips.map((clip) => [clip.id, clip.track, clip.group, clip.kind, clip.offset, clip.start, clip.duration, clip.reversed, clip.stretch, clip.pitch, clip.formants, clip.blend, clip.window]));
}

// Browsers can't play backwards, so reversed clips need a reversed copy of the whole recording.
// Each is made once, and forgotten along with the original
const reversedBuffers = new WeakMap();

function getReversed(buffer) {
	if (!reversedBuffers.has(buffer)) {
		const { numberOfChannels, length, sampleRate } = buffer;
		const reversed = new AudioBuffer({ numberOfChannels, length, sampleRate });
		for (let i = 0; i < numberOfChannels; i++) {
			reversed.copyToChannel(buffer.getChannelData(i).slice().reverse(), i);
		}
		reversedBuffers.set(buffer, reversed);
	}
	return reversedBuffers.get(buffer);
}

function createTracks(context, state, output = context.destination) {
	const tracks = new Map();
	for (const track of state.tracks) {
		const nodes = createPanner(context);
		nodes.output.connect(output);
		setTrack(nodes, state, track);
		tracks.set(track.id, nodes);
	}
	return tracks;
}

// Schedules every clip between two times in the project, starting at "when" in the context's time.
// Works on an OfflineAudioContext too, for exporting. "getShifted" finds the sound of a clip which was stretched or shifted
export function scheduleClips(context, state, library, from, when, until = Infinity, tracks = createTracks(context, state), getShifted = (clip, run) => library.shifter.find(run)) {
	const runs = findRuns(state);
	const rate = context.sampleRate;
	const audioOf = new Map(state.groups.map((group) => [group.id, group.files.audio]));
	const sources = [];
	const clips = new Map();
	// Only use whole samples. Otherwise the browser would read between them, which changes the sound
	const fromSample = Math.round(from * rate);
	// Times which are already whole samples can be off by a tiny amount, which shouldn't round up to the next one
	const whenSample = Math.ceil(when * rate - 0.001);
	const untilSample = Math.round(until * rate);
	const scheduleClip = function(clip, audio) {
		const run = runs.get(clip.id);
		const buffer = run ? getShifted(clip, run) : library.get(audio).buffer;
		if (!buffer) return null; // The file is missing, or its sound isn't ready yet
		const start = Math.round(clip.start * rate);
		const end = Math.min(untilSample, Math.round((clip.start + clip.duration) * rate));
		// Rounding the difference means both halves of a split clip round the same way, so they join perfectly.
		// Reversed clips count from the end of the recording instead, and theirs is the sum which splitting doesn't change
		// Shifted clips are already backwards if they should be, and only have to find their place in the run
		const position = run ? start - Math.round(run.at * rate) : clip.reversed ? start + Math.round(buffer.duration * rate) - Math.round((clip.offset + clip.start + clip.duration) * rate) :
			Math.max(0, start + Math.round((clip.offset - clip.start) * rate));
		// A located file can be shorter than the original, so a reversed clip might begin before there's any sound
		const skip = Math.max(0, fromSample - start, -position);
		if (start + skip >= end) return null;
		const source = context.createBufferSource();
		source.buffer = clip.reversed && !run ? getReversed(buffer) : buffer;
		const nodes = { gain: context.createGain(), panner: null, output: tracks.get(clip.track).input };
		source.connect(nodes.gain).connect(nodes.output);
		setClip(nodes, clip);
		// Dividing isn't exact, and playing even slightly too long adds a whole sample, which doubles up where clips touch.
		// Asking for a quarter of a sample less still plays every sample
		source.start((whenSample + start + skip - fromSample) / rate, (position + skip) / rate, (end - start - skip - 0.25) / rate);
		sources.push(source);
		return nodes;
	};
	for (const clip of state.clips) {
		if (clip.kind && clip.kind !== "audio") continue;
		const audio = audioOf.get(clip.group);
		if (audio) clips.set(clip.id, scheduleClip(clip, audio));
	}
	return { sources: sources, clips: clips, startTime: whenSample / rate };
}

export class Engine {
	constructor(context, project, library) {
		this.context = context;
		this.project = project;
		this.library = library;
		this.playing = null;
		this.getPart = () => null; // Can be replaced to only play { start, end, repeats }, in seconds
		// Everything goes through here on its way out, so it can be measured
		this.output = context.createGain();
		this.output.connect(context.destination);
		this.probes = new Map();
		this.canMeasure = false;
		this.measureFrom = 0;
		this.recordingTrack = null; // The ID of a silent track. Edits to clips wait while recording, as restarting would put it out of time
		this.metronome = null; // Can be replaced. Starts and stops along with this
		project.onChange(() => this.update());
	}

	// Returns where it really started, as anything outside the part starts at its beginning
	play(from) {
		this.stop();
		this.context.resume();
		const state = this.project.state;
		const rate = this.context.sampleRate;
		let part = this.getPart();
		if (part) {
			// Whole samples, so repeating can't slowly drift
			part = { start: Math.round(part.start * rate) / rate, end: Math.round(part.end * rate) / rate, repeats: part.repeats };
			// Otherwise there could be endless repeats to schedule, which would freeze the page
			if (part.repeats) part.end = Math.max(part.end, part.start + Math.round(SHORTEST_LOOP * rate) / rate);
			if (from < part.start || from >= part.end) from = part.start;
		}
		this.playing = { from: from, part: part, state: state, bpm: state.bpm, timing: getTiming(state), shifted: this.countShifted(state), interpolation: this.getInterpolation(state), tracks: createTracks(this.context, state, this.output), passes: [] };
		this.silenceRecordingTrack();
		this.measureTracks();
		// Start slightly late, so there's time to schedule everything
		this.addPass(from, this.context.currentTime + 0.03);
		this.playing.startTime = this.playing.passes[0].startTime;
		this.measureFrom = this.playing.startTime;
		if (part && part.repeats) {
			this.addPasses();
			this.playing.timer = setInterval(() => this.addPasses(), 250);
		}
		if (this.metronome) this.metronome.start(() => this.playing.passes);
		return from;
	}

	// The quality of playback, or null if no clips need it
	getInterpolation(state) {
		return findRuns(state).size > 0 ? this.library.shifter.interpolation : null;
	}

	// How many clips have been stretched or shifted, and are ready to play
	countShifted(state) {
		return findRuns(state).size > 0 ? this.library.shifter.countReady(state) : 0;
	}

	// Needed before takeLevels does anything. Playback works without it
	async startMeasuring() {
		await this.context.audioWorklet.addModule(new URL("MeterWorklet.js", import.meta.url));
		this.canMeasure = true;
		this.output.connect(this.addProbe(MASTER).node);
		if (this.playing) this.measureTracks();
	}

	// Measures whatever is connected to its node
	addProbe(key) {
		// Two channels, so mono sound counts on both sides
		const node = new AudioWorkletNode(this.context, "meter", { numberOfOutputs: 0, channelCount: 2, channelCountMode: "explicit" });
		const probe = { node: node, levels: [0, 0] };
		node.port.onmessage = (e) => {
			if (e.data.time < this.measureFrom) return; // Left over from before
			probe.levels = probe.levels.map((level, i) => Math.max(level, e.data.levels[i]));
		};
		this.probes.set(key, probe);
		return probe;
	}

	// Probes run until they're told to stop, so each track keeps the same one
	measureTracks() {
		if (!this.canMeasure) return;
		const tracks = this.playing.tracks;
		for (const [key, probe] of this.probes) {
			if (key === MASTER || tracks.has(key)) continue;
			probe.node.port.postMessage("stop");
			this.probes.delete(key);
		}
		for (const [id, nodes] of tracks) {
			nodes.output.connect((this.probes.get(id) || this.addProbe(id)).node);
		}
	}

	// The loudest left and right samples since the last time this was called, for each track ID and MASTER
	takeLevels() {
		const levels = new Map();
		for (const [key, probe] of this.probes) {
			levels.set(key, probe.levels);
			probe.levels = [0, 0];
		}
		return levels;
	}

	silenceRecordingTrack() {
		const nodes = this.playing.tracks.get(this.recordingTrack);
		if (nodes) setPanner(nodes, 0, 0);
	}

	// One time through the project, or through the part
	addPass(from, when) {
		const { part, state, tracks, passes } = this.playing;
		const pass = scheduleClips(this.context, state, this.library, from, when, part ? part.end : Infinity, tracks);
		pass.from = from;
		pass.endTime = part ? pass.startTime + part.end - from : Infinity;
		passes.push(pass);
	}

	// Repeats are scheduled before they're needed, so there's no silence between them
	addPasses() {
		const { part, passes } = this.playing;
		const now = this.context.currentTime;
		while (passes[passes.length - 1].endTime < now + LOOK_AHEAD) {
			// If the computer was asleep, carry on from now instead of catching up
			this.addPass(part.start, Math.max(now, passes[passes.length - 1].endTime));
		}
		while (passes[0].endTime < now) {
			passes.shift();
		}
	}

	stop() {
		if (!this.playing) return;
		clearInterval(this.playing.timer);
		if (this.metronome) this.metronome.stop();
		for (const source of this.playing.passes.flatMap((pass) => pass.sources)) {
			source.stop();
		}
		for (const nodes of this.playing.tracks.values()) {
			nodes.output.disconnect();
		}
		this.playing = null;
	}

	// On the same beat as what's heard, even if the tempo is being changed and hasn't been let go of yet
	get position() {
		return this.playedPosition * this.playing.bpm / this.project.state.bpm;
	}

	// In the times from when it started playing
	get playedPosition() {
		const { from, part, startTime } = this.playing;
		const position = from + Math.max(0, this.context.currentTime - startTime);
		if (!part || position < part.end) return position;
		return part.repeats ? part.start + (position - part.end) % (part.end - part.start) : part.end;
	}

	// If the part has played, and won't repeat
	get isFinished() {
		const { part } = this.playing;
		return Boolean(part) && !part.repeats && this.playedPosition >= part.end;
	}

	// Edits can be heard while playing. Volumes and panning change straight away, but moving clips waits until they've been dropped.
	// Stretching and shifting also wait until the sound has been made, and it carries on as it was until then
	update() {
		if (!this.playing) return;
		const state = this.project.state;
		const needsRestart = state.bpm !== this.playing.bpm || getTiming(state) !== this.playing.timing || this.getInterpolation(state) !== this.playing.interpolation || state.tracks.some((track) => !this.playing.tracks.has(track.id)) || this.countShifted(state) > this.playing.shifted;
		const isReady = findRuns(state).size === 0 || this.library.shifter.isReady(state);
		if (needsRestart && isReady && !this.project.isChanging && this.recordingTrack === null) {
			this.play(this.position);
			return;
		}
		// Later repeats need the new volumes, but not clips which are still being dragged
		if (!needsRestart) this.playing.state = state;
		for (const track of state.tracks) {
			const nodes = this.playing.tracks.get(track.id);
			if (nodes) setTrack(nodes, state, track);
		}
		this.silenceRecordingTrack();
		for (const clip of state.clips) {
			for (const pass of this.playing.passes) {
				const nodes = pass.clips.get(clip.id);
				if (nodes) setClip(nodes, clip);
			}
		}
	}
}
