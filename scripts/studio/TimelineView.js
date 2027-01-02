// Draws the ruler and tracks, with their clips from ClipDrawing.js, and converts between the screen and the project.
// There's one canvas the size of what's visible, and only the clips in view are drawn, so long projects stay fast

import { BRACKET_WIDTH, ClipDrawing, drawBracket, getSeam, LOADING_COLORS, LONGEST_ARM, NAME_HEIGHT, setSize, SMALLEST_LABEL, TIER_HEIGHT } from "./ClipDrawing.js";
import { clipEnd, findById, fromRecordingTime, getEnd, getHeight, getSourceEnd, rowToY, toRecordingTime, TRACK_COLORS, yToRow } from "./Clips.js";
import { findEdges, findFades, getReach } from "./Crossfades.js";
import { gainFromDecibels, isSilenced } from "./Engine.js";
import { findSnapSize, formatBeats, getBand, getBar, getTicks } from "./Grid.js";
import { findEdge } from "./Labels.js";
import { findContinued } from "./Neighbours.js";
import { Overview } from "./Overview.js";
import { getTitle } from "./Sentences.js";
import { findRuns } from "./Shifter.js";
import { Spinners } from "./Spinners.js";
import { findFirstLabel } from "./Transcripts.js";

const LANE_GAP = 1; // Between tracks
const LANE_LINE = "#2b2f34"; // As bright as the grid lines with labels, but solid so they don't get brighter where they cross. --lane-line in studio.css continues them into the track list
const SMALLEST_BOX = 70; // Pixels, for typing in a label
const BOUNDARY_REACH = 5;
const TRIM_COLOR = "rgba(255, 255, 255, 0.6)"; // The brackets on an edge
const FAINT_COLOR = "rgba(255, 255, 255, 0.3)"; // Those which could be used, but aren't under the mouse
const RIPPLE_COLOR = "rgba(98, 179, 255, 0.65)";
const NAME_COLORS = { trim: "rgba(7, 9, 12, 0.7)", faint: "rgba(7, 9, 12, 0.35)", ripple: "rgba(0, 62, 130, 0.8)" }; // The same things over the names of clips, which are bright
const BODY_COLORS = { trim: TRIM_COLOR, faint: FAINT_COLOR, ripple: RIPPLE_COLOR };
const TRIM_GAP = 3; // Pixels around them
const EDGE_REACH = 7; // How close to an edge counts as grabbing it
const OUTSIDE = 2; // Pixels past the ends of a clip which still count as it
const GLIDE_TIME = 40; // Milliseconds to cover most of the distance
const SMALLEST_WAVE = 80; // Pixels, beside the spectrogram
const SMALLEST_SPECTROGRAM = 40;
const CORNER_SIZE = 10; // Pixels, for the triangles which move fades
const CORNER_REACH = 3; // Pixels around the triangles which count as grabbing them
const FADE_DOT = 4; // Pixels from the middle of the dot on a fade to its edge
const DOT_REACH = 8; // How close to it counts as grabbing it
const SMALLEST_FADING = 50; // Pixels before a clip has triangles
const SMALLEST_DOTTED = 24; // Pixels before a fade has a dot
const SMALLEST_FADE = 6; // Pixels before its curves are drawn
const EMPTY_LENGTH = 30; // Seconds shown before there are any clips
const SPINNER_ROOM = 22; // Pixels a clip needs before it has one
const SPINNER_GAP = 10; // Pixels from the middle of one to the end of a clip's name
const CORNER_GAP = 16; // The same for the one in the corner of the view
const SMALLEST_ZOOM = 0.1 / 44100; // Seconds per pixel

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
		playable: new Set(), // The IDs of clips which have been ready to hear, see hasBeenReady in ClipDrawing.js
		lastSounds: new Map() // The last sounds each shifted clip has needed, as lists of { key, run } by clip ID. See getLastWave
	};
}

export class TimelineView extends ClipDrawing {
	constructor(project, library) {
		super(project, library);
		Object.assign(this, createViewState());
		for (const id of ["scroller", "lanes", "ruler", "lanesColumn", "spectrogramEdge", "pianoNotes"]) {
			this[id] = document.getElementById(id);
		}
		this.followsPlayhead = false; // Whether the view moves to keep the playhead in it while playing or recording. It always does when the user moves the playhead
		this.scrollsContinuously = false; // How it follows: by scrolling to keep the playhead centred, or a page at a time
		this.showsBeats = false; // If the grid counts bars and beats instead of time
		this.showsSpectrogram = true; // Only in single view
		this.spectrogramShare = 0.5; // How much of the height it takes up
		this.snapId = "lines"; // What was chosen from SNAPS in Grid.js
		this.isCentring = false; // If it's happening now. Scrolling away pauses it
		this.glide = null; // Target zoom and the point to keep in view, see startGlide
		this.onGlide = () => {};
		this.onDraw = () => {}; // Called while drawing, once the clips have been. The pitch of anything it finds is searched
		this.getTrimEdge = () => null; // Which edges have brackets, from findTrimEdge
		this.drawSplitTool = () => {}; // Draws where the split tool would split or join, from ClipSplitting
		this.onRetime = () => {}; // Gets how much longer each beat became
		this.preview = []; // Where dragged files would land: { row, start, duration }
		this.snapLine = null;
		this.dragLabel = null; // Text beside the mouse during a drag: { text, x, y }
		this.getFadeClips = () => []; // Whose fades can be changed from where the mouse is, from findFadeClips
		this.getFadeHandle = () => null; // Which part of a fade is being dragged or pointed at, from findFadeHandle
		this.overview = new Overview(document.getElementById("overview"), 0, (start, length, keepEnd) => {
			const zoom = this.limitZoom(length / this.width);
			this.isCentring = false;
			this.setView(keepEnd ? start + length - zoom * this.width : start, zoom, null, true);
		});
		this.spinners = new Spinners(this.lanes);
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
		this.dragLabel = null;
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
		return Math.max(1, this.lanes.clientWidth || this.pianoNotes?.clientWidth || 0);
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

	// Which clip is at a point, and which part was hit ("start", "end", "bar" or "body"). The mouse can be slightly outside one, unless it's over another,
	// so each side of the line between two clips belongs to its own
	findClip(x, y) {
		return this.findClipWithin(x, y, 0) || this.findClipWithin(x, y, OUTSIDE);
	}

	findClipWithin(x, y, margin) {
		const track = this.project.state.tracks[this.toRow(y)];
		if (!track || this.getDepth(y) >= getHeight(track)) return null;
		const clips = this.project.state.clips;
		for (let i = clips.length - 1; i >= 0; i--) {
			const clip = clips[i];
			if (clip.track !== track.id) continue;
			const start = this.toX(clip.start);
			const end = this.toX(clipEnd(clip));
			if (x < start - margin || x > end + margin) continue;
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
		return this.getTierRows(this.getTiers(clip), top, getHeight(tracks[row]) - LANE_GAP - this.nameHeight - this.spectrogramHeight, this.isOnlyLabels(this.getFiles(clip)));
	}

	// Where to put a text box over a label, in pixels. Short labels get enough room to type in, and it never leaves the window.
	// Words can be renamed through the waveform even if there's no room for their row
	getLabelBox(clip, tier, index, range = null) {
		const labels = this.project.state.tiers[tier]?.labels;
		const shown = !labels ? [] : this.getShownTiers(clip, this.project.state.tracks.findIndex((track) => track.id === clip.track));
		const row = shown.find((row) => row.labels === labels) || { y: 0, height: TIER_HEIGHT };
		const label = range || labels[index];
		const [start, end] = [label.start, label.end].map((time) => this.toX(fromRecordingTime(clip, time))).sort((a, b) => a - b);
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

	// There's always an empty row at the end, to drag things onto
	layOutRows() {
		const { tracks } = this.project.state;
		this.lanesColumn.style.height = `${rowToY(tracks, tracks.length + (this.isSingle ? 0 : 1))}px`;
	}

	draw() {
		const showTracks = this.scroller.clientWidth > 0;
		if (!showTracks && !this.pianoNotes.clientWidth) return;
		this.frameFades = new Map();
		try {
			this.drawFrame(showTracks);
		} finally {
			this.frameFades = null;
		}
	}

	drawFrame(showTracks) {
		const state = this.project.state;
		this.setLimits();
		this.runs = findRuns(state);
		this.edges = findEdges(findFades(state));
		this.continued = findContinued(state);
		this.library.pitchLines.begin();
		this.library.spectrogram.begin();
		// Piano can be in front of Timeline in the same tab group.
		const drawing = showTracks && this.drawTracks(state);
		this.onDraw();
		this.library.pitchLines.search();
		this.library.spectrogram.search();
		if (drawing) this.drawOverlays(drawing);
		this.drawPlayhead();
	}

	drawTracks(state) {
		// This isn't an edit, as it only depends on the size of the panel
		if (this.isSingle) state.tracks[0].height = this.scroller.clientHeight;
		this.layOutRows();
		this.lanes.parentElement.style.height = `${this.scroller.clientHeight}px`;
		const ticks = this.getTicks();
		this.drawRuler(ticks);
		const { context, width, height } = setSize(this.lanes);
		const top = this.scroller.scrollTop;
		// Empty rows carry on below the tracks, so there's always a grid to place things on
		const separators = [];
		let y = rowToY(state.tracks, this.toRow(0)) - top;
		for (let row = this.toRow(0); y < height; row++) {
			const track = state.tracks[row];
			const isActive = this.blankRow === null ? track && track.id === this.activeTrack : row === this.blankRow;
			context.fillStyle = isActive && !this.isSingle ? "#151b21" : track ? "#0c0f13" : "#07090c";
			context.fillRect(0, y, width, getHeight(track));
			y += getHeight(track);
			separators.push(y - LANE_GAP);
		}
		if (this.countsBeats) this.drawBands(context, width, height);
		this.drawGrid(context, ticks, width, height);
		context.fillStyle = LANE_LINE;
		if (!this.isSingle) for (const line of separators) context.fillRect(0, line, width, LANE_GAP);
		const lanes = new Map(state.tracks.map((track, i) => [track.id, { track: track, y: rowToY(state.tracks, i) - top, height: getHeight(track) - LANE_GAP }]));
		const { spectrogramHeight } = this;
		this.spectrogramEdge.hidden = spectrogramHeight === 0;
		this.spectrogramEdge.style.bottom = `${spectrogramHeight - 3}px`;
		for (const clip of this.getClips()) {
			const lane = lanes.get(clip.track);
			if (lane.y > height || lane.y + lane.height < 0) continue;
			this.drawClip(context, clip, lane);
		}
		// The pitch and spectrogram of what's on screen, before onDraw looks for more. In sessions each clip has its own instead
		const isSearching = this.isSingle && this.library.pitchLines.wanted.length + this.library.spectrogram.wanted.length > 0;
		this.spinners.show([...this.getSpinners(lanes, height), ...(isSearching ? [{ key: "view", x: width - CORNER_GAP, y: this.getCorner(height) }] : [])]);
		return { context, lanes, height, state, top };
	}

	drawOverlays({ context, lanes, height, state, top }) {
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
		this.drawSplitTool(context, lanes);
		context.fillStyle = "rgba(255, 255, 255, 0.14)";
		for (const { row, start, duration } of this.preview) {
			context.fillRect(this.toX(start), rowToY(state.tracks, row) - top, duration / this.zoom, getHeight(state.tracks[row]) - LANE_GAP);
		}
		if (this.snapLine !== null) {
			context.fillStyle = "#f4f6f8";
			context.fillRect(Math.round(this.toX(this.snapLine)), 0, 1, height);
		}
		if (this.dragLabel) this.drawDragLabel(context, height);
	}

	drawDragLabel(context, height) {
		const { text, x, y } = this.dragLabel;
		const width = Math.ceil(context.measureText(text).width) + 10;
		const left = Math.max(0, Math.min(this.width - width, Math.round(x) + 12));
		const top = Math.max(0, Math.min(height - 18, Math.round(y) - 26));
		context.fillStyle = "rgba(0, 0, 0, 0.8)";
		context.fillRect(left, top, width, 18);
		context.fillStyle = "#ffffff";
		context.fillText(text, left + 5, top + 9);
	}

	// How far down the spinner in the corner is. It's on the spectrogram if there is one, or above the phonemes
	getCorner(height) {
		return height - CORNER_GAP - (this.isSingle && this.spectrogramHeight === 0 ? TIER_HEIGHT : 0);
	}

	// If a clip has loaded, but its sound is still being stretched or shifted, or the peaks on screen or for its fades aren't known
	isWorking(clip) {
		const { shifter, crossfades, pitchLines } = this.library;
		const { audio } = this.getFiles(clip);
		const file = audio && clip.id !== null && this.library.get(audio);
		if (!file || !file.buffer) return false;
		const run = this.runs.get(clip.id);
		if (run && shifter.isComing(shifter.getKey(run))) return true;
		const { before, after } = this.edges.get(clip.id) || {};
		if ([before, after].some((fade) => fade && !crossfades.isKnown(this.project.state, fade, this.runs))) return true;
		// Single view has a spinner in the corner for these
		return !this.isSingle && pitchLines.wanted.some((part) => part.file === file && part.start < getSourceEnd(clip) && part.end > clip.offset);
	}

	// Where the spinners of clips go. Those which are loading each have one in the middle. The others have it at the end of their name, which sentences share.
	// A sentence also has that one if all of its clips which are loading are too small for their own
	getSpinners(lanes, height) {
		const places = [];
		const named = new Map(); // { left, right, lane, color, isSpare } by key
		const loading = new Set(); // The keys of sentences with a clip which has its own
		const { clips } = this.project.state;
		for (const clip of clips) {
			const lane = lanes.get(clip.track);
			const [left, right] = [Math.max(0, this.toX(clip.start)), Math.min(this.width, this.toX(clipEnd(clip)))];
			if (right <= left || lane.y > height || lane.y + lane.height < 0) continue;
			const isLoading = this.isLoading(clip);
			if (!isLoading && !this.isWorking(clip)) continue;
			const key = clip.sentence ? `sentence ${clip.sentence} ${clip.track}` : `clip ${clip.id}`;
			if (isLoading && right - left >= SPINNER_ROOM) {
				places.push({ key: `loading ${clip.id}`, x: (left + right) / 2, y: lane.y + this.nameHeight + (lane.height - this.nameHeight - this.spectrogramHeight) / 2 });
				loading.add(key);
				continue;
			}
			if (named.has(key)) {
				if (!isLoading) named.get(key).isSpare = false;
				continue;
			}
			const { color } = TRACK_COLORS[lane.track.color];
			if (!clip.sentence) {
				named.set(key, { left, right, lane, color: this.selection.has(clip.id) ? "#ffffff" : color, isSpare: isLoading });
				continue;
			}
			const own = clips.filter((other) => other.sentence === clip.sentence);
			const row = own.filter((other) => other.track === clip.track);
			const last = row.reduce((last, other) => clipEnd(other) > clipEnd(last) ? other : last);
			const isSelected = own.every(({ id }) => this.selection.has(id)) && !this.isRangeActive;
			named.set(key, {
				left: Math.max(0, this.toX(Math.min(...row.map(({ start }) => start)))), right: Math.min(this.width, this.toX(clipEnd(last))), lane,
				color: isSelected ? "#ffffff" : this.isLoading(last) ? LOADING_COLORS.color : color, isSpare: isLoading
			});
		}
		for (const [key, { left, right, lane: { track, y, height }, color, isSpare }] of named) {
			if (right - left < SPINNER_ROOM || (isSpare && loading.has(key))) continue;
			if (this.nameHeight === 0) places.push({ key, x: (left + right) / 2, y: y + (height - this.spectrogramHeight) / 2 });
			else places.push({ key, x: right - SPINNER_GAP, y: y + this.nameHeight / 2, back: isSilenced(this.project.state, track) ? `color-mix(in srgb, ${color} 40%, #0c0f13)` : color });
		}
		return places;
	}

	// A sentence has one bar along the top of its clips, with its text. It's only white if all of it is selected, and grey above clips which are loading
	drawSentences(context, lanes) {
		const { sentences, clips, tracks } = this.project.state;
		const clipsOf = new Map(sentences.map(({ id }) => [id, []])); // Found together, as there can be hundreds of sentences
		for (const clip of clips) clipsOf.get(clip.sentence)?.push(clip);
		for (const sentence of sentences) {
			const own = clipsOf.get(sentence.id);
			// Its bars also cover the gaps between its clips
			const isInView = own.some((clip) => this.toX(clip.start) < this.width) && own.some((clip) => this.toX(clipEnd(clip)) > 0);
			if (!isInView) continue;
			const missing = own.find((clip) => this.isClipMissing("audio", clip));
			const title = missing ? `Missing: ${this.getName(missing)}` : getTitle({ clips: own }, sentence) || this.getName(own[0]);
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
				context.fillStyle = LOADING_COLORS.color;
				for (const clip of isSelected ? [] : row) {
					if (this.isLoading(clip)) context.fillRect(this.toX(clip.start), y, clip.duration / this.zoom, NAME_HEIGHT);
				}
				context.fillStyle = "#07090c";
				if (right - left > 14) context.fillText(this.fitText(context, title, right - left - 9), left + 5, y + NAME_HEIGHT / 2);
				if (right - left > 3) context.fillRect(start, y, 1, NAME_HEIGHT);
				context.restore();
			}
		}
	}

	// Draws something which goes over both the name and the body of a clip, with colours which show up on each. "draw" gets the colours, and is called for both.
	// Names on silenced tracks are dark, so those use the same colours as the body
	drawOverName(context, trackId, y, draw) {
		const { state } = this.project;
		const middle = y + this.nameHeight;
		const colors = isSilenced(state, findById(state.tracks, trackId)) ? BODY_COLORS : NAME_COLORS;
		for (const [from, to, shown] of [[y, middle, colors], [middle, this.scroller.clientHeight, BODY_COLORS]]) {
			if (to <= from) continue;
			context.save();
			context.beginPath();
			context.rect(0, from, this.width, to - from);
			context.clip();
			draw(shown);
			context.restore();
		}
	}

	// A [ or ] just inside each edge which is being moved, so it's clear which clip that is when two touch
	drawTrimEdge(context, lanes) {
		const moving = this.getTrimEdge();
		if (!moving) return;
		for (const { clip, isStart, isFaint } of moving.edges) {
			// Floats inside the clip, over its name too
			const lane = lanes.get(clip.track);
			const width = clip.duration / this.zoom;
			const gap = width > 20 ? TRIM_GAP : 0;
			const top = lane.y + TRIM_GAP;
			const height = lane.height - TRIM_GAP * 2;
			const arm = Math.max(BRACKET_WIDTH, Math.min(LONGEST_ARM, Math.floor(width / 2)));
			const x = Math.round(this.toX(isStart ? clip.start + gap * this.zoom : clipEnd(clip) - gap * this.zoom));
			this.drawOverName(context, clip.track, lane.y, (colors) => {
				context.fillStyle = moving.isRipple ? colors.ripple : isFaint ? colors.faint : colors.trim;
				drawBracket(context, x, top, height, arm, isStart);
			});
		}
	}

	// Including the one being recorded, unless its track was deleted
	getClips() {
		const { tracks, clips } = this.project.state;
		return this.recording && findById(tracks, this.recording.clip.track) ? [...clips, this.recording.clip] : clips;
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

	// Where a clip's fades are drawn, as { top, height }. It's everything below its title, over any words, so the curves line up with the triangles at the top
	getFadeArea(clip) {
		const { tracks } = this.project.state;
		const row = tracks.findIndex((track) => track.id === clip.track);
		return { top: rowToY(tracks, row) - this.scroller.scrollTop + this.nameHeight, height: getHeight(tracks[row]) - LANE_GAP - this.nameHeight };
	}

	// What can be dragged on a clip's fades, as { clip, isStart, part, time, x, y, top, height }. The part is "corner" for the triangles or "middle" for the dot.
	// Even clips which don't fade have corners, but only once there's enough room for them. A fade between two clips only has one dot, on the second
	getFadeHandles(clip) {
		if (this.isSingle || clip.id === null || clip.duration / this.zoom < SMALLEST_FADING || !this.getFiles(clip).audio || this.isClipMissing("audio", clip)) return [];
		const { top, height } = this.getFadeArea(clip);
		if (height < CORNER_SIZE * 2) return [];
		const handles = [];
		for (const isStart of [true, false]) {
			const fade = (this.edges.get(clip.id) || {})[isStart ? "before" : "after"];
			const time = isStart ? (fade ? fade.end : clip.start) : fade ? fade.start : clipEnd(clip);
			handles.push({ clip, isStart, part: "corner", time, x: this.toX(time), y: top, top, height });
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

	// Triangles are inside their own clip, so those of clips which touch are side by side. They can't be grabbed from the title above them, as that moves the clip
	findFadeHandle(x, y) {
		const handles = this.findFadeClips(x, y).flatMap((clip) => this.getFadeHandles(clip));
		const dot = handles.find((handle) => handle.part === "middle" && Math.hypot(x - handle.x, y - handle.y) <= DOT_REACH);
		if (dot) return dot;
		// How far a position is outside of a triangle's box
		const miss = (position, low) => Math.max(0, low - position, position - low - CORNER_SIZE);
		const corners = handles.filter((handle) => handle.part === "corner" && y >= handle.y).map((handle) => ({ handle, distance: Math.max(miss(x, handle.isStart ? handle.x : handle.x - CORNER_SIZE), miss(y, handle.y)) }));
		const closest = corners.reduce((best, corner) => !best || corner.distance < best.distance ? corner : best, null);
		return closest && closest.distance <= CORNER_REACH ? closest.handle : null;
	}

	// The curves of every fade in view, and what can be dragged on them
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
			if (end - start < SMALLEST_FADE || height <= 0 || top > this.scroller.clientHeight || top + height < 0) continue;
			this.drawFade(context, fade, top, height);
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
			if (part === "corner") {
				context.fillStyle = isHeld ? "#ffffff" : "rgba(255, 255, 255, 0.85)";
				context.beginPath();
				context.moveTo(x, y);
				context.lineTo(x + (isStart ? CORNER_SIZE : -CORNER_SIZE), y);
				context.lineTo(x, y + CORNER_SIZE);
				context.fill();
				continue;
			}
			context.beginPath();
			context.arc(x, y, FADE_DOT, 0, Math.PI * 2);
			context.fillStyle = "#07090c";
			context.fill();
			context.strokeStyle = isHeld ? "#ffffff" : "rgba(255, 255, 255, 0.85)";
			context.lineWidth = 2;
			context.stroke();
			context.lineWidth = 1;
		}
	}

	// How much of single view is for the spectrogram, in pixels
	get spectrogramHeight() {
		const height = this.scroller.clientHeight;
		const [clip] = this.project.state.clips;
		if (!this.isSingle || !this.showsSpectrogram || !clip || !this.getFiles(clip).audio || this.getAudio(clip).isMissing || height < SMALLEST_WAVE + SMALLEST_SPECTROGRAM) return 0;
		return Math.round(Math.max(SMALLEST_SPECTROGRAM, Math.min(height - SMALLEST_WAVE, height * this.spectrogramShare)));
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

	// Call this when a recording starts or stops loading, as the overview isn't drawn again otherwise
	showLoading() {
		this.overviewChanged = true;
		this.queueDraw();
	}

	updateOverview() {
		const state = this.project.state;
		this.runs = findRuns(state); // This can be before the first draw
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
			} }, audio && this.isLoading(clip) ? LOADING_COLORS : TRACK_COLORS[track.color]);
		}), state.tracks.length);
	}

	// The playhead is an element on top, so playing doesn't redraw the clips
	drawPlayhead() {
		if (this.overviewChanged) this.updateOverview();
		this.overviewChanged = false;
		this.overview.draw(this.scroll, this.width * this.zoom, this.reach, this.playhead);
		const position = this.toX(this.playhead);
		const width = this.width;
		for (const id of ["playheadLine", "playheadTop", "pianoPlayhead"]) {
			const element = document.getElementById(id);
			const x = Math.round(id === "pianoPlayhead" ? position * this.pianoNotes.clientWidth / width : position);
			element.hidden = position < 0 || position > width;
			element.style.transform = `translateX(${x}px)`;
		}
	}
}
