// The audio engine owns the clock. Video follows the same playhead as the timeline, even when paused.
// Pictures are decoded before they're needed and drawn on a canvas, see FrameCache.js. Anything that can't read uses a video element, which
// has to seek at every cut, so it can miss short clips

import { clipEnd, getStretch, toRecordingTime } from "./Clips.js";
import { isSilenced } from "./Engine.js";
import { FrameCache } from "./FrameCache.js";
import { getClipFiles } from "./Recordings.js";

const MAX_DRIFT = 0.08; // Seconds. Seeking on every frame can stop the browser showing any of them
const AHEAD = 2; // Seconds of pictures to decode in advance
const BEHIND = 0.5; // Seconds to also decode before the playhead while paused, for dragging it backwards
const OPEN_AHEAD = 10; // Seconds to look for videos which haven't been opened, as links take a while
const LOOK_EVERY = 0.1; // Seconds of playing between looking ahead
const SIZE_STEP = { width: 320, height: 180 }; // Resizing the panel slightly shouldn't decode everything again
const LARGEST = { width: 1280, height: 720 }; // Bigger pictures would fill the memory too quickly
const LOADING_DELAY = 300; // Milliseconds. Most seeks are quicker, and would make it flicker
const LOADING_EVENTS = ["loadstart", "loadeddata", "canplay", "seeking", "seeked", "waiting", "playing", "pause", "emptied", "error"];

// If a video element can't show its picture yet, or can't carry on playing. When paused, browsers can choose to stop loading early
export function isBuffering({ readyState, networkState, paused, seeking, ended, error }) {
	if (error || ended || readyState >= (paused ? HTMLMediaElement.HAVE_CURRENT_DATA : HTMLMediaElement.HAVE_FUTURE_DATA)) return false;
	return !paused || seeking || networkState === HTMLMediaElement.NETWORK_LOADING;
}

// The highest audible track with a picture wins. Within a track the last clip drawn is on top.
export function getPicture(state, library, time) {
	let picture = null;
	let best = state.tracks.length;
	for (const clip of state.clips) {
		if (time < clip.start || time >= clipEnd(clip)) continue;
		const index = state.tracks.findIndex((track) => track.id === clip.track);
		if (index < 0 || index > best || isSilenced(state, state.tracks[index])) continue;
		const { video } = getClipFiles(state, clip);
		if (!video) continue;
		const file = library.get(video);
		const position = toRecordingTime(clip, time);
		if (file.duration && (clip.reversed ? position > file.duration : position >= file.duration)) continue;
		picture = { file, time: position, reversed: Boolean(clip.reversed), speed: 1 / getStretch(clip), origin: clip.start - clip.offset * getStretch(clip) };
		best = index;
	}
	return picture;
}

// Every picture between two times, in order, as { file, from, to } where those are times in the recording. Reversed ones go backwards
export function getPictures(state, library, from, to) {
	const clips = state.clips.filter((clip) => clip.start < to && clipEnd(clip) > from);
	const nearby = { ...state, clips: clips };
	const cuts = new Set([from, to]);
	for (const clip of clips) for (const time of [clip.start, clipEnd(clip)]) if (time > from && time < to) cuts.add(time);
	const times = [...cuts].sort((a, b) => a - b);
	const pictures = [];
	for (let i = 0; i + 1 < times.length; i++) {
		const [start, end] = [times[i], times[i + 1]];
		const last = Math.max(start, end - 0.001); // The end is already the next one
		const first = getPicture(nearby, library, start);
		const picture = first || getPicture(nearby, library, last); // Reversed clips can begin after the end of the video
		if (!picture) continue;
		const length = (last - start) * picture.speed * (picture.reversed ? -1 : 1);
		pictures.push({ file: picture.file, from: first ? picture.time : picture.time - length, to: first ? picture.time + length : picture.time });
	}
	return pictures;
}

function getSource(file) {
	return file.blob || file.path;
}

export class VideoPanel {
	// The test page turns off decoding ahead, to compare them
	constructor(studio, panel, decodesAhead = "VideoDecoder" in window) {
		this.studio = studio;
		this.decodesAhead = decodesAhead;
		this.video = panel.querySelector("video");
		this.canvas = panel.querySelector("canvas");
		this.context = this.canvas.getContext("2d");
		this.message = panel.querySelector("span");
		this.loading = panel.querySelector(".loading");
		this.loadingTimer = null;
		for (const type of LOADING_EVENTS) this.video.addEventListener(type, () => this.updateLoading());
		this.visible = false;
		this.cache = null;
		this.lookedFrom = null;
		this.isWaiting = false; // For a picture to be decoded
		this.shown = null; // What's on the canvas, as { source, time, bitmap }, with the time of the picture in microseconds
		this.source = null; // What's in the video element
		this.video.muted = true;
		this.video.onloadedmetadata = () => this.update();
		this.video.onerror = () => this.show("Can't play this video");
		// A closed panel or one behind another tab shouldn't fetch anything
		new ResizeObserver(([entry]) => {
			const { width, height } = entry.contentRect;
			this.visible = width > 0 && height > 0;
			if (this.visible && this.decodesAhead) this.setSize(width * devicePixelRatio, height * devicePixelRatio);
			this.update();
		}).observe(panel);
	}

	setSize(width, height) {
		this.cache ??= new FrameCache({
			onVideo: () => {
				this.lookedFrom = null;
				this.update();
			},
			onPicture: () => {
				if (this.isWaiting) this.draw();
			}
		});
		this.cache.setSize(Math.min(LARGEST.width, Math.ceil(width / SIZE_STEP.width) * SIZE_STEP.width), Math.min(LARGEST.height, Math.ceil(height / SIZE_STEP.height) * SIZE_STEP.height));
	}

	// The wheel over the video while it's buffering
	updateLoading() {
		if (!this.isWaiting && (!this.source || this.video.hidden || !isBuffering(this.video))) {
			clearTimeout(this.loadingTimer);
			this.loadingTimer = null;
			this.loading.hidden = true;
		} else if (this.loadingTimer === null) {
			this.loadingTimer = setTimeout(() => {
				this.loading.hidden = false;
			}, LOADING_DELAY);
		}
	}

	setWaiting(isWaiting) {
		if (this.isWaiting === isWaiting) return;
		this.isWaiting = isWaiting;
		this.updateLoading();
	}

	// Shows a message, or the video element or canvas if it's empty
	show(message, element = this.video) {
		const isShown = (other) => !message && element === other;
		if (this.message.textContent === message && this.video.hidden === !isShown(this.video) && this.canvas.hidden === !isShown(this.canvas)) return;
		this.message.textContent = message;
		this.message.hidden = !message;
		this.video.hidden = !isShown(this.video);
		this.canvas.hidden = !isShown(this.canvas);
		if (this.canvas.hidden && this.shown) {
			this.shown = null; // Otherwise the old picture would flash the next time
			this.context.clearRect(0, 0, this.canvas.width, this.canvas.height);
		}
		this.updateLoading();
	}

	// Releases the video element
	clear() {
		if (!this.source) return;
		this.video.pause();
		this.video.removeAttribute("src");
		this.video.load();
		if (this.url) URL.revokeObjectURL(this.url);
		this.source = null;
		this.updateLoading();
	}

	// Frees everything while it can't be seen
	release() {
		this.clear();
		this.setWaiting(false);
		if (this.cache) this.cache.close();
		this.cache = null;
		this.lookedFrom = null;
	}

	update() {
		if (!this.visible) return this.release();
		if (this.cache) this.lookAhead();
		this.draw();
	}

	// Asks for the pictures which will be on screen soon
	lookAhead() {
		const { project, library, view, engine } = this.studio;
		const { state } = project;
		const now = view.playhead;
		const { playing } = engine;
		if (playing && this.lookedFrom !== null && now >= this.lookedFrom && now < this.lookedFrom + LOOK_EVERY) return;
		this.lookedFrom = now;
		const getSoon = (length) => {
			const end = now + length;
			const part = playing && playing.part;
			if (!part || !part.repeats || now >= part.end || end <= part.end) return getPictures(state, library, now, end);
			// It goes back to the start of the loop
			return [...getPictures(state, library, now, part.end), ...getPictures(state, library, part.start, Math.min(part.end, part.start + end - part.end))];
		};
		for (const { file } of getSoon(OPEN_AHEAD)) if (file.status === "ready") this.cache.open(getSource(file));
		const pictures = getSoon(AHEAD);
		if (!playing && now > 0) pictures.push(...getPictures(state, library, Math.max(0, now - BEHIND), now));
		const frames = [];
		for (const { file, from, to } of pictures) {
			if (file.status !== "ready") continue;
			const video = this.cache.open(getSource(file));
			if (video.status !== "ready") continue;
			frames.push(...this.cache.findFrames(video, from, to));
		}
		this.cache.want(frames);
	}

	draw() {
		const { project, library, view } = this.studio;
		const picture = getPicture(project.state, library, view.playhead);
		if (!picture || picture.file.status !== "ready") {
			this.clear();
			this.setWaiting(false);
			this.show(picture ? "Video file missing" : "No video at the playhead");
			return;
		}
		const video = this.cache && this.cache.open(getSource(picture.file));
		if (video && video.status !== "failed") {
			this.clear();
			this.drawFrame(video, picture);
		} else {
			this.setWaiting(false);
			this.updateElement(picture);
		}
	}

	// If it isn't ready, the last picture stays
	drawFrame(video, { time, reversed }) {
		const frame = video.status === "ready" ? this.cache.findFrame(video, time) : null;
		const end = frame && frame.group.isLast ? frame.group.end / 1e6 : Infinity;
		if (reversed ? time > end : time >= end) {
			this.setWaiting(false);
			this.show("No video at the playhead");
			return;
		}
		this.show("", this.canvas);
		const bitmap = frame && this.cache.get(frame);
		this.setWaiting(!bitmap);
		if (!bitmap || (this.shown && this.shown.bitmap === bitmap)) return;
		if (this.canvas.width !== bitmap.width || this.canvas.height !== bitmap.height) Object.assign(this.canvas, { width: bitmap.width, height: bitmap.height });
		this.context.drawImage(bitmap, 0, 0);
		this.shown = { source: video.source, time: frame.time, bitmap: bitmap };
	}

	updateElement(picture) {
		const { engine } = this.studio;
		const { file, time, reversed, speed } = picture;
		const video = this.video;
		const source = getSource(file);
		if (source !== this.source) {
			this.clear();
			this.source = source;
			this.failed = false;
			this.url = file.blob ? URL.createObjectURL(file.blob) : null;
			this.show("");
			video.src = this.url || file.path;
			return;
		}
		if (this.failed || video.error || !video.readyState) return;
		if (!video.videoWidth) return this.show("Can't play this video");
		if (reversed ? time > video.duration : time >= video.duration) {
			video.pause();
			this.show("No video at the playhead");
			return;
		}
		if (video.hidden) this.show("");

		// Browsers don't play backwards. Seek instead, finishing any pending seek before starting another.
		const playing = engine.playing && !reversed;
		if (!playing) video.pause();
		if (engine.playing && video.seeking) return;
		// A small jump within the same file can be an intentional cut, even inside the drift tolerance
		const continuous = playing && !video.paused && this.origin === picture.origin;
		this.origin = picture.origin;
		if (video.playbackRate !== speed) video.playbackRate = speed;
		if (Math.abs(time - video.currentTime) > (continuous ? MAX_DRIFT : 0.0001)) {
			video.currentTime = time;
		}
		if (playing && video.paused) {
			video.play().catch((error) => {
				if (error.name === "AbortError" || source !== this.source) return;
				this.failed = true;
				this.show("Can't play this video");
			});
		}
	}
}
