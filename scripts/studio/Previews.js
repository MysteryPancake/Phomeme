// Previews of alternatives, before they're used. Each is a small session with one sentence in it, so the code for the timeline can draw and play it, and it fades like the
// sentence it would become. ClipStrip.js draws them, and "listen" in Mixing.js plays them

import { Crossfades, findFades, getReach, findEdges, getClipSound, MARGIN } from "./Crossfades.js";
import { createSchedule } from "./Engine.js";
import { Snippets } from "./Snippets.js";
import { getTiersEnd } from "./Transcripts.js";

const TRACK = 0; // Its ID
const SENTENCE = 1; // Its ID, which can't be 0 as that means there isn't one
const ROOM = 0.1; // Seconds. Snippets have a multiple of this beside what's heard, so small changes to the fades don't need others
const SAME_TIME = 1e-6;

// The parts of recordings someone hears, as { file, transcript, start, end, duration, fade }. The fade is how long the one before fades into it for.
// The duration is of the whole recording. The file is undefined if it was deleted since
function getPieces(library, { runs, fades = [] }) {
	const pieces = [];
	runs.forEach((run, i) => {
		const [{ recording, start }] = run;
		const { end } = run[run.length - 1];
		const last = pieces[pieces.length - 1];
		// There's nothing to fade if it carries straight on
		if (last && last.transcript === recording.id && Math.abs(last.end - start) < SAME_TIME) {
			last.end = end;
			return;
		}
		const transcript = library.get(recording.id);
		const duration = library.getSource(transcript).duration ?? getTiersEnd(transcript.tiers);
		pieces.push({ file: library.get(library.getGroupFiles(recording.id).audio), transcript: recording.id, start, end, duration, fade: fades[i - 1] });
	});
	return pieces;
}

// A session with only these pieces. The IDs of groups and clips are their positions. Each is a word, as those can have their own fades
function createState(pieces) {
	const words = pieces.map(({ fade }, id) => ({ settings: fade === undefined ? {} : { fade }, parts: [{ id }] }));
	const state = { tracks: [{ id: TRACK, color: 0, volume: 0, pan: 0, muted: false, solo: false, height: 0 }], groups: [], clips: [], sentences: [{ id: SENTENCE, settings: {}, words }] };
	let time = 0;
	pieces.forEach(({ file, transcript, start, end, duration }, id) => {
		state.groups.push({ id, name: file.name, files: { audio: file.id, transcript }, duration: Math.max(duration, end) });
		state.clips.push({ id, group: id, track: TRACK, start: time, offset: start, duration: end - start, volume: 0, pan: 0, sentence: SENTENCE, parts: [id] });
		time += end - start;
	});
	return state;
}

// How much of its recording a piece needs, as { from, to }. Fades use some of what's hidden on both sides
function getRoom({ start, end }, clip, edges) {
	if (!edges.has(clip.id)) return { from: start, to: end };
	const reach = getReach(clip, edges);
	const pad = (seconds) => Math.ceil((seconds + MARGIN) / ROOM) * ROOM;
	return { from: Math.max(0, start - pad(clip.start - reach.start)), to: end + pad(reach.end - clip.start - clip.duration) };
}

export class Preview {
	// The sound is an option, or anything else with { runs, fades }. Runs are lists of units, see getRuns in Search.js. The fades are how many seconds each fades into the next for
	constructor(previews, sound) {
		this.previews = previews;
		const pieces = getPieces(previews.library, sound);
		const found = pieces.filter(({ file }) => file);
		this.isComplete = found.length === pieces.length; // If nothing was deleted since
		this.state = createState(found);
		this.fades = findFades(this.state);
		this.edges = findEdges(this.fades);
		// These also have { from, to, isFaded, snippet }. The snippet is null until it has been cut, see Snippets.js
		this.pieces = found.map((piece, i) => ({ ...piece, ...getRoom(piece, this.state.clips[i], this.edges), isFaded: this.edges.has(i), snippet: null }));
		this.length = found.reduce((total, { start, end }) => total + end - start, 0);
	}

	// Gets everything it needs to play. Waiting for the peaks means fades are always lined up. Returns a file which can't be used, or null
	async load() {
		const { snippets } = this.previews;
		await Promise.all(this.pieces.map(async (piece) => {
			const { file, from, to, isFaded } = piece;
			piece.snippet = await (isFaded ? snippets.getMarked(file, from, to) : snippets.get(file, from, to));
		}));
		const problem = this.pieces.find(({ snippet }) => !snippet);
		return problem ? problem.file : null;
	}

	// The same session, but with times in the snippets instead of whole recordings. Each group has its sound in place of a file's ID, for PreviewSounds.
	// Those which haven't been cut have no buffer, and the marks are null until they're known
	getSounding() {
		const sounding = { ...this.state, groups: [], clips: [] };
		this.pieces.forEach(({ file, snippet }, i) => {
			const [group, clip] = [this.state.groups[i], this.state.clips[i]];
			const buffer = snippet && snippet.buffer;
			const shift = snippet ? snippet.first / buffer.sampleRate : 0;
			const marks = snippet && this.previews.snippets.hasMarks(file, snippet) ? snippet.marks : null;
			sounding.groups.push({ ...group, files: { audio: { buffer, marks, detection: file.detection } }, duration: group.duration - shift });
			sounding.clips.push({ ...clip, offset: clip.offset - shift });
		});
		return sounding;
	}

	// The sound of a fade, as crossfades.make returns, which remembers it. Null if either side isn't ready
	makeFade(fade) {
		const state = this.getSounding();
		const [first, second] = [fade.first, fade.second].map(({ id }) => state.clips[id]);
		const buffers = [first, second].map(({ id }) => state.groups[id].files.audio.buffer);
		if (buffers.includes(null)) return null;
		const { sampleRate } = buffers[0];
		const sounds = [first, second].map((clip, i) => getClipSound(clip, null, buffers[i], sampleRate));
		const { crossfades, shifter } = this.previews.sounds;
		return crossfades.make(state, { ...fade, first, second }, new Map(), sounds, sampleRate, shifter.interpolation);
	}

	// Call this once it has loaded. Returns what createSchedule does
	play(context, output) {
		this.fades.forEach((fade) => this.makeFade(fade)); // First, so making them can't delay the start
		const schedule = createSchedule(context, this.getSounding(), this.previews.sounds, 0, context.currentTime + 0.01, Infinity, new Map([[TRACK, { input: output }]]));
		schedule.addUntil(Infinity);
		return schedule;
	}
}

// Snippets already know where their peaks are, so nothing has to be searched
class PreviewFades extends Crossfades {
	getMarks(state, clip, run, sound, from, to) {
		const { marks } = this.getFile(state, clip);
		return marks && marks.filter((mark) => mark >= from && mark < to);
	}
}

// Takes the place of the library for anything which plays sessions from getSounding
class PreviewSounds {
	constructor(library) {
		this.library = library;
		this.crossfades = new PreviewFades(this, library.pitchLines.voices);
	}

	get(sound) {
		return sound;
	}

	get shifter() {
		return this.library.shifter;
	}

	get softensCuts() {
		return this.library.softensCuts;
	}
}

// What every preview shares, so those which use the same sounds don't make them again
export class Previews {
	constructor(library) {
		this.library = library;
		this.snippets = new Snippets(library);
		this.sounds = new PreviewSounds(library);
	}

	create(sound) {
		return new Preview(this, sound);
	}
}
