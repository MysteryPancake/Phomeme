// Draws the ruler, tracks and clips, and converts between the screen and the project.
// There's one canvas the size of what's visible, and only the clips in view are drawn, so long projects stay fast

import { clipEnd, findById, getEnd, removeExtension, TRACK_COLORS } from "./Clips.js";
import { gainFromDecibels, isSilenced } from "./Engine.js";
import { Overview } from "./Overview.js";

export const TRACK_HEIGHT = 116; // The style sheet uses the same number for the track headers
const LANE_HEIGHT = TRACK_HEIGHT - 1; // Leaves a gap between tracks
const NAME_HEIGHT = 17;
const EDGE_REACH = 7; // How close to an edge counts as grabbing it
const EMPTY_LENGTH = 30; // Seconds shown before there are any clips
const SMALLEST_ZOOM = 0.1 / 44100; // Seconds per pixel
const FONT = "11px \"Segoe UI Variable Text\", \"Segoe UI\", system-ui, sans-serif";
// Seconds, and how many parts the grid divides them into
const LONG_STEPS = [[30, 6], [60, 6], [120, 4], [300, 5], [600, 5], [1200, 4], [1800, 6], [3600, 6]];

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
		playhead: 0,
		range: null, // The selected time: { start, end }
		isLooping: false,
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
		this.centresPlayhead = false; // The option, which only matters while playing or recording
		this.isCentring = false; // If it's happening now. Scrolling away pauses it
		this.box = null; // While selecting: { start, end } in seconds, { top, bottom } in pixels from the first track
		this.preview = []; // Where dragged files would land: { row, start, duration }
		this.snapLine = null;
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
		this.box = null;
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
		return end === 0 ? EMPTY_LENGTH : end + Math.max(1, end * 0.1);
	}

	// The timeline grows to fit the clips, but never gets shorter by itself, or moving clips earlier would zoom in.
	// Only showAll does that
	get length() {
		this.lastLength = Math.max(this.lastLength, this.usedLength, this.range ? this.range.end : 0);
		// A recording adds a whole page at a time, so there's room to scroll along with it
		// Centring needs half a page after the playhead, so it adds one sooner
		const page = this.width * this.zoom;
		if (this.recording && clipEnd(this.recording.clip) + (this.centresPlayhead ? page / 2 : 0) >= this.lastLength) this.lastLength = clipEnd(this.recording.clip) + page;
		return this.lastLength;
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
		return Math.floor((y + this.scroller.scrollTop) / TRACK_HEIGHT);
	}

	// Which clip is at a point, and which part of it
	findClip(x, y) {
		const track = this.project.state.tracks[this.toRow(y)];
		if (!track) return null;
		const clips = this.project.state.clips;
		for (let i = clips.length - 1; i >= 0; i--) {
			const clip = clips[i];
			if (clip.track !== track.id) continue;
			const start = this.toX(clip.start);
			const end = this.toX(clipEnd(clip));
			if (x < start - 2 || x > end + 2) continue;
			const reach = Math.min(EDGE_REACH, (end - start) / 4); // Leaves the middle of small clips free
			return { clip: clip, part: x < start + reach ? "start" : x > end - reach ? "end" : "body" };
		}
		return null;
	}

	limitZoom(zoom) {
		return Math.min(this.length / this.width, Math.max(SMALLEST_ZOOM, zoom));
	}

	// The view can't go outside the timeline, so zooming out stops once everything is visible
	setView(scroll, zoom) {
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
		// There's always an empty row at the end, to drag things onto
		this.lanesColumn.style.height = `${(state.tracks.length + 1) * TRACK_HEIGHT}px`;
		this.lanes.parentElement.style.height = `${this.scroller.clientHeight}px`;
		this.setLimits();
		const ticks = this.getTicks();
		this.drawRuler(ticks);
		const { context, width, height } = setSize(this.lanes);
		context.fillStyle = "#2b3135"; // The lines between tracks
		context.fillRect(0, 0, width, height);
		const top = this.scroller.scrollTop;
		// Empty rows carry on below the tracks, so there's always a grid to place things on
		for (let row = Math.floor(top / TRACK_HEIGHT); row * TRACK_HEIGHT - top < height; row++) {
			const track = state.tracks[row];
			context.fillStyle = !track ? "#191d20" : track.id === this.activeTrack ? "#21262a" : "#1d2124";
			context.fillRect(0, row * TRACK_HEIGHT - top, width, LANE_HEIGHT);
		}
		this.drawGrid(context, ticks, width, height);
		const rows = new Map(state.tracks.map((track, i) => [track.id, i]));
		for (const clip of this.getClips()) {
			const row = rows.get(clip.track);
			const y = row * TRACK_HEIGHT - top;
			if (y > height || y + TRACK_HEIGHT < 0) continue;
			this.drawClip(context, clip, state.tracks[row], y);
		}
		if (this.gap) {
			context.fillStyle = "rgba(255, 255, 255, 0.2)";
			context.fillRect(this.toX(this.gap.start), rows.get(this.gap.track) * TRACK_HEIGHT - top, (this.gap.end - this.gap.start) / this.zoom, LANE_HEIGHT);
		}
		if (this.range) {
			const left = Math.round(this.toX(this.range.start));
			const right = Math.round(this.toX(this.range.end));
			context.fillStyle = "rgba(255, 255, 255, 0.07)";
			context.fillRect(left, 0, right - left, height);
			context.fillStyle = "rgba(255, 255, 255, 0.35)";
			context.fillRect(left, 0, 1, height);
			context.fillRect(right - 1, 0, 1, height);
		}
		context.fillStyle = "rgba(255, 255, 255, 0.14)";
		for (const { row, start, duration } of this.preview) {
			context.fillRect(this.toX(start), row * TRACK_HEIGHT - top, duration / this.zoom, LANE_HEIGHT);
		}
		if (this.box) context.fillRect(this.toX(this.box.start), this.box.top - top, (this.box.end - this.box.start) / this.zoom, this.box.bottom - this.box.top);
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

	// There's no buffer while it's being recorded, or if the file is missing
	getAudio(clip) {
		if (this.recording && clip === this.recording.clip) return this.recording;
		const group = findById(this.project.state.groups, clip.group);
		const { buffer, peaks } = this.library.get(group.audio);
		return { name: group.name, buffer: buffer, sampleRate: buffer ? buffer.sampleRate : 1, peaks: peaks, isMissing: !buffer };
	}

	// Bright lines are where the ruler has labels
	drawGrid(context, ticks, width, height) {
		const small = ticks.step / ticks.parts;
		for (let i = Math.floor(this.scroll / small); i * small <= this.toTime(width); i++) {
			context.fillStyle = i % ticks.parts === 0 ? "rgba(255, 255, 255, 0.11)" : "rgba(255, 255, 255, 0.04)";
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

	// Finds round times which leave enough room for their labels
	getTicks() {
		const smallest = 80 * this.zoom;
		const power = Math.pow(10, Math.floor(Math.log10(smallest)));
		const short = [[1, 5], [2, 4], [5, 5], [10, 5]].map(([size, parts]) => [size * power, parts]);
		const [step, parts] = (smallest <= 20 ? short : LONG_STEPS).find(([size]) => size >= smallest) || [Math.ceil(smallest / 3600) * 3600, 4];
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
			// Round first, or 59.99 could be shown as 0:60
			const rounded = parseFloat(time.toFixed(ticks.digits));
			const minutes = Math.floor(rounded / 60);
			const seconds = (rounded - minutes * 60).toFixed(ticks.digits).padStart(ticks.digits ? ticks.digits + 3 : 2, "0");
			const isInRange = this.range && time >= this.range.start && time < this.range.end;
			context.fillStyle = isInRange ? "#aab4ba" : "#5b666e";
			context.fillRect(x, height - 7, 1, 7);
			context.fillStyle = isInRange ? "#ffffff" : "#98a3aa";
			context.fillText(`${minutes}:${seconds}`, x + 5, height / 2);
		}
	}

	drawClip(context, clip, track, y) {
		const start = this.toX(clip.start);
		const end = this.toX(clipEnd(clip));
		if (end < 0 || start > this.width) return;
		const colors = TRACK_COLORS[track.color];
		const { name, isMissing } = this.getAudio(clip);
		const isSelected = this.selection.has(clip.id);
		const left = Math.max(0, start);
		const right = Math.min(this.width, end);
		const width = Math.max(1, right - left);
		context.globalAlpha = isSilenced(this.project.state, track) ? 0.4 : 1;
		context.fillStyle = isMissing ? (isSelected ? "#74333a" : "#4a2226") : (isSelected ? colors.selected : colors.background);
		context.fillRect(left, y, width, LANE_HEIGHT);
		context.fillStyle = isSelected ? "#ffffff" : colors.color;
		context.fillRect(left, y, width, NAME_HEIGHT);
		if (!isMissing) this.drawWave(context, clip, colors.color, left, right, y + NAME_HEIGHT, LANE_HEIGHT - NAME_HEIGHT);
		if (width > 14) {
			context.save();
			context.beginPath();
			context.rect(left, y, width - 4, NAME_HEIGHT);
			context.clip();
			context.fillStyle = "#101214";
			// Keep the name visible while any of the clip is
			context.fillText(isMissing ? `Missing: ${name}` : removeExtension(name), left + 5, y + NAME_HEIGHT / 2);
			context.restore();
		}
		// A dark line at the start separates clips which touch
		context.fillStyle = "#15181b";
		if (width > 3) context.fillRect(start, y, 1, LANE_HEIGHT);
		context.globalAlpha = 1;
	}

	drawWave(context, clip, color, left, right, top, height) {
		const { buffer, sampleRate, peaks } = this.getAudio(clip);
		const middle = top + height / 2;
		const size = height / 2 * gainFromDecibels(clip.volume);
		const perPixel = this.zoom * sampleRate;
		const limit = (value) => Math.max(-height / 2, Math.min(height / 2, value * size));
		// Which sample is at x
		const toSample = (x) => (this.toTime(x) - clip.start + clip.offset) * sampleRate;
		if (perPixel < 2 && buffer) {
			const samples = buffer.getChannelData(0);
			context.strokeStyle = color;
			context.beginPath();
			for (let i = Math.max(0, Math.floor(toSample(left))); i <= Math.min(samples.length - 1, Math.ceil(toSample(right))); i++) {
				const x = this.toX(i / sampleRate - clip.offset + clip.start);
				context.lineTo(Math.max(left, Math.min(right, x)), middle - limit(samples[i]));
			}
			context.stroke();
			return;
		}
		context.fillStyle = color;
		const first = Math.floor(left);
		for (let x = first; x < right; x++) {
			peaks.read(toSample(x), toSample(x + 1));
			const high = limit(peaks.high);
			context.fillRect(x, middle - high - 0.5, 1, high - limit(peaks.low) + 1);
		}
	}

	updateOverview() {
		const state = this.project.state;
		const rows = new Map(state.tracks.map((track, i) => [track.id, i]));
		this.overview.setClips(this.getClips().map((clip) => {
			const track = state.tracks[rows.get(clip.track)];
			const { sampleRate, peaks } = this.getAudio(clip);
			const volume = gainFromDecibels(clip.volume);
			return Object.assign({ start: clip.start, length: clip.duration, row: rows.get(clip.track), getPeak: function(from, to) {
				peaks.read((clip.offset + from * clip.duration) * sampleRate, (clip.offset + to * clip.duration) * sampleRate);
				return Math.max(peaks.high, -peaks.low) * volume;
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
