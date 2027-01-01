// Draws an alternative as the clips it's made of, side by side across all of a canvas. They look the same as they would on the timeline,
// without their names

import { ClipDrawing, MOST_SAMPLES, setSize } from "./ClipDrawing.js";
import { fromRecordingTime, toRecordingTime } from "./Clips.js";

const TRACK = 0; // Its ID

// What someone hears is always these parts of the recordings, unchanged. Runs are lists of units, see getRuns in Search.js
export function getPieces(library, runs) {
	return runs.map((run) => {
		const [{ recording, start }] = run;
		return { file: library.get(library.getGroupFiles(recording.id).audio), transcript: recording.id, start, end: run[run.length - 1].end };
	});
}

export function getLength(pieces) {
	return pieces.reduce((total, { start, end }) => total + end - start, 0);
}

export class ClipStrip extends ClipDrawing {
	// The timeline is only for whether peaks and PSOLA windows are shown
	constructor(timeline, snippets, canvas, runs) {
		super(null, timeline.library);
		Object.assign(this, { timeline, snippets, canvas });
		// Those which were deleted since are left out
		this.pieces = getPieces(this.library, runs).filter(({ file }) => file).map((piece) => ({ ...piece, snippet: null }));
		this.length = getLength(this.pieces);
	}

	// If peaks or PSOLA windows would be visible at this size
	get showsMarks() {
		const { timeline, canvas } = this;
		return (timeline.showsPitch || timeline.showsWindows) && this.length / Math.max(1, canvas.clientWidth) * this.library.context.sampleRate <= MOST_SAMPLES;
	}

	// The pieces which can't be drawn properly until their recording is decoded
	getMissing() {
		const { showsMarks, snippets } = this;
		return this.pieces.filter((piece) => {
			piece.snippet ??= snippets.find(piece.file, piece.start, piece.end);
			return !piece.snippet || (showsMarks && !snippets.hasMarks(piece.file, piece.snippet));
		});
	}

	draw(color, isSelected) {
		if (this.canvas.clientWidth === 0 || this.length <= 0) return; // It's hidden
		this.getMissing(); // Some might have been made for another strip
		const { context, width, height } = setSize(this.canvas);
		const track = { id: TRACK, color, volume: 0, pan: 0, muted: false, solo: false, height };
		const state = this.createState(track);
		this.project = { state, isChanging: false };
		this.selection = new Set(isSelected ? state.clips.map(({ id }) => id) : []);
		this.width = width;
		this.zoom = this.length / width;
		this.showsPitch = this.timeline.showsPitch;
		this.showsWindows = this.timeline.showsWindows;
		for (const clip of state.clips) this.drawClip(context, clip, { track, y: 0, height });
	}

	// A session with only these clips. Their IDs are their positions
	createState(track) {
		const state = { tracks: [track], groups: [], clips: [], sentences: [] };
		let time = 0;
		this.pieces.forEach(({ file, transcript, start, end }, id) => {
			state.groups.push({ id, name: file.name, files: { audio: file.id, transcript }, duration: end });
			state.clips.push({ id, group: id, track: TRACK, start: time, offset: start, duration: end - start, volume: 0, pan: 0 });
			time += end - start;
		});
		return state;
	}

	// The whole recording might not be decoded, so this uses the snippet. It's a flat line until that's ready, like the timeline
	getWave(clip) {
		const { snippet } = this.pieces[clip.id];
		const { sampleRate } = snippet ? snippet.buffer : this.library.context;
		const first = snippet ? snippet.first : 0;
		return {
			buffer: snippet && snippet.buffer, peaks: snippet && snippet.peaks, rate: sampleRate, isBackwards: false, marks: snippet && snippet.marks || [],
			toSample: (time) => toRecordingTime(clip, time) * sampleRate - first, toTime: (sample) => fromRecordingTime(clip, (sample + first) / sampleRate)
		};
	}
}
