// Connects the page to the project

import { addTrack, clipEnd, closeGap, copyClips, cutRange, findById, findGap, findSnap, getEnd, getRangeClips, MIN_DURATION, moveClips, pasteClips, pasteOnRow, placeFiles, moveTrack, removeClips, removeGroup, removeTrack, reverseClips, rippleCutRange, ripplePasteClips, ripplePasteOnRow, rippleRemoveClips, rippleTrim, splitClips, trimEnd, trimStart } from "./Clips.js";
import { getDragSpeed, releaseFocus, releaseFocusAfterMouse } from "./Controls.js";
import { Docking } from "./Docking.js";
import { Engine, MASTER } from "./Engine.js";
import { getFileName, isSameLength, isSameName, rankMatches, readFolder } from "./FileFinder.js";
import { FileList } from "./FileList.js";
import { Folders } from "./Folders.js";
import { Library } from "./Library.js";
import { addMenuBar, showMenu } from "./Menu.js";
import { Meter, MeterGroup } from "./Meter.js";
import { MissingFiles } from "./MissingFiles.js";
import { findControl, MixControls } from "./MixControls.js";
import { Preferences } from "./Preferences.js";
import { PresetGroups } from "./PresetGroups.js";
import { checkLink, describeContents, downloadAudio, isFromPreset, isLink } from "./Presets.js";
import { PresetWindow } from "./PresetWindow.js";
import { createSession, createState, isUnsaved, Project } from "./Project.js";
import { createProjectFile, readProjectFile } from "./ProjectFile.js";
import { ProjectTabs } from "./ProjectTabs.js";
import { Recorder } from "./Recorder.js";
import { RecordingSettings } from "./RecordingSettings.js";
import { Shortcuts, readKeys } from "./Shortcuts.js";
import { formatTime, parseTime } from "./Time.js";
import { TimelineInput } from "./TimelineInput.js";
import { createViewState, TimelineView } from "./TimelineView.js";
import { TrackHeaders } from "./TrackHeaders.js";
import { findRecording, getTiersEnd, isTranscript, readTranscript } from "./Transcripts.js";
import { createWav } from "./Wav.js";

const FILE_TYPE = { description: "Phomeme session", accept: { "application/x-phomeme": [".phomeme"] } };

const ZOOM_STEP = 1.5;
const DEFAULT_LAYOUT = {
	type: "split", direction: "row", children: [
		{ type: "tabs", panels: ["files"], active: "files", size: 320 },
		{ type: "tabs", panels: ["timeline"], active: "timeline" },
		{ type: "tabs", panels: ["clip"], active: "clip", size: 250 }
	]
};

function getElement(id) {
	return document.getElementById(id);
}

function isTyping(element) {
	return element.matches("input[type=text]");
}

function count(number, noun) {
	return `${number} ${noun}${number === 1 ? "" : "s"}`;
}

// Lets a text box edit a time, by typing or dragging it sideways. Enter or clicking away applies what was typed, Escape cancels.
// The drag actions are { getScale(), start(), move(seconds), end(), cancel() }. The scale is seconds per pixel,
// and move gets the total distance from the start
function addTimeEditing(input, onChange, actions) {
	let before = "";
	let drag = null;
	const finishDrag = function(isAccepted) {
		const { moved } = drag;
		drag = null;
		if (moved) (isAccepted ? actions.end : actions.cancel)();
	};
	// Pressing it might be the start of a drag, so it's only selected for typing afterwards
	input.addEventListener("mousedown", function(e) {
		if (document.activeElement !== input) e.preventDefault();
	});
	input.addEventListener("pointerdown", function(e) {
		if (e.button !== 0 || document.activeElement === input) return;
		document.activeElement.blur();
		input.setPointerCapture(e.pointerId);
		drag = { x: e.clientX, distance: 0, seconds: 0, moved: false };
	});
	input.addEventListener("pointermove", function(e) {
		if (!drag) return;
		const right = e.clientX - drag.x;
		drag.x = e.clientX;
		drag.distance += Math.abs(right);
		if (!drag.moved) {
			if (drag.distance < 3) return;
			drag.moved = true;
			actions.start();
		}
		drag.seconds += right * actions.getScale() * getDragSpeed(e);
		actions.move(drag.seconds);
	});
	input.addEventListener("pointerup", function() {
		if (!drag) return;
		const { moved } = drag;
		finishDrag(true);
		if (!moved) input.focus();
	});
	input.addEventListener("pointercancel", function() {
		if (drag) finishDrag(false);
	});
	window.addEventListener("keydown", function(e) {
		if (!drag || e.key !== "Escape") return;
		e.preventDefault();
		e.stopPropagation();
		finishDrag(false);
	}, true);
	input.addEventListener("focus", function() {
		before = input.value;
		input.select();
	});
	input.addEventListener("keydown", function(e) {
		if (e.key === "Escape") input.value = before;
		if (e.key === "Enter" || e.key === "Escape") input.blur();
	});
	input.addEventListener("blur", function() {
		if (input.value !== before) onChange(input.value);
	});
}

// New projects have a track ready to use
function createNewProject() {
	const state = createState();
	addTrack(state);
	return state;
}

const DEFAULT_NAME = "Untitled Session";

let lastListed = 0; // New things go at the end of the Files panel

// One session. All of them are in the Files panel, and any number can be open in tabs. The page shows one at a time,
// and the others wait here
function createTab(state, name, handle = null) {
	return {
		id: `session${lastListed + 1}`,
		order: ++lastListed,
		session: createSession(state),
		name: name,
		handle: handle, // Lets the browser save to the same file again, if it can
		view: createViewState(),
		cursor: 0, // Where playback starts
		isNew: false // If it has never been in a file
	};
}

// Every group a session has now, or could get back with undo or redo
function getHistory({ state, undoStack, redoStack }) {
	return [state, ...undoStack, ...redoStack].flatMap((version) => version.groups);
}

function isSameAudio(first, second) {
	return first.length === second.length && first.every((value, i) => value === second[i]);
}

async function readBytes(blob) {
	return new Uint8Array(await blob.arrayBuffer());
}

async function writeFile(handle, blob) {
	const writer = await handle.createWritable();
	await writer.write(blob);
	await writer.close();
}

// For browsers which can't choose where to save
function download(blob, name) {
	const link = document.createElement("a");
	link.href = URL.createObjectURL(blob);
	link.download = name;
	link.click();
	setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

// Adds a number if the folder already has a file with this name, so it's never replaced
async function findFreeName(folder, name) {
	const names = new Set();
	for await (const other of folder.keys()) {
		names.add(other.toLowerCase());
	}
	let free = name;
	for (let number = 2; names.has(free.toLowerCase()); number++) free = name.replace(/(\.[^.]*)?$/, (type) => ` (${number})${type}`);
	return free;
}

const CENTRE_KEY = "phomeme-centre-playhead"; // Where the browser remembers the option

class Studio {
	constructor() {
		const context = new AudioContext();
		this.docking = new Docking(getElement("dock"), getElement("parked"), {
			files: { title: "Files", element: getElement("filesPanel"), side: "left" },
			clip: { title: "Clip", element: getElement("clipPanel"), side: "right" },
			timeline: { title: "Timeline", element: getElement("timeline") }
		}, "timeline", DEFAULT_LAYOUT, "phomeme-layout");
		this.shortcuts = new Shortcuts(window.localStorage, "phomeme-shortcuts");
		this.recordingSettings = new RecordingSettings(window.localStorage, "phomeme-recording");
		this.preferences = new Preferences(getElement("preferences"), this.shortcuts, this.recordingSettings);
		this.shortcuts.onChange(() => this.updateTooltips());
		this.tab = createTab(createNewProject(), DEFAULT_NAME);
		this.tab.isNew = true;
		this.sessions = [this.tab];
		this.tabs = [this.tab]; // The open ones
		this.nothing = createTab(createState(), ""); // Stands in for a session while none are open. It never changes
		this.audioFiles = []; // Shared by every session: { order, name, audio, duration }, where the audio is its ID in the library
		this.project = new Project(this.tab.session);
		this.library = new Library(context);
		this.engine = new Engine(context, this.project, this.library);
		this.recorder = new Recorder(context);
		this.recorder.onEnd = () => {
			this.pause();
			this.setStatus("The input device was disconnected", true);
		};
		this.view = new TimelineView(this.project, this.library);
		try {
			this.view.centresPlayhead = window.localStorage.getItem(CENTRE_KEY) === "true";
		} catch (error) {
			// The browser doesn't allow storage, so it starts turned off
		}
		this.engine.getPart = () => this.getPart();
		this.headers = new TrackHeaders(getElement("headers"), this.project, {
			activate: (id) => this.activateTrack(id),
			pick: () => {
				this.select(new Set());
				this.setArea("tracks");
			}
		});
		this.presets = new PresetGroups(() => this.queueFilesUpdate(), (group) => this.finishPreset(group));
		this.presetWindow = new PresetWindow(getElement("addPreset"), window.localStorage, "phomeme-presets", (chosen) => {
			for (const { preset, recordings } of chosen) {
				this.presets.add(preset, recordings, ++lastListed);
			}
			this.docking.open("files");
			this.setStatus(`Downloading ${chosen.map(({ preset }) => preset.name).join(", ")}...`);
		});
		this.files = new FileList(getElement("files"), () => this.getEntries(), {
			open: (ids) => this.openEntries(ids),
			toggle: (id) => this.presets.toggle(id),
			startDrag: (ids) => {
				this.draggedFiles = this.findPlaceable(ids);
			},
			endDrag: () => {
				this.draggedFiles = [];
				this.setPreview([]);
			},
			move: (ids, index) => this.moveEntries(ids, index)
		});
		this.draggedFiles = [];
		this.missing = new MissingFiles(getElement("missing"), () => this.getMissing().map((file) => ({ audio: file.audio, name: file.name, clips: this.countClips(file.audio) })), {
			locate: (audio) => this.locate(audio),
			search: () => this.chooseFolder(),
			searchRemembered: () => this.searchRemembered()
		});
		this.folders = new Folders("phomeme-folders");
		this.lastLocated = null; // Lets the browser suggest the folder it was in
		this.setArea("clips");
		this.cursor = 0; // Where playback starts
		this.copied = { clips: [], rows: [], groups: [] };
		this.projectTabs = new ProjectTabs(getElement("projectTabs"), {
			show: (tab) => this.showTab(tab),
			close: (tab) => this.closeTab(tab),
			rename: (tab, name) => this.renameTab(tab, name),
			move: (tab, index) => {
				this.tabs = this.tabs.filter((other) => other !== tab);
				this.tabs.splice(index, 0, tab);
				this.update();
			}
		});
		this.wasPlaying = false;
		const master = new Meter(getElement("meter"), false);
		this.meters = new MeterGroup(() => [[master, MASTER], ...this.headers.getMeters()], () => {
			const levels = this.engine.takeLevels();
			if (this.isRecording) {
				const heard = this.recorder.takeLevels();
				levels.set(MASTER, heard).set(this.view.recording.clip.track, heard);
			}
			return levels;
		}, () => Boolean(this.engine.playing) || this.isRecording);
		this.engine.startMeasuring().catch((error) => console.warn("The level meters can't be used", error));
		this.input = new TimelineInput(this.view, this.project, {
			select: (ids) => this.select(ids),
			selectGap: (track, time) => this.selectGap(track, time),
			activateTrack: (id) => this.activateTrack(id),
			activateRow: (row) => this.activateRow(row),
			setRange: (range) => this.setRange(range),
			selectRange: (range) => this.selectRange(range),
			finishRange: () => this.finishRange(),
			clearRange: () => this.clearRange(),
			seek: (time) => this.seek(time),
			startSeek: () => this.startSeek(),
			endSeek: () => this.endSeek()
		});
		this.project.onChange(() => this.update());
		this.addButtons();
		this.addClipSettings();
		this.addShortcuts();
		releaseFocusAfterMouse();
		this.updateTooltips();
		this.addDropping();
		this.addMenus();
		this.update();
	}

	get hasSession() {
		return this.tab !== this.nothing;
	}

	get selected() {
		return this.project.state.clips.filter((clip) => this.view.selection.has(clip.id));
	}

	// What Cut and Copy affect: the selected clips, or the parts of clips in the range
	get copyable() {
		return this.view.isRangeActive ? getRangeClips(this.project.state, this.view.range) : this.selected;
	}

	setStatus(text, isError = false) {
		getElement("status").textContent = text;
		getElement("status").classList.toggle("error", isError);
	}

	/* Showing the project */

	update() {
		const state = this.project.state;
		// Undo can remove things which are selected
		this.view.selection = new Set(this.selected.map((clip) => clip.id));
		if (!findById(state.tracks, this.view.activeTrack)) this.view.activeTrack = state.tracks.length > 0 ? state.tracks[0].id : null;
		// The gap might have been filled or moved
		const gap = this.view.gap;
		const now = gap && findGap(state, gap.track, (gap.start + gap.end) / 2);
		if (gap && !(now && now.start === gap.start && now.end === gap.end)) this.view.gap = null;
		if (this.view.blankRow < state.tracks.length) this.view.blankRow = null;
		this.headers.update(this.view.blankRow === null ? this.view.activeTrack : null);
		this.listUsedFiles();
		this.files.update();
		this.updateClipSettings();
		document.title = this.hasSession ? `${this.project.isSaved ? "" : "\u25cf "}${this.tab.name} - Phomeme` : "Phomeme";
		this.projectTabs.update(this.tabs, this.tab, (tab) => isUnsaved(tab.session));
		this.view.queueDraw();
	}

	// What the user last clicked decides what Delete and Select all affect. It's "files", "tracks" or "clips"
	setArea(area) {
		this.area = area;
		document.body.dataset.area = area;
	}

	updateClipSettings() {
		const clips = this.selected;
		getElement("clipSettings").hidden = clips.length === 0;
		if (clips.length === 0) return;
		getElement("clipTitle").textContent = clips.length === 1 ? findById(this.project.state.groups, clips[0].group).name : count(clips.length, "clip");
		// Blank when they're different
		const shared = (values) => values.every((value) => value === values[0]) ? values[0] : null;
		for (const [id, values] of [["clipStart", clips.map((clip) => clip.start)], ["clipLength", clips.map((clip) => clip.duration)]]) {
			const value = shared(values);
			if (document.activeElement !== getElement(id)) getElement(id).value = value === null ? "" : formatTime(value);
		}
		getElement("clipReversed").checked = this.isReversed;
		getElement("clipReversed").indeterminate = !this.isReversed && clips.some((clip) => clip.reversed);
		this.clipMix.show(shared(clips.map((clip) => clip.volume)), shared(clips.map((clip) => clip.pan)));
	}

	select(ids) {
		this.view.selection = ids;
		this.view.isRangeSelected = false;
		this.view.gap = null;
		if (ids.size > 0) this.setArea("clips");
		this.updateClipSettings();
		this.view.queueDraw();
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
			this.view.queueDraw();
		}
	}

	/* Playing */

	play() {
		if (this.isRecording) return;
		if (!this.engine.playing) this.meters.reset();
		// Like other editors, silence can be played too. It stops at the end of the timeline, not the last clip
		this.cursor = this.engine.play(this.cursor < this.view.length ? this.cursor : 0);
		this.view.isCentring = this.view.centresPlayhead;
		this.followPlayhead();
		this.meters.start();
	}

	// Returns the playhead to where it started, so the same part can be replayed
	stop() {
		if (this.isRecording) this.finishRecording();
		this.engine.stop();
		this.view.isCentring = false;
		this.showPlayhead(this.cursor);
	}

	// Leaves the playhead where it is
	pause() {
		this.cursor = this.isRecording ? this.view.recording.clip.start + this.recordedDuration : this.engine.position;
		this.stop();
	}

	playOrPause() {
		if (this.engine.playing || this.isRecording) {
			this.pause();
		} else {
			this.play();
		}
	}

	togglePlaying() {
		if (this.engine.playing || this.isRecording) {
			this.stop();
		} else {
			this.play();
		}
	}

	// It's silent while the playhead is being dragged
	startSeek() {
		this.wasPlaying = Boolean(this.engine.playing) && !this.isRecording;
		if (this.isRecording) return;
		this.engine.stop();
		this.view.isCentring = false;
	}

	endSeek() {
		if (this.wasPlaying) this.play();
	}

	seek(time) {
		if (this.isRecording) return;
		const isPlaying = Boolean(this.engine.playing);
		this.cursor = Math.max(0, time);
		if (isPlaying) {
			this.play();
		} else {
			this.showPlayhead(this.cursor);
		}
	}

	// Only the range plays if there is one. Looping repeats it, or everything if there isn't
	getPart() {
		const { range } = this.view;
		const isLooping = this.view.isLooping && !this.isRecording;
		if (range) return { start: range.start, end: range.end, repeats: isLooping };
		return isLooping ? { start: 0, end: getEnd(this.project.state) || this.view.length, repeats: true } : null;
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

	// If it's playing, carries on from the same place with the new range or loop
	updatePart() {
		if (this.engine.playing && !this.isRecording) this.engine.play(this.engine.position);
	}

	setRange(range) {
		this.view.range = range;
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
			this.seek(range.start);
			return;
		}
		// The range might have been dragged upwards. Pasting begins on the selected track, so this puts a cut range back
		this.activateRow(range.top);
		if (this.isRecording) return;
		if (this.engine.playing) {
			this.cursor = range.start;
			this.updatePart();
		} else {
			this.seek(range.start);
		}
	}

	clearRange() {
		if (!this.view.range) return;
		if (this.view.isRangeActive) this.select(new Set());
		this.setRange(null);
		this.updatePart();
	}

	showPlayhead(time) {
		this.view.playhead = time;
		this.view.drawPlayhead();
		if (document.activeElement !== getElement("time")) getElement("time").value = formatTime(time);
		const isPlaying = Boolean(this.engine.playing);
		const play = getElement("play");
		if (play.classList.contains("playing") === isPlaying) return;
		play.classList.toggle("playing", isPlaying);
		play.setAttribute("aria-label", isPlaying ? "Pause" : "Play");
		this.updateTooltips();
	}

	// Shows the shortcut in each button's tooltip
	updateTooltips() {
		const isPlaying = Boolean(this.engine.playing);
		for (const [id, text, command] of [
			["toStart", "Go to start", "toStart"],
			["stop", "Stop", "playStop"],
			["play", isPlaying ? "Pause" : "Play", isPlaying ? "playPause" : "playStop"],
			["toEnd", "Go to end", "toEnd"],
			["record", "Record", "record"],
			["loop", "Loop", "loop"],
			["addTrack", "Add track", "addTrack"],
			["snap", "Snap", "snap"],
			["zoomIn", "Zoom in", "zoomIn"],
			["zoomOut", "Zoom out", "zoomOut"],
			["fit", "Fit to window", "fit"]
		]) {
			const keys = this.shortcuts.getFirst(command);
			getElement(id).title = keys ? `${text} (${keys})` : text;
		}
	}

	followPlayhead() {
		if (this.isFollowing) return;
		this.isFollowing = true;
		const step = () => {
			this.isFollowing = false;
			if (!this.engine.playing || this.isRecording) return;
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
		if (!this.input.isDragging) {
			const before = view.toX(view.playhead);
			const x = view.toX(time);
			const isLeaving = (x > view.width || x < 0) && before <= view.width && before >= 0;
			if (view.centresPlayhead) {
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

	toggleCentring() {
		const view = this.view;
		view.centresPlayhead = !view.centresPlayhead;
		view.isCentring = view.centresPlayhead && (Boolean(this.engine.playing) || this.isRecording);
		try {
			window.localStorage.setItem(CENTRE_KEY, view.centresPlayhead);
		} catch (error) {
			// It still works until the page is closed
		}
	}

	/* Recording */

	get isRecording() {
		return this.view.recording !== null;
	}

	get recordedDuration() {
		return Math.min(this.recorder.duration, this.longestRecording);
	}

	toggleRecording() {
		if (this.isRecording) {
			this.pause();
		} else {
			this.startRecording();
		}
	}

	async startRecording() {
		if (this.isOpeningMicrophone) return;
		if (this.engine.playing) this.pause();
		this.isOpeningMicrophone = true;
		const tab = this.tab;
		try {
			await this.recorder.open(this.recordingSettings.device.id);
		} catch (error) {
			this.setStatus(`Couldn't record: ${error.message}`, true);
			return;
		} finally {
			this.isOpeningMicrophone = false;
		}
		// The browser might have been asking for permission for a while, so anything could have changed
		if (this.tab !== tab) {
			this.recorder.close();
			return;
		}
		if (this.engine.playing) this.pause();
		const row = this.activeRow;
		if (row >= this.project.state.tracks.length) {
			this.project.change(function(state) {
				while (state.tracks.length <= row) addTrack(state);
			});
		}
		this.activateRow(row);
		const range = this.view.range;
		const isInside = !range || (this.cursor >= range.start && this.cursor < range.end);
		if (!isInside) this.cursor = range.start;
		const names = new Set(this.audioFiles.map((file) => file.name));
		let number = 1;
		while (names.has(`Recording ${number}.wav`)) number++;
		this.recorder.start();
		this.longestRecording = range ? range.end - this.cursor : Infinity;
		this.view.recording = {
			clip: { id: null, track: this.view.activeTrack, start: this.cursor, offset: 0, duration: 0, volume: 0, pan: 0 },
			name: `Recording ${number}.wav`,
			sampleRate: this.recorder.context.sampleRate,
			peaks: this.recorder.peaks
		};
		if (this.recordingSettings.playsOthers) {
			this.engine.recordingTrack = this.view.activeTrack;
			this.engine.play(this.cursor);
			this.recorder.alignTo(this.engine.playing.startTime);
		}
		getElement("record").setAttribute("aria-pressed", true);
		this.view.isCentring = this.view.centresPlayhead;
		this.setStatus("Recording...");
		this.showPlayhead(this.cursor);
		this.meters.reset();
		this.meters.start();
		this.followRecording();
	}

	followRecording() {
		let lastOverview = 0;
		const step = (now) => {
			if (!this.isRecording) return;
			const clip = this.view.recording.clip;
			clip.duration = this.recordedDuration;
			// Drawing the overview is slower, so it's updated less often
			if (now - lastOverview > 500) {
				this.view.overviewChanged = true;
				lastOverview = now;
			}
			this.movePlayhead(clipEnd(clip));
			this.view.queueDraw();
			if (this.recorder.duration >= this.longestRecording) {
				this.stop();
				return;
			}
			requestAnimationFrame(step);
		};
		requestAnimationFrame(step);
	}

	// Closes the microphone and turns what it heard into a clip
	finishRecording() {
		const { clip, name } = this.view.recording;
		const buffer = this.recorder.finish(this.longestRecording);
		this.view.recording = null;
		this.view.overviewChanged = true;
		this.engine.stop();
		this.engine.recordingTrack = null;
		getElement("record").setAttribute("aria-pressed", false);
		this.view.queueDraw();
		if (!buffer || buffer.duration < MIN_DURATION) {
			this.setStatus("Ready");
			return;
		}
		const channels = [];
		for (let i = 0; i < buffer.numberOfChannels; i++) {
			channels.push(buffer.getChannelData(i));
		}
		const file = this.addAudioFile(name, this.library.add(name, createWav(channels, buffer.sampleRate), buffer, true));
		this.changeAndSelect(function(state) {
			const row = state.tracks.findIndex((track) => track.id === clip.track);
			return placeFiles(state, [file], Math.max(0, row), clip.start);
		});
		this.setStatus(`Added ${name}`);
	}

	// Choosing a device from here needs a second menu if the browser is still hiding their names
	async showRecordMenu(x, y, canAsk = false) {
		try {
			const devices = await this.recordingSettings.getDeviceItems(canAsk);
			const { playsOthers } = this.recordingSettings;
			showMenu(x, y, [
				...(devices || [{ label: "Choose input device...", action: () => this.showRecordMenu(x, y, true) }]),
				null,
				{ label: "Play other tracks while recording", checked: playsOthers, action: () => this.recordingSettings.set("playsOthers", !playsOthers) }
			]);
		} catch (error) {
			this.setStatus(`Couldn't find input devices: ${error.message}`, true);
		}
	}

	/* Editing */

	// Runs an edit which returns new clips, and selects them
	changeAndSelect(edit) {
		let created = [];
		this.project.change(function(state) {
			created = edit(state);
		});
		if (created.length > 0) this.select(new Set(created.map((clip) => clip.id)));
	}

	split() {
		// With nothing selected, split whatever is under the playhead
		const { selection, range, isRangeActive } = this.view;
		const clips = this.selected.length > 0 ? this.selected : this.project.state.clips;
		this.changeAndSelect((state) => splitClips(state, new Set(clips.map((clip) => clip.id)), this.view.playhead));
		if (!this.input.isDragging) return;
		// Normally only the right halves are selected, but then splitting again while dragging would miss the rest
		if (isRangeActive) {
			this.selectRange(range);
		} else {
			this.select(selection.size > 0 ? new Set([...selection, ...this.view.selection]) : selection);
		}
	}

	// If everything selected is reversed
	get isReversed() {
		return this.selected.length > 0 && this.selected.every((clip) => clip.reversed);
	}

	// Clips which are different all become reversed first
	toggleReverse() {
		if (this.selected.length === 0) return;
		const isReversed = !this.isReversed;
		this.project.change((state) => reverseClips(state, this.view.selection, isReversed));
	}

	delete() {
		if (this.area === "files") {
			this.deleteEntries();
		} else if (this.area === "tracks") {
			this.deleteTrack(this.view.activeTrack);
		} else if (this.view.gap) {
			this.deleteGap();
		} else if (this.view.isRangeActive) {
			this.deleteRange();
		} else {
			this.deleteClips();
		}
	}

	// Deletes from the timeline and closes the gap it leaves. Files and tracks have nothing to close
	rippleDelete() {
		if (this.area !== "clips") return;
		const { range, gap, selection } = this.view;
		if (gap) {
			this.deleteGap();
		} else if (this.view.isRangeActive) {
			this.clearRange();
			this.project.change((state) => rippleCutRange(state, range));
		} else {
			this.project.change((state) => rippleRemoveClips(state, selection));
		}
	}

	deleteGap() {
		const gap = this.view.gap;
		this.project.change((state) => closeGap(state, gap));
	}

	deleteRange() {
		const range = this.view.range;
		this.clearRange();
		this.project.change((state) => cutRange(state, range));
	}

	deleteClips() {
		this.project.change((state) => removeClips(state, this.view.selection));
	}

	// Deletes whatever is selected in the Files panel. Files take their clips with them, in every session
	async deleteEntries() {
		const ids = new Set(this.files.selection);
		const tabs = this.sessions.filter((tab) => ids.has(tab.id));
		for (const tab of tabs) {
			if (!(await this.deleteSession(tab))) return;
		}
		const files = this.getAudioFiles(ids);
		const parts = this.presets.parts.filter((part) => (ids.has(part.id) || ids.has(part.group.id)) && !this.findPartFile(part)).length;
		if (files.length === 0) {
			this.presets.remove(ids);
			const deleted = [tabs.length > 0 && count(tabs.length, "session"), parts > 0 && count(parts, "file")].filter(Boolean);
			if (deleted.length > 0) this.setStatus(`Deleted ${deleted.join(" and ")}`);
			return;
		}
		const audio = new Set(files.map((file) => file.audio));
		const users = this.sessions.filter((tab) => this.getClipsUsing(tab.session.state, audio).length > 0);
		if (users.length > 0) {
			const answer = await this.ask(`Delete ${files.length + parts === 1 ? files[0].name : count(files.length + parts, "file")}? This also deletes clips from ${users.map((tab) => tab.name).join(", ")}.`, [["Delete", "delete"], ["Cancel", "cancel"]]);
			if (answer !== "delete") return;
		}
		const clips = files.reduce((total, file) => total + this.countClips(file.audio), 0);
		this.presets.remove(ids);
		this.audioFiles = this.audioFiles.filter((file) => !audio.has(file.audio));
		for (const tab of this.sessions) {
			const groups = tab.session.state.groups.filter((group) => audio.has(group.audio));
			if (groups.length > 0) this.getProject(tab).change((state) => groups.forEach((group) => removeGroup(state, group.id)));
		}
		this.releaseAudio(audio);
		this.update();
		this.setStatus(`Deleted ${count(files.length + parts, "file")}${clips > 0 ? ` and ${count(clips, "clip")}` : ""}`);
	}

	deleteTrack(id) {
		const track = findById(this.project.state.tracks, id);
		if (!track) return;
		const clips = this.project.state.clips.filter((clip) => clip.track === id).length;
		this.project.change((state) => removeTrack(state, id));
		this.setArea("clips"); // Otherwise pressing Delete again would delete another track
		this.setStatus(`Deleted ${track.name}${clips > 0 ? ` and ${count(clips, "clip")}` : ""}`);
	}

	undo() {
		this.project.undo();
		this.setStatus("Ready"); // The last message might not be true any more
	}

	redo() {
		this.project.redo();
		this.setStatus("Ready");
	}

	toggleSnap() {
		this.input.canSnap = !this.input.canSnap;
		getElement("snap").setAttribute("aria-pressed", this.input.canSnap);
	}

	// The place is where to put the files on the timeline, or null to only import them
	chooseAudio(place = null) {
		this.importPlace = place;
		getElement("audioFiles").click();
	}

	goToEnd() {
		const end = getEnd(this.project.state);
		this.seek(end);
		this.view.show(end);
	}

	addTrack() {
		this.project.change(addTrack);
		this.activateTrack(this.project.state.tracks[this.project.state.tracks.length - 1].id);
	}

	selectAll() {
		if (this.area === "files") {
			this.files.selectAll();
		} else {
			this.select(new Set(this.project.state.clips.map((clip) => clip.id)));
		}
	}

	changeTrack(id, edit) {
		this.project.change((state) => edit(findById(state.tracks, id)));
	}

	copy() {
		const clips = this.copyable;
		if (clips.length > 0) this.copied = copyClips(this.project.state, clips, this.view.isRangeActive ? this.view.range.top : null);
	}

	cut() {
		this.copy();
		if (this.view.isRangeActive) {
			this.deleteRange();
		} else {
			this.deleteClips();
		}
	}

	rippleCut() {
		if (this.copyable.length === 0) return;
		this.copy();
		this.setArea("clips");
		this.rippleDelete();
	}

	paste(isRipple = false) {
		const time = this.view.playhead;
		const row = this.activeRow;
		this.changeAndSelect((state) => (isRipple ? ripplePasteOnRow : pasteOnRow)(state, this.copied, time, row));
		// It might have been blank until now
		this.activateRow(row);
	}

	duplicate(isRipple = false) {
		const clips = this.selected;
		if (clips.length > 0) this.changeAndSelect((state) => (isRipple ? ripplePasteClips : pasteClips)(state, clips, Math.max(...clips.map(clipEnd))));
	}

	moveToPlayhead(isStart) {
		this.changeSelected((state, clip) => moveClips(state, new Set([clip.id]), this.view.playhead - (isStart ? clip.start : clipEnd(clip)), 0));
	}

	trimToPlayhead(isStart) {
		this.changeSelected((state, clip) => {
			// Trimming can also reveal more, but not if the playhead is past the other end
			if (isStart ? this.view.playhead < clipEnd(clip) : this.view.playhead > clip.start) (isStart ? trimStart : trimEnd)(state, clip, this.view.playhead);
		});
	}

	rippleTrimToPlayhead(isStart) {
		const time = this.view.playhead;
		const { selection } = this.view;
		const trimmed = this.selected.filter((clip) => time > clip.start && time < clipEnd(clip));
		if (trimmed.length === 0) return;
		this.project.change((state) => rippleTrim(state, selection, time, isStart));
		// Whatever was at the playhead has moved back to where the clip begins
		if (isStart) this.seek(Math.min(...trimmed.map((clip) => clip.start)));
	}

	changeSelected(edit) {
		const ids = this.view.selection;
		this.project.change(function(state) {
			for (const clip of state.clips.filter((clip) => ids.has(clip.id))) {
				edit(state, clip);
			}
		});
	}

	// Audio is added to the Files panel, and transcripts are attached to the audio with the same name.
	// The place is where to put audio on the timeline, or null to only list it
	async importFiles(files, place = null) {
		const transcripts = files.filter((file) => isTranscript(file.name));
		const blobs = files.filter((file) => !transcripts.includes(file));
		const tab = this.tab;
		const added = [];
		const failed = [];
		for (const blob of blobs) {
			this.setStatus(`Importing ${blob.name}...`);
			try {
				added.push(await this.loadAudio(blob.name, blob));
				this.files.update();
			} catch (error) {
				failed.push(blob.name);
			}
		}
		if (place && added.length > 0) {
			// It might have taken long enough for the user to switch to another session, or delete this one
			if (tab === this.tab) {
				this.place(added, place.row, place.start);
			} else if (this.sessions.includes(tab)) {
				if (tab.session.state.clips.length === 0) Object.assign(tab.view, { scroll: 0, showsAll: true, lastWidth: null, lastLength: 0 });
				this.getProject(tab).change((state) => placeFiles(state, added, place.row, place.start));
				this.update();
			}
		}
		const problems = failed.length > 0 ? [`Couldn't read ${failed.join(", ")}. The browser doesn't recognise it as audio`] : [];
		const attached = [];
		const unmatched = [];
		for (const blob of transcripts) {
			// Files imported together belong together, even if others have the same name
			const file = findRecording(blob.name, added) || findRecording(blob.name, this.audioFiles);
			if (!file) {
				unmatched.push(blob.name);
				continue;
			}
			try {
				await this.attachTranscript(file, blob);
				attached.push(blob.name);
			} catch (error) {
				problems.push(`Couldn't use ${blob.name}: ${error.message}`);
			}
		}
		if (unmatched.length > 0) problems.push(`Couldn't tell which recording ${unmatched.join(", ")} ${unmatched.length === 1 ? "is" : "are"} for. Right click a recording to choose its transcript`);
		if (problems.length > 0) {
			this.setStatus(problems.join(". "), true);
		} else {
			this.setStatus(`Imported ${[...added.map((file) => file.name), ...attached].join(", ")}`);
		}
	}

	/* Transcripts. They belong to the audio, so every session shares them, and attaching one isn't an edit to undo */

	// Replaces any it already had. Throws if it can't be used
	async attachTranscript(file, blob) {
		const tiers = await readTranscript(blob.name, blob);
		if (!this.audioFiles.includes(file)) throw new Error("its recording was deleted");
		if (this.isTooLong(tiers, file)) throw new Error(`it's longer than ${file.name}`);
		this.setTranscript(file.audio, tiers);
	}

	// Aligners can disagree slightly about where the audio ends
	isTooLong(tiers, file) {
		return getTiersEnd(tiers) > file.duration + 1;
	}

	setTranscript(audio, tiers) {
		this.library.get(audio).tiers = tiers;
		this.markUnsaved(audio);
		this.update();
	}

	// For attaching one to a chosen recording, whatever it's called
	async useTranscript(audio, blob) {
		const file = this.audioFiles.find((file) => file.audio === audio);
		try {
			await this.attachTranscript(file, blob);
			this.setStatus(`Attached ${blob.name} to ${file.name}`);
		} catch (error) {
			this.setStatus(`Couldn't use ${blob.name}: ${error.message}`, true);
		}
	}

	async chooseTranscript(audio) {
		const [blob] = await this.pickWith("transcriptFile");
		await this.useTranscript(audio, blob);
	}

	getTranscriptItems(audio) {
		const hasTranscript = this.library.get(audio).tiers.length > 0;
		return [
			{ label: hasTranscript ? "Replace transcript..." : "Import transcript...", action: () => this.chooseTranscript(audio) },
			...(hasTranscript ? [{ label: "Remove transcript", action: () => this.setTranscript(audio, []) }] : [])
		];
	}

	// Which audio the mouse is over, in the Files panel or on the timeline
	findAudio(e) {
		if (getElement("filesPanel").contains(e.target)) {
			const id = this.files.getId(e.target);
			const [file] = this.presets.find(id) ? [] : this.getAudioFiles([id]);
			return file ? file.audio : null;
		}
		if (!getElement("lanesWindow").contains(e.target)) return null;
		const box = getElement("lanes").getBoundingClientRect();
		const hit = this.view.findClip(e.clientX - box.left, e.clientY - box.top);
		return hit ? findById(this.project.state.groups, hit.clip.group).audio : null;
	}

	place(files, row, time) {
		if (files.length === 0) return;
		const wasEmpty = this.project.state.clips.length === 0;
		this.changeAndSelect((state) => placeFiles(state, files, row, time));
		this.activateTrack(this.selected[0].track);
		if (wasEmpty) this.view.showAll();
	}

	placeAtPlayhead(files) {
		this.place(files, this.activeRow, this.view.playhead);
	}

	/* The Files panel, which every session shares */

	// New things are at the end, until the user reorders them. The number of clips in each file is for the session on screen
	getEntries() {
		const uses = new Map();
		const audioOf = new Map(this.project.state.groups.map((group) => [group.id, group.audio]));
		for (const clip of this.project.state.clips) {
			const audio = audioOf.get(clip.group);
			uses.set(audio, (uses.get(audio) || 0) + 1);
		}
		const describeFile = ({ name, audio }) => {
			const { buffer, isUnsaved, tiers } = this.library.get(audio);
			const channels = buffer ? buffer.numberOfChannels : 0;
			return {
				name: name, isMissing: !buffer, clips: uses.get(audio), isUnsaved: isUnsaved, isShown: false,
				contents: buffer ? describeContents({ transcript: tiers.length > 0, audio: true }) : "Missing",
				details: ["The file is missing", "Mono", "Stereo"][channels] || `${channels} channels`
			};
		};
		const inFolders = new Set();
		const folders = this.presets.groups.map((group) => {
			const parts = group.parts.map((part) => {
				const file = this.findPartFile(part);
				if (file) inFolders.add(file);
				return { ...(file ? describeFile(file) : this.describePart(part)), id: part.id, type: "part", name: part.recording.name };
			});
			const finished = group.parts.filter((part) => ["ready", "failed"].includes(part.state)).length;
			const inside = { transcript: group.parts.some((part) => part.tiers.length > 0), audio: group.parts.some((part) => part.blob) };
			const folder = {
				id: group.id, type: "folder", name: group.name, isOpen: group.isOpen, isMissing: false, isUnsaved: false, isShown: false,
				contents: finished < group.parts.length ? `${finished} of ${group.parts.length}` : describeContents(inside) || "Failed",
				clips: parts.reduce((total, part) => total + (part.clips || 0), 0)
			};
			return { order: group.order, rows: group.isOpen ? [folder, ...parts] : [folder] };
		});
		return [
			...this.sessions.map((tab) => ({ order: tab.order, rows: [{ id: tab.id, type: "session", name: `${tab.name}.phomeme`, isMissing: false, clips: tab.session.state.clips.length, isUnsaved: isUnsaved(tab.session), isShown: tab === this.tab }] })),
			...this.audioFiles.filter((file) => !inFolders.has(file)).map((file) => ({ order: file.order, rows: [{ ...describeFile(file), id: file.audio, type: "audio" }] })),
			...folders
		].sort((a, b) => a.order - b.order).flatMap(({ rows }) => rows);
	}

	// For a recording from a preset which hasn't been used yet
	describePart({ state, progress, tiers, blob, problem }) {
		const contents = { waiting: "Waiting", downloading: `${Math.floor(progress * 100)}%`, ready: describeContents({ transcript: tiers.length > 0, audio: blob }), failed: "Failed" }[state];
		return { contents: contents, details: problem && `Problem: ${problem}`, isMissing: state === "failed", clips: 0, isUnsaved: false, isShown: false };
	}

	// Downloads report their progress constantly
	queueFilesUpdate() {
		if (this.isFilesQueued) return;
		this.isFilesQueued = true;
		setTimeout(() => {
			this.isFilesQueued = false;
			this.files.update();
		}, 60);
	}

	// Puts them together before whatever is at this row, in the order they were already in. Recordings can't leave their folder
	moveEntries(ids, index) {
		const entries = this.getEntries();
		const next = entries.slice(index).find((entry) => entry.type !== "part");
		const before = entries.filter((entry) => entry.type !== "part").map((entry) => entry.id);
		const row = next ? before.indexOf(next.id) : before.length;
		const isMoving = (id) => ids.includes(id);
		const order = [...before.slice(0, row).filter((id) => !isMoving(id)), ...before.filter(isMoving), ...before.slice(row).filter((id) => !isMoving(id))];
		for (const item of [...this.sessions, ...this.presets.groups]) {
			item.order = order.indexOf(item.id) + 1;
		}
		for (const file of this.audioFiles) {
			if (order.includes(file.audio)) file.order = order.indexOf(file.audio) + 1;
		}
		this.files.update();
	}

	// The audio for some rows, including everything inside folders. Recordings from presets have none until they're used
	getAudioFiles(ids) {
		const wanted = new Set(ids);
		const parts = this.presets.parts.filter((part) => wanted.has(part.id) || wanted.has(part.group.id)).map((part) => this.findPartFile(part));
		return this.audioFiles.filter((file) => wanted.has(file.audio) || parts.includes(file));
	}

	// Rows which can go on the timeline, as { file } or { part }, with a duration if it's known. Folders are left out, as they
	// could add hundreds of tracks
	findPlaceable(ids) {
		return this.getEntries().filter((entry) => ids.includes(entry.id)).map(({ id }) => {
			const part = this.presets.findPart(id);
			const file = part ? this.findPartFile(part) : this.audioFiles.find((file) => file.audio === id);
			if (file && !(part && part.blob && this.library.isMissing(file.audio))) return { file: file, duration: file.duration };
			return part && { part: part, duration: getTiersEnd(part.tiers) || null };
		}).filter(Boolean);
	}

	// Returns their files, decoding any which haven't been used yet
	async loadPlaceable(items) {
		const files = [];
		for (const { file, part } of items) {
			const loaded = file || await this.usePart(part);
			if (loaded) files.push(loaded);
		}
		return files;
	}

	async placeEntries(ids) {
		const tab = this.tab;
		const files = await this.loadPlaceable(this.findPlaceable(ids));
		if (this.hasSession && tab === this.tab) this.placeAtPlayhead(files);
	}

	getClipsUsing(state, audio) {
		const groups = new Set(state.groups.filter((group) => audio.has(group.audio)).map((group) => group.id));
		return state.clips.filter((clip) => groups.has(clip.group));
	}

	// In every session
	countClips(audio) {
		return this.sessions.reduce((total, tab) => total + this.getClipsUsing(tab.session.state, new Set([audio])).length, 0);
	}

	// Sessions open in a tab, folders open or close, and audio goes on the timeline
	openEntries(ids) {
		const tab = this.sessions.find((tab) => ids.includes(tab.id));
		if (tab) this.openTab(tab);
		for (const group of this.presets.groups) {
			if (ids.includes(group.id)) this.presets.toggle(group.id);
		}
		if (this.hasSession) this.placeEntries(ids);
	}

	addAudioFile(name, audio) {
		const file = { order: ++lastListed, name: name, audio: audio, duration: this.library.get(audio).duration };
		this.audioFiles.push(file);
		return file;
	}

	// Undo and pasting can bring back clips whose file was deleted
	listUsedFiles() {
		const listed = new Set(this.audioFiles.map((file) => file.audio));
		const { groups, clips } = this.project.state;
		const used = new Set(clips.map((clip) => clip.group));
		for (const { id, name, audio } of groups) {
			if (used.has(id) && !listed.has(audio)) this.addAudioFile(name, audio);
		}
	}

	// Lists some audio, unless exactly the same file is already there. Throws if it isn't audio.
	// If it's a file which was missing, this finds it
	async loadAudio(name, blob) {
		for (const file of this.audioFiles.filter((file) => file.name === name && !this.library.isMissing(file.audio))) {
			const other = this.library.get(file.audio).blob;
			if (other.size === blob.size && isSameAudio(await readBytes(other), await readBytes(blob)) && this.audioFiles.includes(file)) return file;
		}
		const buffer = await this.library.decode(blob);
		const missing = this.getMissing().find((file) => isSameName(this.library.get(file.audio).path, name) && isSameLength(file.duration, buffer.duration));
		if (!missing) return this.addAudioFile(name, this.library.add(name, blob, buffer));
		this.fillAudio(missing, name, blob, buffer);
		return missing;
	}

	// Forgets audio which nothing needs any more, including to undo or paste
	releaseAudio(ids) {
		const used = new Set([...this.audioFiles, ...this.copied.groups, ...this.sessions.flatMap((tab) => getHistory(tab.session))].map((item) => item.audio));
		for (const id of ids) {
			if (!used.has(id)) this.library.remove(id);
		}
	}

	// Every session calls the file by its new name, including in its undo
	renameAudio(audio, name) {
		for (const group of [...this.copied.groups, ...this.sessions.flatMap((tab) => getHistory(tab.session))]) {
			if (group.audio === audio) group.name = name;
		}
		this.audioFiles.find((file) => file.audio === audio).name = name;
	}

	/* Files from presets. Their path is their link, so sessions can download them again */

	findPartFile(part) {
		const { audio } = part.recording;
		return audio ? this.audioFiles.find((file) => this.library.get(file.audio).path === audio) : undefined;
	}

	// Decodes a recording from a preset the first time it's needed. Returns its file, or null if it can't be used
	usePart(part) {
		if (!part.use) {
			part.use = this.decodePart(part).finally(() => {
				part.use = null;
			});
		}
		return part.use;
	}

	async decodePart(part) {
		const { name, audio } = part.recording;
		if (part.state !== "ready" || !part.blob) {
			this.setStatus(part.state === "failed" ? `${name} couldn't be downloaded: ${part.problem}` : part.state === "ready" ? `${name} has no audio` : `${name} is still downloading`, true);
			return null;
		}
		this.setStatus(`Loading ${name}...`);
		try {
			const file = await this.loadAudio(getFileName(audio), part.blob);
			const item = this.library.get(file.audio);
			item.path = audio;
			let problem = null;
			// It might have been missing, in a session which had its own transcript
			if (item.tiers.length === 0 && part.tiers.length > 0) {
				if (this.isTooLong(part.tiers, file)) {
					problem = `The transcript for ${name} is longer than its audio, so it wasn't used`;
				} else {
					this.setTranscript(file.audio, part.tiers);
				}
			}
			this.update();
			this.setStatus(problem || `Loaded ${name}`, Boolean(problem));
			return file;
		} catch (error) {
			Object.assign(part, { state: "failed", problem: "the browser doesn't recognise it as audio" });
			this.files.update();
			this.setStatus(`Couldn't load ${name}: ${part.problem}`, true);
			return null;
		}
	}

	finishPreset(group) {
		const failed = group.parts.filter((part) => part.state === "failed").length;
		const incomplete = group.parts.filter((part) => part.state === "ready" && part.problem).length;
		const problems = [failed > 0 && `${count(failed, "recording")} failed`, incomplete > 0 && `${count(incomplete, "transcript")} couldn't be used`].filter(Boolean);
		this.setStatus(`Downloaded ${group.name}${problems.length > 0 ? `, but ${problems.join(" and ")}` : ""}`, problems.length > 0);
	}

	// Sessions can come from anyone, so it asks before using any site which isn't from a preset in the list
	async downloadMissing(files, name) {
		const isMissing = (file) => this.getMissing().includes(file);
		const online = files.filter((file) => isMissing(file) && isLink(this.library.get(file.audio).path)).map((file) => ({ file: file, link: checkLink(this.library.get(file.audio).path) }));
		await this.presetWindow.ready;
		const strange = online.filter(({ link }) => !isFromPreset(link, this.presetWindow.presets));
		if (strange.length > 0) {
			const hosts = [...new Set(strange.map(({ link }) => new URL(link).host))];
			const answer = await this.ask(`${name} uses ${count(strange.length, "recording")} from ${hosts.slice(0, 5).join(", ")}${hosts.length > 5 ? ` and ${count(hosts.length - 5, "other site")}` : ""}. Download ${strange.length === 1 ? "it" : "them"}?`, [["Download", "download"], ["Not now", "cancel"]]);
			if (answer !== "download") online.splice(0, online.length, ...online.filter((item) => !strange.includes(item)));
		}
		for (const { file, link } of online) {
			this.setStatus(`Downloading ${file.name}...`);
			try {
				const blob = await downloadAudio(link);
				const buffer = await this.library.decode(blob);
				if (isMissing(file) && isSameLength(buffer.duration, file.duration)) this.fillAudio(file, link, blob, buffer);
			} catch (error) {
				// It stays missing, so the window lists it
			}
		}
	}

	/* Missing files. Sessions only refer to their audio, and browsers can't open a file from its path */

	getMissing() {
		return this.audioFiles.filter((file) => this.library.isMissing(file.audio));
	}

	fillAudio(file, path, blob, buffer) {
		if (this.engine.playing && !this.isRecording) this.pause(); // Its clips weren't playing
		const isDifferent = !isSameName(file.name, path) || !isSameLength(file.duration, buffer.duration);
		this.library.fill(file.audio, path, blob, buffer);
		file.duration = buffer.duration;
		if (isDifferent) {
			this.renameAudio(file.audio, getFileName(path));
			this.markUnsaved(file.audio);
		}
		this.view.overviewChanged = true;
		this.view.queueDraw();
		this.update();
	}

	// For when something about the audio changes, as the files of sessions which use it still describe the old one
	markUnsaved(audio) {
		for (const tab of this.sessions) {
			if (this.getClipsUsing(tab.session.state, new Set([audio])).length > 0) tab.session.saved = null;
		}
	}

	async showMissing() {
		await this.updateLocked();
		this.missing.show("Locate a file, or choose a folder to look for them all.");
	}

	// Lets the user pick which file it is, then suggests looking in the same folder for the rest
	async locate(audio) {
		const file = this.audioFiles.find((file) => file.audio === audio);
		try {
			let blob = null;
			let handle = null;
			if (window.showOpenFilePicker) {
				[handle] = await window.showOpenFilePicker();
				blob = await handle.getFile();
			} else {
				[blob] = await this.pickWith("locatedFile");
			}
			this.setStatus(`Reading ${blob.name}...`);
			const buffer = await this.library.decode(blob).catch(() => {
				throw new Error("the browser doesn't recognise it as audio");
			});
			if (buffer.duration < file.duration && !isSameLength(buffer.duration, file.duration)) {
				const answer = await this.ask(`${blob.name} is shorter than ${file.name} was, so some clips could end in silence. Use it anyway?`, [["Use it", "use"], ["Cancel", "cancel"]]);
				if (answer !== "use") return;
			}
			if (!this.getMissing().includes(file)) return; // It was deleted or found while this was waiting
			this.fillAudio(file, blob.name, blob, buffer);
			this.lastLocated = handle;
			this.setStatus(`Found ${blob.name}`);
			await this.updateLocked();
			const others = this.getMissing().length;
			this.missing.show(`Found ${blob.name}. The other ${others === 1 ? "file" : `${others} files`} might be in the same folder. The browser needs you to choose it before the editor can look.`, Boolean(handle));
		} catch (error) {
			if (error.name !== "AbortError") this.showProblem(`Couldn't use that file: ${error.message}`);
		}
	}

	// The status bar is hard to notice behind the window
	showProblem(message) {
		this.setStatus(message, true);
		if (this.missing.dialog.open) this.missing.show(message, Boolean(this.lastLocated));
	}

	// Looks for every missing file in a folder and the folders inside it
	async chooseFolder() {
		try {
			let files = null;
			if (window.showDirectoryPicker) {
				const folder = await window.showDirectoryPicker(this.lastLocated ? { startIn: this.lastLocated } : {});
				await this.folders.add(folder);
				this.setStatus("Looking for missing files...");
				files = await readFolder(folder);
			} else {
				files = (await this.pickWith("folderFiles")).map((file) => ({ path: file.webkitRelativePath, getFile: async () => file }));
				this.folders.addFiles(files);
				this.setStatus("Looking for missing files...");
			}
			const before = this.getMissing().length;
			const different = await this.findMissing(files);
			await this.updateLocked();
			const found = before - this.getMissing().length;
			const message = `Found ${count(found, "file")} in that folder.${different.length > 0 ? ` It also has ${different.join(", ")}, but with a different length. Locate it yourself if it's the right one.` : ""}`;
			this.setStatus(message);
			this.missing.show(message);
		} catch (error) {
			if (error.name !== "AbortError") this.showProblem(`Couldn't look in that folder: ${error.message}`);
		}
	}

	// The browser only asks for permission after a click, so the window has a button for folders which need it
	async updateLocked() {
		this.missing.locked = await this.folders.getLocked(this.getMissing().map((file) => this.library.get(file.audio).path));
	}

	// Asks to read each remembered folder, only until everything is found
	async searchRemembered() {
		try {
			const before = this.getMissing().length;
			for (const folder of this.missing.locked) {
				if (this.getMissing().length === 0) break;
				// It fails if the click was too long ago, after looking in a big folder. The button stays, to carry on from there
				const permission = await folder.requestPermission({ mode: "read" }).catch(() => "prompt");
				if (permission !== "granted") break;
				this.setStatus(`Looking in ${folder.name}...`);
				await this.findMissing(await readFolder(folder));
			}
			await this.updateLocked();
			const message = `Found ${count(before - this.getMissing().length, "file")}.`;
			this.setStatus(message);
			this.missing.show(message);
		} catch (error) {
			this.showProblem(`Couldn't look in the remembered folders: ${error.message}`);
		}
	}

	// Tries the most likely files first. Being the same length is what confirms it's the right one.
	// Returns the names of files which matched but weren't the right length
	async findMissing(candidates) {
		const different = [];
		for (const file of this.getMissing()) {
			let isDifferent = false;
			for (const candidate of rankMatches(this.library.get(file.audio).path, candidates)) {
				try {
					const blob = await candidate.getFile();
					const buffer = await this.library.decode(blob);
					if (!this.getMissing().includes(file)) break;
					if (isSameLength(buffer.duration, file.duration)) {
						this.fillAudio(file, candidate.path, blob, buffer);
						break;
					}
					isDifferent = true;
				} catch (error) {
					// It isn't audio, such as a transcript with the same name, or it can't be read
				}
			}
			if (isDifferent && this.getMissing().includes(file)) different.push(file.name);
		}
		return different;
	}

	// For browsers which can only pick files with an input. Nothing happens if it's cancelled
	pickWith(id) {
		const input = getElement(id);
		return new Promise(function(resolve) {
			input.onchange = function() {
				const files = [...input.files];
				input.value = ""; // So the same file can be chosen again
				if (files.length > 0) resolve(files);
			};
			input.click();
		});
	}

	// For editing a session which might not be on screen
	getProject(tab) {
		return tab === this.tab ? this.project : new Project(tab.session);
	}

	/* Tabs */

	showTab(tab) {
		if (tab === this.tab) return;
		this.finishEditing();
		if (this.engine.playing || this.isRecording) this.pause();
		Object.assign(this.tab, { view: this.view.getState(), cursor: this.cursor });
		this.tab = tab;
		getElement("timeline").classList.toggle("empty", !this.hasSession);
		for (const control of getElement("playback").querySelectorAll("button, input")) {
			control.disabled = !this.hasSession;
		}
		this.cursor = tab.cursor;
		this.view.setState(tab.view);
		this.setArea("clips"); // Otherwise pressing Delete could delete a track nobody clicked
		this.project.switchTo(tab.session);
		this.view.drawNow();
		this.showLooping();
		this.showPlayhead(this.view.playhead);
		this.meters.reset();
		this.setStatus("Ready");
	}

	// Anything half finished belongs to the session it was started in
	finishEditing() {
		if (isTyping(document.activeElement)) document.activeElement.blur();
		this.input.cancel();
		this.headers.cancel();
		this.files.cancel();
		this.project.commit();
	}

	// Lists the session if it's new
	openTab(tab) {
		if (!this.sessions.includes(tab)) this.sessions.push(tab);
		if (!this.tabs.includes(tab)) this.tabs.push(tab);
		this.showTab(tab);
	}

	newProject() {
		const names = new Set(this.sessions.map((tab) => tab.name));
		let name = DEFAULT_NAME;
		for (let number = 2; names.has(name); number++) name = `${DEFAULT_NAME} ${number}`;
		const tab = createTab(createNewProject(), name);
		tab.isNew = true;
		this.openTab(tab);
	}

	// The name is the file's name, and browsers can't rename files. So if it has a file, this counts as an unsaved
	// change, and saving asks where to put the new one
	renameTab(tab, name) {
		tab.name = name;
		if (!tab.isNew) {
			tab.handle = null;
			tab.session.saved = null;
		}
		this.update();
	}

	// Moves this many tabs to the right, going around at the ends
	stepTab(step) {
		if (!this.hasSession) return;
		this.showTab(this.tabs[(this.tabs.indexOf(this.tab) + step + this.tabs.length) % this.tabs.length]);
	}

	// Only hides it. The session stays in the Files panel as it was
	closeTab(tab) {
		if (tab === this.tab) this.finishEditing();
		const index = this.tabs.indexOf(tab);
		if (tab === this.tab) this.showTab(this.tabs[index + 1] || this.tabs[index - 1] || this.nothing);
		this.tabs.splice(index, 1);
		this.update();
	}

	closeOthers(tab) {
		this.showTab(tab);
		for (const other of this.tabs.filter((other) => other !== tab)) {
			this.closeTab(other);
		}
	}

	// Asks about unsaved changes first. Returns whether it was deleted. The files it used stay in the Files panel
	async deleteSession(tab) {
		if (tab === this.tab) {
			this.finishEditing();
			if (this.isRecording) this.pause();
		}
		if (isUnsaved(tab.session)) {
			const answer = await this.ask(`Save changes to ${tab.name}?`, [["Save", "save"], ["Don't save", "discard"], ["Cancel", "cancel"]]);
			// It might have been edited again while it was saving
			if (answer === "save" ? !(await this.save(tab)) || isUnsaved(tab.session) : answer !== "discard") return false;
		}
		if (this.tabs.includes(tab)) this.closeTab(tab);
		this.sessions = this.sessions.filter((other) => other !== tab);
		this.releaseAudio(new Set(getHistory(tab.session).map((group) => group.audio)));
		this.update();
		return true;
	}

	// Shows a question with some buttons, each given as its text and its answer. The first is the main one, and Escape
	// gives "cancel". This doesn't use the dialog's close event, as that can be late enough to be mistaken for the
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

	/* Files */

	async findOpen(handle) {
		for (const tab of this.sessions) {
			if (handle && tab.handle && await tab.handle.isSameEntry(handle)) return tab;
		}
		return null;
	}

	async open(file, handle) {
		this.setStatus(`Opening ${file.name}...`);
		try {
			// Two sessions saving to the same file would overwrite each other
			const existing = await this.findOpen(handle);
			if (existing) {
				this.openTab(existing);
				this.setStatus(`${existing.name} is already open`);
				return;
			}
			const { state, audio } = await readProjectFile(file);
			// The library has its own IDs. Audio which is already in the Files panel is shared
			const files = new Map();
			const different = []; // Which already have another transcript
			let isChanged = false;
			for (const [id, { path, duration, tiers }] of audio) {
				const taken = [...files.values()];
				const loaded = this.audioFiles.find((file) => !taken.includes(file) && isSameName(this.library.get(file.audio).path, path) && isSameLength(file.duration, duration));
				const used = loaded || this.addAudioFile(getFileName(path), this.library.addMissing(path, duration));
				files.set(id, used);
				const item = this.library.get(used.audio);
				if (item.tiers.length === 0 && tiers.length > 0) {
					this.setTranscript(used.audio, tiers);
				} else if (JSON.stringify(item.tiers) !== JSON.stringify(tiers)) {
					isChanged = true;
					if (tiers.length > 0) different.push(used.name);
				}
			}
			for (const group of state.groups) {
				group.audio = files.get(group.audio).audio;
			}
			const tab = createTab(state, file.name.replace(/\.phomeme$/, ""), handle);
			if (isChanged) tab.session.saved = null;
			this.openTab(tab);
			if (this.getMissing().length > 0) {
				await this.folders.searchAllowed(async (files) => {
					await this.findMissing(files);
					return this.getMissing().length === 0;
				});
				await this.updateLocked();
			}
			await this.downloadMissing([...files.values()], tab.name);
			this.setStatus(`Opened ${file.name}${different.length > 0 ? `. It had another transcript for ${different.join(", ")}, but the one already loaded was kept` : ""}`);
			const missing = [...files.values()].filter((file) => this.getMissing().includes(file)).length;
			if (missing > 0) this.missing.show(`${tab.name} uses ${missing === 1 ? "a file which isn't" : `${missing} files which aren't`} loaded. Locate one, or choose a folder to look for them all.`);
		} catch (error) {
			this.setStatus(`Couldn't open ${file.name}: ${error.message}`, true);
		}
	}

	async chooseProject() {
		if (!window.showOpenFilePicker) {
			getElement("projectFile").click();
			return;
		}
		try {
			const [handle] = await window.showOpenFilePicker({ types: [FILE_TYPE] });
			await this.open(await handle.getFile(), handle);
		} catch (error) {
			if (error.name !== "AbortError") this.setStatus(`Couldn't open the file: ${error.message}`, true);
		}
	}

	// Returns whether it was saved
	async save(tab = this.tab) {
		if (isTyping(document.activeElement)) document.activeElement.blur(); // Applies it, as it could be the name
		if (tab === this.tab) this.project.commit();
		const fileName = `${tab.name.replace(/[\\/:*?"<>|]/g, "_")}.phomeme`;
		try {
			if (!tab.handle && window.showSaveFilePicker) {
				tab.handle = await window.showSaveFilePicker({ suggestedName: fileName, types: [FILE_TYPE] });
				tab.name = tab.handle.name.replace(/\.phomeme$/, "");
			}
			await this.writeSession(tab, fileName);
			this.setStatus(`Saved ${tab.name}.phomeme`);
			// The recordings might get different names, which the session has to refer to
			if (await this.offerRecordings(tab) && tab.handle) await this.writeSession(tab, fileName);
			return true;
		} catch (error) {
			if (error.name !== "AbortError") this.setStatus(`Couldn't save: ${error.message}`, true);
			return false;
		}
	}

	async writeSession(tab, fileName) {
		const state = tab.session.state;
		const blob = createProjectFile(state, this.library);
		if (tab.handle) {
			await writeFile(tab.handle, blob);
		} else {
			download(blob, fileName);
		}
		// It may have been edited while saving, so this remembers what was saved
		tab.session.saved = state;
		tab.isNew = false;
		this.update();
	}

	// Sessions don't contain audio, so a recording would be lost if it's never saved as a file.
	// Returns whether any were saved
	async offerRecordings(tab) {
		const files = this.audioFiles.filter((file) => this.library.get(file.audio).isUnsaved && this.getClipsUsing(tab.session.state, new Set([file.audio])).length > 0);
		if (files.length === 0) return false;
		const isOne = files.length === 1;
		const answer = await this.ask(`${tab.name} uses ${isOne ? files[0].name : count(files.length, "recording")}, which only ${isOne ? "exists" : "exist"} in this window. Save ${isOne ? "it" : "them"} as ${isOne ? "a file" : "files"} too, or ${isOne ? "it" : "they"} will be lost when you close it.`, [[isOne ? "Save recording" : "Save recordings", "save"], ["Not now", "cancel"]]);
		return answer === "save" && this.saveRecordings(files, tab.handle);
	}

	// "near" is a file whose folder the browser should suggest. Returns whether they were saved
	async saveRecordings(files, near = null) {
		try {
			const folder = window.showDirectoryPicker ? await window.showDirectoryPicker({ mode: "readwrite", ...(near ? { startIn: near } : {}) }) : null;
			for (const file of files) {
				const item = this.library.get(file.audio);
				if (folder) {
					const name = await findFreeName(folder, file.name);
					await writeFile(await folder.getFileHandle(name, { create: true }), item.blob);
					item.path = `${folder.name}/${name}`;
					this.renameAudio(file.audio, name);
				} else {
					download(item.blob, file.name);
				}
				item.isUnsaved = false;
			}
			if (folder) await this.folders.add(folder);
			this.update();
			this.view.queueDraw();
			this.setStatus(`Saved ${files.map((file) => file.name).join(", ")}`);
			return true;
		} catch (error) {
			this.update();
			if (error.name !== "AbortError") this.setStatus(`Couldn't save the recording: ${error.message}`, true);
			return false;
		}
	}

	/* Controls */

	addButtons() {
		const actions = {
			toStart: () => this.seek(0),
			play: () => this.playOrPause(),
			record: () => this.toggleRecording(),
			stop: () => this.stop(),
			toEnd: () => this.goToEnd(),
			loop: () => this.toggleLoop(),
			zoomIn: () => this.view.zoomBy(1 / ZOOM_STEP),
			zoomOut: () => this.view.zoomBy(ZOOM_STEP),
			snap: () => this.toggleSnap(),
			fit: () => this.view.showAll(),
			addTrack: () => this.addTrack(),
			newProject: () => this.newProject()
		};
		for (const id of Object.keys(actions)) {
			getElement(id).addEventListener("click", actions[id]);
		}
		// Escape
		getElement("question").addEventListener("cancel", (e) => {
			e.preventDefault();
			this.answer("cancel");
		});
		getElement("audioFiles").addEventListener("change", async (e) => {
			const files = [...e.target.files];
			e.target.value = ""; // So the same file can be chosen again
			await this.importFiles(files, this.importPlace);
		});
		getElement("projectFile").addEventListener("change", async (e) => {
			const file = e.target.files[0];
			e.target.value = "";
			if (file) await this.open(file, null);
		});
		addTimeEditing(getElement("time"), (text) => {
			const time = parseTime(text);
			if (time === null) {
				this.setStatus("Type a time such as 4.5 or 1:20.5", true);
				this.showPlayhead(this.view.playhead);
				return;
			}
			this.setStatus("Ready");
			this.seek(time);
			this.view.show(time);
		}, {
			getScale: () => this.view.zoom,
			start: () => {
				this.startSeek();
				this.seekFrom = this.view.playhead;
			},
			move: (seconds) => {
				const time = Math.max(0, Math.min(this.view.length, this.seekFrom + seconds));
				this.seek(time);
				this.view.show(time);
			},
			end: () => this.endSeek(),
			cancel: () => {
				this.seek(this.seekFrom);
				this.endSeek();
			}
		});
		window.addEventListener("beforeunload", (e) => {
			if (this.isRecording || this.sessions.some((tab) => isUnsaved(tab.session)) || this.audioFiles.some((file) => this.library.get(file.audio).isUnsaved)) e.preventDefault();
		});
	}

	addClipSettings() {
		const trimBy = (state, seconds) => {
			for (const clip of state.clips) {
				if (this.view.selection.has(clip.id)) trimEnd(state, clip, clipEnd(clip) + seconds);
			}
		};
		for (const [id, edit, dragBy] of [
			["clipStart", (state, clip, time) => moveClips(state, new Set([clip.id]), time - clip.start, 0), (state, seconds) => moveClips(state, this.view.selection, seconds, 0)],
			["clipLength", (state, clip, time) => trimEnd(state, clip, clip.start + time), trimBy]
		]) {
			addTimeEditing(getElement(id), (text) => {
				const time = parseTime(text);
				if (time === null) {
					this.setStatus("Type a time such as 4.5 or 1:20.5", true);
				} else {
					this.setStatus("Ready");
					this.changeSelected((state, clip) => edit(state, clip, time));
				}
				this.updateClipSettings();
			}, {
				getScale: () => this.view.zoom,
				start: () => this.project.begin(),
				move: (seconds) => this.project.update((state) => dragBy(state, seconds)),
				end: () => this.project.commit(),
				cancel: () => this.project.cancel()
			});
		}
		this.clipMix = new MixControls(this.project, (state, name, value) => {
			for (const clip of state.clips) {
				if (this.view.selection.has(clip.id)) clip[name] = value;
			}
		});
		getElement("clipReversed").parentElement.before(this.clipMix.element);
		getElement("clipReversed").addEventListener("change", () => this.toggleReverse());
	}

	addShortcuts() {
		const actions = {
			playStop: () => this.togglePlaying(),
			playPause: () => this.playOrPause(),
			record: () => this.toggleRecording(),
			toStart: () => this.seek(0),
			toEnd: () => this.goToEnd(),
			loop: () => this.toggleLoop(),
			undo: () => this.undo(),
			redo: () => this.redo(),
			cut: () => this.cut(),
			copy: () => this.copy(),
			paste: () => this.paste(),
			duplicate: () => this.duplicate(),
			delete: () => this.delete(),
			selectAll: () => this.selectAll(),
			addTrack: () => this.addTrack(),
			split: () => this.split(),
			moveStart: () => this.moveToPlayhead(true),
			moveEnd: () => this.moveToPlayhead(false),
			trimStart: () => this.trimToPlayhead(true),
			trimEnd: () => this.trimToPlayhead(false),
			rippleDelete: () => this.rippleDelete(),
			rippleCut: () => this.rippleCut(),
			ripplePaste: () => this.paste(true),
			rippleDuplicate: () => this.duplicate(true),
			rippleTrimStart: () => this.rippleTrimToPlayhead(true),
			rippleTrimEnd: () => this.rippleTrimToPlayhead(false),
			reverse: () => this.toggleReverse(),
			zoomIn: () => this.view.zoomBy(1 / ZOOM_STEP),
			zoomOut: () => this.view.zoomBy(ZOOM_STEP),
			fit: () => this.view.showAll(),
			snap: () => this.toggleSnap(),
			centrePlayhead: () => this.toggleCentring(),
			new: () => this.newProject(),
			open: () => this.chooseProject(),
			save: () => this.save(),
			close: () => this.closeTab(this.tab),
			nextProject: () => this.stepTab(1),
			previousProject: () => this.stepTab(-1),
			import: () => this.chooseAudio(),
			preferences: () => this.preferences.open()
		};
		// Holding these down shouldn't do them over and over
		const once = ["playStop", "playPause", "record", "loop", "snap", "centrePlayhead", "new", "open", "save", "close", "import", "preferences", "addTrack", "reverse"];
		const withoutSession = ["new", "open", "import", "preferences", "delete", "selectAll", "snap", "centrePlayhead"];
		// These edit the project, so a drag has to make way for them
		const edits = ["cut", "paste", "duplicate", "delete", "selectAll", "addTrack", "split", "moveStart", "moveEnd", "trimStart", "trimEnd", "reverse",
			"rippleDelete", "rippleCut", "ripplePaste", "rippleDuplicate", "rippleTrimStart", "rippleTrimEnd"];
		// These can't happen while dragging, as they open windows, switch sessions or wait for something
		const notDragging = ["record", "new", "open", "save", "close", "nextProject", "previousProject", "import", "preferences"];
		const runWhileDragging = (command) => {
			const { input } = this;
			if (notDragging.includes(command)) return;
			// Undoing part of a drag would be done again by the next movement
			if (["undo", "redo"].includes(command) && (this.project.isChanging || input.isEditing)) return;
			// Deleting files can ask a question
			if (["delete", "selectAll"].includes(command) && this.area === "files") return;
			if (edits.includes(command)) {
				// Sliders and other controls can't be interrupted
				if (!this.project.isChanging || input.isEditing) input.interrupt(actions[command]);
			} else if (input.rulerDrag && ["playStop", "playPause"].includes(command)) {
				// It's silent while the playhead is held, so this decides what happens afterwards
				this.wasPlaying = !this.wasPlaying;
			} else {
				actions[command]();
				// The mouse is over a different time now
				if (input.drag && ["zoomIn", "zoomOut", "fit"].includes(command)) input.apply();
			}
		};
		window.addEventListener("keydown", (e) => {
			if (document.querySelector("dialog[open]")) return;
			if (e.key === "Escape") {
				// Escape cancels dragging first, and otherwise clears the range and gap
				if (!e.defaultPrevented && !this.input.isDragging && !this.project.isChanging && !this.headers.drag && !this.headers.resizing && !isTyping(e.target)) {
					this.clearRange();
					this.view.gap = null;
					this.view.queueDraw();
				}
				this.input.cancel();
				this.headers.cancel();
				this.projectTabs.cancel();
				this.files.cancel();
				releaseFocus();
				return;
			}
			const keys = readKeys(e);
			// Enter presses whatever was reached with Tab, so Space is always free to play. Browsers don't do this for tick boxes
			if (keys === "Enter" && e.target.matches("button:focus-visible, input[type=checkbox]:focus-visible")) {
				if (e.target.matches("input") && !e.repeat) e.target.click();
				return;
			}
			const command = keys && this.shortcuts.find(keys);
			if (!command) return;
			// Text boxes need most keys for themselves
			if (isTyping(e.target) && !(["open", "save"].includes(command) && (e.ctrlKey || e.metaKey))) return;
			if (e.target.matches("input[type=range]") && ["Home", "End", "Up", "Down", "Left", "Right", "PageUp", "PageDown"].includes(keys)) return;
			e.preventDefault();
			if (keys === "Space") releaseFocus(); // Or some browsers would press the button when the key is let go
			if (!this.hasSession && !withoutSession.includes(command)) return;
			if (e.repeat && once.includes(command)) return;
			if (this.input.isDragging || this.project.isChanging) {
				runWhileDragging(command);
			} else {
				actions[command]();
			}
		});
	}


	/* Menus */

	addMenus() {
		addMenuBar(new Map([
			[getElement("fileMenu"), () => this.getFileMenu()],
			[getElement("editMenu"), () => this.getEditMenu()],
			[getElement("viewMenu"), () => this.getViewMenu()],
			[getElement("windowMenu"), () => this.docking.getMenuItems()]
		]));
		getElement("filesPanel").addEventListener("pointerdown", () => this.setArea("files"));
		getElement("filesPanel").addEventListener("focusin", () => this.setArea("files"));
		getElement("clipPanel").addEventListener("pointerdown", () => this.setArea("clips"));
		getElement("lanes").addEventListener("pointerdown", () => this.setArea("clips"));

		const menus = {
			lanes: (e) => this.getLanesMenu(e),
			ruler: (e) => this.getRulerMenu(e),
			overview: () => [{ label: "Fit to window", action: () => this.view.showAll() }],
			headers: (e) => this.getTrackMenu(e),
			filesPanel: (e) => this.getFilesMenu(e),
			addPreset: (e) => this.presetWindow.getMenuItems(e.target),
			projects: (e) => this.getProjectMenu(e)
		};
		window.addEventListener("contextmenu", (e) => {
			// Text boxes keep the browser's menu, for its copy, paste and spelling
			if (e.target.closest("input[type=text]:not([readonly])")) return;
			e.preventDefault();
			if (this.input.isDragging || this.project.isChanging) return;
			const control = findControl(e.target);
			if (control) {
				showMenu(e.clientX, e.clientY, control.getMenuItems());
				return;
			}
			if (getElement("record").contains(e.target)) {
				this.showRecordMenu(e.clientX, e.clientY);
				return;
			}
			const id = Object.keys(menus).find((id) => getElement(id).contains(e.target));
			const items = id ? menus[id](e) : [];
			if (items.length > 0) showMenu(e.clientX, e.clientY, items);
		});
	}

	getFileMenu() {
		return [
			{ label: "New", shortcut: this.shortcuts.getFirst("new"), action: () => this.newProject() },
			{ label: "Open...", shortcut: this.shortcuts.getFirst("open"), action: () => this.chooseProject() },
			{ label: "Save", shortcut: this.shortcuts.getFirst("save"), disabled: !this.hasSession, action: () => this.save() },
			{ label: "Close", shortcut: this.shortcuts.getFirst("close"), disabled: !this.hasSession, action: () => this.closeTab(this.tab) },
			null,
			{ label: "Import...", action: () => this.chooseAudio() },
			{ label: "Add preset...", action: () => this.presetWindow.show() },
			{ label: "Missing files...", disabled: this.getMissing().length === 0, action: () => this.showMissing() }
		];
	}

	getProjectMenu(e) {
		const create = { label: "New", shortcut: this.shortcuts.getFirst("new"), action: () => this.newProject() };
		const tab = this.projectTabs.find(e.target);
		if (!tab) return [create];
		return [
			create,
			{ label: "Rename", action: () => this.projectTabs.rename(tab) },
			{ label: "Save", action: () => this.save(tab) },
			null,
			{ label: "Close", action: () => this.closeTab(tab) },
			{ label: "Close others", disabled: this.tabs.length === 1, action: () => this.closeOthers(tab) }
		];
	}

	getEditMenu() {
		const noClips = this.selected.length === 0;
		const canCopy = this.copyable.length > 0;
		const canDelete = { files: this.files.selection.size > 0, tracks: this.view.activeTrack !== null, clips: !noClips || this.view.gap !== null || this.view.isRangeActive }[this.area];
		return [
			{ label: "Undo", shortcut: this.shortcuts.getFirst("undo"), disabled: this.project.undoStack.length === 0, action: () => this.undo() },
			{ label: "Redo", shortcut: this.shortcuts.getFirst("redo"), disabled: this.project.redoStack.length === 0, action: () => this.redo() },
			null,
			{ label: "Cut", shortcut: this.shortcuts.getFirst("cut"), disabled: !canCopy, action: () => this.cut() },
			{ label: "Copy", shortcut: this.shortcuts.getFirst("copy"), disabled: !canCopy, action: () => this.copy() },
			{ label: "Paste at playhead", shortcut: this.shortcuts.getFirst("paste"), disabled: !this.hasSession || this.copied.clips.length === 0, action: () => this.paste() },
			{ label: "Duplicate", shortcut: this.shortcuts.getFirst("duplicate"), disabled: noClips, action: () => this.duplicate() },
			{ label: "Delete", shortcut: this.shortcuts.getFirst("delete"), disabled: !canDelete, action: () => this.delete() },
			{ label: "Select all", shortcut: this.shortcuts.getFirst("selectAll"), action: () => this.selectAll() },
			null,
			{ label: "Ripple cut", shortcut: this.shortcuts.getFirst("rippleCut"), disabled: !canCopy, action: () => this.rippleCut() },
			{ label: "Ripple paste at playhead", shortcut: this.shortcuts.getFirst("ripplePaste"), disabled: !this.hasSession || this.copied.clips.length === 0, action: () => this.paste(true) },
			{ label: "Ripple duplicate", shortcut: this.shortcuts.getFirst("rippleDuplicate"), disabled: noClips, action: () => this.duplicate(true) },
			{ label: "Ripple delete", shortcut: this.shortcuts.getFirst("rippleDelete"), disabled: this.area !== "clips" || !canDelete, action: () => this.rippleDelete() },
			null,
			{ label: "Split at playhead", shortcut: this.shortcuts.getFirst("split"), disabled: this.project.state.clips.length === 0, action: () => this.split() },
			{ label: "Reverse", shortcut: this.shortcuts.getFirst("reverse"), checked: this.isReversed, disabled: noClips, action: () => this.toggleReverse() },
			{ label: "Add track", shortcut: this.shortcuts.getFirst("addTrack"), disabled: !this.hasSession, action: () => this.addTrack() },
			null,
			{ label: "Preferences...", shortcut: this.shortcuts.getFirst("preferences"), action: () => this.preferences.open() }
		];
	}

	getViewMenu() {
		return [
			{ label: "Zoom in", shortcut: this.shortcuts.getFirst("zoomIn"), disabled: !this.hasSession, action: () => this.view.zoomBy(1 / ZOOM_STEP) },
			{ label: "Zoom out", shortcut: this.shortcuts.getFirst("zoomOut"), disabled: !this.hasSession, action: () => this.view.zoomBy(ZOOM_STEP) },
			{ label: "Fit to window", disabled: !this.hasSession, action: () => this.view.showAll() },
			null,
			{ label: "Snap", shortcut: this.shortcuts.getFirst("snap"), checked: this.input.canSnap, action: () => this.toggleSnap() },
			{ label: "Centred playhead", shortcut: this.shortcuts.getFirst("centrePlayhead"), checked: this.view.centresPlayhead, action: () => this.toggleCentring() }
		];
	}

	getLanesMenu(e) {
		const box = getElement("lanes").getBoundingClientRect();
		const hit = this.view.findClip(e.clientX - box.left, e.clientY - box.top);
		const track = this.project.state.tracks[this.view.toRow(e.clientY - box.top)];
		this.activateRow(this.view.toRow(e.clientY - box.top));
		const paste = { label: "Paste at playhead", shortcut: this.shortcuts.getFirst("paste"), disabled: this.copied.clips.length === 0, action: () => this.paste() };
		const ripplePaste = { label: "Ripple paste at playhead", shortcut: this.shortcuts.getFirst("ripplePaste"), disabled: this.copied.clips.length === 0, action: () => this.paste(true) };
		if (this.view.isInRange(e.clientX - box.left, e.clientY - box.top)) {
			this.selectRange(this.view.range);
			this.setArea("clips");
			const isEmpty = this.copyable.length === 0;
			return [
				{ label: "Cut", shortcut: this.shortcuts.getFirst("cut"), disabled: isEmpty, action: () => this.cut() },
				{ label: "Copy", shortcut: this.shortcuts.getFirst("copy"), disabled: isEmpty, action: () => this.copy() },
				paste,
				ripplePaste,
				null,
				{ label: "Loop", shortcut: this.shortcuts.getFirst("loop"), checked: this.view.isLooping, action: () => this.toggleLoop() },
				{ label: "Clear range", action: () => this.clearRange() },
				{ label: "Delete range", shortcut: this.shortcuts.getFirst("delete"), action: () => this.deleteRange() },
				{ label: "Ripple delete range", shortcut: this.shortcuts.getFirst("rippleDelete"), action: () => this.rippleDelete() }
			];
		}
		if (!hit) {
			const place = this.getPlace(e);
			this.select(new Set());
			if (track) this.selectGap(track.id, this.view.toTime(e.clientX - box.left));
			return [
				...(this.view.gap ? [{ label: "Delete gap", shortcut: this.shortcuts.getFirst("delete"), action: () => this.deleteGap() }, null] : []),
				paste,
				ripplePaste,
				{ label: "Select all", shortcut: this.shortcuts.getFirst("selectAll"), disabled: this.project.state.clips.length === 0, action: () => {
					this.setArea("clips");
					this.selectAll();
				} },
				null,
				{ label: "Add track", action: () => this.addTrack() },
				{ label: "Import...", action: () => this.chooseAudio(place) },
				null,
				{ label: "Fit to window", action: () => this.view.showAll() }
			];
		}
		// Right clicking part of the selection affects all of it
		if (!this.view.selection.has(hit.clip.id)) this.select(new Set([hit.clip.id]));
		const time = this.view.playhead;
		const isInside = this.selected.some((clip) => time > clip.start && time < clipEnd(clip));
		const { audio } = findById(this.project.state.groups, hit.clip.group);
		return [
			...(this.library.isMissing(audio) ? [{ label: "Locate file...", action: () => this.locate(audio) }, null] : []),
			{ label: "Cut", shortcut: this.shortcuts.getFirst("cut"), action: () => this.cut() },
			{ label: "Copy", shortcut: this.shortcuts.getFirst("copy"), action: () => this.copy() },
			paste,
			ripplePaste,
			{ label: "Duplicate", shortcut: this.shortcuts.getFirst("duplicate"), action: () => this.duplicate() },
			null,
			{ label: "Split at playhead", shortcut: this.shortcuts.getFirst("split"), disabled: !isInside, action: () => this.split() },
			{ label: "Trim start to playhead", shortcut: this.shortcuts.getFirst("trimStart"), disabled: !isInside, action: () => this.trimToPlayhead(true) },
			{ label: "Trim end to playhead", shortcut: this.shortcuts.getFirst("trimEnd"), disabled: !isInside, action: () => this.trimToPlayhead(false) },
			{ label: "Reverse", shortcut: this.shortcuts.getFirst("reverse"), checked: this.isReversed, action: () => this.toggleReverse() },
			null,
			...this.getTranscriptItems(audio),
			null,
			{ label: "Show clip settings", disabled: this.docking.isVisible("clip"), action: () => this.docking.open("clip") },
			{ label: "Delete", shortcut: this.shortcuts.getFirst("delete"), action: () => this.deleteClips() },
			{ label: "Ripple delete", shortcut: this.shortcuts.getFirst("rippleDelete"), action: () => this.rippleDelete() }
		];
	}

	getRulerMenu(e) {
		const time = Math.max(0, this.view.toTime(e.clientX - getElement("ruler").getBoundingClientRect().left));
		return [
			{ label: "Play from here", action: () => {
				this.seek(time);
				if (!this.engine.playing) this.play();
			} },
			{ label: "Move playhead here", action: () => this.seek(time) },
			null,
			{ label: "Loop", shortcut: this.shortcuts.getFirst("loop"), checked: this.view.isLooping, action: () => this.toggleLoop() },
			{ label: "Clear range", disabled: !this.view.range, action: () => this.clearRange() },
			null,
			{ label: "Snap", checked: this.input.canSnap, action: () => this.toggleSnap() },
			{ label: "Fit to window", action: () => this.view.showAll() }
		];
	}

	getTrackMenu(e) {
		const add = { label: "Add track", action: () => this.addTrack() };
		const found = this.headers.find(e.target);
		if (!found) return [add];
		const id = found.id;
		const tracks = this.project.state.tracks;
		const row = tracks.findIndex((track) => track.id === id);
		const clips = this.project.state.clips.filter((clip) => clip.track === id);
		return [
			{ label: "Rename", action: () => this.headers.rename(id) },
			{ label: "Select its clips", disabled: clips.length === 0, action: () => this.select(new Set(clips.map((clip) => clip.id))) },
			null,
			{ label: "Move up", disabled: row === 0, action: () => this.project.change((state) => moveTrack(state, id, row - 1)) },
			{ label: "Move down", disabled: row === tracks.length - 1, action: () => this.project.change((state) => moveTrack(state, id, row + 1)) },
			null,
			{ label: "Reset volume", disabled: tracks[row].volume === 0, action: () => this.changeTrack(id, (track) => { track.volume = 0; }) },
			{ label: "Reset panning", disabled: tracks[row].pan === 0, action: () => this.changeTrack(id, (track) => { track.pan = 0; }) },
			{ label: "Reset height", disabled: tracks[row].height === undefined, action: () => this.headers.resetHeight(id) },
			null,
			add,
			{ label: "Delete track", action: () => this.deleteTrack(id) }
		];
	}

	getFilesMenu(e) {
		const id = this.files.getId(e.target);
		const general = [
			{ label: "Import...", action: () => this.chooseAudio() },
			{ label: "Add preset...", action: () => this.presetWindow.show() },
			{ label: "Select all", shortcut: this.shortcuts.getFirst("selectAll"), action: () => this.files.selectAll() }
		];
		if (id === null) return general;
		if (!this.files.selection.has(id)) this.files.select([id]);
		const ids = this.files.selection;
		const end = [null, ...general, null, { label: "Delete", shortcut: this.shortcuts.getFirst("delete"), action: () => this.deleteEntries() }];
		const tab = this.sessions.find((tab) => tab.id === id);
		if (tab) {
			return [
				{ label: "Open", shortcut: "Enter", action: () => this.openTab(tab) },
				{ label: "Rename", action: () => {
					this.openTab(tab);
					this.projectTabs.rename(tab);
				} },
				{ label: "Save", action: () => this.save(tab) },
				...end
			];
		}
		if (this.presets.find(id)) {
			const group = this.presets.find(id);
			return [
				{ label: group.isOpen ? "Close" : "Open", shortcut: "Enter", action: () => this.presets.toggle(id) },
				...(group.parts.some((part) => part.state === "failed") ? [{ label: "Retry failed downloads", action: () => this.presets.retry(group.parts) }] : []),
				...end
			];
		}
		const files = this.getAudioFiles(ids);
		const clips = this.getClipsUsing(this.project.state, new Set(files.map((file) => file.audio)));
		const recordings = files.filter((file) => this.library.get(file.audio).isUnsaved);
		const part = this.presets.findPart(id);
		const [file] = this.getAudioFiles([id]);
		const isFailed = Boolean(part) && part.state === "failed";
		return [
			...(file && this.library.isMissing(file.audio) ? [{ label: "Locate file...", action: () => this.locate(file.audio) }, null] : []),
			...(recordings.length > 0 ? [{ label: "Save recording...", action: () => this.saveRecordings(recordings) }, null] : []),
			...(isFailed ? [{ label: "Retry download", action: () => this.presets.retry(this.presets.parts.filter((part) => ids.has(part.id))) }, null] : []),
			{ label: "Add at playhead", shortcut: "Enter", disabled: !this.hasSession || (!file && !(part.state === "ready" && part.blob)), action: () => this.placeEntries([...ids]) },
			{ label: "Select its clips", disabled: clips.length === 0, action: () => this.select(new Set(clips.map((clip) => clip.id))) },
			...(ids.size === 1 && file ? [null, ...this.getTranscriptItems(file.audio)] : []),
			...end
		];
	}

	setPreview(preview) {
		this.view.preview = preview;
		this.view.queueDraw();
	}

	// Where files would go on the timeline if they were dropped at the mouse
	getPlace(e) {
		const box = getElement("lanesWindow").getBoundingClientRect();
		let start = Math.max(0, this.view.toTime(e.clientX - box.left));
		if (this.input.canSnap !== e.altKey) {
			const targets = [0, this.view.playhead, ...this.project.state.clips.flatMap((clip) => [clip.start, clipEnd(clip)])];
			start = Math.max(0, start + findSnap([start], targets, 8 * this.view.zoom));
		}
		return { row: this.view.toRow(e.clientY - box.top), start: start };
	}

	addDropping() {
		const lanes = getElement("lanesWindow");
		window.addEventListener("dragover", (e) => {
			const hasFiles = e.dataTransfer.types.includes("Files");
			if (!hasFiles && this.draggedFiles.length === 0) return;
			if (!e.defaultPrevented) e.dataTransfer.dropEffect = "copy"; // The Files panel has already chosen when reordering
			e.preventDefault();
			// The length of a file isn't known until it's imported
			const durations = hasFiles ? [2 * this.view.zoom] : this.draggedFiles.map(({ duration }) => duration || 2 * this.view.zoom);
			const place = this.getPlace(e);
			this.setPreview(lanes.contains(e.target) ? durations.map((duration, i) => ({ row: place.row + i, start: place.start, duration: duration })) : []);
		});
		window.addEventListener("dragleave", (e) => {
			if (!e.relatedTarget) this.setPreview([]);
		});
		window.addEventListener("drop", async (e) => {
			const files = [...e.dataTransfer.files];
			if (files.length === 0 && this.draggedFiles.length === 0) return;
			e.preventDefault();
			this.setPreview([]);
			const place = lanes.contains(e.target) ? this.getPlace(e) : null;
			// One transcript dropped onto a recording is for that one, whatever it's called
			const audio = files.length === 1 && isTranscript(files[0].name) ? this.findAudio(e) : null;
			if (audio) {
				await this.useTranscript(audio, files[0]);
				return;
			}
			const projects = files.filter((file) => file.name.endsWith(".phomeme"));
			if (projects.length > 0) {
				// Audio goes first, so the sessions can find it
				const audio = files.filter((file) => !projects.includes(file));
				if (audio.length > 0) await this.importFiles(audio);
				for (const project of projects) {
					await this.open(project, null);
				}
				return;
			}
			if (files.length > 0) {
				await this.importFiles(files, place);
			} else if (place) {
				const tab = this.tab;
				const loaded = await this.loadPlaceable(this.draggedFiles);
				if (tab === this.tab) this.place(loaded, place.row, place.start);
			}
		});
	}
}

new Studio();
