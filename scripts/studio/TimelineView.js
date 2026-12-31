// Draws the ruler, tracks and clips, and converts between the screen and the project.
// There's one canvas the size of what's visible, and only the clips in view are drawn, so long projects stay fast

import { clipEnd, combineMix, findById, fromRecordingTime, getClipGroups, getClipHeight, getEnd, getHeight, LAYER_HEIGHT, removeExtension, rowToY, toRecordingTime, TRACK_COLORS, yToRow } from "./Clips.js";
import { gainFromDecibels, isSilenced } from "./Engine.js";
import { findSnapSize, formatBeats, getBand, getBar, getTicks } from "./Grid.js";
import { findEdge } from "./Labels.js";
import { canUnlink, getLayerParts, getSound, KINDS, pairLayers } from "./Layers.js";
import { Overview } from "./Overview.js";
import { findFirstLabel } from "./Transcripts.js";

const LANE_GAP = 1; // Between tracks
const NAME_HEIGHT = 17;
const TIER_HEIGHT = 16;
export const SMALLEST_LABEL = 9; // Pixels before a label gets lines and text
const ARROW_SPACE = 20; // At the start of a clip's name, if it has layers to show
const ARROW_START = 5; // Leaves the edge free for trimming
const BOUNDARY_REACH = 5;
const EDGE_REACH = 7; // How close to an edge counts as grabbing it
const GLIDE_TIME = 60; // Milliseconds to cover most of the distance
const EMPTY_LENGTH = 30; // Seconds shown before there are any clips
const SMALLEST_ZOOM = 0.1 / 44100; // Seconds per pixel
const FONT = "11px \"Segoe UI Variable Text\", \"Segoe UI\", system-ui, sans-serif";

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
		zoom: 0.05, // Seconds per pixel
		showsAll: true,
		lastWidth: null,
		lastLength: 0,
		top: 0, // Pixels scrolled down
		selection: new Set(), // Clip IDs
		activeTrack: null, // Where new clips go
		blankRow: null, // Or the row below the last track, if one was clicked since. Pasting and recording add tracks to reach it
		playhead: 0,
		range: null, // The selected time on some rows: { top, bottom, start, end }. Rows can be below the last track
		isRangeSelected: false, // If the range was selected more recently than any clips
		isLooping: false,
		layer: null, // The selected layer of an open clip: { clip, layer, index }, which are a clip's ID, which layer, and which part of it
		gap: null // The selected space between clips: { track, start, end }
	};
}

export class TimelineView {
	constructor(project, library) {
		Object.assign(this, createViewState());
		this.project = project;
		this.library = library;
		for (const id of ["scroller", "lanes", "ruler", "lanesColumn"]) {
			this[id] = document.getElementById(id);
		}
		this.followsPlayhead = true; // Whether the view ever moves by itself to keep the playhead in it
		this.scrollsContinuously = false; // The option, which only matters while playing or recording
		this.showsBeats = false; // If the grid counts bars and beats instead of time
		this.snapId = "lines"; // What was chosen from SNAPS in Grid.js
		this.isSingle = false; // If it's showing one whole recording, which fills the height, instead of a session
		this.isCentring = false; // If it's happening now. Scrolling away pauses it
		this.glide = null; // Where the view is moving to: { fraction, zoom, time }, see glideTo
		this.preview = []; // Where dragged files would land: { row, start, duration }
		this.snapLine = null;
		this.textWidths = new Map(); // Measuring text is slow, and labels repeat
		this.recording = null; // The clip being recorded, which isn't in the project yet: { clip, name, sampleRate, peaks }
		this.overview = new Overview(document.getElementById("overview"), 0, (start, length, keepEnd) => {
			const zoom = this.limitZoom(length / this.width);
			this.isCentring = false;
			this.setView(keepEnd ? start + length - zoom * this.width : start, zoom);
		});
		new ResizeObserver(() => this.queueDraw()).observe(this.scroller);
		this.scroller.addEventListener("scroll", () => this.queueDraw());
		project.onChange(() => {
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

	// Call this once the project and track headers have changed too, as there has to be something to scroll
	drawNow() {
		const top = this.top;
		this.draw();
		this.scroller.scrollTop = top;
		this.queueDraw();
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

	// The timeline grows to fit the clips, but never gets shorter by itself, or moving clips earlier would zoom in.
	// Only showAll does that
	get length() {
		this.lastLength = Math.max(this.lastLength, this.usedLength, this.range ? this.range.end : 0);
		// A recording adds a whole page at a time, so there's room to scroll along with it
		// Centring needs half a page after the playhead, so it adds one sooner
		const page = this.width * this.zoom;
		if (this.recording && clipEnd(this.recording.clip) + (this.scrollsContinuously ? page / 2 : 0) >= this.lastLength) this.lastLength = clipEnd(this.recording.clip) + page;
		return this.lastLength;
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

	// Removes any space left over from when the clips were longer
	showAll() {
		this.lastLength = 0;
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

	// If Delete would cut the range, instead of something selected since
	get isRangeActive() {
		return this.range !== null && this.isRangeSelected && this.gap === null && this.layer === null;
	}

	// How far a height is below the top of a row's clips
	getDepth(y) {
		return y + this.scroller.scrollTop - rowToY(this.project.state.tracks, this.toRow(y));
	}

	// Which clip is at a point, and which part of it: "start", "end", "bar", "body", or "arrow" which shows its layers.
	// The layers themselves don't count
	findClip(x, y) {
		const track = this.project.state.tracks[this.toRow(y)];
		if (!track || this.getDepth(y) >= getClipHeight(track)) return null;
		const clips = this.project.state.clips;
		for (let i = clips.length - 1; i >= 0; i--) {
			const clip = clips[i];
			if (clip.track !== track.id) continue;
			const start = this.toX(clip.start);
			const end = this.toX(clipEnd(clip));
			if (x < start - 2 || x > end + 2) continue;
			if (this.isSingle) return { clip: clip, part: "body" }; // It can't be moved or trimmed
			const arrow = x - Math.max(0, start);
			if (this.isInBar(y) && arrow >= ARROW_START && arrow < ARROW_SPACE && this.hasArrow(clip)) return { clip: clip, part: "arrow" };
			const reach = Math.min(EDGE_REACH, (end - start) / 4); // Leaves the middle of small clips free
			return { clip: clip, part: x < start + reach ? "start" : x > end - reach ? "end" : this.isInBar(y) ? "bar" : "body" };
		}
		return null;
	}

	// The part of an open layer at a point, as { clip, layer, kind, index, bounds, part }. The index is which part of the layer it is,
	// the bounds are that part, and the part is "start", "end" or "body"
	findLayer(x, y) {
		const track = this.project.state.tracks[this.toRow(y)];
		const depth = track ? this.getDepth(y) - getClipHeight(track) : -1;
		if (depth < 0 || this.isSingle) return null;
		const layer = Math.floor(depth / LAYER_HEIGHT);
		for (const clip of [...this.project.state.clips].reverse()) {
			if (clip.track !== track.id || !clip.isOpen) continue;
			const { kind, parts } = getLayerParts(this.project.state, clip)[layer] || { parts: [] };
			for (let index = parts.length - 1; index >= 0; index--) {
				const bounds = parts[index];
				const [start, end] = [this.toX(bounds.start), this.toX(clipEnd(bounds))];
				if (x < start - 2 || x > end + 2) continue;
				const reach = Math.min(EDGE_REACH, (end - start) / 4);
				const part = x < start + reach ? "start" : x > end - reach ? "end" : "body";
				return { clip: clip, layer: layer, kind: kind, index: index, bounds: bounds, part: part };
			}
		}
		return null;
	}

	// Only clips with something to take apart can show their layers
	canOpen(clip) {
		if (this.isSingle || (this.recording && clip === this.recording.clip)) return false;
		return Boolean(clip.isOpen) || canUnlink(this.project.state, clip);
	}

	// If there's room for it
	hasArrow(clip) {
		const width = Math.min(this.width, this.toX(clipEnd(clip))) - Math.max(0, this.toX(clip.start));
		return width > ARROW_SPACE + EDGE_REACH && this.canOpen(clip);
	}

	getLayers(clip) {
		if (this.recording && clip === this.recording.clip) return [{ kind: "audio", parts: [{ ...clip, volume: 0 }] }];
		return getLayerParts(this.project.state, clip);
	}

	// The rows a clip shows when its layers are combined, sharing the height below its name: { audio, transcript, top, height }
	getRows(clip, laneTop, laneHeight) {
		const paired = pairLayers(this.getLayers(clip));
		const rows = paired.length > 0 ? paired : [{ audio: null, transcript: null }]; // Only a video
		const height = (laneHeight - this.nameHeight) / rows.length;
		return rows.map((row, i) => ({ ...row, top: laneTop + this.nameHeight + i * height, height: height }));
	}

	// Every part of every transcript in a clip, as { part, tiers }. Parts can be used like clips
	getTranscripts(clip) {
		return this.getLayers(clip).filter((layer) => layer.kind === "transcript").flatMap((layer) => layer.parts).map((part) => ({ part: part, tiers: this.getTiers(part) }));
	}

	// The recording heard at a time in a clip, or otherwise its transcript or video, as a part
	findPart(clip, time) {
		const parts = [...this.getLayers(clip)].sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind)).flatMap((layer) => layer.parts);
		return parts.find((part) => time >= part.start && time <= clipEnd(part)) || parts[0];
	}

	// Clips can be linked to several recordings
	getName(clip) {
		if (this.recording && clip === this.recording.clip) return this.recording.name;
		const names = [...getClipGroups(clip)].map((id) => removeExtension(findById(this.project.state.groups, id).name)).join(" + ");
		const [kind, ...others] = new Set(this.getLayers(clip).map((layer) => layer.kind));
		return kind !== "audio" && others.length === 0 ? `${names} (${kind})` : names;
	}

	// The transcript at a point on a clip, as { clip, part, tiers, shown, tier }. The shown tiers are those with a row, and the
	// tier is which row it's on, if any
	findTranscript(x, y) {
		const hit = this.findClip(x, y);
		if (!hit || this.isInBar(y)) return null;
		const { tracks } = this.project.state;
		const row = this.toRow(y);
		const rows = this.getRows(hit.clip, rowToY(tracks, row) - this.scroller.scrollTop, getClipHeight(tracks[row]) - LANE_GAP);
		const { audio, transcript, top, height } = rows.find((row) => y < row.top + row.height) || rows[rows.length - 1];
		const time = this.toTime(x);
		const part = transcript && transcript.parts.find((part) => time >= part.start && time <= clipEnd(part));
		if (!part) return null;
		const tiers = this.getTiers(part);
		const shown = this.getTierRows(tiers, top, height, !audio);
		const tier = shown.find((tier) => y >= tier.y && y < tier.y + tier.height);
		return { clip: hit.clip, part: part, tiers: tiers, shown: shown, tier: tier };
	}

	// The label at a point, as { clip, row, start, end } in the project's time, or null. Between the rows of labels, or if
	// there's none in that row, it's the word at that time. Only the part inside its clip counts.
	// Labels too small to have lines around them are left out, as the user couldn't tell them apart
	findLabel(x, y, isExact = false) {
		const found = this.findTranscript(x, y);
		if (!found) return null;
		const { clip, part, tiers, tier } = found;
		const row = this.toRow(y);
		const time = toRecordingTime(part, this.toTime(x));
		const label = tier ? this.getLabel(clip, part, row, tier, time) : null;
		return label || isExact ? label : (tiers.length > 0 ? this.getLabel(clip, part, row, tiers[0], time) : null);
	}

	// Where a label starts or ends at a point, as { time, side, isOnRow }, or null. Only for editing a recording.
	// The lines go all the way through the waveform, so they count at any height. "isOnRow" is if the point is on a row of labels.
	// Without a waveform, the lines of phonemes stop below the words
	findBoundary(x, y) {
		const found = this.isSingle ? this.findTranscript(x, y) : null;
		if (!found) return null;
		const time = toRecordingTime(found.part, this.toTime(x));
		const edges = found.shown.filter(({ lineTop }) => y >= lineTop).map(({ labels }) => findEdge(labels, time, BOUNDARY_REACH * this.zoom, SMALLEST_LABEL * this.zoom)).filter((edge) => edge !== null);
		if (edges.length === 0) return null;
		const closest = edges.reduce((best, edge) => edge.distance < best.distance ? edge : best);
		return { time: closest.time, side: closest.side, isOnRow: Boolean(found.tier) };
	}

	getLabel(clip, part, row, { labels }, time) {
		const label = labels[findFirstLabel(labels, time)];
		if (!label || time < label.start || time > label.end) return null;
		const [first, last] = [label.start, label.end].map((time) => fromRecordingTime(part, time)).sort((a, b) => a - b);
		const start = Math.max(0, part.start, first);
		const end = Math.min(clipEnd(part), last);
		return (end - start) / this.zoom >= SMALLEST_LABEL ? { clip: clip, row: row, start: start, end: end } : null;
	}

	limitZoom(zoom) {
		return Math.min(this.length / this.width, Math.max(SMALLEST_ZOOM, zoom));
	}

	// The view can't go outside the timeline, so zooming out stops once everything is visible
	setView(scroll, zoom) {
		this.glide = null;
		this.zoom = this.limitZoom(zoom);
		this.scroll = Math.max(0, Math.min(this.length - this.width * this.zoom, scroll));
		this.queueDraw();
	}

	// Keeps whatever is at x in the same place
	zoomAt(x, amount) {
		const time = this.toTime(x);
		const zoom = this.limitZoom(this.zoom * amount);
		this.setView(time - x * zoom, zoom);
	}

	// For zooming on the overview. The mouse ends up as far along the visible part as it is along the whole bar, so the
	// box is always under it and follows it evenly. It moves there smoothly, as the mouse can start far from the box
	glideTo(fraction, amount) {
		this.isCentring = false;
		const isGliding = this.glide !== null;
		const zoom = this.limitZoom((isGliding ? this.glide.zoom : this.zoom) * amount);
		this.glide = { fraction: fraction, zoom: zoom, time: isGliding ? this.glide.time : performance.now() };
		if (!isGliding) requestAnimationFrame((now) => this.stepGlide(now));
	}

	stepGlide(now) {
		const glide = this.glide;
		if (!glide) return; // Something else moved the view
		const progress = 1 - Math.exp(-Math.max(0, now - glide.time) / GLIDE_TIME);
		glide.time = now;
		const hidden = this.length - this.width * this.zoom;
		// When nearly everything is visible, where it is makes no difference
		const from = hidden > this.length * 1e-3 ? this.scroll / hidden : glide.fraction;
		let fraction = from + (glide.fraction - from) * progress;
		let zoom = this.zoom * Math.pow(glide.zoom / this.zoom, progress);
		const isFinished = Math.abs(Math.log(glide.zoom / zoom)) < 1e-3 && Math.abs(glide.fraction - fraction) * hidden < zoom / 2;
		if (isFinished) {
			fraction = glide.fraction;
			zoom = glide.zoom;
		}
		this.setView(fraction * (this.length - this.width * zoom), zoom);
		if (isFinished) return;
		this.glide = glide; // Setting the view stops it
		requestAnimationFrame((now) => this.stepGlide(now));
	}

	// Near the ends of the timeline the view stops, and the playhead moves instead
	centre(time, zoom = this.zoom) {
		const limited = this.limitZoom(zoom);
		// Scrolling by whole pixels stops the waveforms shimmering
		this.setView(Math.round(time / limited - Math.floor(this.width / 2)) * limited, limited);
	}

	// For the buttons and keys, which have no mouse position. Zooms around the playhead if it's visible
	zoomBy(amount) {
		if (this.isCentring) {
			this.centre(this.playhead, this.zoom * amount);
			return;
		}
		const x = this.toX(this.playhead);
		this.zoomAt(x >= 0 && x <= this.width ? x : this.width / 2, amount);
	}

	show(time) {
		const x = this.toX(time);
		if (x < 0 || x > this.width) this.setView(time - this.width * this.zoom / 2, this.zoom);
	}

	queueDraw() {
		if (this.drawQueued) return;
		this.drawQueued = true;
		requestAnimationFrame(() => {
			this.drawQueued = false;
			this.draw();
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
		context.fillStyle = "#2b3135"; // The lines between tracks
		context.fillRect(0, 0, width, height);
		const top = this.scroller.scrollTop;
		// Empty rows carry on below the tracks, so there's always a grid to place things on
		let y = rowToY(state.tracks, this.toRow(0)) - top;
		for (let row = this.toRow(0); y < height; row++) {
			const track = state.tracks[row];
			const isActive = this.blankRow === null ? track && track.id === this.activeTrack : row === this.blankRow;
			context.fillStyle = isActive && !this.isSingle ? "#21262a" : track ? "#1d2124" : "#191d20";
			context.fillRect(0, y, width, getHeight(track) - LANE_GAP);
			y += getHeight(track);
		}
		if (this.countsBeats) this.drawBands(context, width, height);
		this.drawGrid(context, ticks, width, height);
		const lanes = new Map(state.tracks.map((track, i) => [track.id, { track: track, y: rowToY(state.tracks, i) - top, height: getHeight(track) - LANE_GAP, clipHeight: getClipHeight(track) - LANE_GAP }]));
		for (const clip of this.getClips()) {
			const lane = lanes.get(clip.track);
			if (lane.y > height || lane.y + lane.height < 0) continue;
			this.drawClip(context, clip, lane);
		}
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
				context.fillStyle = `rgba(255, 255, 255, ${this.isRangeActive ? 0.25 : 0.08})`;
				context.fillRect(left, y, right - left, laneHeight);
				context.fillStyle = `rgba(255, 255, 255, ${this.isRangeActive ? 0.8 : 0.35})`;
				context.fillRect(left, y, 1, laneHeight);
				context.fillRect(Math.max(left, right - 1), y, 1, laneHeight);
			}
		}
		context.fillStyle = "rgba(255, 255, 255, 0.14)";
		for (const { row, start, duration } of this.preview) {
			context.fillRect(this.toX(start), rowToY(state.tracks, row) - top, duration / this.zoom, getHeight(state.tracks[row]) - LANE_GAP);
		}
		if (this.snapLine !== null) {
			context.fillStyle = "#dde2e5";
			context.fillRect(Math.round(this.toX(this.snapLine)), 0, 1, height);
		}
		this.drawPlayhead();
	}

	// Including the one being recorded, unless its track was deleted
	getClips() {
		const { tracks, clips } = this.project.state;
		return this.recording && findById(tracks, this.recording.clip.track) ? [...clips, this.recording.clip] : clips;
	}

	// Works for parts of layers too. There's no buffer while it's being recorded, or if the file is missing
	getAudio(clip) {
		if (this.recording && clip.id === null) return this.recording;
		const { name, files } = findById(this.project.state.groups, clip.group);
		const { buffer, peaks } = this.library.get(files.audio);
		return { name: name, buffer: buffer, sampleRate: buffer ? buffer.sampleRate : 1, peaks: peaks, isMissing: this.library.isMissing(files.audio) };
	}

	isPartMissing(kind, part) {
		if (this.recording && part.id === null) return false;
		return this.library.isMissing(findById(this.project.state.groups, part.group).files[kind]);
	}

	getTiers(part) {
		return this.library.get(findById(this.project.state.groups, part.group).files.transcript).tiers;
	}

	// Every other group of bars is lighter, like FL Studio
	drawBands(context, width, height) {
		const band = getBand(this.project.state);
		if (band / this.zoom < 3) return; // Too thin to see, and there could be thousands
		context.fillStyle = "rgba(255, 255, 255, 0.045)";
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
			const strength = ticks.step < bar - 1e-9 && bar !== Infinity && isBar(i * small) ? 0.24 : isLabelled ? 0.11 : 0.04;
			context.fillStyle = `rgba(255, 255, 255, ${strength})`;
			context.fillRect(Math.round(this.toX(i * small)), 0, 1, height);
		}
	}

	setLimits() {
		// If everything was visible, keep it that way when the panel is resized
		const isResized = this.width !== this.lastWidth;
		this.zoom = this.limitZoom(isResized && this.showsAll ? Infinity : this.zoom);
		this.lastWidth = this.width;
		this.showsAll = this.zoom * this.width > this.length - 1e-6;
		this.scroll = Math.max(0, Math.min(this.length - this.width * this.zoom, this.scroll));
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
		const last = Math.min(this.length, this.toTime(this.width));
		for (let i = Math.floor(this.scroll / step); i * step <= last; i++) {
			times.push(i * step);
		}
		return { times: times, step: step, parts: parts, digits: Math.max(0, -Math.floor(Math.log10(step) + 1e-9)) };
	}

	drawRuler(ticks) {
		this.ruler.style.width = `${this.lanes.clientWidth}px`;
		const { context, width, height } = setSize(this.ruler);
		context.fillStyle = "#24292d";
		context.fillRect(0, 0, width, height);
		if (this.range) {
			context.fillStyle = this.isLooping ? "#8a5a2c" : "#4d5860";
			context.fillRect(this.toX(this.range.start), 0, Math.max(1, (this.range.end - this.range.start) / this.zoom), height);
		}
		for (const time of ticks.times) {
			const x = Math.round(this.toX(time));
			const isInRange = this.range && time >= this.range.start && time < this.range.end;
			context.fillStyle = isInRange ? "#aab4ba" : "#5b666e";
			context.fillRect(x, height - 7, 1, 7);
			context.fillStyle = isInRange ? "#ffffff" : "#98a3aa";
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

	drawClip(context, clip, lane) {
		const { track, y, clipHeight } = lane;
		const start = this.toX(clip.start);
		const end = this.toX(clipEnd(clip));
		if (end < 0 || start > this.width) return;
		const colors = TRACK_COLORS[track.color];
		const layers = this.getLayers(clip);
		// A missing video only matters if there's nothing else to use, but its layer still shows it
		const main = KINDS.find((kind) => layers.some((layer) => layer.kind === kind));
		const isMissing = layers.some((layer) => layer.kind === main && layer.parts.some((part) => this.isPartMissing(main, part)));
		const isSelected = this.selection.has(clip.id);
		const left = Math.max(0, start);
		const right = Math.min(this.width, end);
		const width = Math.max(1, right - left);
		const alpha = isSilenced(this.project.state, track) ? 0.4 : 1;
		context.globalAlpha = alpha;
		context.fillStyle = isMissing ? (isSelected ? "#74333a" : "#4a2226") : (isSelected ? colors.selected : colors.background);
		context.fillRect(left, y, width, clipHeight);
		context.fillStyle = isSelected ? "#ffffff" : colors.color;
		context.fillRect(left, y, width, this.nameHeight);
		for (const row of this.getRows(clip, y, clipHeight)) {
			this.drawRow(context, clip, row, colors.color);
		}
		if (width > 14 && !this.isSingle) {
			const hasArrow = this.hasArrow(clip);
			context.save();
			context.beginPath();
			context.rect(left, y, width - 4, NAME_HEIGHT);
			context.clip();
			context.fillStyle = "#101214";
			if (hasArrow) this.drawArrow(context, left + ARROW_SPACE / 2 + 2, y + NAME_HEIGHT / 2, clip.isOpen);
			// Keep the name visible while any of the clip is
			context.fillText(isMissing ? `Missing: ${this.getName(clip)}` : this.getName(clip), left + (hasArrow ? ARROW_SPACE : 5), y + NAME_HEIGHT / 2);
			context.restore();
		}
		// A dark line at the start separates clips which touch
		context.fillStyle = "#15181b";
		if (width > 3) context.fillRect(start, y, 1, clipHeight);
		if (clip.isOpen) this.drawLayers(context, clip, layers, colors, y + clipHeight + LANE_GAP, alpha);
		context.globalAlpha = 1;
	}

	drawArrow(context, x, y, isOpen) {
		context.beginPath();
		for (const [along, across] of [[-2.5, -4], [2.5, 0], [-2.5, 4]]) {
			context.lineTo(x + (isOpen ? across : along), y + (isOpen ? along : across));
		}
		context.fill();
	}

	// A waveform, a transcript, or both together
	drawRow(context, clip, { audio, transcript, top, height }, color) {
		const toEnds = (part) => ({ part: part, left: Math.max(0, this.toX(part.start)), right: Math.min(this.width, this.toX(clipEnd(part))) });
		const getVisible = (layer) => layer ? layer.parts.map(toEnds).filter(({ left, right }) => right > left) : [];
		const rows = getVisible(transcript).flatMap(({ part, left, right }) => this.getTierRows(this.getTiers(part), top, height, !audio)
			.map((row) => ({ ...row, labels: this.getLabels(part, row.labels, left, right) })));
		this.drawLabelBoxes(context, rows, top, height);
		const margin = rows.length > 0 ? TIER_HEIGHT : 0; // On both sides, to keep it in the middle
		for (const { part, left, right } of getVisible(audio)) {
			if (!this.getAudio(part).isMissing) this.drawWave(context, part, combineMix(clip, part).volume, color, left, right, top + margin, height - margin * 2);
		}
		this.drawLabels(context, rows, top, height);
	}

	// Each layer of an open clip has its own row underneath, where its parts look like smaller clips with no name
	drawLayers(context, clip, layers, colors, top, alpha) {
		const hasSeveral = getClipGroups(clip).size > 1;
		layers.forEach((layer, i) => {
			const y = top + i * LAYER_HEIGHT;
			const height = LAYER_HEIGHT - LANE_GAP;
			layer.parts.forEach((part, index) => {
				const left = Math.max(0, this.toX(part.start));
				const right = Math.min(this.width, this.toX(clipEnd(part)));
				if (right <= left) return;
				const isSelected = this.layer !== null && this.layer.clip === clip.id && this.layer.layer === i && this.layer.index === index;
				const isMissing = this.isPartMissing(layer.kind, part);
				context.globalAlpha = alpha;
				context.fillStyle = isMissing ? "#4a2226" : isSelected ? colors.selected : colors.background;
				context.fillRect(left, y, right - left, height);
				const row = { audio: null, transcript: null, [layer.kind]: { ...layer, parts: [part] }, top: y, height: height };
				this.drawRow(context, clip, row, colors.color);
				// Videos have nothing else to show
				if ((layer.kind === "video" || (hasSeveral && layer.kind === "audio")) && right - left > 14) {
					context.save();
					context.beginPath();
					context.rect(left, y, right - left - 4, NAME_HEIGHT);
					context.clip();
					context.fillStyle = "rgba(255, 255, 255, 0.7)";
					const { files } = findById(this.project.state.groups, part.group);
					context.fillText(`${isMissing ? "Missing: " : ""}${removeExtension(this.library.get(files[layer.kind]).name)}`, left + 5, y + NAME_HEIGHT / 2);
					context.restore();
				}
				context.fillStyle = "#15181b";
				if (right - left > 3) context.fillRect(this.toX(part.start), y, 1, height);
			});
		});
	}

	// The labels in view, as { from, to, label } in pixels. When zoomed out, those which would share a pixel are skipped.
	// "startsHere" and "endsHere" are false where the clip or the window cuts one off
	getLabels(clip, labels, left, right) {
		const toX = (time) => this.toX(fromRecordingTime(clip, time));
		// Reversed clips go through their labels from right to left
		const [first, last] = (clip.reversed ? [right, left] : [left, right]).map((x) => toRecordingTime(clip, this.toTime(x)));
		const visible = [];
		let drawnTo = null;
		for (let i = findFirstLabel(labels, first); i < labels.length && labels[i].start < last; i++) {
			const [start, end] = [toX(labels[i].start), toX(labels[i].end)].sort((a, b) => a - b);
			const from = Math.max(left, start);
			const to = Math.min(right, end);
			const edge = clip.reversed ? from : to;
			if (to <= from || (drawnTo !== null && Math.abs(edge - drawnTo) < 1)) continue;
			drawnTo = edge;
			visible.push({ from: from, to: to, label: labels[i].label, startsHere: start >= left, endsHere: end <= right });
		}
		return visible;
	}

	// The transcript wraps around the waveform, so each word is one box with its sound inside: words along the top,
	// phonemes along the bottom, and lines through the waveform joining them. This part goes behind the waveform
	drawLabelBoxes(context, rows, top, height) {
		for (const { labels, y, height: rowHeight } of rows) {
			for (const { from, to } of labels) {
				const width = Math.max(1, to - from);
				if (y === top) {
					context.fillStyle = "rgba(255, 255, 255, 0.07)";
					context.fillRect(from, top, width, height);
				}
				context.fillStyle = "rgba(255, 255, 255, 0.1)";
				context.fillRect(from, y, width, rowHeight);
			}
		}
	}

	// This part goes in front. Text is only drawn where it fits, and lines where they wouldn't hide the waveform
	drawLabels(context, rows, top, height) {
		const lines = new Map(); // From pixels to { strength, lineTop }, as words and phonemes share some
		for (const { labels, y, height: rowHeight, lineTop } of rows) {
			for (const { from, to, label, startsHere, endsHere } of labels) {
				const size = to - from;
				if (size < SMALLEST_LABEL) continue;
				const strength = y === top ? 0.4 : 0.2;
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
			context.fillRect(x, lineTop, 1, top + height - lineTop);
		}
	}

	drawWave(context, clip, volume, color, left, right, top, height) {
		const { buffer, sampleRate, peaks } = this.getAudio(clip);
		const middle = top + height / 2;
		const size = height / 2 * gainFromDecibels(volume);
		const perPixel = this.zoom * sampleRate;
		const limit = (value) => Math.max(-height / 2, Math.min(height / 2, value * size));
		// Which sample is at x
		const toSample = (x) => toRecordingTime(clip, this.toTime(x)) * sampleRate;
		const [from, to] = clip.reversed ? [right, left] : [left, right];
		if (perPixel < 2 && buffer) {
			const samples = buffer.getChannelData(0);
			context.strokeStyle = color;
			context.beginPath();
			const shift = clip.reversed ? 1 : 0; // Played backwards, a sample starts where it used to end
			for (let i = Math.max(0, Math.floor(toSample(from)) - shift); i <= Math.min(samples.length - 1, Math.ceil(toSample(to))); i++) {
				const x = this.toX(fromRecordingTime(clip, (i + shift) / sampleRate));
				context.lineTo(Math.max(left, Math.min(right, x)), middle - limit(samples[i]));
			}
			context.stroke();
			return;
		}
		context.fillStyle = color;
		const first = Math.floor(left);
		for (let x = first; x < right; x++) {
			peaks.read(toSample(clip.reversed ? x + 1 : x), toSample(clip.reversed ? x : x + 1));
			const high = limit(peaks.high);
			context.fillRect(x, middle - high - 0.5, 1, high - limit(peaks.low) + 1);
		}
	}

	// Where the words are in a clip which has no sound, for the overview. It's null if there is some
	getWordBoxes(clip) {
		if (this.getLayers(clip).some((layer) => layer.kind === "audio")) return null;
		return this.getTranscripts(clip).filter(({ tiers }) => tiers.length > 0).flatMap(({ part, tiers }) => tiers[0].labels
			.filter((label) => label.end > part.offset && label.start < part.offset + part.duration)
			.map((label) => [label.start, label.end].map((time) => Math.max(part.start, Math.min(clipEnd(part), fromRecordingTime(part, time)))).sort((a, b) => a - b))
			.map(([start, end]) => ({ start: start, end: end })));
	}

	updateOverview() {
		const state = this.project.state;
		const rows = new Map(state.tracks.map((track, i) => [track.id, i]));
		this.overview.setClips(this.getClips().map((clip) => {
			const track = state.tracks[rows.get(clip.track)];
			const isRecording = this.recording && clip === this.recording.clip;
			const sounds = (isRecording ? [{ ...clip, volume: 0 }] : getSound(state, clip)).map((part) => ({ part: part, audio: this.getAudio(part), volume: gainFromDecibels(combineMix(clip, part).volume) }));
			return Object.assign({ start: clip.start, length: clip.duration, row: rows.get(clip.track), boxes: this.getWordBoxes(clip), getPeak: function(from, to) {
				let loudest = 0;
				for (const { part, audio: { sampleRate, peaks }, volume } of sounds) {
					const start = Math.max(part.start, clip.start + from * clip.duration);
					const end = Math.min(clipEnd(part), clip.start + to * clip.duration);
					if (start >= end) continue;
					const [first, last] = (part.reversed ? [end, start] : [start, end]).map((time) => toRecordingTime(part, time));
					peaks.read(first * sampleRate, last * sampleRate);
					loudest = Math.max(loudest, Math.max(peaks.high, -peaks.low) * volume);
				}
				return loudest;
			} }, { color: TRACK_COLORS[track.color].color, background: TRACK_COLORS[track.color].background });
		}), state.tracks.length);
	}

	// The playhead is an element on top, so playing doesn't redraw the clips
	drawPlayhead() {
		if (this.overviewChanged) this.updateOverview();
		this.overviewChanged = false;
		this.overview.draw(this.scroll, this.width * this.zoom, this.length, this.playhead);
		const x = Math.round(this.toX(this.playhead));
		for (const id of ["playheadLine", "playheadTop"]) {
			const element = document.getElementById(id);
			element.hidden = x < 0 || x > this.width;
			element.style.transform = `translateX(${x}px)`;
		}
	}
}
