// Recording from the microphone onto the timeline

import { addTrack, clipEnd, MIN_DURATION, placeSources } from "./Clips.js";
import { showMenu } from "./Menu.js";
import { getElement } from "./Page.js";
import { Recorder } from "./Recorder.js";
import { createWav } from "./Wav.js";

export class Recording {
	constructor(studio) {
		this.studio = studio;
		const { project, library, view, engine } = studio;
		Object.assign(this, { project, library, view, engine });
		this.isOpening = false; // While waiting for the microphone
		this.longest = Infinity; // Seconds
		this.recorder = new Recorder(studio.context);
		this.recorder.onEnd = () => {
			this.studio.playback.pause();
			this.studio.setStatus("The input device was disconnected", "error");
		};
	}

	get isOn() {
		return this.view.recording !== null;
	}

	get duration() {
		return Math.min(this.recorder.duration, this.longest);
	}

	toggle() {
		if (this.isOn) {
			this.studio.playback.pause();
		} else {
			this.start();
		}
	}

	async start() {
		if (this.isOpening) return;
		if (this.engine.playing) this.studio.playback.pause();
		this.isOpening = true;
		getElement("record").classList.add("busy");
		const tab = this.studio.tabs.current;
		try {
			await this.recorder.open(this.studio.recordingSettings.device.id);
		} catch (error) {
			this.studio.setStatus(`Couldn't record: ${error.message}`, "error");
			return;
		} finally {
			this.isOpening = false;
			getElement("record").classList.remove("busy");
		}
		// The browser might have been asking for permission for a while, so anything could have changed
		if (this.studio.tabs.current !== tab) {
			this.recorder.close();
			return;
		}
		if (this.engine.playing) this.studio.playback.pause();
		const row = this.studio.activeRow;
		if (row >= this.project.state.tracks.length) {
			this.project.change(function(state) {
				while (state.tracks.length <= row) addTrack(state);
			});
		}
		this.studio.activateRow(row);
		const range = this.view.range;
		const isInside = !range || (this.studio.playback.cursor >= range.start && this.studio.playback.cursor < range.end);
		if (!isInside) this.studio.playback.cursor = range.start;
		const names = new Set(this.library.listed.map((file) => file.name));
		let number = 1;
		while (names.has(`Recording ${number}.wav`)) number++;
		this.studio.mixing.stopListening();
		this.recorder.start();
		this.longest = range ? range.end - this.studio.playback.cursor : Infinity;
		this.view.recording = {
			clip: { id: null, track: this.view.activeTrack, start: this.studio.playback.cursor, offset: 0, duration: 0, volume: 0, pan: 0 },
			name: `Recording ${number}.wav`,
			sampleRate: this.recorder.context.sampleRate,
			peaks: this.recorder.peaks
		};
		if (this.studio.recordingSettings.playsOthers) {
			this.engine.recordingTrack = this.view.activeTrack;
			this.engine.play(this.studio.playback.cursor);
			this.recorder.alignTo(this.engine.playing.startTime);
		} else {
			const pass = { from: this.studio.playback.cursor, startTime: this.recorder.context.currentTime + 0.03, endTime: Infinity };
			this.studio.metronome.start(() => [pass]);
			if (this.studio.metronome.isOn) this.recorder.alignTo(pass.startTime);
		}
		getElement("record").setAttribute("aria-pressed", true);
		getElement("tempo").disabled = true; // Clips would move, but what's playing can't
		this.view.isCentring = this.view.canCentre;
		this.studio.setStatus("Recording...");
		this.studio.playback.showPlayhead(this.studio.playback.cursor);
		this.studio.meters.reset();
		this.studio.meters.start();
		this.follow();
	}

	follow() {
		let lastOverview = 0;
		const step = (now) => {
			if (!this.isOn) return;
			const clip = this.view.recording.clip;
			clip.duration = this.duration;
			// Drawing the overview is slower, so it's updated less often
			if (now - lastOverview > 500) {
				this.view.overviewChanged = true;
				lastOverview = now;
			}
			this.studio.playback.movePlayhead(clipEnd(clip));
			this.view.queueDraw();
			if (this.recorder.duration >= this.longest) {
				this.studio.playback.stop();
				return;
			}
			requestAnimationFrame(step);
		};
		requestAnimationFrame(step);
	}

	// Closes the microphone and turns what it heard into a clip
	finish() {
		const { clip, name } = this.view.recording;
		const buffer = this.recorder.finish(this.longest);
		this.view.recording = null;
		this.view.overviewChanged = true;
		this.engine.stop();
		this.studio.metronome.stop();
		this.engine.recordingTrack = null;
		getElement("record").setAttribute("aria-pressed", false);
		getElement("tempo").disabled = false;
		this.view.queueDraw();
		if (!buffer || buffer.duration < MIN_DURATION) {
			this.studio.setStatus("Ready");
			return;
		}
		const channels = [];
		for (let i = 0; i < buffer.numberOfChannels; i++) {
			channels.push(buffer.getChannelData(i));
		}
		const file = this.studio.files.add(this.library.addAudio(name, createWav(channels, buffer.sampleRate), buffer, true));
		const source = this.library.getSource(file);
		this.studio.editing.changeAndSelect(function(state) {
			const row = state.tracks.findIndex((track) => track.id === clip.track);
			return placeSources(state, [source], Math.max(0, row), clip.start);
		});
		this.studio.setStatus(`Added ${name}`);
	}

	// Choosing a device from here needs a second menu if the browser is still hiding their names
	async showMenu(x, y, canAsk = false) {
		try {
			const devices = await this.studio.recordingSettings.getDeviceItems(canAsk);
			const { playsOthers } = this.studio.recordingSettings;
			showMenu(x, y, [
				...(devices || [{ label: "Choose input device...", action: () => this.showMenu(x, y, true) }]),
				null,
				{ label: "Play other tracks while recording", checked: playsOthers, action: () => this.studio.recordingSettings.set("playsOthers", !playsOthers) }
			]);
		} catch (error) {
			this.studio.setStatus(`Couldn't find input devices: ${error.message}`, "error");
		}
	}
}
