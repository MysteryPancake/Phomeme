import { Psola, windowNames } from "../../scripts/psola/Psola.js";
import { detectionDefaults, methods } from "../../scripts/psola/Detection.js";
import { interpolations } from "../../scripts/audio/Resample.js";
import { formatTime, parseTime } from "../../scripts/studio/Time.js";
import { Overview } from "../../scripts/studio/Overview.js";
import { Player } from "./Player.js";
import { LABEL_WIDTH, RULER_HEIGHT, WaveView } from "./WaveView.js";
import { largestDifference, runChecks } from "./Checks.js";
import { createWav } from "./Wav.js";

const EXAMPLE = "https://mysterypancake.github.io/Phomeme-Rosen/series1/Puzzle_2_-_Kids'_Poems_and_Stories_With_Michael_Rosen.mp3";
const MIN_SELECTION = 0.01; // Seconds
const MIN_ZOOM = 0.1; // Samples per pixel

function ratioFromSemitones(semitones) {
	return Math.pow(2, semitones / 12);
}

function getElement(id) {
	return document.getElementById(id);
}

// Fills a slider from its default to its value, and marks it if it was changed
function fillSlider(slider) {
	const percent = (value) => 100 * (value - slider.min) / (slider.max - slider.min);
	const ends = [percent(slider.defaultValue), percent(slider.value)].sort((a, b) => a - b);
	slider.style.setProperty("--from", `${ends[0]}%`);
	slider.style.setProperty("--to", `${ends[1]}%`);
	slider.parentElement.classList.toggle("changed", slider.value !== slider.defaultValue);
}

// Lists options under a heading for each quality
function fillGroups(select, options) {
	for (const quality of new Set(options.map((option) => option.quality))) {
		const group = document.createElement("optgroup");
		group.label = `${quality} quality`;
		for (const option of options) {
			if (option.quality === quality) group.append(new Option(option.name, option.id));
		}
		select.append(group);
	}
}

function createOverviewClip(samples, start, row, view) {
	return { start: start, length: samples.length, row: row, color: view.color, background: view.background, getPeak: function(from, to) {
		const step = Math.max(1, Math.floor((to - from) * samples.length / 200));
		let peak = 0;
		for (let i = Math.floor(from * samples.length); i < to * samples.length; i += step) {
			peak = Math.max(peak, Math.abs(samples[i]));
		}
		return peak;
	} };
}

class PsolaPage {
	constructor() {
		this.sourceView = new WaveView(getElement("source"), "#45c9b4", "#17403c");
		this.resultView = new WaveView(getElement("result"), "#f277a8", "#4d2437");
		this.overview = new Overview(getElement("overview"), LABEL_WIDTH, (start, length, keepEnd) => {
			const zoom = this.limitZoom(length / this.getTrackWidth());
			this.setView(keepEnd ? start + length - zoom * this.getTrackWidth() : start, zoom);
		});
		this.player = new Player(() => this.draw());
		this.cursor = 0; // Where playback starts, in samples of the original
		this.lastPlayed = "result"; // The time box and Space use this track
		this.scroll = 0;
		this.samplesPerPixel = 100;
		this.drawQueued = false;
		this.renderQueued = false;
		this.detection = Object.assign({}, detectionDefaults); // Used for new recordings
		this.fillControls();
		this.addListeners();
		this.draw();
	}

	fillControls() {
		for (const name of windowNames) {
			getElement("window").add(new Option(name[0].toUpperCase() + name.slice(1), name));
		}
		getElement("window").value = "hann";
		fillGroups(getElement("preview"), interpolations);
		fillGroups(getElement("export"), interpolations);
		getElement("preview").value = "sinc16";
		getElement("export").value = "sinc64";
		fillGroups(getElement("method"), methods);
		this.showDetection();
		this.updateLabels();
	}

	addListeners() {
		getElement("file").addEventListener("change", (e) => {
			const file = e.target.files[0];
			if (file) this.load(() => file.arrayBuffer(), file.name);
		});
		getElement("example").addEventListener("click", () => {
			this.load(async function() {
				const response = await fetch(EXAMPLE);
				if (!response.ok) throw new Error(`Server responded with ${response.status}`);
				return response.arrayBuffer();
			}, "Puzzle 2");
		});
		for (const id of ["pitch", "stretch", "formants", "window", "blend", "preview"]) {
			getElement(id).addEventListener("input", () => {
				this.updateLabels();
				this.queueRender();
			});
		}
		getElement("method").addEventListener("change", (e) => this.changeDetection({ method: e.target.value }));
		for (const id of ["minPitch", "maxPitch"]) {
			getElement(id).addEventListener("change", (e) => this.changeDetection({ [id]: parseFloat(e.target.value) }));
		}
		getElement("resetDetection").addEventListener("click", () => {
			this.detection = Object.assign({}, detectionDefaults);
			this.sourceView.selection = null;
			if (this.voice) this.updateVoice(() => this.voice.setDetection(this.detection));
			this.showDetection();
		});
		getElement("reset").addEventListener("click", () => {
			getElement("pitch").value = 0;
			getElement("formants").value = 0;
			getElement("stretch").value = 100;
			getElement("window").value = "hann";
			getElement("blend").checked = true;
			this.updateLabels();
			this.queueRender();
		});
		getElement("playSource").addEventListener("click", () => this.play("source"));
		getElement("playResult").addEventListener("click", () => this.play("result"));
		getElement("save").addEventListener("click", () => this.save());
		getElement("stop").addEventListener("click", () => this.player.stop());
		getElement("fit").addEventListener("click", () => this.fit());
		getElement("check").addEventListener("click", () => this.showChecks());
		getElement("closeChecks").addEventListener("click", function() {
			getElement("checksPanel").hidden = true;
		});
		const observer = new ResizeObserver(() => this.queueDraw());
		observer.observe(this.sourceView.canvas);
		observer.observe(this.resultView.canvas);
		window.addEventListener("keydown", (e) => {
			if (e.code !== "Space" || e.target.matches("button, select, input[type=number], input[type=text], input[type=file], input[type=checkbox]")) return;
			e.preventDefault();
			if (this.player.source) {
				this.player.stop();
			} else {
				this.play(this.lastPlayed);
			}
		});
		for (const view of [this.sourceView, this.resultView]) {
			view.canvas.addEventListener("wheel", (e) => this.zoomOrScroll(e, view), { passive: false });
		}
		this.overview.canvas.addEventListener("wheel", (e) => this.zoomOrScroll(e), { passive: false });
		this.addPointer(this.sourceView);
		this.addPointer(this.resultView);
		const time = getElement("time");
		time.addEventListener("focus", function() {
			time.select();
			time.dataset.before = time.value;
		});
		time.addEventListener("keydown", function(e) {
			if (e.key === "Escape") time.value = time.dataset.before;
			if (e.key === "Enter" || e.key === "Escape") time.blur();
		});
		time.addEventListener("blur", () => {
			if (time.value !== time.dataset.before) this.changeTime(time.value);
			this.queueDraw();
		});
	}

	// Clicking moves the playhead. Dragging the original chooses a part, except on the ruler, which only moves the playhead
	addPointer(view) {
		const canvas = view.canvas;
		const toSource = (e) => {
			const sample = view.toSample(e.clientX - canvas.getBoundingClientRect().left);
			return Math.max(0, Math.min(this.voice.length, Math.round(view === this.resultView ? this.fromResult(sample) : sample)));
		};
		const isSelecting = (e) => view === this.sourceView && e.clientY - canvas.getBoundingClientRect().top > RULER_HEIGHT;
		let drag = null;
		canvas.addEventListener("pointerdown", (e) => {
			if (!this.voice || e.button !== 0 || e.clientX - canvas.getBoundingClientRect().left < LABEL_WIDTH) return;
			const playing = this.player.source ? this.player.name : null;
			drag = { x: e.clientX, anchor: toSource(e), selecting: isSelecting(e), moved: false, playing: playing };
			this.player.stop();
			if (!drag.selecting) this.moveCursor(drag.anchor);
			canvas.setPointerCapture(e.pointerId);
		});
		canvas.addEventListener("pointermove", (e) => {
			if (!drag) {
				canvas.style.cursor = isSelecting(e) ? "text" : "default";
				return;
			}
			if (Math.abs(e.clientX - drag.x) > 2) drag.moved = true;
			if (!drag.moved) return;
			const current = toSource(e);
			if (drag.selecting) {
				this.sourceView.selection = { start: Math.min(drag.anchor, current), end: Math.max(drag.anchor, current) };
				this.cursor = this.sourceView.selection.start;
				this.queueDraw();
			} else {
				this.moveCursor(current);
			}
		});
		const finish = () => {
			if (!drag) return;
			const { anchor, selecting, moved, playing } = drag;
			drag = null;
			if (selecting) {
				const before = this.sourceView.selection;
				if (!moved || before.end - before.start < MIN_SELECTION * this.sampleRate) this.sourceView.selection = null;
				if (moved || before) {
					this.showDetection();
					this.render();
				}
				if (!this.sourceView.selection) this.moveCursor(anchor);
			}
			if (playing) this.play(playing);
		};
		canvas.addEventListener("pointerup", finish);
		canvas.addEventListener("pointercancel", finish);
	}

	// The playhead is stored as a position in the original, so it stays on the same sound in both tracks.
	// Everything stretches by the same ratio, so converting it is simple
	toResult(position) {
		return (position - this.range.start) * this.resultScale;
	}

	fromResult(position) {
		return this.range.start + position / this.resultScale;
	}

	moveCursor(position) {
		this.cursor = Math.max(this.range.start, Math.min(this.range.end, position));
		this.queueDraw();
	}

	// Where the playhead is now. Stopping returns it to where it started, so the same place can be replayed
	getPosition() {
		if (!this.player.source) return this.cursor;
		const played = this.player.seconds * this.sampleRate;
		return Math.min(this.range.end, this.playStart + (this.player.name === "result" ? played / this.resultScale : played));
	}

	showTime() {
		const input = getElement("time");
		if (document.activeElement === input) return;
		const position = this.voice ? this.getPosition() : 0;
		const samples = this.voice && this.lastPlayed === "result" ? this.toResult(position) : position;
		input.value = formatTime(samples / (this.sampleRate || 1));
		input.className = this.lastPlayed;
	}

	changeTime(text) {
		const seconds = parseTime(text);
		if (!this.voice || seconds === null) {
			this.setStatus(this.voice ? "Type a time such as 4.5 or 1:20.5" : "Open a recording first", true);
			return;
		}
		this.setStatus(this.summary);
		const samples = seconds * this.sampleRate;
		const playing = this.player.source ? this.player.name : null;
		this.player.stop();
		this.moveCursor(this.lastPlayed === "result" ? this.fromResult(samples) : samples);
		// Bring it into view
		const visible = this.getTrackWidth() * this.samplesPerPixel;
		if (this.cursor < this.scroll || this.cursor > this.scroll + visible) this.setView(this.cursor - visible / 2, this.samplesPerPixel);
		if (playing) this.play(playing);
	}

	updateLabels() {
		for (const id of ["pitch", "formants"]) {
			const value = parseFloat(getElement(id).value);
			getElement(`${id}Value`).textContent = `${value > 0 ? "+" : ""}${value} semitones`;
		}
		getElement("stretchValue").textContent = `${getElement("stretch").value}%`;
		for (const id of ["pitch", "formants", "stretch"]) {
			fillSlider(getElement(id));
		}
	}

	setStatus(text, isError = false) {
		getElement("status").textContent = text;
		getElement("status").classList.toggle("error", isError);
	}

	async load(getData, name) {
		this.player.stop();
		this.setStatus(`Loading ${name}...`);
		try {
			const buffer = await this.player.decode(await getData());
			this.name = name;
			this.sampleRate = buffer.sampleRate;
			this.channels = [];
			for (let i = 0; i < buffer.numberOfChannels; i++) {
				this.channels.push(buffer.getChannelData(i));
			}
			this.sourceView.selection = null;
			this.cursor = 0;
			this.updateVoice(() => {
				this.voice = new Psola(this.channels, this.sampleRate, this.detection);
			});
			getElement("empty").hidden = true;
			this.showDetection();
			this.fit();
		} catch (error) {
			this.setStatus(`Couldn't load ${name}: ${error.message}`, true);
		}
	}

	// Shows the detection settings of the selected part, or leaves a setting blank if it varies
	showDetection() {
		const selection = this.sourceView.selection;
		const settings = !this.voice ? this.detection : selection ? this.voice.detection.get(selection.start, selection.end) : this.voice.detection.get();
		for (const id of ["method", "minPitch", "maxPitch"]) {
			getElement(id).value = settings[id] === undefined ? "" : settings[id];
		}
		getElement("detectionLabel").textContent = selection ? "the selected part" : "everything";
		getElement("detectionLabel").classList.toggle("selected", Boolean(selection));
	}

	changeDetection(change) {
		const selection = this.sourceView.selection || {};
		const parts = this.voice ? this.voice.detection.parts : [{ start: 0, end: Infinity, settings: this.detection }];
		const allowed = parts.every(function(part) {
			if (part.end <= (selection.start || 0) || part.start >= (selection.end || Infinity)) return true;
			const { minPitch, maxPitch } = Object.assign({}, part.settings, change);
			return minPitch >= 30 && maxPitch <= 1500 && maxPitch > minPitch * 1.5;
		});
		if (!allowed) {
			this.setStatus("The pitch range must be within 30 to 1500 Hz, and cover more than half an octave", true);
		} else if (this.voice) {
			this.updateVoice(() => this.voice.setDetection(change, selection.start, selection.end));
		} else {
			Object.assign(this.detection, change);
		}
		this.showDetection();
	}

	// Runs something which finds the pitch, then shows what it found
	updateVoice(update) {
		const startTime = performance.now();
		update();
		this.analyseTime = performance.now() - startTime;
		const marks = this.voice.marks;
		this.sourceView.setAudio(this.channels[0], this.sampleRate, marks.kinds.map(function(kind, i) {
			return { position: marks.positions[i], kind: kind, period: marks.positions[i + 1] - marks.positions[i] };
		}));
		this.sourceView.parts = this.voice.detection.parts.map(function(part) {
			const method = methods.find((method) => method.id === part.settings.method);
			return { start: part.start, end: part.end, name: `${method.name}, ${part.settings.minPitch} to ${part.settings.maxPitch} Hz` };
		});
		this.render();
	}

	getSettings() {
		const selection = this.sourceView.selection || { start: 0, end: this.voice.length };
		return {
			pitch: ratioFromSemitones(parseFloat(getElement("pitch").value)),
			formants: ratioFromSemitones(parseFloat(getElement("formants").value)),
			stretch: parseFloat(getElement("stretch").value) / 100,
			window: getElement("window").value,
			blend: getElement("blend").checked,
			interpolation: getElement("preview").value,
			start: selection.start,
			end: selection.end
		};
	}

	render() {
		if (!this.voice) return;
		if (this.player.name === "result") this.player.stop();
		const settings = this.getSettings();
		const startTime = performance.now();
		this.result = this.voice.render(settings);
		this.range = { start: settings.start, end: settings.end };
		this.resultScale = this.result.channels[0].length / (settings.end - settings.start);
		this.cursor = Math.max(settings.start, Math.min(settings.end, this.cursor));
		const renderTime = performance.now() - startTime;
		const grains = this.result.grains;
		this.resultView.setAudio(this.result.channels[0], this.sampleRate, grains.slice(0, -1).map(function(grain, i) {
			// The gap between the last peak and a different sound isn't a pitch period
			const next = grains[i + 1];
			const period = next.kind === grain.kind ? next.output - grain.output : null;
			return { position: grain.output, kind: grain.kind, period: period };
		}));
		this.overview.setClips([
			createOverviewClip(this.channels[0], 0, 0, this.sourceView),
			createOverviewClip(this.result.channels[0], settings.start, 1, this.resultView)
		], 2);
		let status = `${this.name}: ${(this.result.channels[0].length / this.sampleRate).toFixed(2)} s. Analysed in ${Math.round(this.analyseTime)} ms, rendered in ${Math.round(renderTime)} ms.`;
		if (settings.pitch === 1 && settings.formants === 1 && settings.stretch === 1) {
			const difference = largestDifference(this.result.channels[0], this.channels[0], settings.start);
			status += difference < 1e-5 ? " Matches the original." : ` Differs from the original by up to ${difference.toFixed(5)}.`;
		}
		this.summary = status;
		this.setStatus(status);
		this.queueDraw();
	}

	// Renders again with the export quality, as the preview may be rougher
	save() {
		if (!this.voice) {
			this.setStatus("Open a recording first", true);
			return;
		}
		const startTime = performance.now();
		const settings = Object.assign(this.getSettings(), { interpolation: getElement("export").value });
		const wav = createWav(this.voice.render(settings).channels, this.sampleRate);
		const link = document.createElement("a");
		link.href = URL.createObjectURL(wav);
		link.download = `${this.name.replace(/\.[^.]*$/, "")} result.wav`;
		link.click();
		setTimeout(() => URL.revokeObjectURL(link.href), 60000);
		this.setStatus(`Saved ${link.download}, rendered in ${Math.round(performance.now() - startTime)} ms.`);
	}

	// Switching tracks while playing carries on from the same place, to compare them
	play(name) {
		if (!this.voice) return;
		let start = this.player.source && this.player.name !== name ? this.getPosition() : this.cursor;
		if (start >= this.range.end - 1) start = this.range.start;
		this.playStart = start;
		this.lastPlayed = name;
		const channels = name === "result" ? this.result.channels : this.channels;
		const from = Math.round(name === "result" ? this.toResult(start) : start);
		const to = name === "result" ? channels[0].length : this.range.end;
		this.player.play(channels.map((samples) => samples.subarray(from, to)), this.sampleRate, name);
		this.queueDraw();
	}

	fit() {
		if (!this.voice) return;
		const length = Math.max(this.range.end - this.range.start, this.result.channels[0].length);
		this.setView(this.range.start, length / this.getTrackWidth());
	}

	getTrackWidth() {
		return Math.max(1, this.sourceView.canvas.clientWidth - LABEL_WIDTH);
	}

	// How long the timeline is. The result can be longer than the original
	getTotal() {
		return Math.max(this.voice.length, this.range.start + this.result.channels[0].length);
	}

	// The view can't go outside the timeline, so zooming out stops once everything is visible
	setView(scroll, samplesPerPixel) {
		this.scroll = scroll;
		this.samplesPerPixel = samplesPerPixel;
		this.limitView();
		this.queueDraw();
	}

	limitZoom(samplesPerPixel) {
		return Math.min(this.getTotal() / this.getTrackWidth(), Math.max(MIN_ZOOM, samplesPerPixel));
	}

	limitView() {
		this.samplesPerPixel = this.limitZoom(this.samplesPerPixel);
		this.scroll = Math.max(0, Math.min(this.getTotal() - this.getTrackWidth() * this.samplesPerPixel, this.scroll));
	}

	zoomOrScroll(e, view) {
		if (!this.voice) return;
		e.preventDefault();
		if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
			this.setView(this.scroll + (e.deltaX || e.deltaY) * this.samplesPerPixel, this.samplesPerPixel);
			return;
		}
		// Keep whatever is under the mouse in the same place, or the middle if the mouse is on the overview
		const x = view ? e.clientX - view.canvas.getBoundingClientRect().left - LABEL_WIDTH : this.getTrackWidth() / 2;
		const place = this.scroll + x * this.samplesPerPixel;
		const zoom = this.limitZoom(this.samplesPerPixel * Math.exp(e.deltaY * 0.002));
		this.setView(place - x * zoom, zoom);
	}

	queueRender() {
		if (this.renderQueued) return;
		this.renderQueued = true;
		requestAnimationFrame(() => {
			this.renderQueued = false;
			this.render();
		});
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
		// The result starts at 0, so line it up with the part it was made from
		const start = this.voice ? this.range.start : 0;
		if (this.voice) {
			// The window or the result may have changed size
			this.limitView();
			const position = this.getPosition();
			this.sourceView.playhead = position;
			this.resultView.playhead = this.toResult(position);
		}
		if (this.player.source) this.queueDraw();
		for (const [id, name] of [["playSource", "source"], ["playResult", "result"]]) {
			getElement(id).classList.toggle("playing", Boolean(this.player.source) && this.player.name === name);
		}
		this.showTime();
		this.sourceView.draw(this.scroll, this.samplesPerPixel);
		this.resultView.draw(this.scroll - start, this.samplesPerPixel);
		this.overview.draw(this.scroll, this.getTrackWidth() * this.samplesPerPixel, this.voice ? this.getTotal() : 0, this.sourceView.playhead);
	}

	showChecks() {
		const list = getElement("checks");
		list.replaceChildren();
		const results = runChecks();
		getElement("checksSummary").textContent = `${results.filter((result) => result.passed).length} of ${results.length} checks passed`;
		getElement("checksPanel").hidden = false;
		for (const result of results) {
			const item = document.createElement("li");
			item.className = result.passed ? "passed" : "failed";
			const verdict = document.createElement("b");
			verdict.textContent = result.passed ? "Pass" : "Fail";
			item.append(verdict, `${result.name}. ${result.detail}`);
			list.append(item);
		}
	}
}

new PsolaPage();
