// The audio engine owns the clock. Video follows the same playhead as the timeline, even when paused.
// Pictures are decoded before they're needed and drawn on a canvas, see FrameCache.js. Anything that can't read uses a video element, which
// has to seek at every cut, so it can miss short clips.
// Several tracks can have a picture at once, so it's a grid like a contact sheet. Each track has its own cell, see VideoCell.js

import { pixelRatio } from "./UiScale.js";
import { clipEnd, findById, getStretch, toRecordingTime } from "./Clips.js";
import { isSilenced } from "./Engine.js";
import { FrameCache } from "./FrameCache.js";
import { ImageCache } from "./Image.js";
import { getClipFiles } from "./Recordings.js";
import { getSource, VideoCell } from "./VideoCell.js";
import { loadText, saveText } from "./Storage.js";

const AHEAD = 2; // Seconds of pictures to decode in advance
const BEHIND = 0.5; // Seconds to also decode before the playhead while paused, for dragging it backwards
const OPEN_AHEAD = 10; // Seconds to look for videos which haven't been opened, as links take a while
const LOOK_EVERY = 0.1; // Seconds of playing between looking ahead
const SIZE_STEP = { width: 320, height: 180 }; // Resizing the panel slightly shouldn't decode everything again
const LARGEST = { width: 1280, height: 720 }; // Bigger pictures would fill the memory too quickly
const USUAL_ASPECT = 16 / 9; // Until there's a picture

// Which tracks have a cell. Overlapping clips on one track are usually a crossfade, so it only shows the last one drawn
export const VIDEO_MODES = [
	{ id: "playing", name: "All tracks", icon: "video-playing" }, // Only those with a picture at the playhead
	{ id: "tracks", name: "Split tracks", icon: "video-tracks" }, // Every track with any videos, which stay in the same place
	{ id: "selected", name: "Current track", icon: "video-selected" }
];
const USUAL_MODE = "playing";

// Videos and images are both pictures. If something has both, the video is shown
function getPictureFile({ video, image }) {
	return video || image;
}

// The tracks which could have a picture at some point, from top to bottom
export function getVideoTracks(state, mode, activeTrack) {
	if (mode === "selected") return state.tracks.filter(({ id }) => id === activeTrack);
	const groups = new Map(state.groups.map(({ id, files }) => [id, files]));
	const tracks = new Set(state.clips.filter((clip) => getPictureFile(clip.kind ? { [clip.kind]: groups.get(clip.group)[clip.kind] } : groups.get(clip.group))).map(({ track }) => track));
	return state.tracks.filter(({ id }) => tracks.has(id));
}

// What a track shows at a time, or null. The last clip drawn is on top
export function getPicture(state, library, track, time) {
	if (isSilenced(state, track)) return null;
	let picture = null;
	for (const clip of state.clips) {
		if (clip.track !== track.id || time < clip.start || time >= clipEnd(clip)) continue;
		const id = getPictureFile(getClipFiles(state, clip));
		if (!id) continue;
		const file = library.get(id);
		const position = toRecordingTime(clip, time);
		if (file.kind !== "image" && file.duration && (clip.reversed ? position > file.duration : position >= file.duration)) continue;
		picture = { file, time: position, reversed: Boolean(clip.reversed), speed: 1 / getStretch(clip), origin: clip.start - clip.offset * getStretch(clip) };
	}
	return picture;
}

// Every picture a track shows between two times, in order, as { file, from, to, start, speed }. "from" and "to" are times in the recording, where
// reversed ones go backwards, and "start" is when it begins in the session
export function getPictures(state, library, track, from, to) {
	const clips = state.clips.filter((clip) => clip.track === track.id && clip.start < to && clipEnd(clip) > from);
	const nearby = { ...state, clips: clips };
	const cuts = new Set([from, to]);
	for (const clip of clips) for (const time of [clip.start, clipEnd(clip)]) if (time > from && time < to) cuts.add(time);
	const times = [...cuts].sort((a, b) => a - b);
	const pictures = [];
	for (let i = 0; i + 1 < times.length; i++) {
		const [start, end] = [times[i], times[i + 1]];
		const last = Math.max(start, end - 0.001); // The end is already the next one
		const first = getPicture(nearby, library, track, start);
		const picture = first || getPicture(nearby, library, track, last); // Reversed clips can begin after the end of the video
		if (!picture) continue;
		const length = (last - start) * picture.speed * (picture.reversed ? -1 : 1);
		pictures.push({ file: picture.file, from: first ? picture.time : picture.time - length, to: first ? picture.time + length : picture.time, start: start, speed: picture.speed });
	}
	return pictures;
}

// Where each cell of a grid goes, as fractions of its width and height. It has whichever number of columns makes the pictures biggest.
// If the last row isn't full, it's in the middle
export function getGrid(count, width, height, aspect = USUAL_ASPECT) {
	let [columns, best] = [1, 0];
	for (let i = 1; i <= count; i++) {
		const size = Math.min(width / i / aspect, height / Math.ceil(count / i));
		if (size > best * 1.001) [columns, best] = [i, size];
	}
	const rows = Math.ceil(count / columns);
	return Array.from({ length: count }, (_, i) => {
		const row = Math.floor(i / columns);
		const empty = row === rows - 1 ? rows * columns - count : 0;
		return { left: (i % columns + empty / 2) / columns, top: row / rows, width: 1 / columns, height: 1 / rows };
	});
}

export class VideoPanel {
	// The test page turns off decoding ahead, to compare them. Storage remembers the mode
	constructor(studio, panel, { decodesAhead = "VideoDecoder" in window, storage = null, key = "" } = {}) {
		Object.assign(this, { studio, decodesAhead, storage, key });
		this.cells = new Map(); // By track. They're kept while hidden, as tracks often have short gaps
		this.visible = false;
		this.cache = null;
		this.images = null; // An ImageCache, once there are any
		this.imageSize = LARGEST;
		this.lookedFrom = null;
		this.size = { width: 0, height: 0 }; // Of the panel
		this.largest = { width: 0, height: 0 }; // Of any size it's had, or making it smaller and bigger again would decode everything twice
		this.aspect = USUAL_ASPECT;
		this.mode = USUAL_MODE;
		const mode = loadText(key, storage);
		if (VIDEO_MODES.some(({ id }) => id === mode)) this.mode = mode;
		this.sheet = document.createElement("div");
		this.sheet.className = "sheet";
		this.message = document.createElement("span");
		panel.append(this.sheet, this.message, this.createButtons());
		// A closed panel or one behind another tab shouldn't fetch anything
		new ResizeObserver(([entry]) => {
			const { width, height } = entry.contentRect;
			this.visible = width > 0 && height > 0;
			this.size = { width, height };
			for (const side of ["width", "height"]) this.largest[side] = Math.max(this.largest[side], this.size[side] * pixelRatio());
			this.update();
		}).observe(panel);
	}

	/* Which tracks it shows */

	createButtons() {
		const group = document.createElement("div");
		group.className = "videoModes";
		group.setAttribute("role", "group");
		group.setAttribute("aria-label", "Videos shown");
		this.buttons = VIDEO_MODES.map(({ id, name, icon }) => {
			const button = document.createElement("button");
			button.className = "icon";
			button.title = name;
			button.setAttribute("aria-label", name);
			const picture = document.createElement("span");
			picture.className = `picture ${icon}`;
			button.append(picture);
			button.addEventListener("click", () => this.setMode(id));
			group.append(button);
			return button;
		});
		this.showMode();
		return group;
	}

	showMode() {
		VIDEO_MODES.forEach(({ id }, i) => this.buttons[i].setAttribute("aria-pressed", id === this.mode));
	}

	setMode(mode) {
		this.mode = mode;
		this.showMode();
		this.lookedFrom = null;
		this.update();
		saveText(this.key, mode, this.storage);
	}

	reset() {
		this.setMode(USUAL_MODE);
	}

	getModeItems() {
		return VIDEO_MODES.map(({ id, name }) => ({ label: name, checked: id === this.mode, action: () => this.setMode(id) }));
	}

	// For the View menu
	getModeItem() {
		return { label: "Videos shown", submenu: this.getModeItems() };
	}

	get tracks() {
		const { project, view } = this.studio;
		return getVideoTracks(project.state, this.mode, view.blankRow == null ? view.activeTrack : null);
	}

	/* Showing them */

	// When to show the pictures from
	get time() {
		return this.studio.view.playhead;
	}

	// If the last picture of a video stays after it ends
	get holdsEnd() {
		return false;
	}

	// Frees everything while it can't be seen
	release() {
		for (const cell of this.cells.values()) cell.remove();
		this.cells.clear();
		if (this.cache) this.cache.close();
		this.cache = null;
		if (this.images) this.images.close();
		this.images = null;
		this.lookedFrom = null;
	}

	update() {
		if (!this.visible) return this.release();
		if (this.decodesAhead) this.lookAhead();
		this.draw();
	}

	getImage(file) {
		this.images ??= new ImageCache(this.imageSize, () => this.draw());
		return this.images.get(file.blob);
	}

	// Many videos at once have to be smaller to fit in memory. It depends on how many there could be instead of how many there are now, as
	// changing it while playing would decode everything again
	prepareCache(count) {
		this.cache ??= new FrameCache({
			onVideo: () => {
				this.lookedFrom = null;
				this.update();
			},
			onPicture: () => {
				if ([...this.cells.values()].some(({ isWaiting }) => isWaiting)) this.draw();
			}
		});
		const [width, height] = ["width", "height"].map((side) => {
			const most = LARGEST[side] / Math.sqrt(Math.max(1, count));
			return Math.min(LARGEST[side], Math.ceil(Math.min(most, this.largest[side]) / SIZE_STEP[side]) * SIZE_STEP[side]);
		});
		this.cache.setSize(width, height);
		this.cache.setStreams(count);
	}

	// Asks for the pictures which will be on screen soon
	lookAhead() {
		const { project, library, engine } = this.studio;
		const { state } = project;
		const now = this.time;
		const { playing } = engine;
		if (this.cache && playing && this.lookedFrom !== null && now >= this.lookedFrom && now < this.lookedFrom + LOOK_EVERY) return;
		this.lookedFrom = now;
		const { tracks } = this;
		this.prepareCache(tracks.length);
		// Each also has "wait", which is how long until it starts
		const find = (from, to, wait) => tracks.flatMap((track) => getPictures(state, library, track, from, to)).map((picture) => ({ ...picture, wait: wait + picture.start - from }));
		const getSoon = (length) => {
			const end = now + length;
			const part = playing && playing.part;
			if (!part || !part.repeats || now >= part.end || end <= part.end) return find(now, end, 0);
			// It goes back to the start of the loop
			return [...find(now, part.end, 0), ...find(part.start, Math.min(part.end, part.start + end - part.end), part.end - now)];
		};
		for (const { file } of getSoon(OPEN_AHEAD)) {
			if (file.status !== "ready") continue;
			if (file.kind === "image") this.getImage(file);
			else this.cache.open(getSource(file));
		}
		const pictures = getSoon(AHEAD);
		if (!playing && now > 0) pictures.push(...find(Math.max(0, now - BEHIND), now, AHEAD));
		const frames = [];
		for (const { file, from, to, wait, speed } of pictures) {
			if (file.status !== "ready" || file.kind === "image") continue;
			const video = this.cache.open(getSource(file));
			if (video.status !== "ready") continue;
			for (const frame of this.cache.findFrames(video, from, to)) frames.push({ ...frame, wait: wait + Math.max(0, Math.abs(frame.time / 1e6 - from) / speed) });
		}
		// The soonest of every track first, or the first track would use all the room
		this.cache.want(frames.sort((a, b) => a.wait - b.wait));
	}

	getCell(id) {
		if (!this.cells.has(id)) this.cells.set(id, new VideoCell(this.sheet, () => this.update()));
		return this.cells.get(id);
	}

	draw() {
		const { project, library, engine } = this.studio;
		const { state } = project;
		const now = this.time;
		for (const [id, cell] of this.cells) {
			if (findById(state.tracks, id)) continue;
			cell.remove();
			this.cells.delete(id);
		}
		const shown = [];
		for (const track of this.tracks) {
			let picture = getPicture(state, library, track, now);
			if (picture && picture.file.kind === "image") {
				shown.push({ track, picture });
				continue;
			}
			const video = picture && picture.file.status === "ready" && this.cache ? this.cache.open(getSource(picture.file)) : null;
			const decoded = video && video.status !== "failed" ? video : null;
			const frame = decoded && decoded.status === "ready" ? this.cache.findFrame(decoded, picture.time) : null;
			// How long a video is can be unknown until it's opened
			if (picture && !this.holdsEnd && this.getCell(track.id).hasEnded(picture, frame)) picture = null;
			if (picture || this.mode === "tracks") shown.push({ track, picture, video: decoded, frame });
		}
		const used = new Set(shown.map(({ track }) => track.id));
		for (const [id, cell] of this.cells) if (!used.has(id)) cell.hide();
		for (const { track, picture, video, frame } of shown) {
			const cell = this.getCell(track.id);
			if (!picture) cell.showBlank(track.name);
			else if (picture.file.status !== "ready") cell.showMissing(picture.file.kind);
			else if (picture.file.kind === "image") cell.drawImage(this.getImage(picture.file));
			else if (video) cell.drawFrame(video, frame, frame && this.cache.get(frame));
			else cell.updateElement(picture, Boolean(engine.playing));
		}
		this.layOut(shown.map(({ track }) => this.getCell(track.id)));
		const message = shown.length === 0 ? "No picture at the playhead" : "";
		if (this.message.textContent !== message) this.message.textContent = message;
		this.message.hidden = !message;
	}

	layOut(cells) {
		const aspects = cells.map(({ aspect }) => aspect).filter(Boolean);
		if (aspects.length > 0) this.aspect = aspects.reduce((total, aspect) => total + aspect, 0) / aspects.length;
		getGrid(cells.length, this.size.width, this.size.height, this.aspect).forEach((place, i) => cells[i].place(place));
	}
}
