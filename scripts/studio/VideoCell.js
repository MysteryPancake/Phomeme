// One picture in the grid of the Video panel, which is for one track. VideoPanel.js decides what each one shows

const MAX_DRIFT = 0.08; // Seconds. Seeking on every frame can stop the browser showing any of them
const LOADING_EVENTS = ["loadstart", "loadeddata", "canplay", "seeking", "seeked", "waiting", "playing", "pause", "emptied", "error"];

// If a video element can't show its picture yet, or can't carry on playing. When paused, browsers can choose to stop loading early
export function isBuffering({ readyState, networkState, paused, seeking, ended, error }) {
	if (error || ended || readyState >= (paused ? HTMLMediaElement.HAVE_CURRENT_DATA : HTMLMediaElement.HAVE_FUTURE_DATA)) return false;
	return !paused || seeking || networkState === HTMLMediaElement.NETWORK_LOADING;
}

export function getSource(file) {
	return file.blob || file.path;
}

function isPast({ time, reversed }, end) {
	return reversed ? time > end : time >= end;
}

export class VideoCell {
	// Calls onLoad once the video element knows more about its video
	constructor(parent, onLoad) {
		this.element = document.createElement("div");
		this.element.className = "cell";
		this.video = document.createElement("video");
		Object.assign(this.video, { muted: true, playsInline: true, crossOrigin: "anonymous", hidden: true });
		this.video.setAttribute("aria-label", "Video preview");
		this.canvas = document.createElement("canvas");
		this.canvas.hidden = true;
		this.canvas.setAttribute("role", "img");
		this.canvas.setAttribute("aria-label", "Video preview");
		this.context = this.canvas.getContext("2d");
		this.message = document.createElement("span");
		this.message.hidden = true;
		this.loading = document.createElement("div");
		this.loading.className = "spinner";
		this.loading.hidden = true;
		this.loading.setAttribute("role", "status");
		this.loading.setAttribute("aria-label", "Loading video");
		this.element.append(this.video, this.canvas, this.message, this.loading);
		parent.append(this.element);

		this.isWaiting = false; // For a picture to be decoded
		this.shown = null; // What's on the canvas, as { source, time, bitmap }, with the time of the picture in microseconds
		this.source = null; // What's in the video element
		this.aspect = null; // Of the last picture
		this.lengths = new Map(); // Of everything the video element has opened, or it would keep opening one which has ended
		for (const type of LOADING_EVENTS) this.video.addEventListener(type, () => this.updateLoading());
		this.video.onloadedmetadata = () => {
			this.lengths.set(this.source, this.video.duration);
			onLoad();
		};
		this.video.onerror = () => {
			if (this.source) this.show("Can't play this video");
		};
	}

	// A wheel turns over the picture while it's buffering. The style sheet waits before showing it
	updateLoading() {
		this.loading.hidden = !this.isWaiting && (!this.source || this.video.hidden || !isBuffering(this.video));
	}

	setWaiting(isWaiting) {
		if (this.isWaiting === isWaiting) return;
		this.isWaiting = isWaiting;
		this.updateLoading();
	}

	// The position is in fractions of the panel
	place(position) {
		const text = Object.entries(position).map(([side, value]) => `${side}: ${value * 100}%`).join("; ");
		if (this.placed === text) return;
		this.placed = text;
		this.element.style.cssText = text;
	}

	// Shows a message, or the video element or canvas if it's empty. Messages are errors except for the names of tracks
	show(message, element = this.video, isError = Boolean(message)) {
		this.element.hidden = false;
		const isShown = (other) => !message && element === other;
		if (this.message.textContent === message && this.video.hidden === !isShown(this.video) && this.canvas.hidden === !isShown(this.canvas)) return;
		this.message.textContent = message;
		this.message.hidden = !message;
		this.message.classList.toggle("error", isError);
		this.video.hidden = !isShown(this.video);
		this.canvas.hidden = !isShown(this.canvas);
		if (this.canvas.hidden && this.shown) {
			this.shown = null; // Otherwise the old picture would flash the next time
			this.context.clearRect(0, 0, this.canvas.width, this.canvas.height);
		}
		this.updateLoading();
	}

	showText(text, isError) {
		this.clear();
		this.setWaiting(false);
		this.show(text, null, isError);
	}

	// For a track without a picture here
	showBlank(name) {
		this.showText(name, false);
	}

	showMissing(kind) {
		this.showText(`${kind === "image" ? "Image" : "Video"} file missing`);
	}

	hide() {
		if (this.element.hidden) return;
		this.showText("");
		this.element.hidden = true;
	}

	// Releases the video element
	clear() {
		if (!this.source) return;
		this.source = null;
		this.video.pause();
		this.video.removeAttribute("src");
		this.video.load();
		if (this.url) URL.revokeObjectURL(this.url);
		this.updateLoading();
	}

	remove() {
		this.hide();
		this.element.remove();
	}

	// If the video is shorter than its clip. The frame is from the cache, or null if it isn't known or used
	hasEnded(picture, frame) {
		if (frame) return frame.group.isLast && isPast(picture, frame.group.end / 1e6);
		const length = this.lengths.get(getSource(picture.file));
		return length !== undefined && isPast(picture, length);
	}

	// If it isn't ready, the last picture stays
	drawFrame(video, frame, bitmap) {
		this.clear();
		this.show("", this.canvas);
		this.setWaiting(!bitmap);
		if (!bitmap || (this.shown && this.shown.bitmap === bitmap)) return;
		if (this.canvas.width !== bitmap.width || this.canvas.height !== bitmap.height) Object.assign(this.canvas, { width: bitmap.width, height: bitmap.height });
		this.context.drawImage(bitmap, 0, 0);
		this.aspect = bitmap.width / bitmap.height;
		this.shown = { source: video.source, time: frame.time, bitmap: bitmap };
	}

	// Takes one from ImageCache
	drawImage({ blob, bitmap, hasFailed }) {
		if (hasFailed) this.showText("Can't show this image");
		else this.drawFrame({ source: blob }, { time: 0 }, bitmap);
	}

	updateElement(picture, isPlaying) {
		this.setWaiting(false);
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
		this.aspect = video.videoWidth / video.videoHeight;
		if (video.hidden) this.show("");

		// Browsers don't play backwards. Seek instead, finishing any pending seek before starting another.
		const playing = isPlaying && !reversed;
		if (!playing) video.pause();
		if (isPlaying && video.seeking) return;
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
