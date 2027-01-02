// Plays the project

import { clipEnd, SILENT } from "./Clips.js";
import { findEdges, findFades, findPops, getClipSound, getReach, getReversed, getSoftened, softenEnd } from "./Crossfades.js";
import { findRuns } from "./Shifter.js";

const LOOK_AHEAD = 3; // Seconds to schedule in advance. Browsers slow timers to one a second in hidden tabs
const HIDDEN_LOOK_AHEAD = 90; // The same for clips in hidden tabs. After a long silence, browsers can slow timers to one a minute
const FINISHED = 0.1; // Seconds to keep clips for after they end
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
export function setPanner(nodes, gain, pan) {
	const quieter = pan === 0 ? 1 : Math.cos(Math.abs(pan) / 100 * Math.PI / 2);
	nodes.left.gain.value = gain * (pan > 0 ? quieter : 1);
	nodes.right.gain.value = gain * (pan < 0 ? quieter : 1);
}

export function createPanner(context) {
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

export function setTrack(nodes, state, track) {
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
function getTiming(state, library) {
	const found = findFades(state);
	const pops = library.softensCuts ? [...findPops(state, findEdges(found)).values()].map(({ start, end }) => [start, end]) : null; // Volumes can change these
	const fades = found.map(({ first, second, start, end, middle }) => [first && first.id, second && second.id, start, end, middle]); // Silencing a clip can change these
	return JSON.stringify([fades, pops, ...state.clips.map((clip) => [clip.id, clip.track, clip.group, clip.kind, clip.offset, clip.start, clip.duration, clip.reversed, clip.stretch, clip.pitch, clip.notes, clip.formants, clip.blend, clip.window])]);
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

// Plays the clips between two times in the project, starting at "when" in the context's time. Nothing is scheduled until addUntil is called, as even clips
// which haven't started use processing time. "getShifted" finds the sound of a clip which was stretched or shifted
export function createSchedule(context, state, library, from, when, until = Infinity, tracks = createTracks(context, state), getShifted = (clip, run) => library.shifter.find(run), interpolation = library.shifter && library.shifter.interpolation) {
	const runs = findRuns(state);
	const edges = findEdges(findFades(state));
	const pops = library.softensCuts ? findPops(state, edges) : new Map();
	const rate = context.sampleRate;
	const audioOf = new Map(state.groups.map((group) => [group.id, group.files.audio]));
	const clips = new Map(); // The nodes of those which are playing or about to, by ID
	// Only use whole samples. Otherwise the browser would read between them, which changes the sound
	const fromSample = Math.round(from * rate);
	// Times which are already whole samples can be off by a tiny amount, which shouldn't round up to the next one
	const whenSample = Math.ceil(when * rate - 0.001);
	const untilSample = Math.round(until * rate);
	const clipsById = new Map(state.clips.map((clip) => [clip.id, clip]));
	const findBuffer = (clip) => runs.has(clip.id) ? getShifted(clip, runs.get(clip.id)) : library.get(audioOf.get(clip.group)).buffer;
	// The earliest first
	const waiting = state.clips.filter((clip) => (!clip.kind || clip.kind === "audio") && audioOf.get(clip.group)).map((clip) => {
		const reach = getReach(clip, edges);
		return { clip: clip, start: Math.round(reach.start * rate), end: Math.round(reach.end * rate) };
	}).filter(({ start, end }) => end > fromSample && start < untilSample).sort((a, b) => a.start - b.start);
	// Found now, as they could be forgotten before they're scheduled if something is being changed
	const buffers = new Map(waiting.map(({ clip }) => [clip.id, findBuffer(clip)]));
	const getSound = (clip) => getClipSound(clip, runs.get(clip.id), buffers.get(clip.id) || findBuffer(clip), rate);
	const fadesMade = new Map();
	const getFade = (fade) => {
		if (!fadesMade.has(fade)) {
			const isHeard = fade.end * rate > fromSample && fade.start * rate < untilSample;
			const sounds = [fade.first, fade.second].map((clip) => isHeard && clip && clipsById.has(clip.id) ? getSound(clip) : null);
			const made = isHeard ? library.crossfades.make(state, fade, runs, sounds, rate, interpolation) : null;
			if (isHeard && [fade.first, fade.second].some((clip, i) => clip && !sounds[i])) return made; // The other clip could be ready by the time it's needed
			fadesMade.set(fade, made);
		}
		return fadesMade.get(fade);
	};
	// Plays from a position in a buffer, between two samples in the project
	const play = function(buffer, position, start, end, nodes) {
		end = Math.min(untilSample, end);
		// If it's late, such as after the page froze, it skips what was missed to stay in time
		const late = Math.ceil(context.currentTime * rate - 0.001) - (whenSample + start - fromSample);
		// A located file can be shorter than the original, so a reversed clip might begin before there's any sound
		const skip = Math.max(0, fromSample - start, -position, late);
		if (start + skip >= end) return;
		const source = context.createBufferSource();
		source.buffer = buffer;
		source.connect(nodes.gain);
		// Dividing isn't exact, and playing even slightly too long adds a whole sample, which doubles up where clips touch.
		// Asking for a quarter of a sample less still plays every sample
		source.start((whenSample + start + skip - fromSample) / rate, (position + skip) / rate, (end - start - skip - 0.25) / rate);
		nodes.sources.push(source);
	};
	// The mix is the same clip, with the volume and panning it has now
	const scheduleClip = function(item, mix) {
		const { clip, end: reachEnd } = item;
		const sound = getSound(clip);
		if (!sound) {
			missed.push(item);
			return;
		}
		const start = Math.round(clip.start * rate);
		const end = Math.round(clipEnd(clip) * rate);
		const nodes = { gain: context.createGain(), panner: null, output: tracks.get(clip.track).input, sources: [], endTime: (whenSample + reachEnd - fromSample) / rate };
		nodes.gain.connect(nodes.output);
		setClip(nodes, mix);
		// Fades are separate sounds, with the rest of the clip in between
		const { before, after } = edges.get(clip.id) || {};
		let from = before ? Math.round(before.end * rate) : start;
		let to = after ? Math.round(after.start * rate) : end;
		const pop = pops.get(clip.id) || {};
		const length = getSoftened(to - from, rate);
		const soften = (first, isStart) => {
			if (first + length > fromSample && first < untilSample) play(softenEnd(sound, sound.position + first - start, length, isStart), 0, first, first + length, nodes);
		};
		if (length > 0 && pop.start) {
			soften(from, true);
			from += length;
		}
		if (length > 0 && pop.end) {
			to -= length;
			soften(to, false);
		}
		const position = sound.position + from - start;
		const part = sound.isBackwards ? getReversed(sound.buffer, position, to - from) : { buffer: sound.buffer, position: position };
		if (part) play(part.buffer, part.position, from, to, nodes);
		for (const [fade, side] of [[before, 1], [after, 0]]) {
			const made = fade && getFade(fade);
			if (made) play(made.sounds[side], 0, made.from, made.to, nodes);
		}
		clips.set(clip.id, nodes);
	};
	let next = 0;
	const missed = []; // Those which were due before their sound was ready
	return {
		clips: clips,
		startTime: whenSample / rate,
		// Schedules the clips which start before a time in the context. Call it again with later ones. The mixes are clips to take the volumes from
		addUntil(time, mixes = state.clips) {
			const limit = fromSample + time * rate - whenSample;
			if (next >= waiting.length || waiting[next].start >= limit) return;
			const mixesById = new Map(mixes.map((clip) => [clip.id, clip]));
			for (; next < waiting.length && waiting[next].start < limit; next++) {
				scheduleClip(waiting[next], mixesById.get(waiting[next].clip.id) || waiting[next].clip);
			}
		},
		// Starts any clips which were missed and have their sound now, partway through so they're in time. Returns true if one fades into another clip instead, as the
		// other is already playing without that, so everything has to start again
		addMissed(mixes = state.clips) {
			const mixesById = new Map(mixes.map((clip) => [clip.id, clip]));
			for (const item of missed.splice(0)) {
				const { clip, end } = item;
				if ((whenSample + end - fromSample) / rate <= context.currentTime) continue;
				const { before, after } = edges.get(clip.id) || {};
				if (getSound(clip) && ((before && before.first) || (after && after.second))) return true;
				scheduleClip(item, mixesById.get(clip.id) || clip);
			}
			return false;
		},
		// Disconnects the clips which have finished, as they would still use processing time
		trim() {
			for (const [id, { gain, panner, endTime }] of clips) {
				if (endTime + FINISHED >= context.currentTime) continue;
				gain.disconnect();
				if (panner) panner.output.disconnect();
				clips.delete(id);
			}
		},
		stop() {
			for (const source of [...clips.values()].flatMap(({ sources }) => sources)) source.stop();
		}
	};
}

// Schedules all of them at once. Works on an OfflineAudioContext, for exporting
export function scheduleClips(...options) {
	createSchedule(...options).addUntil(Infinity);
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
		this.playing = { from: from, part: part, state: state, bpm: state.bpm, timing: getTiming(state, this.library), shifted: this.countShifted(state), joined: this.countJoined(state), interpolation: this.getInterpolation(state), tracks: createTracks(this.context, state, this.output), passes: [] };
		this.silenceRecordingTrack();
		this.measureTracks();
		// Start slightly late, so there's time to schedule everything
		this.addPass(from, this.context.currentTime + 0.03);
		this.playing.startTime = this.playing.passes[0].startTime;
		this.measureFrom = this.playing.startTime;
		this.lookAhead();
		this.playing.timer = setInterval(() => this.lookAhead(), 250);
		if (this.metronome) this.metronome.start(() => this.playing.passes);
		return from;
	}

	// The quality of playback, or null if no clips need it
	getInterpolation(state) {
		return findRuns(state).size > 0 || findFades(state).length > 0 ? this.library.shifter.interpolation : null;
	}

	// How many clips have been stretched or shifted, and are ready to play
	countShifted(state) {
		return findRuns(state).size > 0 ? this.library.shifter.countReady(state) : 0;
	}

	// How many fades can have their peaks lined up
	countJoined(state) {
		return findFades(state).length > 0 ? this.library.crossfades.countReady(state) : 0;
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
		const pass = createSchedule(this.context, state, this.library, from, when, part ? part.end : Infinity, tracks);
		pass.from = from;
		pass.endTime = part ? pass.startTime + part.end - from : Infinity;
		passes.push(pass);
	}

	// Keeps everything which is about to play scheduled
	lookAhead() {
		const { part, passes } = this.playing;
		if (part && part.repeats) this.addPasses();
		const until = this.context.currentTime + (document.hidden ? HIDDEN_LOOK_AHEAD : LOOK_AHEAD);
		for (const pass of passes) {
			pass.trim();
			pass.addUntil(until, this.project.state.clips);
		}
	}

	// Repeats are scheduled before they're needed, so there's no silence between them
	addPasses() {
		const { part, passes } = this.playing;
		const now = this.context.currentTime;
		while (passes[passes.length - 1].endTime < now + LOOK_AHEAD) {
			// If the computer was asleep, carry on from now instead of catching up
			this.addPass(part.start, Math.max(now, passes[passes.length - 1].endTime));
		}
		while (passes[0].endTime + FINISHED * 2 < now) {
			passes.shift().trim();
		}
	}

	stop() {
		if (!this.playing) return;
		clearInterval(this.playing.timer);
		if (this.metronome) this.metronome.stop();
		for (const pass of this.playing.passes) pass.stop();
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
	// Stretching and shifting also wait until the sound has been made, and it carries on as it was until then.
	// Clips which weren't ready when they were due join in as soon as they are. Call this when any could be
	update() {
		if (!this.playing) return;
		const state = this.project.state;
		const canRestart = !this.project.isChanging && this.recordingTrack === null;
		const hasChanged = state.bpm !== this.playing.bpm || getTiming(state, this.library) !== this.playing.timing || this.getInterpolation(state) !== this.playing.interpolation || state.tracks.some((track) => !this.playing.tracks.has(track.id));
		if (!hasChanged && canRestart) {
			if (this.playing.passes.some((pass) => pass.addMissed(state.clips))) {
				this.play(this.position);
				return;
			}
			this.playing.shifted = Math.max(this.playing.shifted, this.countShifted(state)); // They've just joined in
		}
		const needsRestart = hasChanged || this.countShifted(state) > this.playing.shifted || this.countJoined(state) > this.playing.joined;
		const isReady = (findRuns(state).size === 0 || this.library.shifter.isReady(state)) && (findFades(state).length === 0 || this.library.crossfades.isReady(state));
		if (needsRestart && isReady && canRestart) {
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
