// Draws an alternative as the clips it's made of, side by side across all of a canvas. They look the same as they would on the timeline,
// without their names

import { ClipDrawing, MOST_SAMPLES, setSize } from "./ClipDrawing.js";
import { fromRecordingTime, toRecordingTime } from "./Clips.js";

const SMALLEST_FADE = 3; // Pixels before its curves are drawn. Smaller than on the timeline, as these can't be zoomed in

export class ClipStrip extends ClipDrawing {
	// The timeline is only for whether peaks and PSOLA windows are shown. The preview is from Previews.js, and "isBroken" is if a recording can't be decoded
	constructor(timeline, canvas, preview, isBroken = () => false) {
		super(null, timeline.library);
		Object.assign(this, { timeline, canvas, preview, isBroken, edges: preview.edges });
	}

	// If peaks or PSOLA windows would be visible at this size
	get showsMarks() {
		const { timeline, canvas } = this;
		return (timeline.showsPitch || timeline.showsWindows) && this.preview.length / Math.max(1, canvas.clientWidth) * this.library.context.sampleRate <= MOST_SAMPLES;
	}

	// Fades line them up, even if they aren't shown
	needsMarks({ file, snippet, isFaded }) {
		return (isFaded || this.showsMarks) && !this.preview.previews.snippets.hasMarks(file, snippet);
	}

	// The pieces which can't be drawn properly until their recording is decoded
	getMissing() {
		const { pieces, previews } = this.preview;
		return pieces.filter((piece) => {
			piece.snippet ??= previews.snippets.find(piece.file, piece.from, piece.to);
			return !piece.snippet || this.needsMarks(piece);
		});
	}

	draw(color, isSelected) {
		const { length, state, fades } = this.preview;
		if (this.canvas.clientWidth === 0 || length <= 0) return; // It's hidden
		this.getMissing(); // Some might have been made for another strip
		const { context, width, height } = setSize(this.canvas);
		const track = { ...state.tracks[0], color, height };
		this.project = { state: { ...state, tracks: [track] }, isChanging: false };
		this.selection = new Set(isSelected ? state.clips.map(({ id }) => id) : []);
		this.width = width;
		this.zoom = length / width;
		this.showsPitch = this.timeline.showsPitch;
		this.showsWindows = this.timeline.showsWindows;
		for (const clip of state.clips) this.drawClip(context, clip, { track, y: 0, height });
		for (const fade of fades) {
			if ((fade.end - fade.start) / this.zoom < SMALLEST_FADE) continue;
			this.drawFade(context, fade, 0, height);
		}
	}

	// The whole recording might not be decoded, so this uses the snippet. It's a grey flat line until that's ready, like the timeline
	getWave(clip) {
		const { snippet } = this.preview.pieces[clip.id];
		const { sampleRate } = snippet ? snippet.buffer : this.library.context;
		const first = snippet ? snippet.first : 0;
		return {
			buffer: snippet && snippet.buffer, peaks: snippet && snippet.peaks, rate: sampleRate, isBackwards: false, marks: snippet && snippet.marks || [],
			toSample: (time) => toRecordingTime(clip, time) * sampleRate - first, toTime: (sample) => fromRecordingTime(clip, (sample + first) / sampleRate)
		};
	}

	// Only the snippet is needed, not the whole recording. The list has a wheel over each alternative, as its clips can be tiny
	isLoading(clip) {
		const { file, snippet } = this.preview.pieces[clip.id];
		return !snippet && !this.isBroken(file);
	}

	// The same sound which is played
	getFade(fade) {
		return this.preview.makeFade(fade);
	}
}
