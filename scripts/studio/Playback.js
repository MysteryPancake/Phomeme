// Playing, the playhead, and how the view follows it

import { getEnd } from "./Clips.js";
import { SOUNDS } from "./Metronome.js";
import { addNumberEditing, TIME_STEP } from "./NumberEditing.js";
import { getElement } from "./Page.js";
import { formatTime, parseTime } from "./Time.js";

// Where the browser remembers these options
const FOLLOW_KEY = "phomeme-follow-playhead";
const SCROLLING_KEY = "phomeme-continuous-scrolling";

export class Playback {
	constructor(studio) {
		this.studio = studio;
		const { project, view, engine, input } = studio;
		Object.assign(this, { project, view, engine, input });
		this.cursor = 0; // Where playback starts
		this.wasPlaying = false; // Before the playhead was dragged
		this.isFollowing = false;
		this.engine.getPart = () => this.getPart();
		this.view.onRetime = (ratio) => {
			this.cursor *= ratio;
			this.showPlayhead(this.view.playhead);
		};
		getElement("metronome").setAttribute("aria-pressed", this.studio.metronome.isOn);
		try {
			this.view.followsPlayhead = window.localStorage.getItem(FOLLOW_KEY) === "true";
			this.view.scrollsContinuously = window.localStorage.getItem(SCROLLING_KEY) === "true";
		} catch (error) {
			// The browser doesn't allow storage, so these keep their defaults
		}
		this.addTimeBox();
	}

	play() {
		if (this.studio.recording.isOn) return;
		this.studio.mixing.stopListening();
		this.studio.notePreview.stop();
		if (!this.engine.playing) this.studio.meters.reset();
		// Like other editors, silence can be played too. It stops at the end of the timeline, not the last clip
		this.cursor = this.engine.play(this.cursor < this.view.length ? this.cursor : 0);
		this.view.isCentring = this.view.canCentre;
		this.followPlayhead();
		this.studio.meters.start();
	}

	// Returns the playhead to where it started, so the same part can be replayed
	stop() {
		if (this.studio.recording.isOn) this.studio.recording.finish();
		this.engine.stop();
		this.view.isCentring = false;
		this.showPlayhead(this.cursor);
	}

	// Leaves the playhead where it is
	pause() {
		this.cursor = this.studio.recording.isOn ? this.view.recording.clip.start + this.studio.recording.duration : this.engine.position;
		this.stop();
	}

	playOrPause() {
		if (this.engine.playing || this.studio.recording.isOn) {
			this.pause();
		} else {
			this.play();
		}
	}

	// The stop button. Pressing it twice goes back to the beginning
	pauseOrRewind() {
		if (this.engine.playing || this.studio.recording.isOn) {
			this.pause();
		} else {
			this.seek(0);
		}
	}

	togglePlaying() {
		if (this.engine.playing || this.studio.recording.isOn) {
			this.stop();
		} else {
			this.play();
		}
	}

	// Only the range plays if there is one. Looping repeats it, or everything if there isn't
	getPart() {
		const { range } = this.view;
		const isLooping = this.view.isLooping && !this.studio.recording.isOn;
		if (range) return { start: range.start, end: range.end, repeats: isLooping };
		return isLooping ? { start: 0, end: getEnd(this.project.state) || this.view.length, repeats: true } : null;
	}

	// If it's playing, carries on from the same place with the new range or loop
	updatePart() {
		if (this.engine.playing && !this.studio.recording.isOn) this.engine.play(this.engine.position);
	}

	toggleLoop() {
		this.view.isLooping = !this.view.isLooping;
		this.showLooping();
		this.updatePart();
		this.view.queueDraw();
	}

	showLooping() {
		getElement("loop").setAttribute("aria-pressed", this.view.isLooping);
	}

	toggleMetronome() {
		this.studio.metronome.set("isOn", !this.studio.metronome.isOn);
		getElement("metronome").setAttribute("aria-pressed", this.studio.metronome.isOn);
	}

	getMetronomeMenu() {
		return SOUNDS.map(({ id, label }) => ({ label: label, checked: this.studio.metronome.sound === id, action: () => {
			this.studio.metronome.set("sound", id);
			this.studio.metronome.preview();
			this.measurePreview();
		} }));
	}

	// Shows a sound from the metronome on the level meter. If something's playing, the meter is already running
	measurePreview() {
		if (!this.studio.metronome.isPreviewing || this.engine.playing || this.studio.recording.isOn) return;
		this.studio.meters.reset();
		this.studio.meters.start();
	}

	/* The playhead */

	addTimeBox() {
		let seekFrom = 0;
		addNumberEditing(getElement("time"), (text) => {
			const time = parseTime(text);
			if (time === null) {
				this.studio.setStatus("Type a time such as 4.5 or 1:20.5", true);
				this.showPlayhead(this.view.playhead);
				return;
			}
			this.studio.setStatus("Ready");
			this.seek(time);
			this.view.show(time);
		}, {
			getScale: () => this.view.zoom,
			step: TIME_STEP,
			start: () => {
				this.startSeek();
				seekFrom = this.view.playhead;
			},
			move: (seconds) => {
				const time = Math.max(0, Math.min(Math.max(this.view.reach, seekFrom), seekFrom + seconds));
				this.seek(time);
				this.view.show(time);
			},
			end: () => this.endSeek(),
			cancel: () => {
				this.seek(seekFrom);
				this.endSeek();
			}
		});
	}

	// It's silent while the playhead is being dragged
	startSeek() {
		this.wasPlaying = Boolean(this.engine.playing) && !this.studio.recording.isOn;
		if (this.studio.recording.isOn) return;
		this.engine.stop();
		this.view.isCentring = false;
		this.studio.videoPanel.update();
	}

	endSeek() {
		if (this.wasPlaying) this.play();
	}

	seek(time) {
		if (this.studio.recording.isOn) return;
		const isPlaying = Boolean(this.engine.playing);
		this.cursor = Math.max(0, time);
		if (isPlaying) {
			this.play();
		} else {
			this.showPlayhead(this.cursor);
		}
	}

	goToEnd() {
		const end = getEnd(this.project.state);
		this.seek(end);
		this.view.show(end);
	}

	showPlayhead(time) {
		this.view.playhead = time;
		this.studio.videoPanel.update();
		this.view.drawPlayhead();
		if (document.activeElement !== getElement("time")) getElement("time").value = formatTime(time);
		const isPlaying = Boolean(this.engine.playing);
		const play = getElement("play");
		if (play.classList.contains("playing") === isPlaying) return;
		play.classList.toggle("playing", isPlaying);
		play.setAttribute("aria-label", isPlaying ? "Pause" : "Play");
		this.studio.updateTooltips();
	}

	followPlayhead() {
		if (this.isFollowing) return;
		this.isFollowing = true;
		const step = () => {
			this.isFollowing = false;
			if (!this.engine.playing || this.studio.recording.isOn) return;
			if (this.engine.isFinished || this.engine.position >= this.view.length) {
				this.stop();
				return;
			}
			this.movePlayhead(this.engine.position);
			this.followPlayhead();
		};
		requestAnimationFrame(step);
	}

	// Keeps the playhead centred, or turns the page when it leaves the view or loops back. Neither happens while the
	// user is looking somewhere else
	movePlayhead(time) {
		const view = this.view;
		if (view.followsPlayhead && !this.input.isDragging) {
			const before = view.toX(view.playhead);
			const x = view.toX(time);
			const isLeaving = (x > view.width || x < 0) && before <= view.width && before >= 0;
			if (view.scrollsContinuously) {
				// After scrolling away, it carries on once the playhead reaches the middle or leaves the view
				const middle = view.width / 2;
				if (isLeaving || (before < middle && x >= middle)) view.isCentring = true;
				if (view.isCentring) view.centre(time);
			} else if (isLeaving) {
				view.setView(time, view.zoom);
			}
		}
		this.showPlayhead(time);
	}

	toggleFollowing() {
		this.view.followsPlayhead = !this.view.followsPlayhead;
		this.finishFollowChange();
	}

	// How it follows, which is remembered while following is off
	setScrolling(scrollsContinuously) {
		this.view.scrollsContinuously = scrollsContinuously;
		this.finishFollowChange();
	}

	// Named like Ableton's
	getBehaviorItem() {
		const { scrollsContinuously } = this.view;
		return { label: "Follow behavior", submenu: [
			{ label: "Page", checked: !scrollsContinuously, action: () => this.setScrolling(false) },
			{ label: "Scroll", checked: scrollsContinuously, action: () => this.setScrolling(true) }
		] };
	}

	finishFollowChange() {
		const { view } = this;
		view.isCentring = view.canCentre && (Boolean(this.engine.playing) || this.studio.recording.isOn);
		try {
			window.localStorage.setItem(FOLLOW_KEY, view.followsPlayhead);
			window.localStorage.setItem(SCROLLING_KEY, view.scrollsContinuously);
		} catch (error) {
			// It still works until the page is closed
		}
	}
}
