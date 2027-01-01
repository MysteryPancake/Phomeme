// Draws the ruler, tracks and clips, and converts between the screen and the project.
// There's one canvas the size of what's visible, and only the clips in view are drawn, so long projects stay fast

import { getWordKey } from "../mixing/Corpus.js";
import { clipEnd, findById, fromRecordingTime, getEnd, getHeight, getSourceEnd, getStretch, removeExtension, rowToY, toRecordingTime, TRACK_COLORS, yToRow } from "./Clips.js";
import { findEdges, findFades, getClipSound, getGains, getNaturalMiddle, getReach } from "./Crossfades.js";
import { gainFromDecibels, isSilenced } from "./Engine.js";
import { findSnapSize, formatBeats, getBand, getBar, getTicks } from "./Grid.js";
import { findEdge, isLabelInside } from "./Labels.js";
import { findRuns } from "./Shifter.js";
import { findContinued } from "./Neighbours.js";
import { getClipFiles, KINDS } from "./Recordings.js";
import { Overview } from "./Overview.js";
import { getScaleLines, toHeight } from "../audio/Spectrum.js";
import { getTitle } from "./Sentences.js";
import { findReach, LOWEST_PITCH } from "./PitchLines.js";
import { renderDefaults, windows } from "../psola/Psola.js";
import { findFirstLabel } from "./Transcripts.js";

const LANE_GAP = 1; // Between tracks
const NAME_HEIGHT = 17;
const TIER_HEIGHT = 16;
export const SMALLEST_LABEL = 9; // Pixels before a label gets lines and text
const SMALLEST_BOX = 70; // Pixels, for typing in a label
const BOUNDARY_REACH = 5;
const TRIM_COLOR = "rgba(255, 255, 255, 0.6)"; // The brackets on an edge
const RIPPLE_COLOR = "rgba(255, 154, 60, 0.65)";
const TRIM_WIDTH = 2;
const TRIM_GAP = 3; // Pixels around them
const EDGE_REACH = 7; // How close to an edge counts as grabbing it
const DOT_SPACING = 3; // Pixels for each dot between clips, and each space
const GLIDE_TIME = 40; // Milliseconds to cover most of the distance
const MOST_SAMPLES = 30; // For each pixel, before the dots on peaks would run together
const MOST_WINDOW_SAMPLES = 20; // The same for PSOLA windows, which overlap
const WINDOW_STEP = 2; // Pixels between the points of each one
const LONGEST_PIXEL = 0.05; // Seconds in each pixel, before the pitch line would scribble over itself
const DOT_SIZE = 3; // Pixels from the middle to the edge
const SMALLEST_WAVE = 80; // Pixels, beside the spectrogram
const SMALLEST_SPECTROGRAM = 40;
const SCALE_GAP = 24; // The least room between lines on the spectrogram
const LABEL_ROOM = 16; // The height of their labels, above each line
const UNKNOWN_MATCH = 0.4; // How alike two clips are, before it's known. This sets the shape of their fade, see getGains
const LONGEST_DRAGGED = 2; // Seconds of fade to line up the peaks of while it's being dragged
const CORNER_SIZE = 10; // Pixels, for the triangles which move fades
const CORNER_REACH = 3; // Pixels around the triangles which count as grabbing them
const FADE_DOT = 4; // Pixels from the middle of the dot on a fade to its edge
const DOT_REACH = 8; // How close to it counts as grabbing it
const SMALLEST_FADING = 50; // Pixels before a clip has triangles
const SMALLEST_DOTTED = 24; // Pixels before a fade has a dot
const SMALLEST_FADE = 6; // Pixels before its curves are drawn
const FADE_POINTS = 32; // How many lines each curve is made of
const LONGEST_PERIOD = 1.7; // How many periods apart two peaks can be before the pitch line breaks
const EMPTY_LENGTH = 30; // Seconds shown before there are any clips
const SMALLEST_ZOOM = 0.1 / 44100; // Seconds per pixel
const FONT = "11px \"Segoe UI Variable Text\", \"Segoe UI\", system-ui, sans-serif";

// Where one clip takes over from another while they fade, as a time. Everything below their names changes there
function getSeam(fade) {
	return fade.isJoin ? fade.second.start : (fade.start + fade.end) / 2;
}

// Both sides of a fade added together, as { buffer, marks, reaches }. The volumes are of each clip
function mixFade({ sounds, marks, reaches }, volumes) {
	const [{ length, sampleRate }] = sounds;
	const numberOfChannels = Math.max(...sounds.map((sound) => sound.numberOfChannels));
	const buffer = new AudioBuffer({ numberOfChannels, length, sampleRate });
	for (let channel = 0; channel < numberOfChannels; channel++) {
		const [first, second] = sounds.map((sound) => sound.getChannelData(Math.min(channel, sound.numberOfChannels - 1)));
		buffer.copyToChannel(first.map((value, i) => value * volumes[0] + second[i] * volumes[1]), channel);
	}
	// They're in the same places wherever they could be lined up
	const isShown = [(mark) => mark < length / 2, (mark) => mark >= length / 2];
	return { buffer: buffer, marks: marks.flatMap((list, side) => list.filter(isShown[side])), reaches: reaches.flatMap((list, side) => list.filter((_, i) => isShown[side](marks[side][i]))) };
}

function setSize(canvas) {
	const ratio = window.devicePixelRatio || 1;
	const width = canvas.clientWidth;
	const height = canvas.clientHeight;
	canvas.width = Math.round(width * ratio);
	canvas.height = Math.round(height * ratio);
	const context = canvas.getContext("2d");
	context.setTransform(ratio, 0, 0, ratio, 0, 0);
	context.font = FONT;
	context.textBaseline = "middle";
	return { context, width, height };
}

function formatTick(time, digits) {
	// Round first, or 59.99 could be shown as 0:60
	const rounded = parseFloat(time.toFixed(digits));
	const minutes = Math.floor(rounded / 60);
	return `${minutes}:${(rounded - minutes * 60).toFixed(digits).padStart(digits ? digits + 3 : 2, "0")}`;
}

// Each open project has its own. Leaving out lastWidth makes the first draw fit everything in
export function createViewState() {
	return {
		scroll: 0, // Seconds
		isPast: false, // If it's scrolled past the end of the timeline
		zoom: 0.05, // Seconds per pixel
		bpm: null, // The tempo these times are for, see followTempo
		showsAll: true,
		lastWidth: null,
		lastLength: 0,
		tempoLength: null, // What the last tempo change did to the length, see followTempo
		top: 0, // Pixels scrolled down
		mixClip: null,
		selection: new Set(), // Clip IDs
		activeTrack: null, // Where new clips go
		blankRow: null, // Or the row below the last track, if one was clicked since. Pasting and recording add tracks to reach it
		playhead: 0,
		range: null, // The selected time on some rows: { top, bottom, start, end }. Rows can be below the last track
		isRangeSelected: false, // If the range was selected more recently than any clips
		isLooping: false,
		gap: null, // The selected space between clips: { track, start, end }
		lastSounds: new Map() // The last sounds each shifted clip has needed, as lists of { key, run } by clip ID. See getLastWave
	};
}

export class TimelineView {
	constructor(project, library) {
		Object.assign(this, createViewState());
		this.project = project;
		this.library = library;
		for (const id of ["scroller", "lanes", "ruler", "lanesColumn", "spectrogramEdge"]) {
			this[id] = document.getElementById(id);
		}
		this.followsPlayhead = false; // Whether the view moves to keep the playhead in it while playing or recording. It always does when the user moves the playhead
		this.scrollsContinuously = false; // How it follows: by scrolling to keep the playhead centred, or a page at a time
		this.showsBeats = false; // If the grid counts bars and beats instead of time
		this.showsPitch = true; // If waveforms have dots on the peaks of the voice, and the spectrogram has a line for its pitch
		this.showsWindows = false; // If waveforms have the PSOLA window around each peak
		this.showsSpectrogram = true; // Only in single view
		this.spectrogramScale = "cents"; // Or "hertz", which only changes the labels
		this.spectrogramShare = 0.5; // How much of the height it takes up
		this.snapId = "lines"; // What was chosen from SNAPS in Grid.js
		this.isSingle = false; // If it's showing one whole recording, which fills the height, instead of a session
		this.isCentring = false; // If it's happening now. Scrolling away pauses it
		this.glide = null; // Target zoom and the point to keep in view, see startGlide
		this.onGlide = () => {};
		this.getTrimEdge = () => null; // Which edges have brackets, from findTrimEdge
		this.onRetime = () => {}; // Gets how much longer each beat became
		this.preview = []; // Where dragged files would land: { row, start, duration }
		this.snapLine = null;
		this.textWidths = new Map(); // Measuring text is slow, and labels repeat
		this.fittedText = new Map(); // The same for titles which are too long
		this.titles = new WeakMap(); // What clips say, by the tiers it's from
		this.runs = new Map(); // The clips which were stretched or had their pitch changed, from findRuns
		this.edges = new Map(); // The fades of clips, from findEdges
		this.mixes = new Map(); // What both clips of a fade sound like together, by their IDs, see getMixedWave
		this.matches = new Map(); // How alike the clips of each fade were, by their IDs
		this.getFadeClips = () => []; // Whose fades can be changed from where the mouse is, from findFadeClips
		this.getFadeHandle = () => null; // Which part of a fade is being dragged or pointed at, from findFadeHandle
		this.recording = null; // The clip being recorded, which isn't in the project yet: { clip, name, sampleRate, peaks }
		this.overview = new Overview(document.getElementById("overview"), 0, (start, length, keepEnd) => {
			const zoom = this.limitZoom(length / this.width);
			this.isCentring = false;
			this.setView(keepEnd ? start + length - zoom * this.width : start, zoom, null, true);
		});
		new ResizeObserver(() => this.queueDraw()).observe(this.scroller);
		this.scroller.addEventListener("scroll", () => this.queueDraw());
		project.onChange(() => {
			this.followTempo();
			this.overviewChanged = true;
			this.queueDraw();
		});
		this.overviewChanged = true;
		this.queueDraw();
	}

	// For switching between projects
	getState() {
		this.top = this.scroller.scrollTop;
		return Object.fromEntries(Object.keys(createViewState()).map((name) => [name, this[name]]));
	}

	setState(state) {
		Object.assign(this, state);
		this.glide = null;
		this.preview = [];
		this.snapLine = null;
	}

	// Clips stay on their beats when the tempo changes, so everything here does too. Then the grid and clips stay still on
	// screen. This notices the change by itself, so undo and cancelling a drag work too
	followTempo() {
		const { bpm } = this.project.state;
		const ratio = this.bpm === null ? 1 : this.bpm / bpm;
		this.bpm = bpm;
		if (ratio === 1) return;
		this.glide = null;
		// Clips don't stretch, so speeding up can make the timeline longer to fit them. Unless something else has changed the
		// length since, that's left out of the next change, or going back and forth would keep making it longer
		const last = this.tempoLength;
		const wanted = (last && last.grown === this.lastLength ? last.wanted : this.lastLength) * ratio;
		this.lastLength = wanted;
		this.scroll *= ratio;
		this.zoom *= ratio;
		this.playhead *= ratio;
		if (this.range) this.range = { ...this.range, start: this.range.start * ratio, end: this.range.end * ratio };
		this.tempoLength = { wanted: wanted, used: this.usedLength };
		this.tempoLength.grown = this.length;
		this.onRetime(ratio);
	}

	// Call this once the project and track headers have changed too, as there has to be something to scroll
	drawNow() {
		const top = this.top;
		this.draw();
		this.scroller.scrollTop = top;
		this.queueDraw();
	}

	// If the playhead should be kept centred while playing or recording
	get canCentre() {
		return this.followsPlayhead && this.scrollsContinuously;
	}

	get width() {
		return Math.max(1, this.lanes.clientWidth);
	}

	// The clips with some space after them, or nothing could be moved past the last one
	get usedLength() {
		const end = getEnd(this.project.state);
		if (this.isSingle) return end;
		return end === 0 ? EMPTY_LENGTH : end + Math.max(1, end * 0.1);
	}

	// The timeline grows to fit the clips, but never gets shorter while it's open, or moving clips earlier would zoom in
	get length() {
		// Changing the tempo only makes it longer if a clip wouldn't fit, not to add space after them
		const used = this.usedLength;
		const isRetimed = this.lastLength > 0 && this.tempoLength && this.tempoLength.used === used;
		this.lastLength = Math.max(this.lastLength, isRetimed ? getEnd(this.project.state) : used, this.range ? this.range.end : 0);
		// A recording adds a whole page at a time, so there's room to scroll along with it
		// Centring needs half a page after the playhead, so it adds one sooner
		const page = this.width * this.zoom;
		if (this.recording && clipEnd(this.recording.clip) + (this.canCentre ? page / 2 : 0) >= this.lastLength) this.lastLength = clipEnd(this.recording.clip) + page;
		return this.lastLength;
	}

	// The length, or the end of what's visible if it's scrolled past that
	get reach() {
		return this.isPast ? Math.max(this.length, this.toTime(this.width)) : this.length;
	}

	// A recording's name is already on its tab, and it can't be moved
	get nameHeight() {
		return this.isSingle ? 0 : NAME_HEIGHT;
	}

	// Recordings have no tempo
	get countsBeats() {
		return this.showsBeats && !this.isSingle;
	}

	get snap() {
		const snap = findSnapSize(this.snapId);
		return this.isSingle && snap.inBeats ? findSnapSize("lines") : snap;
	}

	// Zooms to fit the clips. This is only about what's visible, so any more space after them is still there to scroll to
	showAll() {
		this.setView(0, this.usedLength / this.width);
	}

	// For when the first clip is added while everything is visible. It zooms out if the clip is too long, but never shortens the
	// timeline to fit a short one, which the author disliked
	keepShowingAll() {
		this.setView(0, Infinity);
	}

	toTime(x) {
		return this.scroll + x * this.zoom;
	}

	toX(time) {
		return (time - this.scroll) / this.zoom;
	}

	// Can be past the last track
	toRow(y) {
		return yToRow(this.project.state.tracks, y + this.scroller.scrollTop);
	}

	// If a height is level with the names of clips, which are what moves them
	isInBar(y) {
		return y + this.scroller.scrollTop - rowToY(this.project.state.tracks, this.toRow(y)) < this.nameHeight;
	}

	// If a point is level with the range. The names of clips don't count, as they still move clips
	isBesideRange(x, y) {
		const row = this.toRow(y);
		return this.range !== null && row >= this.range.top && row <= this.range.bottom && !(this.isInBar(y) && this.findClip(x, y));
	}

	isInRange(x, y) {
		return this.isBesideRange(x, y) && x >= this.toX(this.range.start) && x <= this.toX(this.range.end);
	}

	// The range in the time of a recording, or null. Labels completely inside it are selected, which only single view does
	getLabelRange(clip) {
		if (!this.isSingle || !this.range) return null;
		const [start, end] = [this.range.start, this.range.end].map((time) => toRecordingTime(clip, time)).sort((a, b) => a - b);
		return { start: start, end: end };
	}

	// If Delete would cut the range, instead of something selected since
	get isRangeActive() {
		return this.range !== null && this.isRangeSelected && this.gap === null;
	}

	// How far a height is below the top of a row's clips
	getDepth(y) {
		return y + this.scroller.scrollTop - rowToY(this.project.state.tracks, this.toRow(y));
	}

	// Which clip is at a point, and which part was hit ("start", "end", "bar" or "body").
	findClip(x, y) {
		const track = this.project.state.tracks[this.toRow(y)];
		if (!track || this.getDepth(y) >= getHeight(track)) return null;
		const clips = this.project.state.clips;
		for (let i = clips.length - 1; i >= 0; i--) {
			const clip = clips[i];
			if (clip.track !== track.id) continue;
			const start = this.toX(clip.start);
			const end = this.toX(clipEnd(clip));
			if (x < start - 2 || x > end + 2) continue;
			if (this.isSingle) return { clip: clip, part: "body" }; // It can't be moved or trimmed
			// Its sentence has one bar for all of its clips, so there are no edges between them there
			if (clip.sentence && this.isInBar(y)) return { clip: clip, part: "bar", isSentence: true };
			const reach = Math.min(EDGE_REACH, (end - start) / 4); // Leaves the middle of small clips free
			const part = x < start + reach ? "start" : x > end - reach ? "end" : this.isInBar(y) ? "bar" : "body";
			return { clip: part === "body" ? this.findShown(clip, this.toTime(x)) : clip, part: part };
		}
		return null;
	}

	// Which clip is drawn at a time, if this one is fading into another
	findShown(clip, time) {
		const { before, after } = this.edges.get(clip.id) || {};
		const isIn = (fade) => fade && !fade.isJoin && time >= fade.start && time <= fade.end;
		const other = isIn(before) && before.first && time < getSeam(before) ? before.first : isIn(after) && after.second && time >= getSeam(after) ? after.second : null;
		return other && findById(this.project.state.clips, other.id) || clip;
	}

	getFiles(clip) {
		if (this.recording && clip === this.recording.clip) return { audio: true };
		return getClipFiles(this.project.state, clip);
	}

	getName(clip) {
		if (this.recording && clip === this.recording.clip) return this.recording.name;
		const name = removeExtension(findById(this.project.state.groups, clip.group).name);
		const [kind, ...others] = Object.keys(this.getFiles(clip));
		return kind !== "audio" && !others.length ? `${name} (${kind})` : name;
	}

	// What a clip says, or empty if it has no words
	getTitle(clip) {
		const { audio, transcript } = this.getFiles(clip);
		const file = audio && transcript && !clip.reversed && this.library.get(transcript);
		if (!file || !file.tiers || file.tiers.length === 0) return "";
		if (!this.titles.has(file.tiers)) this.titles.set(file.tiers, new Map());
		const titles = this.titles.get(file.tiers);
		const [from, to] = [clip.offset, getSourceEnd(clip)];
		const key = `${from} ${to}`;
		if (!titles.has(key)) {
			if (titles.size > 1000) titles.clear();
			const { labels } = file.tiers[0];
			const words = labels.filter(({ label }) => getWordKey(label));
			const inside = words.filter(({ start, end }) => Math.min(end, to) - Math.max(start, from) > (end - start) / 2);
			titles.set(key, (inside.length > 0 ? inside : words.filter(({ start, end }) => start < to && end > from)).map(({ label }) => label.trim()).join(" "));
		}
		return titles.get(key);
	}

	// Cuts off the end of text which is too long, with dots
	fitText(context, text, width) {
		const space = Math.max(0, Math.floor(width));
		text = text.slice(0, space + 1); // No letter is thinner than a pixel, and clips can say thousands of words
		const key = `${space} ${text}`;
		if (!this.fittedText.has(key)) {
			if (this.fittedText.size > 1000) this.fittedText.clear();
			const fits = (text) => context.measureText(text).width <= space;
			let [low, high] = [0, text.length];
			if (fits(text)) {
				low = high;
			} else {
				while (low < high) {
					const middle = Math.ceil((low + high) / 2);
					if (fits(`${text.slice(0, middle).trimEnd()}\u2026`)) low = middle;
					else high = middle - 1;
				}
			}
			this.fittedText.set(key, low === text.length ? text : low === 0 ? "" : `${text.slice(0, low).trimEnd()}\u2026`);
		}
		return this.fittedText.get(key);
	}

	// The transcript at a point on a clip, as { clip, tiers, shown, tier }. The shown tiers are those with a row, and the
	// tier is which row it's on, if any
	findTranscript(x, y) {
		const hit = this.findClip(x, y);
		if (!hit || this.isInBar(y)) return null;
		const clip = hit.clip;
		const time = this.toTime(x);
		if (!this.getFiles(clip).transcript || time < clip.start || time > clipEnd(clip)) return null;
		const tiers = this.getTiers(clip);
		const shown = this.getShownTiers(clip, this.toRow(y));
		const tier = shown.find((tier) => y >= tier.y && y < tier.y + tier.height);
		return { clip, tiers: tiers, shown: shown, tier: tier };
	}

	// The tiers of a clip which have a row to themselves, from getTierRows
	getShownTiers(clip, row) {
		const { tracks } = this.project.state;
		const top = rowToY(tracks, row) - this.scroller.scrollTop + this.nameHeight;
		return this.getTierRows(this.getTiers(clip), top, getHeight(tracks[row]) - LANE_GAP - this.nameHeight - this.spectrogramHeight, !this.getFiles(clip).audio);
	}

	// Where to put a text box over a label, in pixels. Short labels get enough room to type in, and it never leaves the window.
	// Words can be renamed through the waveform even if there's no room for their row
	getLabelBox(clip, tier, index) {
		const { labels } = this.getTiers(clip)[tier];
		const shown = this.getShownTiers(clip, this.project.state.tracks.findIndex((track) => track.id === clip.track));
		const row = shown.find((row) => row.labels === labels) || { y: 0, height: TIER_HEIGHT };
		const [start, end] = [labels[index].start, labels[index].end].map((time) => this.toX(fromRecordingTime(clip, time))).sort((a, b) => a - b);
		const width = Math.min(this.width, Math.max(SMALLEST_BOX, end - start));
		const height = Math.min(row.height, TIER_HEIGHT);
		return { x: Math.max(0, Math.min(this.width - width, (start + end - width) / 2)), y: row.y + (row.height - height) / 2, width: width, height: height };
	}

	// The label at a point, as { clip, row, tier, index, start, end } in the project's time, or null. Between the rows of labels, or if
	// there's none in that row, it's the word at that time. Only the visible portion counts.
	// Labels too small to have lines around them are left out, as the user couldn't tell them apart
	findLabel(x, y, isExact = false) {
		const found = this.findTranscript(x, y);
		if (!found) return null;
		const { clip, tiers, tier } = found;
		const row = this.toRow(y);
		const time = toRecordingTime(clip, this.toTime(x));
		const label = tier ? this.getLabel(clip, row, tier, time) : null;
		if (label) return { ...label, tier: tiers.findIndex((item) => item.labels === tier.labels) };
		if (isExact || !tiers.length) return null;
		const word = this.getLabel(clip, row, tiers[0], time);
		return word && { ...word, tier: 0 };
	}

	// Where a label starts or ends at a point, in recording time.
	// A phone line through the middle of a word shouldn't prevent dragging the word by its label.
	findBoundary(x, y, found) {
		const time = toRecordingTime(found.clip, this.toTime(x));
		const rows = found.tier ? [found.tier] : found.shown;
		const edges = rows.filter(({ lineTop }) => y >= lineTop).map(({ labels }) => findEdge(labels, time, BOUNDARY_REACH * this.zoom, SMALLEST_LABEL * this.zoom))
			.filter((edge) => edge && edge.time >= found.clip.offset && edge.time <= getSourceEnd(found.clip));
		if (edges.length === 0) return null;
		const closest = edges.reduce((best, edge) => edge.distance < best.distance ? edge : best);
		return closest;
	}

	getLabel(clip, row, { labels }, time) {
		const index = findFirstLabel(labels, time);
		const label = labels[index];
		if (!label || time < label.start || time > label.end) return null;
		const [first, last] = [label.start, label.end].map((time) => fromRecordingTime(clip, time)).sort((a, b) => a - b);
		const start = Math.max(0, clip.start, first);
		const end = Math.min(clipEnd(clip), last);
		return (end - start) / this.zoom >= SMALLEST_LABEL ? { clip: clip, row: row, index: index, start: start, end: end } : null;
	}

	limitZoom(zoom) {
		return Math.min(this.length / this.width, Math.max(SMALLEST_ZOOM, zoom));
	}

	// The timeline without what's visible, which is how far it can scroll before there's empty space
	getHidden(zoom) {
		return this.length - this.width * zoom;
	}

	// Zooming out stops once everything is visible. Only the user can scroll past the end, so following the playhead doesn't.
	// Recordings have nothing past their end
	setView(scroll, zoom, glide = null, canPass = false) {
		this.glide = glide;
		this.zoom = this.limitZoom(zoom);
		const hidden = this.getHidden(this.zoom);
		this.scroll = Math.max(0, canPass && !this.isSingle ? scroll : Math.min(hidden, scroll));
		this.isPast = this.scroll > Math.max(0, hidden) + this.zoom / 2;
		this.queueDraw();
	}

	// Successive wheel events build on the target, even when several arrive between frames.
	startGlide(amount, anchor) {
		const zoom = this.limitZoom((this.glide ? this.glide.zoom : this.zoom) * amount);
		const time = this.glide ? this.glide.time : performance.now();
		this.glide = { ...anchor, zoom: zoom, time: time };
		this.queueDraw();
	}

	// Accumulate wheel steps, but stop coasting immediately when the user reverses direction.
	scrollByPixels(pixels) {
		this.isCentring = false;
		const pending = this.glide?.scroll ?? this.scroll;
		const from = (pending - this.scroll) * pixels > 0 ? pending : this.scroll;
		const end = this.isSingle ? this.getHidden(this.zoom) : Infinity;
		const scroll = Math.max(0, Math.min(end, from + pixels * this.zoom));
		this.glide = { scroll: scroll, zoom: this.zoom, time: this.glide ? this.glide.time : performance.now() };
		this.queueDraw();
	}

	// Keep the time under the mouse at the same pixel throughout the zoom.
	zoomAt(x, amount) {
		this.startGlide(amount, { x: x, position: this.toTime(x) });
	}

	// For zooming on the overview. The mouse ends up as far along the visible part as it is along the whole bar, so the
	// box is always under it and follows it evenly. It moves there smoothly, as the mouse can start far from the box
	glideTo(fraction, amount) {
		this.isCentring = false;
		this.startGlide(amount, { fraction: fraction });
	}

	stepGlide(now) {
		const glide = this.glide;
		const progress = 1 - Math.exp(-Math.max(0, now - glide.time) / GLIDE_TIME);
		glide.time = now;
		const target = this.limitZoom(glide.zoom);
		let zoom = this.zoom * Math.pow(target / this.zoom, progress);
		if (Math.abs(Math.log(target / zoom)) < 1e-3) zoom = target;
		let scroll;
		let canPass = this.isPast;
		let finished = zoom === target;
		if (glide.scroll !== undefined) {
			canPass = true;
			const destination = glide.scroll;
			scroll = this.scroll + (destination - this.scroll) * progress;
			finished = Math.abs(destination - scroll) < zoom / 2;
			if (finished) scroll = destination;
		} else if (glide.fraction !== undefined) {
			const hidden = this.getHidden(this.zoom);
			const from = hidden > this.length * 1e-3 ? this.scroll / hidden : glide.fraction;
			const fraction = from + (glide.fraction - from) * progress;
			finished = finished && Math.abs(glide.fraction - fraction) * hidden < zoom / 2;
			scroll = (finished ? glide.fraction : fraction) * this.getHidden(zoom);
		} else if (glide.centred) {
			scroll = this.centredScroll(this.playhead, zoom);
			canPass = this.playhead > this.length;
		} else {
			scroll = glide.position - glide.x * zoom;
			// Zooming out comes back from past the end, so zooming out fully always shows the whole timeline
			if (this.isPast && zoom > this.zoom) scroll = Math.min(scroll, this.scroll * this.getHidden(zoom) / this.getHidden(this.zoom));
		}
		this.setView(scroll, zoom, finished ? null : glide, canPass);
		this.onGlide();
	}

	// Scrolling by whole pixels stops the waveforms shimmering
	centredScroll(time, zoom) {
		return Math.round(time / zoom - Math.floor(this.width / 2)) * zoom;
	}

	// Playback recentres every frame, even while zooming around the playhead.
	centre(time) {
		const glide = this.glide && this.glide.centred ? this.glide : null;
		this.setView(this.centredScroll(time, this.zoom), this.zoom, glide, time > this.length);
	}

	// For the buttons and keys, which have no mouse position. Zooms around the playhead if it's visible
	zoomBy(amount) {
		if (this.isCentring) {
			this.startGlide(amount, { centred: true });
			return;
		}
		const x = this.toX(this.playhead);
		this.zoomAt(x >= 0 && x <= this.width ? x : this.width / 2, amount);
	}

	show(time) {
		const x = this.toX(time);
		if (x < 0 || x > this.width) this.setView(time - this.width * this.zoom / 2, this.zoom, null, time > this.length);
	}

	queueDraw() {
		if (this.drawQueued) return;
		this.drawQueued = true;
		requestAnimationFrame((now) => {
			if (this.glide) this.stepGlide(now);
			this.drawQueued = false;
			this.draw();
			if (this.glide) this.queueDraw();
		});
	}

	draw() {
		if (this.scroller.clientWidth === 0) return; // Behind another tab
		const state = this.project.state;
		// This isn't an edit, as it only depends on the size of the panel
		if (this.isSingle) state.tracks[0].height = this.scroller.clientHeight;
		// There's always an empty row at the end, to drag things onto
		this.lanesColumn.style.height = `${rowToY(state.tracks, state.tracks.length + (this.isSingle ? 0 : 1))}px`;
		this.lanes.parentElement.style.height = `${this.scroller.clientHeight}px`;
		this.setLimits();
		const ticks = this.getTicks();
		this.drawRuler(ticks);
		const { context, width, height } = setSize(this.lanes);
		context.fillStyle = "#30363e"; // The lines between tracks
		context.fillRect(0, 0, width, height);
		const top = this.scroller.scrollTop;
		// Empty rows carry on below the tracks, so there's always a grid to place things on
		let y = rowToY(state.tracks, this.toRow(0)) - top;
		for (let row = this.toRow(0); y < height; row++) {
			const track = state.tracks[row];
			const isActive = this.blankRow === null ? track && track.id === this.activeTrack : row === this.blankRow;
			context.fillStyle = isActive && !this.isSingle ? "#151b21" : track ? "#0c0f13" : "#07090c";
			context.fillRect(0, y, width, getHeight(track) - LANE_GAP);
			y += getHeight(track);
		}
		if (this.countsBeats) this.drawBands(context, width, height);
		this.drawGrid(context, ticks, width, height);
		const lanes = new Map(state.tracks.map((track, i) => [track.id, { track: track, y: rowToY(state.tracks, i) - top, height: getHeight(track) - LANE_GAP }]));
		this.runs = findRuns(state);
		this.edges = findEdges(findFades(state));
		this.continued = findContinued(state);
		this.library.pitchLines.begin();
		this.library.spectrogram.begin();
		const { spectrogramHeight } = this;
		this.spectrogramEdge.hidden = spectrogramHeight === 0;
		this.spectrogramEdge.style.bottom = `${spectrogramHeight - 3}px`;
		for (const clip of this.getClips()) {
			const lane = lanes.get(clip.track);
			if (lane.y > height || lane.y + lane.height < 0) continue;
			this.drawClip(context, clip, lane);
		}
		this.library.pitchLines.search();
		this.library.spectrogram.search();
		this.drawSentences(context, lanes);
		this.drawFades(context);
		if (this.gap) {
			context.fillStyle = "rgba(255, 255, 255, 0.4)";
			const lane = lanes.get(this.gap.track);
			context.fillRect(this.toX(this.gap.start), lane.y, (this.gap.end - this.gap.start) / this.zoom, lane.height);
		}
		if (this.range) {
			const left = Math.round(this.toX(this.range.start));
			const right = Math.round(this.toX(this.range.end));
			for (let row = this.range.top; row <= this.range.bottom; row++) {
				const y = rowToY(state.tracks, row) - top;
				const laneHeight = getHeight(state.tracks[row]) - LANE_GAP;
				context.fillStyle = `rgba(255, 255, 255, ${this.isRangeActive ? 0.19 : 0.07})`;
				context.fillRect(left, y, right - left, laneHeight);
				context.fillStyle = `rgba(255, 255, 255, ${this.isRangeActive ? 0.8 : 0.35})`;
				context.fillRect(left, y, 1, laneHeight);
				context.fillRect(Math.max(left, right - 1), y, 1, laneHeight);
			}
		}
		this.drawTrimEdge(context, lanes);
		context.fillStyle = "rgba(255, 255, 255, 0.14)";
		for (const { row, start, duration } of this.preview) {
			context.fillRect(this.toX(start), rowToY(state.tracks, row) - top, duration / this.zoom, getHeight(state.tracks[row]) - LANE_GAP);
		}
		if (this.snapLine !== null) {
			context.fillStyle = "#f4f6f8";
			context.fillRect(Math.round(this.toX(this.snapLine)), 0, 1, height);
		}
		this.drawPlayhead();
	}

	// A sentence has one bar along the top of its clips, with its text. It's only white if all of it is selected
	drawSentences(context, lanes) {
		const { sentences, clips, tracks } = this.project.state;
		for (const sentence of sentences) {
			const own = clips.filter((clip) => clip.sentence === sentence.id);
			if (own.length === 0) continue;
			const missing = own.find((clip) => this.isClipMissing("audio", clip));
			const title = missing ? `Missing: ${this.getName(missing)}` : getTitle(this.project.state, sentence) || this.getName(own[0]);
			const isSelected = own.every((clip) => this.selection.has(clip.id)) && !this.isRangeActive;
			for (const track of tracks) {
				const row = own.filter((clip) => clip.track === track.id);
				if (row.length === 0) continue;
				const { y } = lanes.get(track.id);
				const start = this.toX(Math.min(...row.map((clip) => clip.start)));
				const left = Math.max(0, start);
				const right = Math.min(this.width, this.toX(Math.max(...row.map(clipEnd))));
				if (right <= left) continue;
				context.save();
				context.globalAlpha = isSilenced(this.project.state, track) ? 0.4 : 1;
				context.beginPath();
				context.rect(left, y, Math.max(1, right - left), NAME_HEIGHT);
				context.clip();
				context.fillStyle = isSelected ? "#ffffff" : TRACK_COLORS[track.color].color;
				context.fillRect(left, y, right - left, NAME_HEIGHT);
				context.fillStyle = "#07090c";
				if (right - left > 14) context.fillText(this.fitText(context, title, right - left - 9), left + 5, y + NAME_HEIGHT / 2);
				if (right - left > 3) context.fillRect(start, y, 1, NAME_HEIGHT);
				context.restore();
			}
		}
	}

	// A [ or ] just inside each edge which is being moved, so it's clear which clip that is when two touch
	drawTrimEdge(context, lanes) {
		const moving = this.getTrimEdge();
		if (!moving) return;
		for (const { clip, isStart } of moving.edges) {
			// Floats inside the clip below its name, or it would run into the name when that's white
			const lane = lanes.get(clip.track);
			const width = clip.duration / this.zoom;
			const gap = width > 20 ? TRIM_GAP : 0;
			const top = lane.y + this.nameHeight + TRIM_GAP;
			const height = lane.height - this.nameHeight - TRIM_GAP * 2;
			const arm = Math.max(TRIM_WIDTH, Math.min(12, Math.floor(width / 2)));
			const x = Math.round(this.toX(isStart ? clip.start + gap * this.zoom : clipEnd(clip) - gap * this.zoom));
			context.fillStyle = moving.isRipple ? RIPPLE_COLOR : TRIM_COLOR;
			// The parts can't overlap, as they're see-through
			context.fillRect(isStart ? x : x - TRIM_WIDTH, top, TRIM_WIDTH, height);
			for (const y of [top, top + height - TRIM_WIDTH]) {
				context.fillRect(isStart ? x + TRIM_WIDTH : x - arm, y, arm - TRIM_WIDTH, TRIM_WIDTH);
			}
		}
	}

	// Including the one being recorded, unless its track was deleted
	getClips() {
		const { tracks, clips } = this.project.state;
		return this.recording && findById(tracks, this.recording.clip.track) ? [...clips, this.recording.clip] : clips;
	}

	// There's no buffer while it's being recorded, or if the file is missing
	getAudio(clip) {
		if (this.recording && clip.id === null) return this.recording;
		const { name, files } = findById(this.project.state.groups, clip.group);
		const { buffer, peaks } = this.library.get(files.audio);
		return { name: name, buffer: buffer, sampleRate: buffer ? buffer.sampleRate : 1, peaks: peaks, isMissing: this.library.isMissing(files.audio) };
	}

	isClipMissing(kind, clip) {
		if (this.recording && clip.id === null) return false;
		return this.library.isMissing(findById(this.project.state.groups, clip.group).files[kind]);
	}

	getTiers(clip) {
		return this.library.get(this.getFiles(clip).transcript).tiers;
	}

	// Every other group of bars is lighter, like FL Studio
	drawBands(context, width, height) {
		const band = getBand(this.project.state);
		if (band / this.zoom < 3) return; // Too thin to see, and there could be thousands
		context.fillStyle = "rgba(255, 255, 255, 0.035)";
		for (let i = Math.floor(this.scroll / band / 2) * 2; i * band <= this.toTime(width); i += 2) {
			const left = Math.round(this.toX(i * band));
			context.fillRect(left, 0, Math.round(this.toX((i + 1) * band)) - left, height);
		}
	}

	// Bright lines are where the ruler has labels, and bars are always at least that bright
	drawGrid(context, ticks, width, height) {
		const bar = this.countsBeats ? getBar(this.project.state) : Infinity;
		const isBar = (time) => Math.abs(time / bar - Math.round(time / bar)) < 1e-6;
		const small = ticks.step / ticks.parts;
		for (let i = Math.floor(this.scroll / small); i * small <= this.toTime(width); i++) {
			const isLabelled = i % ticks.parts === 0;
			// Once beats have labels too, bars need to stand out from them
			const strength = ticks.step < bar - 1e-9 && bar !== Infinity && isBar(i * small) ? 0.25 : isLabelled ? 0.12 : 0.045;
			context.fillStyle = `rgba(255, 255, 255, ${strength})`;
			context.fillRect(Math.round(this.toX(i * small)), 0, 1, height);
		}
	}

	setLimits() {
		// If everything was visible, keep it that way when the panel is resized
		const isResized = this.width !== this.lastWidth;
		this.zoom = this.limitZoom(isResized && this.showsAll ? Infinity : this.zoom);
		this.lastWidth = this.width;
		const hidden = this.getHidden(this.zoom);
		this.isPast = this.isPast && this.scroll > Math.max(0, hidden) + this.zoom / 2; // The timeline can grow to reach it
		this.showsAll = hidden < 1e-6 && !this.isPast;
		if (!this.isPast) this.scroll = Math.max(0, Math.min(hidden, this.scroll));
	}

	// Seconds between the lines which things snap to
	getSnapSize() {
		const { getSize } = this.snap;
		if (getSize) return getSize(this.project.state);
		const { step, parts } = this.getTicks();
		return step / parts;
	}

	// The times which have labels, and how the grid divides them
	getTicks() {
		const { snap } = this;
		const { step, parts } = getTicks(this.project.state, this.zoom, this.countsBeats, snap.getSize ? snap.getSize(this.project.state) : null);
		const times = [];
		const last = Math.min(this.reach, this.toTime(this.width));
		for (let i = Math.floor(this.scroll / step); i * step <= last; i++) {
			times.push(i * step);
		}
		return { times: times, step: step, parts: parts, digits: Math.max(0, -Math.floor(Math.log10(step) + 1e-9)) };
	}

	drawRuler(ticks) {
		this.ruler.style.width = `${this.lanes.clientWidth}px`;
		const { context, width, height } = setSize(this.ruler);
		context.fillStyle = "#14181d";
		context.fillRect(0, 0, width, height);
		if (this.range) {
			context.fillStyle = this.isLooping ? "#8a5a2c" : "#4a5660";
			context.fillRect(this.toX(this.range.start), 0, Math.max(1, (this.range.end - this.range.start) / this.zoom), height);
		}
		for (const time of ticks.times) {
			const x = Math.round(this.toX(time));
			const isInRange = this.range && time >= this.range.start && time < this.range.end;
			context.fillStyle = isInRange ? "#bac4cc" : "#6d7984";
			context.fillRect(x, height - 7, 1, 7);
			context.fillStyle = isInRange ? "#ffffff" : "#b1bcc5";
			context.fillText(this.countsBeats ? formatBeats(this.project.state, time, ticks.step) : formatTick(time, ticks.digits), x + 5, height / 2);
		}
	}

	// Which tiers are shown between two heights, and how far down. The first goes above the waveform and the last below,
	// which are words and phonemes in every format so far. A transcript open by itself has no waveform to go around, so they
	// share all of the height. "lineTop" is where the lines between labels start, and they always go down to the bottom
	getTierRows(tiers, top, height, isAlone = false) {
		// Small tracks only have room for the waveform, or the words if there isn't one
		const isSmall = height < TIER_HEIGHT * 3;
		const shown = isSmall ? tiers.slice(0, isAlone && height >= TIER_HEIGHT ? 1 : 0) : tiers.length > 1 ? [tiers[0], tiers[tiers.length - 1]] : tiers;
		if (isAlone && this.isSingle) {
			const size = height / shown.length;
			return shown.map(({ labels }, i) => ({ labels: labels, y: top + i * size, height: size, lineTop: top + i * size }));
		}
		return shown.map(({ labels }, i) => ({ labels: labels, y: i === 0 ? top : top + height - TIER_HEIGHT, height: TIER_HEIGHT, lineTop: top }));
	}

	// Clips which fade into each other look like one below their names, as each only draws its own side of where it takes over
	drawClip(context, clip, lane) {
		const { track, y, height: clipHeight } = lane;
		const start = this.toX(clip.start);
		const end = this.toX(clipEnd(clip));
		if (end < 0 || start > this.width) return;
		const colors = TRACK_COLORS[track.color];
		const files = this.getFiles(clip);
		const main = KINDS.find((kind) => files[kind]);
		const isMissing = this.isClipMissing(main, clip);
		const isSelected = this.selection.has(clip.id);
		const left = Math.max(0, start);
		const right = Math.min(this.width, end);
		const width = Math.max(1, right - left);
		const { before, after } = this.edges.get(clip.id) || {};
		const isFollowing = Boolean(before && before.first);
		// Whole pixels, or there would be a faint line between them
		const bodyLeft = isFollowing ? Math.max(0, Math.round(this.toX(getSeam(before)))) : left;
		const bodyRight = after && after.second ? Math.min(this.width, Math.round(this.toX(getSeam(after)))) : left + width;
		const bodyTop = y + this.nameHeight;
		const alpha = isSilenced(this.project.state, track) ? 0.4 : 1;
		context.globalAlpha = alpha;
		context.fillStyle = isMissing ? (isSelected ? "#74333a" : "#4a2226") : (isSelected ? colors.selected : colors.background);
		if (bodyRight > bodyLeft) context.fillRect(bodyLeft, bodyTop, bodyRight - bodyLeft, clipHeight - this.nameHeight);
		context.fillStyle = isSelected ? "#ffffff" : colors.color;
		context.fillRect(left, y, width, this.nameHeight);
		if (bodyRight > bodyLeft) this.drawRow(context, clip, files, bodyLeft, Math.min(this.width, bodyRight), bodyTop, clipHeight - this.nameHeight, colors.color);
		if (width > 14 && !this.isSingle && !clip.sentence) {
			context.save();
			context.beginPath();
			context.rect(left, y, width - 4, NAME_HEIGHT);
			context.clip();
			context.fillStyle = "#07090c";
			context.fillText(this.fitText(context, isMissing ? `Missing: ${this.getName(clip)}` : this.getTitle(clip) || this.getName(clip), width - 9), left + 5, y + NAME_HEIGHT / 2);
			context.restore();
		}
		// A dark line at the start separates clips which touch. Those which fade only have it beside their names
		context.fillStyle = "#07090c";
		if (width > 3) {
			if (this.continued.has(clip.id)) this.drawDots(context, Math.round(start), y, clipHeight);
			else context.fillRect(start, y, 1, isFollowing ? this.nameHeight : clipHeight);
		}
		context.globalAlpha = 1;
	}

	// The line between clips which carry on from each other, so they look like one. It has to show over the lines between words
	drawDots(context, x, y, height) {
		for (let top = 0; top < height; top += DOT_SPACING * 2) {
			context.fillStyle = "#07090c";
			context.fillRect(x, y + top, 1, Math.min(DOT_SPACING, height - top));
			if (top < this.nameHeight || top + DOT_SPACING >= height) continue;
			context.fillStyle = "rgba(255, 255, 255, 0.8)";
			context.fillRect(x, y + top + DOT_SPACING, 1, Math.min(DOT_SPACING, height - top - DOT_SPACING));
		}
	}

	// A waveform, a transcript, or both together. In single view there's also a spectrogram below them
	drawRow(context, clip, { audio, transcript }, left, right, top, fullHeight, color) {
		const { spectrogramHeight } = this;
		const height = fullHeight - spectrogramHeight;
		const rows = transcript ? this.getTierRows(this.getTiers(clip), top, height, !audio)
			.map((row) => ({ ...row, labels: this.getLabels(clip, row.labels, left, right) })) : [];
		this.drawLabelBoxes(context, rows, top, height);
		const margin = rows.length > 0 ? TIER_HEIGHT : 0; // On both sides, to keep it in the middle
		if (audio && !this.getAudio(clip).isMissing) {
			this.drawWave(context, clip, color, left, right, top + margin, height - margin * 2);
			if (this.showsWindows && clip.id !== null) this.drawWindows(context, clip, this.library.get(audio), left, right, top + margin, height - margin * 2);
			if (this.showsPitch && clip.id !== null) this.drawPeaks(context, clip, this.library.get(audio), left, right, top + margin, height - margin * 2);
		}
		if (spectrogramHeight > 0) this.drawSpectrogram(context, clip, this.library.get(audio), color, left, right, top + height, spectrogramHeight);
		this.drawLabels(context, rows, top, height, top + fullHeight);
	}

	// The labels in view, as { from, to, label } in pixels. When zoomed out, those which would share a pixel are skipped.
	// "startsHere" and "endsHere" are false where the clip or the window cuts one off. "isSelected" is for those which slide together
	getLabels(clip, labels, left, right) {
		const toX = (time) => this.toX(fromRecordingTime(clip, time));
		// Reversed clips go through their labels from right to left
		const [first, last] = (clip.reversed ? [right, left] : [left, right]).map((x) => toRecordingTime(clip, this.toTime(x)));
		const range = this.getLabelRange(clip);
		const visible = [];
		let drawnTo = null;
		for (let i = findFirstLabel(labels, first); i < labels.length && labels[i].start < last; i++) {
			const [start, end] = [toX(labels[i].start), toX(labels[i].end)].sort((a, b) => a - b);
			const from = Math.max(left, start);
			const to = Math.min(right, end);
			const edge = clip.reversed ? from : to;
			if (to <= from || (drawnTo !== null && Math.abs(edge - drawnTo) < 1)) continue;
			drawnTo = edge;
			visible.push({ from: from, to: to, label: labels[i].label, startsHere: start >= left, endsHere: end <= right, isSelected: range !== null && isLabelInside(labels[i], range) });
		}
		return visible;
	}

	// The transcript wraps around the waveform, so each word is one box with its sound inside: words along the top,
	// phonemes along the bottom, and lines through the waveform joining them. This part goes behind the waveform
	drawLabelBoxes(context, rows, top, height) {
		for (const { labels, y, height: rowHeight } of rows) {
			for (const { from, to, isSelected } of labels) {
				const width = Math.max(1, to - from);
				if (y === top) {
					context.fillStyle = "rgba(255, 255, 255, 0.07)";
					context.fillRect(from, top, width, height);
				}
				context.fillStyle = `rgba(255, 255, 255, ${isSelected ? 0.3 : 0.1})`;
				context.fillRect(from, y, width, rowHeight);
			}
		}
	}

	// This part goes in front. Text is only drawn where it fits, and lines where they wouldn't hide the waveform
	drawLabels(context, rows, top, height, bottom) {
		const lines = new Map(); // From pixels to { strength, lineTop }, as words and phonemes share some
		for (const { labels, y, height: rowHeight, lineTop } of rows) {
			for (const { from, to, label, startsHere, endsHere } of labels) {
				const size = to - from;
				if (size < SMALLEST_LABEL) continue;
				const strength = y === top ? 0.46 : 0.24;
				for (const x of [startsHere && Math.round(from), endsHere && Math.round(to)]) {
					if (x !== false && !(lines.has(x) && lines.get(x).strength >= strength)) lines.set(x, { strength: strength, lineTop: lineTop });
				}
				if (!this.textWidths.has(label)) this.textWidths.set(label, context.measureText(label).width);
				const width = this.textWidths.get(label);
				if (width > size - 3) continue;
				context.fillStyle = "#ffffff";
				context.fillText(label, (from + to - width) / 2, y + rowHeight / 2 + 1);
			}
		}
		for (const [x, { strength, lineTop }] of lines) {
			context.fillStyle = `rgba(255, 255, 255, ${strength})`;
			context.fillRect(x, lineTop, 1, bottom - lineTop); // They carry on through the spectrogram
		}
	}

	// What to draw for a clip's sound, as { buffer, peaks, rate, isBackwards, marks, reaches, toSample(time), toTime(sample) }. The times are the project's,
	// and the rate is how many samples there are for each second of it. Clips which were stretched or had their pitch changed show
	// the sound which was made for them, and its marks are the samples with a peak of the voice, with reaches for how far their windows go. Until that's ready, it's their recording stretched to fit
	getWave(clip) {
		const { shifter } = this.library;
		const run = this.runs.get(clip.id);
		const sound = run && shifter.find(run);
		if (sound) {
			const { sampleRate } = sound;
			// It's already backwards if it should be
			return { buffer: sound, peaks: this.library.shifter.getPeaks(sound), rate: sampleRate, isBackwards: false, marks: this.library.shifter.getMarks(sound), reaches: this.library.shifter.getReaches(sound),
				toSample: (time) => (time - run.at) * sampleRate, toTime: (sample) => run.at + sample / sampleRate };
		}
		const { buffer, sampleRate, peaks } = this.getAudio(clip);
		return { buffer: buffer, peaks: peaks, rate: sampleRate / getStretch(clip), isBackwards: Boolean(clip.reversed),
			toSample: (time) => toRecordingTime(clip, time) * sampleRate, toTime: (sample) => fromRecordingTime(clip, sample / sampleRate) };
	}

	// The last sound which was finished for a clip, moved and stretched to where the same parts of the recording are now. It's like what
	// getWave returns, along with the { from, to } it covers in the project. Null if there isn't one, or it isn't needed.
	// While dragging, sounds are finished after the clip has already changed again, so this remembers everything which was asked for since
	getLastWave(clip) {
		const { shifter } = this.library;
		const run = this.runs.get(clip.id);
		if (!run) {
			// A drag can pass through the original sound, but ending there means the recording is right
			if (!this.project.isChanging) this.lastSounds.delete(clip.id);
			return null;
		}
		const key = shifter.getKey(run);
		if (key === null) return null;
		const asked = (this.lastSounds.get(clip.id) || []).filter((other) => other.key !== key && other.run.audio === run.audio);
		asked.push({ key: key, run: run });
		const newest = asked.findLastIndex((other) => shifter.made.get(other.key));
		this.lastSounds.set(clip.id, asked.filter((other, i) => i === newest || (i > newest && (other.key === key || shifter.isComing(other.key)))));
		if (newest === -1 || shifter.made.has(key)) return null;
		const last = asked[newest];
		const sound = shifter.made.get(last.key);
		const { start, end, stretch, isReversed } = last.run;
		const rate = sound.sampleRate * stretch; // Samples for each second of the recording
		const [from, to] = [start, end].map((time) => fromRecordingTime(clip, time)).sort((a, b) => a - b);
		return {
			buffer: sound, peaks: shifter.getPeaks(sound), rate: rate / getStretch(clip), isBackwards: Boolean(clip.reversed) !== isReversed, marks: shifter.getMarks(sound), reaches: shifter.getReaches(sound), from: from, to: to,
			toSample: (time) => (isReversed ? end - toRecordingTime(clip, time) : toRecordingTime(clip, time) - start) * rate,
			toTime: (sample) => fromRecordingTime(clip, isReversed ? end - sample / rate : start + sample / rate)
		};
	}

	// Both sides of a fade, or null if something isn't ready. While dragging, a rough one is made for every frame. That's too slow for long fades, which wait until they're let go of
	getFade(fade) {
		const { isChanging, state } = this.project;
		const { shifter, crossfades } = this.library;
		if (isChanging && (fade.end - fade.start > LONGEST_DRAGGED || !crossfades.isKnown(state, fade, this.runs))) return null;
		const clips = [fade.first, fade.second];
		const sounds = clips.map((clip) => {
			if (!clip) return null;
			const run = this.runs.get(clip.id);
			const buffer = run ? shifter.find(run) : this.getAudio(clip).buffer;
			if (run && !buffer && isChanging) return this.getLastSound(clip, fade);
			return buffer && getClipSound(clip, run, buffer, buffer.sampleRate);
		});
		if (sounds.some((sound, i) => clips[i] && !sound)) return null;
		return crossfades.make(state, fade, this.runs, sounds, sounds.find(Boolean).buffer.sampleRate, shifter.interpolation, isChanging);
	}

	// The last finished sound of a shifted clip, for a fade which is being dragged. It's like what getClipSound returns, or null if it can't be used.
	// It might not reach the end of the fade yet, but this clip is nearly silent there
	getLastSound(clip, { start, end }) {
		const last = this.getLastWave(clip);
		const middle = (start + end) / 2;
		if (!last || last.isBackwards || Math.abs(last.rate / last.buffer.sampleRate - 1) > 1e-6 || last.from > middle || last.to < middle) return null;
		return { buffer: last.buffer, position: Math.round(last.toSample(clip.start)) };
	}

	// What to draw between two places on screen, as { wave, left, right, getVolume }. The last is only there if it's fading and the wave isn't
	getWaves(clip, left, right) {
		const { before, after } = this.edges.get(clip.id) || {};
		if (!before && !after) return this.getWholeWaves(clip, left, right);
		const pieces = [];
		const add = (from, to, getPieces) => {
			[from, to] = [Math.max(left, from), Math.min(right, to)];
			if (to > from) pieces.push(...getPieces(from, to));
		};
		add(before ? this.toX(before.end) : left, after ? this.toX(after.start) : right, (from, to) => this.getWholeWaves(clip, from, to));
		for (const [fade, side] of [[before, 1], [after, 0]]) {
			if (!fade) continue;
			add(this.toX(fade.start), this.toX(fade.end), (from, to) => {
				const made = this.getFade(fade);
				if (!made) {
					const [middle, match] = [this.getMiddle(fade), this.getMatch(fade)];
					const getVolume = (time) => getGains((time - fade.start) / (fade.end - fade.start), middle, match)[side];
					return this.getWholeWaves(clip, from, to).map((piece) => ({ ...piece, getVolume: getVolume }));
				}
				const sound = made.sounds[side];
				const { sampleRate } = sound;
				return [{ left: from, right: to, wave: { buffer: sound, peaks: this.library.shifter.getPeaks(sound), rate: sampleRate, isBackwards: false, marks: made.marks[side], reaches: made.reaches[side],
					toSample: (time) => time * sampleRate - made.from, toTime: (sample) => (sample + made.from) / sampleRate } }];
			});
		}
		return pieces;
	}

	// The same without any fades. While a change is being made that's the last finished sound, with the
	// recording wherever the clip has been made longer than it
	getWholeWaves(clip, left, right) {
		const wave = this.getWave(clip);
		const last = this.getLastWave(clip);
		if (!last) return [{ wave: wave, left: left, right: right }];
		const [from, to] = [last.from, last.to].map((time) => Math.max(left, Math.min(right, this.toX(time))));
		return [{ wave: wave, left: left, right: from }, { wave: last, left: from, right: to }, { wave: wave, left: to, right: right }].filter((piece) => piece.right - piece.left > 0.5);
	}

	// Both clips of a fade as one sound, which already has their volumes. It's like what getWave returns, or null if it isn't ready
	getMixedWave(fade) {
		const made = this.getFade(fade);
		if (!made) return null;
		const volumes = [fade.first, fade.second].map((clip) => gainFromDecibels(clip.volume));
		const key = `${fade.first.id} ${fade.second.id}`;
		let mix = this.mixes.get(key);
		if (!mix || mix.sounds !== made.sounds || mix.volumes.join() !== volumes.join()) {
			if (this.mixes.size > 1000) this.mixes.clear();
			mix = { ...mixFade(made, volumes), sounds: made.sounds, volumes: volumes };
			this.mixes.set(key, mix);
		}
		const { sampleRate } = mix.buffer;
		return { buffer: mix.buffer, peaks: this.library.shifter.getPeaks(mix.buffer), rate: sampleRate, isBackwards: false, marks: mix.marks, reaches: mix.reaches,
			toSample: (time) => time * sampleRate - made.from, toTime: (sample) => (sample + made.from) / sampleRate };
	}

	// What to draw for a clip, from getWaves, along with the { volume } of each piece in decibels. Where it's fading into another clip it's both of them together,
	// with "others" being the pieces of the other clip if they haven't been mixed yet
	getShownWaves(clip, left, right) {
		const pieces = [];
		const { before, after } = this.edges.get(clip.id) || {};
		const [start, end] = [before && before.first ? this.toX(before.end) : left, after && after.second ? this.toX(after.start) : right].map((x) => Math.max(left, Math.min(right, x)));
		const add = (from, to, fade) => {
			if (to <= from) return;
			const wave = fade && this.getMixedWave(fade);
			if (wave) {
				pieces.push({ wave: wave, left: from, right: to, volume: 0 });
				return;
			}
			const other = fade && (fade.first.id === clip.id ? fade.second : fade.first);
			const others = other && !this.getAudio(other).isMissing ? this.getWaves(other, from, to).map((piece) => ({ ...piece, volume: other.volume })) : [];
			pieces.push(...this.getWaves(clip, from, to).map((piece) => ({ ...piece, volume: clip.volume, others: others })));
		};
		add(left, start, before);
		add(start, end, null);
		add(Math.max(start, end), right, after);
		return pieces;
	}

	drawWave(context, clip, color, left, right, top, height) {
		for (const piece of this.getShownWaves(clip, left, right)) this.drawPiece(context, piece, color, top, height);
	}

	// Where a clip's fades are drawn, which is around its waveform, as { top, height, cornerTop }. The triangles are above any words, right below the title
	getFadeArea(clip) {
		const { tracks } = this.project.state;
		const row = tracks.findIndex((track) => track.id === clip.track);
		const margin = this.getFiles(clip).transcript && this.getShownTiers(clip, row).length > 0 ? TIER_HEIGHT : 0;
		const cornerTop = rowToY(tracks, row) - this.scroller.scrollTop + this.nameHeight;
		return { top: cornerTop + margin, height: getHeight(tracks[row]) - LANE_GAP - this.nameHeight - margin * 2, cornerTop };
	}

	// How loud a fade is halfway through, which is the second clip if there are two
	getMiddle(fade) {
		return fade.middle ?? getNaturalMiddle(this.getMatch(fade));
	}

	// How alike both clips of a fade are, or null if there's only one. It's what it was last time until it's known again
	getMatch(fade) {
		if (!fade.first || !fade.second) return null;
		const key = `${fade.first.id} ${fade.second.id}`;
		const made = this.getFade(fade);
		if (made) this.matches.set(key, made.match);
		return this.matches.get(key) ?? UNKNOWN_MATCH;
	}

	// What can be dragged on a clip's fades, as { clip, isStart, part, time, x, y, top, height }. The part is "corner" for the triangles or "middle" for the dot.
	// Even clips which don't fade have corners, but only once there's enough room for them. A fade between two clips only has one dot, on the second
	getFadeHandles(clip) {
		if (this.isSingle || clip.id === null || clip.duration / this.zoom < SMALLEST_FADING || !this.getFiles(clip).audio || this.isClipMissing("audio", clip)) return [];
		const { top, height, cornerTop } = this.getFadeArea(clip);
		if (height < CORNER_SIZE * 2) return [];
		const handles = [];
		for (const isStart of [true, false]) {
			const fade = (this.edges.get(clip.id) || {})[isStart ? "before" : "after"];
			const time = isStart ? (fade ? fade.end : clip.start) : fade ? fade.start : clipEnd(clip);
			handles.push({ clip, isStart, part: "corner", time, x: this.toX(time), y: cornerTop, top, height });
			if (!fade || (!isStart && fade.second) || (fade.end - fade.start) / this.zoom < SMALLEST_DOTTED) continue;
			const middle = (fade.start + fade.end) / 2;
			handles.push({ clip, isStart, part: "middle", time: middle, x: this.toX(middle), y: top + height * (1 - this.getMiddle(fade)), top, height });
		}
		return handles;
	}

	// The clips at a point, including those underneath others. The ones on top are first
	findFadeClips(x, y) {
		const track = this.project.state.tracks[this.toRow(y)];
		if (!track) return [];
		const time = this.toTime(x);
		const near = CORNER_REACH * this.zoom;
		return this.project.state.clips.filter((clip) => {
			const { start, end } = getReach(clip, this.edges);
			return clip.track === track.id && start - near <= time && end + near >= time;
		}).reverse();
	}

	// Triangles are inside their own clip, so those of clips which touch are side by side
	findFadeHandle(x, y) {
		const handles = this.findFadeClips(x, y).flatMap((clip) => this.getFadeHandles(clip));
		const dot = handles.find((handle) => handle.part === "middle" && Math.hypot(x - handle.x, y - handle.y) <= DOT_REACH);
		if (dot) return dot;
		// How far a position is outside of a triangle's box
		const miss = (position, low) => Math.max(0, low - position, position - low - CORNER_SIZE);
		const corners = handles.filter((handle) => handle.part === "corner").map((handle) => ({ handle, distance: Math.max(miss(x, handle.isStart ? handle.x : handle.x - CORNER_SIZE), miss(y, handle.y)) }));
		const closest = corners.reduce((best, corner) => !best || corner.distance < best.distance ? corner : best, null);
		return closest && closest.distance <= CORNER_REACH ? closest.handle : null;
	}

	// Each clip has a curve from silent at the bottom to its full volume at the top. What's above it is darker. Two make an X, which isn't darker so they look like one clip
	drawFades(context) {
		const clips = this.project.state.clips.filter((clip) => {
			const { start, end } = getReach(clip, this.edges);
			return this.toX(end) >= 0 && this.toX(start) <= this.width;
		});
		const held = this.getFadeHandle();
		const fades = new Set(clips.flatMap((clip) => Object.values(this.edges.get(clip.id) || {})));
		for (const fade of fades) {
			const [start, end] = [this.toX(fade.start), this.toX(fade.end)];
			const clip = fade.second || fade.first;
			const { top, height } = this.getFadeArea(clip);
			if (end - start < SMALLEST_FADE || top > this.scroller.clientHeight || top + height < 0) continue;
			const [middle, match] = [this.getMiddle(fade), this.getMatch(fade)];
			const points = Array.from({ length: FADE_POINTS + 1 }, (_, i) => ({ x: start + (end - start) * i / FADE_POINTS, gains: getGains(i / FADE_POINTS, middle, match).map((gain, side) => [fade.first, fade.second][side] ? gain : 0) }));
			const toY = (gain) => top + height * (1 - gain);
			if (!fade.first || !fade.second) {
				context.fillStyle = "rgba(0, 0, 0, 0.3)";
				context.beginPath();
				context.moveTo(start, top);
				for (const { x, gains } of points) context.lineTo(x, toY(Math.max(...gains)));
				context.lineTo(end, top);
				context.fill();
			}
			context.strokeStyle = "rgba(255, 255, 255, 0.85)";
			context.lineWidth = 1.5;
			context.beginPath();
			[fade.first, fade.second].forEach((clip, side) => {
				if (clip) points.forEach(({ x, gains }, i) => context[i === 0 ? "moveTo" : "lineTo"](x, toY(gains[side])));
			});
			context.stroke();
			context.lineWidth = 1;
		}
		// The author asked for these to be hidden unless the mouse is over the clip, like in FL Studio. Either clip shows the dot between them
		const hovered = new Set(this.getFadeClips().map((clip) => clip.id));
		const isShown = ({ clip, isStart, part }) => {
			const { before } = this.edges.get(clip.id) || {};
			return hovered.has(clip.id) || (part === "middle" && isStart && before.first !== null && hovered.has(before.first.id));
		};
		for (const handle of clips.flatMap((clip) => this.getFadeHandles(clip)).filter(isShown)) {
			const { x, y, part, isStart } = handle;
			const isHeld = held && held.clip.id === handle.clip.id && held.isStart === isStart && held.part === part;
			context.fillStyle = isHeld ? "#ffffff" : "rgba(255, 255, 255, 0.6)";
			context.beginPath();
			if (part === "corner") {
				context.moveTo(x, y);
				context.lineTo(x + (isStart ? CORNER_SIZE : -CORNER_SIZE), y);
				context.lineTo(x, y + CORNER_SIZE);
				context.fill();
				continue;
			}
			context.arc(x, y, FADE_DOT, 0, Math.PI * 2);
			context.fillStyle = "#07090c";
			context.fill();
			context.strokeStyle = isHeld ? "#ffffff" : "rgba(255, 255, 255, 0.85)";
			context.lineWidth = 2;
			context.stroke();
			context.lineWidth = 1;
		}
	}

	drawPiece(context, piece, color, top, height) {
		const { wave, left, right, volume, others = [], getVolume = () => 1 } = piece;
		const { buffer, isBackwards } = wave;
		const middle = top + height / 2;
		const size = height / 2 * gainFromDecibels(volume);
		const perPixel = this.zoom * wave.rate;
		const limit = (value) => Math.max(-height / 2, Math.min(height / 2, value * size));
		// Which sample is at x
		const toSample = (x) => wave.toSample(this.toTime(x));
		const [from, to] = isBackwards ? [right, left] : [left, right];
		if (perPixel < 2 && buffer && others.length === 0) {
			const samples = buffer.getChannelData(0);
			context.strokeStyle = color;
			context.beginPath();
			const shift = isBackwards ? 1 : 0; // Played backwards, a sample starts where it used to end
			for (let i = Math.max(0, Math.floor(toSample(from)) - shift); i <= Math.min(samples.length - 1, Math.ceil(toSample(to))); i++) {
				const x = this.toX(wave.toTime(i + shift));
				context.lineTo(Math.max(left, Math.min(right, x)), middle - limit(samples[i] * getVolume(this.toTime(x))));
			}
			context.stroke();
			return;
		}
		context.fillStyle = color;
		const first = Math.floor(left);
		for (let x = first; x < right; x++) {
			let [low, high] = this.readPiece(piece, x);
			const other = others.find((other) => x + 0.5 >= other.left && x + 0.5 < other.right);
			if (other) {
				// Nothing knows how they'll line up yet, so this is as loud as they could be together
				const level = gainFromDecibels(other.volume - volume);
				const added = this.readPiece(other, x);
				low += added[0] * level;
				high += added[1] * level;
			}
			context.fillRect(x, middle - limit(high) - 0.5, 1, limit(high) - limit(low) + 1);
		}
	}

	// The lowest and highest samples of a piece in one pixel, before its clip's volume
	readPiece({ wave, getVolume = () => 1 }, x) {
		const { peaks, isBackwards } = wave;
		if (!peaks) return [0, 0];
		const [from, to] = [x, x + 1].map((x) => wave.toSample(this.toTime(x)));
		peaks.read(isBackwards ? to : from, isBackwards ? from : to);
		const fade = getVolume(this.toTime(x + 0.5));
		return [peaks.low * fade, peaks.high * fade];
	}

	// A dot on each peak of the voice, once there's room to tell them apart. Clips which were stretched or shifted have the peaks of their new sound
	drawPeaks(context, clip, file, left, right, top, height) {
		for (const piece of this.getShownWaves(clip, left, right)) this.drawPiecePeaks(context, clip, file, piece, top, height);
	}

	drawPiecePeaks(context, clip, file, { wave, left, right, volume, getVolume = () => 1 }, top, height) {
		if (!wave.buffer || this.zoom * wave.rate > MOST_SAMPLES) return;
		const [start, end] = [left, right].map((x) => toRecordingTime(clip, this.toTime(x))).sort((a, b) => a - b);
		const positions = wave.marks || this.library.pitchLines.find(file, start, end).flatMap(({ times }) => times.map((time) => time * wave.buffer.sampleRate));
		const samples = wave.buffer.getChannelData(0);
		const size = height / 2 * gainFromDecibels(volume);
		context.fillStyle = "#ffffff";
		for (const position of positions) {
			const x = this.toX(wave.toTime(position));
			if (x < left || x > right) continue;
			const value = Math.max(-height / 2, Math.min(height / 2, (samples[Math.round(position)] || 0) * getVolume(this.toTime(x)) * size));
			context.beginPath();
			context.arc(x, top + height / 2 - value, DOT_SIZE, 0, Math.PI * 2);
			context.fill();
		}
	}

	// The PSOLA window around each peak, as a line from the bottom to the top and back like a fade. Clips which weren't shifted show the ones they would use
	drawWindows(context, clip, file, left, right, top, height) {
		const shape = windows[clip.window || renderDefaults.window];
		context.save();
		context.strokeStyle = "rgba(255, 255, 255, 0.5)";
		context.lineWidth = 1.5;
		for (const { wave, left: from, right: to } of this.getShownWaves(clip, left, right)) {
			if (!wave.buffer || this.zoom * wave.rate > MOST_WINDOW_SAMPLES) continue;
			const { sampleRate } = wave.buffer;
			// Windows can reach in from just outside
			const [start, end] = [from, to].map((x) => toRecordingTime(clip, this.toTime(x))).sort((a, b) => a - b);
			const marks = wave.marks || this.library.pitchLines.find(file, start - 1 / LOWEST_PITCH, end + 1 / LOWEST_PITCH).flatMap(({ times }) => times.map((time) => time * sampleRate));
			const toX = (sample) => this.toX(wave.toTime(sample));
			context.save();
			context.beginPath();
			context.rect(from, top, to - from, height);
			context.clip();
			context.beginPath();
			marks.forEach((mark, i) => {
				const reach = wave.reaches ? wave.reaches[i] : findReach(marks, i, sampleRate / LOWEST_PITCH);
				if (!reach) return;
				const [first, middle, last] = [mark - reach[0], mark, mark + reach[1]].map(toX).sort((a, b) => a - b); // It could be backwards
				if (last < from || first > to) return;
				context.moveTo(first, top + height * (1 - shape(0)));
				for (const [low, high, isRising] of [[first, middle, true], [middle, last, false]]) {
					const count = Math.ceil(Math.min(FADE_POINTS * 2, (high - low) / WINDOW_STEP));
					for (let j = 1; j <= count; j++) context.lineTo(low + (high - low) * j / count, top + height * (1 - shape(isRising ? j / count : 1 - j / count)));
				}
			});
			context.stroke();
			context.restore();
		}
		context.restore();
	}

	// How much of single view is for the spectrogram, in pixels
	get spectrogramHeight() {
		const height = this.scroller.clientHeight;
		const [clip] = this.project.state.clips;
		if (!this.isSingle || !this.showsSpectrogram || !clip || !this.getFiles(clip).audio || this.getAudio(clip).isMissing || height < SMALLEST_WAVE + SMALLEST_SPECTROGRAM) return 0;
		return Math.round(Math.max(SMALLEST_SPECTROGRAM, Math.min(height - SMALLEST_WAVE, height * this.spectrogramShare)));
	}

	drawSpectrogram(context, clip, file, color, left, right, top, height) {
		const [start, end] = [left, right].map((x) => toRecordingTime(clip, this.toTime(x)));
		context.save();
		context.beginPath();
		context.rect(left, top, right - left, height);
		context.clip();
		context.fillStyle = "#000000";
		context.fillRect(left, top, right - left, height);
		if (end > start) this.library.spectrogram.draw(context, file, start, end, (time) => this.toX(fromRecordingTime(clip, time)), top, height);
		const toY = (frequency) => top + height * (1 - toHeight(frequency));
		for (const { frequency, label } of getScaleLines(this.spectrogramScale, SCALE_GAP / height)) {
			const y = Math.round(toY(frequency));
			context.fillStyle = "rgba(255, 255, 255, 0.18)";
			context.fillRect(left, y, right - left, 1);
			if (y - top < LABEL_ROOM) continue;
			context.lineJoin = "round";
			context.strokeStyle = "rgba(0, 0, 0, 0.8)";
			context.lineWidth = 3;
			context.strokeText(label, left + 5, y - 8);
			context.fillStyle = "#ffffff";
			context.fillText(label, left + 5, y - 8);
		}
		if (this.showsPitch && this.zoom <= LONGEST_PIXEL) this.drawPitch(context, clip, file, color, start, end, toY);
		context.restore();
	}

	// It's on the same scale as the spectrogram, so it follows the lowest harmonic of the voice
	drawPitch(context, clip, file, color, start, end, toY) {
		const path = new Path2D();
		for (const { times, pitches } of this.library.pitchLines.find(file, start, end)) {
			for (let i = 0; i < times.length; i++) {
				// Peaks further apart than their pitch have noise or silence between them
				const carriesOn = i > 0 && times[i] - times[i - 1] < LONGEST_PERIOD / pitches[i];
				path[carriesOn ? "lineTo" : "moveTo"](this.toX(fromRecordingTime(clip, times[i])), toY(pitches[i]));
			}
		}
		context.lineJoin = "round";
		for (const [style, width] of [["rgba(0, 0, 0, 0.8)", 5], [color, 2]]) {
			context.strokeStyle = style;
			context.lineWidth = width;
			context.stroke(path);
		}
	}

	// Where the words are in a clip which has no sound, for the overview. It's null if there is some
	getWordBoxes(clip) {
		const { audio, transcript } = this.getFiles(clip);
		if (audio) return null;
		const words = transcript && this.getTiers(clip)[0];
		if (!words) return [];
		return words.labels.filter((label) => label.end > clip.offset && label.start < getSourceEnd(clip))
			.map((label) => [label.start, label.end].map((time) => Math.max(clip.start, Math.min(clipEnd(clip), fromRecordingTime(clip, time)))).sort((a, b) => a - b))
			.map(([start, end]) => ({ start, end }));
	}

	updateOverview() {
		const state = this.project.state;
		const rows = new Map(state.tracks.map((track, i) => [track.id, i]));
		this.overview.setClips(this.getClips().map((clip) => {
			const track = state.tracks[rows.get(clip.track)];
			const audio = this.getFiles(clip).audio && this.getAudio(clip);
			const volume = gainFromDecibels(clip.volume);
			return Object.assign({ start: clip.start, length: clip.duration, row: rows.get(clip.track), boxes: this.getWordBoxes(clip), getPeak: function(from, to) {
				if (!audio || !audio.peaks) return 0;
				const [first, last] = (clip.reversed ? [to, from] : [from, to]).map((fraction) => toRecordingTime(clip, clip.start + fraction * clip.duration));
				audio.peaks.read(first * audio.sampleRate, last * audio.sampleRate);
				return Math.max(audio.peaks.high, -audio.peaks.low) * volume;
			} }, { color: TRACK_COLORS[track.color].color, background: TRACK_COLORS[track.color].background });
		}), state.tracks.length);
	}

	// The playhead is an element on top, so playing doesn't redraw the clips
	drawPlayhead() {
		if (this.overviewChanged) this.updateOverview();
		this.overviewChanged = false;
		this.overview.draw(this.scroll, this.width * this.zoom, this.reach, this.playhead);
		const x = Math.round(this.toX(this.playhead));
		for (const id of ["playheadLine", "playheadTop"]) {
			const element = document.getElementById(id);
			element.hidden = x < 0 || x > this.width;
			element.style.transform = `translateX(${x}px)`;
		}
	}
}
