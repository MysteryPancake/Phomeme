// Which sessions and recordings are open, and which one is on screen

import { getSourceEnd, removeExtension, toRecordingTime } from "./Clips.js";
import { getLeadKind } from "./Recordings.js";
import { getElement, getPicture, isTyping } from "./Page.js";
import { isUnsaved, Project } from "./Project.js";
import { ProjectTabs } from "./ProjectTabs.js";
import { createFileTab, createNewProject, createTab, DEFAULT_NAME } from "./Tab.js";

const CONTEXT = 0.25; // How many seconds are visible around a selected part, at least. Phonemes are hard to judge alone
const SAME_TIME = 1e-4; // Seconds, the same as in Labels.js
const SESSION_CONTROLS = ["record", "tempo", "beats", "beatUnit", "metronome", "slipTool", "rippleTool", "driftTool", "glideTool"]; // Disabled for recordings

export class Tabs {
	constructor(studio) {
		this.studio = studio;
		const { project, library, view, engine, input } = studio;
		Object.assign(this, { project, library, view, engine, input });
		// Reuse the project's initial empty state without creating a tab or a Files entry.
		this.nothing = { session: project.session, view: view.getState(), cursor: 0 };
		this.current = this.nothing;
		this.sessions = [];
		this.open = []; // The open ones, which can also be recordings
		this.fileTabs = []; // The tabs of recordings which have been opened. They keep their undo while closed
		this.lastSession = null; // The last session which was on screen
		this.row = new ProjectTabs(getElement("projectTabs"), {
			show: (tab) => this.show(tab),
			close: (tab) => this.close(tab),
			rename: (tab, name) => this.rename(tab, name),
			move: (tab, index) => {
				this.move(tab, index);
				this.studio.update();
			},
			// It already moved while it was being dragged, and the whole drag is one undo
			finishMove: (tab, startIndex) => {
				const index = this.open.indexOf(tab);
				this.move(tab, startIndex);
				this.studio.fileHistory.record("reordering", () => this.move(tab, index));
				this.studio.update();
			}
		});
	}

	move(tab, index) {
		this.open = this.open.filter((other) => other !== tab);
		this.open.splice(index, 0, tab);
	}

	get hasSession() {
		return this.current !== this.nothing;
	}

	// If a recording is on screen instead of a session
	get isFile() {
		return this.current.files !== undefined;
	}

	isUnsaved(tab) {
		if (!tab.files) return isUnsaved(tab.session);
		return Object.values(tab.files).some((id) => this.library.isEditUnsaved(this.library.get(id)));
	}

	// Files have their name without its extension, and recordings have the name of their group
	describe(tab) {
		const isUnsaved = this.isUnsaved(tab);
		if (!tab.files) return { name: tab.name, isUnsaved: isUnsaved };
		const [file, ...others] = Object.values(tab.files).map((id) => this.library.get(id));
		const name = others.length > 0 ? this.library.getGroup(file.id).name : removeExtension(file.name);
		return { name: name, isUnsaved: isUnsaved, picture: getPicture(getLeadKind(tab.files)) };
	}

	// In the window's title and the row of tabs
	showNames() {
		const current = this.hasSession && this.describe(this.current);
		document.title = current ? `${current.name}${current.isUnsaved ? " \u25cf" : ""} - Phomeme` : "Phomeme";
		this.row.update(this.open, this.current, (tab) => this.describe(tab));
	}

	// For editing a session which might not be on screen
	getProject(tab) {
		return tab === this.current ? this.project : new Project(tab.session);
	}

	// Startup and closing the last tab use the same empty workspace.
	updateMode() {
		getElement("timeline").classList.toggle("empty", !this.hasSession);
		getElement("timeline").classList.toggle("single", this.isFile);
		for (const control of getElement("playback").querySelectorAll("button, input")) {
			control.disabled = !this.hasSession || (this.isFile && SESSION_CONTROLS.includes(control.id));
		}
		this.view.isSingle = this.isFile;
		this.view.labelSelection = null;
		this.engine.metronome = this.isFile ? null : this.studio.metronome;
		this.studio.docking.setAvailable("piano", this.hasSession && !this.isFile);
		this.studio.trackList.show();
	}

	show(tab) {
		if (tab === this.current) return;
		this.finishEditing();
		if (this.engine.playing || this.studio.recording.isOn) this.studio.playback.pause();
		Object.assign(this.current, { view: this.view.getState(), cursor: this.studio.playback.cursor });
		this.current = tab;
		if (this.hasSession && !this.isFile) this.lastSession = tab;
		this.updateMode();
		this.studio.playback.cursor = tab.cursor;
		this.view.setState(tab.view);
		this.studio.setArea("clips"); // Otherwise pressing Delete could delete a track nobody clicked
		this.project.switchTo(tab.session);
		this.view.drawNow();
		this.studio.playback.showLooping();
		this.studio.playback.showPlayhead(this.view.playhead);
		this.studio.meters.reset();
		this.studio.setStatus("Ready");
	}

	// Anything half finished belongs to the session it was started in
	finishEditing() {
		if (isTyping(document.activeElement)) document.activeElement.blur();
		this.input.cancel();
		this.studio.headers.cancel();
		this.studio.pianoRoll.editing.cancel();
		this.studio.files.list.cancel();
		this.project.commit();
	}

	// Lists the session if it's new
	openSession(tab) {
		if (!this.sessions.includes(tab)) this.sessions.push(tab);
		if (!this.open.includes(tab)) this.open.push(tab);
		this.show(tab);
	}

	create() {
		const names = new Set(this.sessions.map((tab) => tab.name));
		let name = DEFAULT_NAME;
		for (let number = 2; names.has(name); number++) name = `${DEFAULT_NAME} ${number}`;
		const tab = createTab(createNewProject(), name);
		tab.isNew = true;
		this.openSession(tab);
	}

	// The name is the file's name, and browsers can't rename files. So if it has a file, this counts as an unsaved
	// change, and saving asks where to put the new one
	rename(tab, name) {
		if (tab.files) {
			this.studio.files.renameFiles(Object.values(tab.files).map((id) => this.library.get(id)), name);
			return;
		}
		this.studio.fileHistory.record("renaming", () => {
			tab.name = name;
			if (!tab.isNew) {
				tab.handle = null;
				tab.session.saved = null;
			}
		});
		this.studio.update();
	}

	// Moves this many tabs to the right, going around at the ends
	step(step) {
		if (!this.hasSession) return;
		this.show(this.open[(this.open.indexOf(this.current) + step + this.open.length) % this.open.length]);
	}

	// Only hides it. It stays in the Files panel as it was
	close(tab) {
		if (tab === this.current) this.finishEditing();
		const index = this.open.indexOf(tab);
		if (tab === this.current) this.show(this.open[index + 1] || this.open[index - 1] || this.nothing);
		this.open.splice(index, 1);
		this.studio.update();
	}

	closeOthers(tab) {
		this.show(tab);
		for (const other of this.open.filter((other) => other !== tab)) {
			this.close(other);
		}
	}

	// Asks about unsaved changes before deleting a session. Returns whether it can be
	async confirmDelete(tab) {
		if (tab === this.current) {
			this.finishEditing();
			if (this.studio.recording.isOn) this.studio.playback.pause();
		}
		if (isUnsaved(tab.session)) {
			const answer = await this.studio.ask(`Save changes to ${tab.name}?`, [["Save", "save"], ["Don't save", "discard"]]);
			// It might have been edited again while it was saving
			if (answer === "save" ? !(await this.studio.saving.save(tab)) || isUnsaved(tab.session) : answer !== "discard") return false;
		}
		return true;
	}

	// Deletes a session. The files it used stay in the Files panel
	remove(tab) {
		if (this.open.includes(tab)) this.close(tab);
		this.sessions = this.sessions.filter((other) => other !== tab);
	}

	/* Recordings and files, see createFileTab in Tab.js */

	// Opens a file's recording, or only the file. Each has its own tab
	openFile(file, isAlone = false) {
		const files = isAlone ? { [file.kind]: file.id } : this.library.getGroupFiles(file.id);
		const ids = Object.values(files);
		let tab = this.fileTabs.find((tab) => ids.length === Object.keys(tab.files).length && ids.every((id) => Object.values(tab.files).includes(id)));
		if (!tab) {
			tab = createFileTab({ ...this.library.getSource(file), files: files, ...(isAlone ? { duration: file.duration } : {}) }, this.library.get(files.transcript), this.library.get(files.audio));
			this.fileTabs.push(tab);
		}
		if (!this.open.includes(tab)) this.open.push(tab);
		this.show(tab);
	}

	// Opens a clip's recording and shows the part which the clip uses, with the playhead at the same sound.
	// Another part can be selected instead, as { start, end, tier } in the recording's time. If that's exactly one label in the
	// tier, the label is selected too, so it can be renamed or deleted straight away
	openClip(clip, time, part = null) {
		const files = this.view.getFiles(clip);
		const position = toRecordingTime(clip, time);
		this.openFile(this.library.get(files[getLeadKind(files)]), Object.keys(files).length === 1);
		this.studio.playback.seek(position);
		const { start, end } = part || { start: clip.offset, end: getSourceEnd(clip) };
		if (part) {
			this.studio.selectRange({ top: 0, bottom: 0, start: start, end: end });
			this.studio.finishRange();
			const { tier = 0 } = part;
			const labels = this.project.state.tiers[tier]?.labels || [];
			const index = labels.findIndex((label) => Math.abs(label.start - start) < SAME_TIME && Math.abs(label.end - end) < SAME_TIME);
			this.studio.timing.select(index === -1 ? null : { clip: this.project.state.clips[0], tier: tier, index: index });
		}
		const margin = Math.max((end - start) * 0.1, part ? CONTEXT : 0);
		this.view.setView(start - margin, (end - start + margin * 2) / this.view.width);
	}

	// The tabs which show a file, by itself or in a recording
	getFileTabs(id) {
		return this.fileTabs.filter((tab) => Object.values(tab.files).includes(id));
	}

	// Every version in its undo shares these
	resizeFileTab(tab, duration) {
		const { groups: [group], clips: [clip] } = tab.session.state;
		if (group.duration === duration) return;
		group.duration = duration;
		clip.duration = duration;
		Object.assign(tab.view, { showsAll: true, lastWidth: null, lastLength: 0 });
		if (tab === this.current) {
			this.view.lastLength = 0;
			this.view.showAll();
		}
	}

	// For the tabs of recordings, when there's nothing left to show in them
	forget(tabs) {
		for (const tab of tabs) {
			if (this.open.includes(tab)) this.close(tab);
		}
		this.fileTabs = this.fileTabs.filter((tab) => !tabs.includes(tab));
	}
}
