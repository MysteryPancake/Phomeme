// Which sessions and recordings are open, and which one is on screen

import { findById, removeExtension, toRecordingTime } from "./Clips.js";
import { getLeadKind } from "./Layers.js";
import { getElement, getPicture, isTyping } from "./Page.js";
import { createState, isUnsaved, Project } from "./Project.js";
import { ProjectTabs } from "./ProjectTabs.js";
import { createFileTab, createNewProject, createTab, DEFAULT_NAME, getGroupFiles, getHistory } from "./Tab.js";

const SESSION_CONTROLS = ["record", "tempo", "beats", "beatUnit", "metronome"]; // Disabled for recordings

export class Tabs {
	constructor(studio, first) {
		this.studio = studio;
		const { project, library, view, engine, input } = studio;
		Object.assign(this, { project, library, view, engine, input });
		this.current = first; // The one on screen, from createTab
		this.sessions = [first];
		this.open = [first]; // The open ones, which can also be recordings
		this.fileTabs = []; // The tabs of recordings which have been opened. They keep their undo while closed
		this.lastSession = first; // The last session which was on screen
		this.nothing = createTab(createState(), ""); // Stands in for a session while none are open. It never changes
		this.row = new ProjectTabs(getElement("projectTabs"), {
			show: (tab) => this.show(tab),
			close: (tab) => this.close(tab),
			rename: (tab, name) => this.rename(tab, name),
			move: (tab, index) => {
				this.open = this.open.filter((other) => other !== tab);
				this.open.splice(index, 0, tab);
				this.studio.update();
			}
		});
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
		return Boolean(tab.files.transcript) && this.library.isTimingUnsaved(this.library.get(tab.files.transcript));
	}

	// Files have their name without its extension, and recordings have the name of their link
	describe(tab) {
		const isUnsaved = this.isUnsaved(tab);
		if (!tab.files) return { name: tab.name, isUnsaved: isUnsaved };
		const [file, ...others] = Object.values(tab.files).map((id) => this.library.get(id));
		const name = others.length > 0 ? this.library.getLink(file.id).name : removeExtension(file.name);
		return { name: name, isUnsaved: isUnsaved, picture: getPicture(getLeadKind(tab.files)) };
	}

	// In the window's title and the row of tabs
	showNames() {
		document.title = this.hasSession ? `${this.isUnsaved(this.current) ? "\u25cf " : ""}${this.describe(this.current).name} - Phomeme` : "Phomeme";
		this.row.update(this.open, this.current, (tab) => this.describe(tab));
	}

	// For editing a session which might not be on screen
	getProject(tab) {
		return tab === this.current ? this.project : new Project(tab.session);
	}

	show(tab) {
		if (tab === this.current) return;
		this.finishEditing();
		if (this.engine.playing || this.studio.recording.isOn) this.studio.playback.pause();
		Object.assign(this.current, { view: this.view.getState(), cursor: this.studio.playback.cursor });
		this.current = tab;
		if (this.hasSession && !this.isFile) this.lastSession = tab;
		getElement("timeline").classList.toggle("empty", !this.hasSession);
		getElement("timeline").classList.toggle("single", this.isFile);
		for (const control of getElement("playback").querySelectorAll("button, input")) {
			control.disabled = !this.hasSession || (this.isFile && SESSION_CONTROLS.includes(control.id));
		}
		this.view.isSingle = this.isFile;
		this.engine.metronome = this.isFile ? null : this.studio.metronome;
		this.studio.trackList.show();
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
		tab.name = name;
		if (!tab.isNew) {
			tab.handle = null;
			tab.session.saved = null;
		}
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

	// Asks about unsaved changes first. Returns whether it was deleted. The files it used stay in the Files panel
	async deleteSession(tab) {
		if (tab === this.current) {
			this.finishEditing();
			if (this.studio.recording.isOn) this.studio.playback.pause();
		}
		if (isUnsaved(tab.session)) {
			const answer = await this.studio.ask(`Save changes to ${tab.name}?`, [["Save", "save"], ["Don't save", "discard"], ["Cancel", "cancel"]]);
			// It might have been edited again while it was saving
			if (answer === "save" ? !(await this.studio.saving.save(tab)) || isUnsaved(tab.session) : answer !== "discard") return false;
		}
		if (this.open.includes(tab)) this.close(tab);
		this.sessions = this.sessions.filter((other) => other !== tab);
		this.studio.files.release(new Set(getHistory(tab.session).flatMap(getGroupFiles)));
		this.studio.update();
		return true;
	}

	/* Recordings and files, see createFileTab in Tab.js */

	// Opens a file's recording, or only the file. Each has its own tab
	openFile(file, isAlone = false) {
		const files = isAlone ? { [file.kind]: file.id } : this.library.getLinked(file.id);
		const ids = Object.values(files);
		let tab = this.fileTabs.find((tab) => ids.length === Object.keys(tab.files).length && ids.every((id) => Object.values(tab.files).includes(id)));
		if (!tab) {
			tab = createFileTab({ ...this.library.getSource(file), files: files, ...(isAlone ? { duration: file.duration } : {}) }, this.library.get(files.transcript));
			this.fileTabs.push(tab);
		}
		if (!this.open.includes(tab)) this.open.push(tab);
		this.show(tab);
	}

	// Opens a clip's recording and shows the part which the clip uses, with the playhead at the same sound.
	// Clips can have several, so it's the one at that time, unless a part is chosen. The kind is to only open that file
	openClip(clip, time, part = this.view.findPart(clip, time), kind = null) {
		const { files } = findById(this.project.state.groups, part.group);
		const position = toRecordingTime(part, time);
		const kinds = new Set(this.view.getLayers(clip).map((layer) => layer.kind));
		if (kind === null && kinds.size === 1) [kind] = kinds;
		this.openFile(this.library.get(files[kind || getLeadKind(files)]), kind !== null);
		this.studio.playback.seek(position);
		const length = part.duration * 1.2;
		this.view.setView(part.offset - part.duration * 0.1, length / this.view.width);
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
		if (tab === this.current) this.view.showAll();
	}

	// For the tabs of recordings, when there's nothing left to show in them
	forget(tabs) {
		for (const tab of tabs) {
			if (this.open.includes(tab)) this.close(tab);
		}
		this.fileTabs = this.fileTabs.filter((tab) => !tabs.includes(tab));
	}
}
