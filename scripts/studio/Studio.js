// The whole editor. This makes every part of it, and has what they share: what's selected, messages and running commands.
// Each part gets the Studio, and uses it to reach the others

import { ClipEditing } from "./ClipEditing.js";
import { ClipPanel } from "./ClipPanel.js";
import { findById, findGap, getEnd, getRangeClips, linkedIds } from "./Clips.js";
import { COMMANDS, getCommand, isAvailable } from "./Commands.js";
import { confirmWithEnter, releaseFocus, releaseFocusAfterMouse } from "./Controls.js";
import { DecodedAudio } from "./DecodedAudio.js";
import { Docking } from "./Docking.js";
import { Dropping } from "./Dropping.js";
import { Engine, MASTER } from "./Engine.js";
import { FileHistory } from "./FileHistory.js";
import { Files } from "./Files.js";
import { GridOptions } from "./GridOptions.js";
import { Library } from "./Library.js";
import { FileGroups } from "./FileGroups.js";
import { MemoryUse } from "./MemoryUse.js";
import { watchMouseKeys, isMouseKey } from "./MouseBindings.js";
import { Menus } from "./Menus.js";
import { Meter, MeterGroup } from "./Meter.js";
import { Metronome } from "./Metronome.js";
import { Mixing } from "./Mixing.js";
import { MissingSearch } from "./MissingSearch.js";
import { NotePreview } from "./NotePreview.js";
import { addCloseButton, getElement, isTyping, showMessage } from "./Page.js";
import { PlaybackSettings } from "./PlaybackSettings.js";
import { PianoRoll } from "./PianoRoll.js";
import { PitchDetection } from "./PitchDetection.js";
import { Playback } from "./Playback.js";
import { Preferences } from "./Preferences.js";
import { FileFolders } from "./FileFolders.js";
import { PresetFiles } from "./PresetFiles.js";
import { Project } from "./Project.js";
import { Recording } from "./Recording.js";
import { RecordingSettings } from "./RecordingSettings.js";
import { AudioExportWindow } from "./AudioExportWindow.js";
import { TuningWindow } from "./TuningWindow.js";
import { Saving } from "./Saving.js";
import { SessionExportWindow } from "./SessionExportWindow.js";
import { listenForKeys, readKeys, Shortcuts } from "./Shortcuts.js";
import { Tabs } from "./Tabs.js";
import { TimelineInput } from "./TimelineInput.js";
import { TimelineView } from "./TimelineView.js";
import { Timing } from "./Timing.js";
import { TrackHeaders } from "./TrackHeaders.js";
import { SinglePicture } from "./SinglePicture.js";
import { SpectrogramSplit } from "./SpectrogramSplit.js";
import { TrackList } from "./TrackList.js";
import { VideoPanel } from "./VideoPanel.js";
import { browserStorage } from "./Storage.js";
import { restoreUiScale } from "./UiScale.js";

const DEFAULT_LAYOUT = {
	type: "split", direction: "row", children: [
		{ type: "tabs", panels: ["files"], active: "files", size: 250 },
		{ type: "split", direction: "column", children: [
			{ type: "tabs", panels: ["timeline"], active: "timeline", size: 340 },
			{ type: "tabs", panels: ["piano"], active: "piano", size: 260 }
		] },
		{ type: "split", direction: "column", size: 250, children: [
			{ type: "tabs", panels: ["clip", "sentence"], active: "clip", size: 400 },
			{ type: "tabs", panels: ["video"], active: "video", size: 200 }
		] }
	]
};

// With Ctrl held, as text boxes have no use for these and the browser would do something else
const WORKS_WHILE_TYPING = ["new", "open", "save", "exportAudio", "exportPreset", "import", "close"];

class Studio {
	constructor() {
		restoreUiScale();
		this.context = new AudioContext();
		this.docking = new Docking(getElement("dock"), getElement("parked"), {
			files: { title: "Files", element: getElement("filesPanel"), side: "left" },
			piano: { title: "Piano", element: getElement("pianoRoll"), side: "bottom", hideHeader: true },
			clip: { title: "Clip", element: getElement("clipPanel"), side: "right" },
			sentence: { title: "Sentence", element: getElement("sentencePanel"), side: "right" },
			phonemes: { title: "Phonemes", element: getElement("phonemePanel"), side: "right" },
			video: { title: "Video", element: getElement("videoPanel"), side: "right" },
			timeline: { title: "Timeline", element: getElement("timeline") }
		}, "timeline", DEFAULT_LAYOUT, "phomeme-layout");
		this.docking.onReset = () => {
			this.trackList.reset();
			this.spectrogramSplit.reset();
			this.pianoRoll.reset();
			this.videoPanel.reset();
		};
		this.shortcuts = new Shortcuts(browserStorage, "phomeme-shortcuts");
		watchMouseKeys(this.shortcuts, readKeys);
		this.shortcuts.onChange(() => this.updateTooltips());
		this.recordingSettings = new RecordingSettings(browserStorage, "phomeme-recording");
		this.playbackSettings = new PlaybackSettings(browserStorage, "phomeme-playback");
		this.preferences = new Preferences(getElement("preferences"), this.shortcuts, this.recordingSettings, this.playbackSettings);
		this.answer = () => {}; // Answers the question being asked, see ask

		// The session, and what shows and plays it. Switching tabs changes the session inside these
		this.project = new Project();
		this.library = new Library(this.context);
		this.view = new TimelineView(this.project, this.library); // Before the engine, which needs the range after a tempo change
		this.engine = new Engine(this.context, this.project, this.library);
		this.library.shifter.onMade = () => {
			this.view.showLoading(); // Waveforms show the new sound
			this.engine.update();
		};
		this.library.crossfades.onReady = () => {
			this.engine.update();
			this.view.queueDraw();
		};
		this.library.pitchLines.onReady = () => this.view.queueDraw();
		this.library.spectrogram.onReady = () => this.view.queueDraw();
		this.library.thumbnails.onLoad = () => this.view.queueDraw();
		this.library.pitchLines.onProblem = (file, problem) => this.setStatus(`Couldn't find the pitch of ${file.name}: ${problem}`, "error");
		this.library.crossfades.lines.onProblem = this.library.pitchLines.onProblem;
		this.library.shifter.onProblem = (file, problem) => this.setStatus(`Couldn't change ${file.name}: ${problem}`, "error");
		this.library.shifter.interpolation = this.playbackSettings.interpolation;
		this.library.softensCuts = this.playbackSettings.softensCuts;
		this.playbackSettings.onChange = () => {
			this.library.shifter.interpolation = this.playbackSettings.interpolation;
			this.library.softensCuts = this.playbackSettings.softensCuts;
			this.preferences.showPlayback();
			this.library.shifter.update(this.project.state);
			this.engine.update();
			this.view.queueDraw();
		};
		this.metronome = new Metronome(this.context, this.engine.output, this.project, browserStorage, "phomeme-metronome");
		this.engine.metronome = this.metronome;
		this.headers = this.createHeaders();
		this.meters = this.createMeters();
		this.input = this.createInput();

		// Everything else. They only use each other once something happens, apart from the tabs
		this.tabs = new Tabs(this);
		this.trackList = new TrackList(this);
		this.spectrogramSplit = new SpectrogramSplit(this);
		this.pianoRoll = new PianoRoll(this);
		this.notePreview = new NotePreview(this);
		this.playback = new Playback(this);
		this.recording = new Recording(this);
		this.editing = new ClipEditing(this);
		this.pitch = new PitchDetection(this);
		this.clipPanel = new ClipPanel(this);
		this.videoPanel = new VideoPanel(this, getElement("videoPanel"), { storage: browserStorage, key: "phomeme-video-mode" });
		this.singlePicture = new SinglePicture(this, getElement("singlePicture"));
		this.grid = new GridOptions(this);
		this.files = new Files(this);
		this.decoded = new DecodedAudio(this);
		this.fileGroups = new FileGroups(this);
		this.fileHistory = new FileHistory(this);
		this.timing = new Timing(this);
		this.fileFolders = new FileFolders(this);
		this.presets = new PresetFiles(this);
		this.missing = new MissingSearch(this);
		this.saving = new Saving(this);
		this.mixing = new Mixing(this);
		this.audioExport = new AudioExportWindow(this);
		this.sessionExport = new SessionExportWindow(this);
		this.tuningWindow = new TuningWindow(this);
		this.dropping = new Dropping(this);
		this.menus = new Menus(this);
		this.memory = new MemoryUse(this, getElement("memory"));

		this.setArea("clips");
		this.project.onChange(() => this.update());
		this.project.onEdit = () => this.fileHistory.clearRedo();
		this.addAreas();
		this.addButtons();
		this.addShortcuts();
		releaseFocusAfterMouse();
		confirmWithEnter();
		this.updateTooltips();
		this.tabs.updateMode();
		this.update();
	}

	createHeaders() {
		return new TrackHeaders(getElement("headers"), this.project, {
			activate: (id) => this.activateTrack(id),
			pick: () => {
				this.select(new Set());
				this.setArea("tracks");
			},
			layOut: () => this.view.layOutRows()
		});
	}

	createMeters() {
		this.engine.startMeasuring().catch((error) => console.warn("The level meters can't be used", error));
		const master = new Meter(getElement("meter"), false);
		return new MeterGroup(() => [[master, MASTER], ...this.headers.getMeters()], () => {
			const levels = this.engine.takeLevels();
			// The microphone isn't played, so it only counts on its own track
			if (this.recording.isOn) levels.set(this.view.recording.clip.track, this.recording.recorder.takeLevels());
			return levels;
		}, () => Boolean(this.engine.playing) || this.recording.isOn || this.metronome.isPreviewing || this.notePreview.isPlaying || this.pianoRoll.keys.isPlaying);
	}

	createInput() {
		return new TimelineInput(this.view, this.project, {
			scaleTracks: (e) => this.headers.turnWheel(e),
			select: (ids) => this.select(ids),
			openClip: (clip, time) => this.tabs.openClip(clip, time),
			join: (ids) => this.editing.join(ids),
			useSplitTool: (plan) => this.editing.useSplitTool(plan),
			slide: (...options) => this.pianoRoll.editing.edges.slideClips(...options),
			openSentence: (clip, time) => this.mixing.editClip(clip, time),
			selectLabel: (label, extend) => this.timing.select(label, extend),
			splitLabel: (label, time) => this.timing.split(label, time),
			selectGap: (track, time) => this.selectGap(track, time),
			activateTrack: (id) => this.activateTrack(id),
			activateRow: (row) => this.activateRow(row),
			setRange: (range) => this.setRange(range),
			selectRange: (range) => this.selectRange(range),
			finishRange: () => this.finishRange(),
			clearRange: () => this.clearRange(),
			seek: (time) => this.playback.seek(time),
			startSeek: () => this.playback.startSeek(),
			endSeek: () => this.playback.endSeek()
		});
	}

	// It's busy if it says what's being waited for, until it says something else
	// The tones are described at showMessage in Page.js
	setStatus(text, tone, details) {
		showMessage(getElement("status"), text, tone, details);
	}

	// Everything which shows videos and images at the playhead
	updatePictures() {
		this.videoPanel.update();
		this.singlePicture.update();
	}

	// Shows the session again after anything changes
	update() {
		const state = this.project.state;
		if (this.tabs.isFile) {
			if (this.view.labelSelection?.tiers !== state.tiers) this.view.labelSelection = null;
			this.timing.share();
			this.pitch.share();
		}
		// Undo can remove things which are selected
		this.view.selection = linkedIds(state, new Set(this.selected.map((clip) => clip.id)));
		if (!findById(state.tracks, this.view.activeTrack)) this.view.activeTrack = state.tracks.length > 0 ? state.tracks[0].id : null;
		// The gap might have been filled or moved
		const gap = this.view.gap;
		const now = gap && findGap(state, gap.track, (gap.start + gap.end) / 2);
		if (gap && !(now && now.start === gap.start && now.end === gap.end)) this.view.gap = null;
		if (this.view.blankRow < state.tracks.length) this.view.blankRow = null;
		this.headers.update(this.view.blankRow === null ? this.view.activeTrack : null);
		this.files.addUsed();
		this.decoded.update();
		this.library.shifter.update(state); // Even while dragging, so waveforms follow
		this.library.crossfades.update(state, this.project.isChanging); // The same for peaks
		if (!this.project.isChanging) this.files.list.update(); // It can have thousands of rows, so dragging updates it at the end
		this.clipPanel.update();
		this.mixing.panel.update();
		this.updatePictures();
		this.grid.showTempo();
		this.tabs.showNames();
		this.view.queueDraw();
	}

	// Shows a question with some buttons, each given as its text and its answer. The first is the main one. Escape and
	// the X in the corner give "cancel", so it doesn't need a button. This doesn't use the dialog's close event, as that can be late enough to be mistaken for the
	// answer to the next question
	ask(text, buttons) {
		const dialog = getElement("question");
		if (dialog.open) return Promise.resolve("cancel");
		getElement("questionText").textContent = text;
		return new Promise((resolve) => {
			this.answer = (answer) => {
				dialog.close();
				resolve(answer);
			};
			getElement("answers").replaceChildren(...buttons.map(([label, answer], i) => {
				const button = document.createElement("button");
				button.textContent = label;
				button.classList.toggle("primary", i === 0);
				button.autofocus = i === 0;
				button.addEventListener("click", () => this.answer(answer));
				return button;
			}));
			dialog.showModal();
		});
	}

	/* What's selected */

	// What the user last clicked decides what Delete and Select all affect. It's "files", "tracks", "clips" or "notes"
	setArea(area) {
		this.area = area;
		document.body.dataset.area = area;
	}

	addAreas() {
		getElement("filesPanel").addEventListener("pointerdown", () => this.setArea("files"));
		getElement("filesPanel").addEventListener("focusin", (e) => {
			// Closing a menu returns the focus, but nobody clicked here. Delete would remove a file instead of a clip
			if (!(e.relatedTarget && e.relatedTarget.closest(".menu"))) this.setArea("files");
		});
		for (const id of ["clipPanel", "sentencePanel"]) getElement(id).addEventListener("pointerdown", () => this.setArea("clips"));
		getElement("lanes").addEventListener("pointerdown", () => this.setArea("clips"));
	}

	get selected() {
		return this.project.state.clips.filter((clip) => this.view.selection.has(clip.id));
	}

	// What Cut and Copy affect: the selected clips, or the parts of clips in the range
	get copyable() {
		return this.view.isRangeActive ? getRangeClips(this.project.state, this.view.range) : this.selected;
	}

	select(ids) {
		if (this.tabs.isFile) ids = new Set(); // Its only clip can't be changed
		if (ids !== this.view.selection) this.view.mixClip = ids.size === 1 ? ids.values().next().value : null;
		this.view.selection = linkedIds(this.project.state, ids);
		this.view.isRangeSelected = false;
		this.view.gap = null;
		if (ids.size > 0) this.setArea("clips");
		this.clipPanel.update();
		this.mixing.panel.update();
		this.view.queueDraw();
	}

	get canSelectAll() {
		return this.area === "files" ? this.files.list.entries.length > 0 : this.project.state.clips.length > 0;
	}

	selectAll() {
		if (this.area === "files") {
			this.files.list.selectAll();
		} else if (this.tabs.isFile) {
			this.selectRange({ top: 0, bottom: 0, start: 0, end: getEnd(this.project.state) });
			this.finishRange();
		} else if (this.area === "notes") {
			this.pianoRoll.editing.selectAll();
		} else {
			this.select(new Set(this.project.state.clips.map((clip) => clip.id)));
		}
	}

	// Selects the space between two clips, so Delete can close it
	selectGap(trackId, time) {
		this.view.gap = findGap(this.project.state, trackId, time);
		this.view.queueDraw();
	}

	activateTrack(id) {
		if (this.view.activeTrack === id && this.view.blankRow === null) return;
		this.view.activeTrack = id;
		this.view.blankRow = null;
		this.headers.update(id);
		this.updatePictures();
		this.view.queueDraw();
	}

	// Where new clips go
	get activeRow() {
		const { activeTrack, blankRow } = this.view;
		return blankRow === null ? Math.max(0, this.project.state.tracks.findIndex((track) => track.id === activeTrack)) : blankRow;
	}

	// The row can be below the last track
	activateRow(row) {
		const track = this.project.state.tracks[row];
		if (track) {
			this.activateTrack(track.id);
		} else {
			this.view.blankRow = row;
			this.headers.update(null);
			this.updatePictures();
			this.view.queueDraw();
		}
	}

	setRange(range) {
		this.view.range = range;
		this.mixing.panel.update(); // A range can select part of a sentence
		this.pitch.update(); // Or part of a recording
		this.view.queueDraw();
	}

	// Also selects the clips it covers, so they can be moved or changed together. Delete, Cut and Copy only affect the range
	selectRange(range) {
		this.select(new Set(getRangeClips(this.project.state, range).map((clip) => clip.id)));
		this.view.isRangeSelected = true;
		this.setRange(range);
	}

	finishRange() {
		this.setArea("clips");
		const range = this.view.range;
		if (!range) return; // Deleted while it was being dragged
		// With no length there's nothing selected, so it only moves the playhead
		if (range.start === range.end) {
			this.setRange(null);
			this.playback.seek(range.start);
			return;
		}
		// The range might have been dragged upwards. Pasting begins on the selected track, so this puts a cut range back
		this.activateRow(range.top);
		if (this.recording.isOn) return;
		if (this.engine.playing) {
			this.playback.cursor = range.start;
			this.playback.updatePart();
		} else {
			this.playback.seek(range.start);
		}
	}

	clearRange() {
		if (!this.view.range) return;
		if (this.view.isRangeActive) this.select(new Set());
		this.setRange(null);
		this.playback.updatePart();
	}

	/* Commands, see Commands.js */

	run(id) {
		getCommand(id).run(this);
	}

	// For menus. Changes are for when an item has a different label, or does something more particular
	getItem(id, changes = {}) {
		const command = getCommand(id);
		const { label, name = label, canRun = () => true, isChecked } = command;
		return {
			label: name,
			shortcut: this.shortcuts.getFirst(id),
			disabled: !this.isAvailable(command) || !canRun(this),
			checked: isChecked && isChecked(this),
			action: () => this.run(id),
			...changes
		};
	}

	// The comment at the top of Commands.js says what each kind of dragging means
	runWhileDragging({ id, dragging, usesFiles }) {
		const input = this.input;
		if (dragging === "never") return;
		// Undoing part of a drag would be done again by the next movement
		if (dragging === "wait" && (this.project.isChanging || input.isEditing)) return;
		if (dragging === "edit") {
			// Changing files can ask a question, and recordings have no clips to edit
			if (this.tabs.isFile || (usesFiles && this.area === "files")) return;
			// Sliders and other controls can't be interrupted
			if (!this.project.isChanging || input.isEditing) input.interrupt(() => this.run(id));
		} else if (dragging === "play" && input.rulerDrag) {
			// It's silent while the playhead is held, so this decides what happens afterwards
			this.playback.wasPlaying = !this.playback.wasPlaying;
		} else {
			this.run(id);
			if (dragging === "zoom" && input.drag) input.apply();
		}
	}

	isAvailable(command) {
		return isAvailable(command, { hasSession: this.tabs.hasSession, isFile: this.tabs.isFile, area: this.area });
	}

	addButtons() {
		for (const { id } of COMMANDS.filter((command) => command.hasButton)) {
			getElement(id).addEventListener("click", () => this.run(id));
		}
		getElement("play").addEventListener("click", () => this.run("playPause"));
		getElement("stop").addEventListener("click", () => this.playback.pauseOrRewind());
		getElement("newProject").addEventListener("click", () => this.run("new"));
		addCloseButton(getElement("question"), () => this.answer("cancel"));
		// Escape
		getElement("question").addEventListener("cancel", (e) => {
			e.preventDefault();
			this.answer("cancel");
		});
	}

	// Shows the shortcut in each button's tooltip
	updateTooltips() {
		const buttons = COMMANDS.filter((command) => command.hasButton).map(({ id }) => [id, id]);
		for (const [button, id] of [...buttons, ["play", this.engine.playing ? "playPause" : "playStop"]]) {
			const { label, name = label } = getCommand(id);
			const keys = this.shortcuts.getFirst(id);
			getElement(button).title = keys ? `${name} (${keys})` : name;
		}
	}

	addShortcuts() {
		listenForKeys((e, keys) => {
			if (document.querySelector("dialog:modal")) return;
			if (e.key === "Escape") {
				// Escape cancels dragging first, and otherwise clears the range and gap
				if (this.pianoRoll.editing.cancel()) return;
				if (!e.defaultPrevented && !this.input.isDragging && !this.project.isChanging && !this.headers.drag && !this.headers.resizing && !isTyping(e.target)) {
					this.clearRange();
					if (this.tabs.isFile) this.timing.select(null);
					this.view.gap = null;
					this.pianoRoll.editing.clear();
				}
				this.input.cancel();
				this.headers.cancel();
				this.tabs.row.cancel();
				this.files.list.cancel();
				releaseFocus();
				return;
			}
			// Enter presses whatever was reached with Tab, so Space is always free to play. Browsers don't do this for tick boxes
			if (keys === "Enter" && e.target.matches("button:focus-visible, input[type=checkbox]:focus-visible")) {
				if (e.target.matches("input") && !e.repeat) e.target.click();
				return;
			}
			const id = keys && this.shortcuts.find(keys);
			if (!id) return;
			// After Shift+Tab reaches a button, Tab carries on to the next one
			if (keys === "Tab" && e.target.matches("button:focus-visible, input:focus-visible, select:focus-visible")) return;
			const command = getCommand(id);
			// Text boxes need most keys for themselves
			if (isTyping(e.target) && !(WORKS_WHILE_TYPING.includes(id) && (e.ctrlKey || e.metaKey))) return;
			if (e.target.matches("input[type=range]") && ["Home", "End", "Up", "Down", "Left", "Right", "PageUp", "PageDown"].includes(keys)) return;
			e.preventDefault();
			if (keys === "Space") releaseFocus(); // Or some browsers would press the button when the key is let go
			if (!this.isAvailable(command) || (e.repeat && command.once)) return;
			if (this.input.isDragging || this.project.isChanging) {
				this.runWhileDragging(command);
			} else {
				this.run(id);
			}
		}, (e, keys) => {
			if (isTyping(e.target) || e.target.closest(".menu, dialog") || this.input.isDragging || this.project.isChanging) return false;
			if (!this.shortcuts.find(keys) && !isMouseKey(keys)) return false;
			e.preventDefault();
			return true;
		});
	}
}

// Nothing else here uses this. tests/studio/PageChecks.js does, to see what the page did
export const studio = new Studio();
