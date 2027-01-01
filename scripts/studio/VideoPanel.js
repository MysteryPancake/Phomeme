// The audio engine owns the clock. Video follows the same playhead as the timeline, even when paused.

import { clipEnd, toRecordingTime } from "./Clips.js";
import { isSilenced } from "./Engine.js";
import { getClipFiles } from "./Recordings.js";

const MAX_DRIFT = 0.08; // Seconds. Seeking on every frame can stop the browser showing any of them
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
		picture = { file, time: position, reversed: Boolean(clip.reversed), origin: clip.start - clip.offset };
		best = index;
	}
	return picture;
}

export class VideoPanel {
	constructor(studio, panel) {
		this.studio = studio;
		this.video = panel.querySelector("video");
		this.message = panel.querySelector("span");
		this.loading = panel.querySelector(".loading");
		this.loadingTimer = null;
		for (const type of LOADING_EVENTS) this.video.addEventListener(type, () => this.updateLoading());
		this.visible = false;
		this.source = null;
		this.video.muted = true;
		this.video.onloadedmetadata = () => this.update();
		this.video.onerror = () => this.show("Can't play this video");
		// A closed panel or one behind another tab shouldn't fetch anything
		new ResizeObserver(([entry]) => {
			this.visible = entry.contentRect.width > 0 && entry.contentRect.height > 0;
			this.update();
		}).observe(panel);
	}

	// The wheel over the video while it's buffering
	updateLoading() {
		if (!this.source || this.video.hidden || !isBuffering(this.video)) {
			clearTimeout(this.loadingTimer);
			this.loadingTimer = null;
			this.loading.hidden = true;
		} else if (this.loadingTimer === null) {
			this.loadingTimer = setTimeout(() => {
				this.loading.hidden = false;
			}, LOADING_DELAY);
		}
	}

	show(message) {
		if (this.message.textContent === message && this.video.hidden === Boolean(message)) return;
		this.message.textContent = message;
		this.message.hidden = !message;
		this.video.hidden = Boolean(message);
		this.updateLoading();
	}

	clear() {
		if (!this.source) return;
		this.video.pause();
		this.video.removeAttribute("src");
		this.video.load();
		if (this.url) URL.revokeObjectURL(this.url);
		this.source = null;
		this.updateLoading();
	}

	update() {
		const { project, library, view, engine } = this.studio;
		if (!this.visible) return this.clear();
		const picture = getPicture(project.state, library, view.playhead);
		if (!picture || picture.file.status !== "ready") {
			this.clear();
			this.show(picture ? "Video file missing" : "No video at the playhead");
			return;
		}

		const { file, time, reversed } = picture;
		const video = this.video;
		const source = file.blob || file.path;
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
