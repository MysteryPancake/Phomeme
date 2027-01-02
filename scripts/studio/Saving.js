// Opening and saving sessions, and saving recordings as files. See ProjectFile.js for what's in a session's file

import { followTiming } from "./ClipTiming.js";
import { isSameLength, isSameName } from "./FileFinder.js";
import { HandleHistory } from "./HandleHistory.js";
import { areSameTiers } from "./Labels.js";
import { getTranscriptKey } from "./Library.js";
import { followGroups, getFileUses, getLeadKind } from "./Recordings.js";
import { count, getElement, isTyping } from "./Page.js";
import { isUnsaved } from "./Project.js";
import { createProjectFile, readProjectFile } from "./ProjectFile.js";
import { areSameDetection } from "./PitchDetection.js";
import { createTab } from "./Tab.js";

const FILE_TYPE = { description: "Phomeme session", accept: { "application/x-phomeme": [".phomeme"] } };

async function writeFile(handle, blob) {
	const writer = await handle.createWritable();
	await writer.write(blob);
	await writer.close();
}

// For browsers which can't choose where to save
export function download(blob, name) {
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

export class Saving {
	constructor(studio) {
		this.studio = studio;
		this.recent = new HandleHistory("phomeme-recent", "sessions");
		const { project, library, view } = studio;
		Object.assign(this, { project, library, view });
		getElement("projectFile").addEventListener("change", async (e) => {
			const file = e.target.files[0];
			e.target.value = "";
			if (file) await this.open(file, null);
		});
		window.addEventListener("beforeunload", (e) => {
			if (this.studio.recording.isOn || this.studio.tabs.sessions.some((tab) => isUnsaved(tab.session)) || this.library.listed.some((file) => file.isUnsaved || this.library.isEditUnsaved(file))) e.preventDefault();
		});
	}

	/* Opening */

	async choose() {
		if (!window.showOpenFilePicker) {
			getElement("projectFile").click();
			return;
		}
		try {
			const [handle] = await window.showOpenFilePicker({ types: [FILE_TYPE] });
			await this.open(await handle.getFile(), handle);
		} catch (error) {
			if (error.name !== "AbortError") this.studio.setStatus(`Couldn't open the file: ${error.message}`, true);
		}
	}

	async openRecent(handle) {
		try {
			if (await handle.requestPermission({ mode: "read" }) !== "granted") {
				this.studio.setStatus("Access to " + handle.name + " wasn't granted. Use File > Open to choose it again.", true);
				return;
			}
			await this.open(await handle.getFile(), handle);
		} catch (error) {
			if (error.name === "NotFoundError") {
				this.recent.remove(handle);
				this.studio.setStatus("Couldn't find " + handle.name + ". Use File > Open if it moved.", true);
			} else if (error.name !== "AbortError") {
				this.studio.setStatus("Couldn't open " + handle.name + ": " + error.message, true);
			}
		}
	}

	async open(file, handle) {
		this.studio.setStatus(`Opening ${file.name}...`, false, true);
		try {
			// Two sessions saving to the same file would overwrite each other
			const existing = await this.findOpen(handle);
			if (existing) {
				this.studio.tabs.openSession(existing);
				this.recent.add(handle);
				this.studio.setStatus(`${existing.name} is already open`);
				return;
			}
			const { state, folders, files: saved } = await readProjectFile(file);
			await this.forgetHandle(handle);
			this.studio.tabs.finishEditing();
			const { files, different, isChanged } = this.addSessionFiles(state, saved, folders);
			const tab = createTab(state, file.name.replace(/\.phomeme$/, ""), handle);
			if (isChanged) tab.session.saved = null;
			this.studio.tabs.openSession(tab);
			if (handle) this.recent.add(handle);
			await this.studio.missing.searchAllowed();
			await this.studio.presets.downloadMissing(files, tab.name);
			// A preset might have downloaded some already, without anything using them yet
			for (const file of files) {
				if (file.kind === "audio" && file.blob && this.studio.files.countClips([file.id]) > 0) await this.studio.files.prepare(file);
			}
			this.studio.setStatus(`Opened ${file.name}${different.length > 0 ? `. It had different groups, timing or pitch detection for ${different.join(", ")}, but what was already loaded was kept` : ""}`);
			const missing = files.filter((file) => this.studio.missing.getFiles().includes(file)).length;
			if (missing > 0) this.studio.missing.window.show(`${tab.name} uses ${missing === 1 ? "a file which isn't" : `${missing} files which aren't`} loaded. Locate one, or choose a folder to look for them all.`);
		} catch (error) {
			this.studio.setStatus(`Couldn't open ${file.name}: ${error.message}`, true);
		}
	}

	// If undo brings back a deleted session, it can't save to a file which was opened again
	async forgetHandle(handle) {
		for (const tab of this.studio.fileHistory.getDeletedSessions()) {
			if (!handle || !tab.handle || !await tab.handle.isSameEntry(handle)) continue;
			tab.handle = null;
			tab.session.saved = null;
		}
	}

	async findOpen(handle) {
		for (const tab of this.studio.tabs.sessions) {
			if (handle && tab.handle && await tab.handle.isSameEntry(handle)) return tab;
		}
		return null;
	}

	// Gives a session which was just read the library's files, adding any which aren't there. Files and groups which are already
	// loaded are shared with the other sessions, so they're kept if the session has something else.
	// Returns the files, the names of those which were different, and whether the session had to change
	addSessionFiles(state, saved, folders = []) {
		const files = new Map();
		const added = new Set();
		const places = new Map(folders.flatMap((folder) => folder.recordings.flatMap((recording) => recording.files.map((id) => [id, folder]))));
		const openedFolders = new Map();
		const openFolder = (folder) => {
			if (!openedFolders.has(folder)) openedFolders.set(folder, this.studio.fileFolders.open(folder, [...openedFolders.values()]));
			return openedFolders.get(folder);
		};
		const different = new Set();
		const keys = new Map(); // The same transcript can be somewhere else here
		const retimed = []; // Transcripts whose timing was corrected differently here
		let isChanged = false;
		for (const [id, details] of saved) {
			const folder = places.has(id) ? openFolder(places.get(id)) : null; // Before its files, so they're listed in the same order as before
			const taken = [...files.values()];
			const loaded = this.library.listed.find((file) => !taken.includes(file) && this.isSameFile(file, details));
			const file = loaded || this.studio.files.add(this.library.addSaved(details));
			files.set(id, file);
			if (!loaded) added.add(file);
			if (folder && file.folder === null) file.folder = folder.id;
			if (file.duration === null) file.duration = details.duration || null;
			if (file.kind === "audio") {
				const { detection = [] } = details;
				if (areSameDetection(file.detection, detection)) {
					file.savedDetection = file.detection;
				} else if (file.detection.length === 0) {
					file.savedDetection = detection;
					this.studio.pitch.set(file, detection);
				} else {
					isChanged = true;
					if (detection.length > 0) different.add(file.name);
				}
			}
			if (file.kind !== "transcript") continue;
			const { tiers, importedTiers } = details;
			if (tiers.length === 0) continue; // Nothing uses it, so it's only a link
			// If only one of them has changes to the timing, those are used
			if (areSameTiers(file.tiers, tiers)) {
				file.savedTiers = file.tiers;
			} else if (areSameTiers(file.tiers, file.importedTiers)) {
				Object.assign(file, { importedTiers: importedTiers, savedTiers: tiers, status: "ready" });
				this.studio.timing.set(file, tiers);
			} else {
				isChanged = true;
				retimed.push({ file: file, tiers: tiers });
				if (!areSameTiers(tiers, importedTiers)) different.add(file.name);
			}
			keys.set(getTranscriptKey(details), getTranscriptKey(file));
		}
		for (const folder of folders) {
			openFolder(folder); // It could be empty
			this.studio.fileFolders.openRecordings(folder, files, added);
		}
		for (const sentence of state.sentences) {
			if (sentence.sources) sentence.sources = sentence.sources.map((key) => keys.get(key) ?? key);
		}
		for (const group of state.groups) {
			group.files = Object.fromEntries(Object.entries(group.files).map(([kind, id]) => [kind, files.get(id).id]));
			const members = Object.values(group.files).map((id) => this.library.get(id));
			group.name = this.library.get(group.files[getLeadKind(group.files)]).name; // It could have been renamed here
			const existingGroup = this.library.getGroup(members[0].id);
			if (members.length < 2 || existingGroup && members.every((file) => this.library.getGroup(file.id) === existingGroup)) continue;
			if (members.every((file) => !this.library.getGroup(file.id)) || this.library.getGroupProblem(members) === null) this.library.group(members);
			else different.add(group.name);
		}
		for (const { file, tiers } of retimed) followTiming(state, file.id, tiers, file.tiers);
		if (followGroups(state, (id) => this.library.getGroupFiles(id))) isChanged = true;
		this.studio.fileGroups.apply();
		return { files: [...files.values()], different: [...different], isChanged: isChanged };
	}

	// If a file in the library is the one a session means. Audio and videos are recognised by their length, and transcripts by
	// what they say. The length of a video from a preset might never have been needed
	isSameFile(file, { kind, path, duration, importedTiers }) {
		if (file.kind !== kind || !isSameName(file.path, path)) return false;
		if (kind !== "transcript" ? file.duration === null || !duration : file.tiers.length === 0 || importedTiers.length === 0) return file.path === path;
		return kind !== "transcript" ? isSameLength(file.duration, duration) : areSameTiers(file.importedTiers, importedTiers);
	}

	/* Saving */

	// Returns whether it was saved
	async save(tab = this.studio.tabs.current) {
		if (tab.files) {
			this.studio.setStatus("Changes to timing and pitch detection are saved in the sessions which use this recording");
			return false;
		}
		if (isTyping(document.activeElement)) document.activeElement.blur(); // Applies it, as it could be the name
		if (tab === this.studio.tabs.current) this.project.commit();
		const fileName = `${tab.name.replace(/[\\/:*?"<>|]/g, "_")}.phomeme`;
		try {
			if (!tab.handle && window.showSaveFilePicker) {
				tab.handle = await window.showSaveFilePicker({ suggestedName: fileName, types: [FILE_TYPE] });
				tab.name = tab.handle.name.replace(/\.phomeme$/, "");
			}
			await this.writeSession(tab, fileName);
			if (tab.handle) this.recent.add(tab.handle);
			this.studio.setStatus(`Saved ${tab.name}.phomeme`);
			// The recordings might get different names, which the session has to refer to
			if (await this.offerRecordings(tab) && tab.handle) await this.writeSession(tab, fileName);
			return true;
		} catch (error) {
			if (error.name !== "AbortError") this.studio.setStatus(`Couldn't save: ${error.message}`, true);
			return false;
		}
	}

	async writeSession(tab, fileName) {
		const state = tab.session.state;
		const folders = this.studio.fileFolders.getSaved(tab);
		const ids = new Set([...getFileUses(state).keys(), ...folders.flatMap(({ recordings }) => recordings.flatMap(({ files }) => files))]);
		const saved = [...ids].map((id) => this.library.get(id)).map((file) => ({ file: file, tiers: file.tiers, detection: file.detection }));
		const blob = createProjectFile(state, this.library, folders);
		if (tab.handle) {
			await writeFile(tab.handle, blob);
		} else {
			download(blob, fileName);
		}
		// It may have been edited while saving, so this remembers what was saved
		tab.session.saved = saved.every(({ file, tiers, detection }) => file.tiers === tiers && file.detection === detection) ? state : null;
		for (const { file, tiers, detection } of saved) {
			if (file.kind === "transcript") file.savedTiers = tiers;
			if (file.kind === "audio") file.savedDetection = detection;
		}
		tab.isNew = false;
		this.studio.update();
	}

	// Sessions don't contain audio, so a recording would be lost if it's never saved as a file.
	// Returns whether any were saved
	async offerRecordings(tab) {
		const foldered = new Set(this.studio.fileFolders.getSaved(tab).flatMap(({ recordings }) => recordings.flatMap(({ files }) => files)));
		const files = this.library.listed.filter((file) => file.isUnsaved && (foldered.has(file.id) || this.studio.files.getClipsUsing(tab.session.state, [file.id]).length > 0));
		if (files.length === 0) return false;
		const isOne = files.length === 1;
		const answer = await this.studio.ask(`${tab.name} uses ${isOne ? files[0].name : count(files.length, "recording")}, which only ${isOne ? "exists" : "exist"} in this window. Save ${isOne ? "it" : "them"} as ${isOne ? "a file" : "files"} too, or ${isOne ? "it" : "they"} will be lost when you close it.`, [[isOne ? "Save recording" : "Save recordings", "save"]]);
		return answer === "save" && this.saveRecordings(files, tab.handle);
	}

	// "near" is a file whose folder the browser should suggest. Returns whether they were saved
	async saveRecordings(files, near = null) {
		try {
			const folder = window.showDirectoryPicker ? await window.showDirectoryPicker({ mode: "readwrite", ...(near ? { startIn: near } : {}) }) : null;
			for (const file of files) {
				if (folder) {
					const name = await findFreeName(folder, file.name.replace(/[\\/:*?"<>|]/g, "_"));
					await writeFile(await folder.getFileHandle(name, { create: true }), file.blob);
					file.path = `${folder.name}/${name}`;
					this.studio.files.rename(file, name);
				} else {
					download(file.blob, file.name);
				}
				file.isUnsaved = false;
			}
			if (folder) await this.studio.missing.folders.add(folder);
			this.studio.update();
			this.view.queueDraw();
			this.studio.setStatus(`Saved ${files.map((file) => file.name).join(", ")}`);
			return true;
		} catch (error) {
			this.studio.update();
			if (error.name !== "AbortError") this.studio.setStatus(`Couldn't save the recording: ${error.message}`, true);
			return false;
		}
	}
}
