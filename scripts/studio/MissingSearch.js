// Finding missing files. Sessions only refer to their audio and videos, and browsers can't open a file from its path. MissingFiles.js is the
// window for it

import { isSameLength, rankMatches, readFolder } from "./FileFinder.js";
import { Folders } from "./Folders.js";
import { MissingFiles } from "./MissingFiles.js";
import { count, getElement, pickFiles } from "./Page.js";

export class MissingSearch {
	constructor(studio) {
		this.studio = studio;
		const { library } = studio;
		Object.assign(this, { library });
		this.window = new MissingFiles(getElement("missing"), () => this.getFiles().map((file) => ({ id: file.id, name: file.name, clips: this.studio.files.countClips([file.id]) })), {
			locate: (id) => this.locate(this.library.get(id)),
			search: () => this.chooseFolder(),
			searchRemembered: () => this.searchRemembered()
		});
		this.folders = new Folders("phomeme-folders");
		this.lastLocated = null; // Lets the browser suggest the folder it was in
	}

	// Files from presets which failed only count if a session needs them
	getFiles() {
		return this.library.listed.filter((file) => this.library.isMissing(file.id) && (file.status === "missing" || this.studio.files.countClips([file.id]) > 0));
	}

	async show() {
		await this.updateLocked();
		this.window.show("Locate a file, or choose a folder to look for them all.");
	}

	// The status bar is hard to notice behind the window
	showProblem(message) {
		this.studio.setStatus(message, true);
		if (this.window.dialog.open) this.window.show(message, Boolean(this.lastLocated));
	}

	// Lets the user pick which file it is, then suggests looking in the same folder for the rest
	async locate(file) {
		try {
			let blob = null;
			let handle = null;
			if (window.showOpenFilePicker) {
				[handle] = await window.showOpenFilePicker();
				blob = await handle.getFile();
			} else {
				[blob] = await pickFiles("locatedFile");
			}
			this.studio.setStatus(`Reading ${blob.name}...`, false, true);
			const contents = await this.studio.files.read(file.kind, blob);
			if (contents.duration < file.duration && !isSameLength(contents.duration, file.duration)) {
				this.studio.setStatus(`Read ${blob.name}`);
				const answer = await this.studio.ask(`${blob.name} is shorter than ${file.name} was, so some clips could end ${file.kind === "audio" ? "in silence" : "with no picture"}. Use it anyway?`, [["Use it", "use"]]);
				if (answer !== "use") {
					this.studio.setStatus(`${blob.name} wasn't used`);
					return;
				}
			}
			if (!this.getFiles().includes(file)) { // It was deleted or found while this was waiting
				this.studio.setStatus(`${file.name} isn't missing any more`);
				return;
			}
			this.studio.files.fill(file, blob.name, blob, contents);
			await this.find([{ path: blob.name, getFile: async () => blob }]); // A video and its sound can be the same file
			this.lastLocated = handle;
			this.studio.setStatus(`Found ${blob.name}`);
			await this.updateLocked();
			const others = this.getFiles().length;
			this.window.show(`Found ${blob.name}. The other ${others === 1 ? "file" : `${others} files`} might be in the same folder. The browser needs you to choose it before the editor can look.`, Boolean(handle));
		} catch (error) {
			if (error.name !== "AbortError") this.showProblem(`Couldn't use that file: ${error.message}`);
		}
	}

	// Looks for every missing file in a folder and the folders inside it
	async chooseFolder() {
		try {
			let files = null;
			if (window.showDirectoryPicker) {
				const folder = await window.showDirectoryPicker(this.lastLocated ? { startIn: this.lastLocated } : {});
				await this.folders.add(folder);
				this.studio.setStatus("Looking for missing files...", false, true);
				files = await readFolder(folder);
			} else {
				files = (await pickFiles("folderFiles")).map((file) => ({ path: file.webkitRelativePath, getFile: async () => file }));
				this.folders.addFiles(files);
				this.studio.setStatus("Looking for missing files...", false, true);
			}
			const before = this.getFiles().length;
			const different = await this.find(files);
			await this.updateLocked();
			const found = before - this.getFiles().length;
			const message = `Found ${count(found, "file")} in that folder.${different.length > 0 ? ` It also has ${different.join(", ")}, but with a different length. Locate it yourself if it's the right one.` : ""}`;
			this.studio.setStatus(message);
			this.window.show(message);
		} catch (error) {
			if (error.name !== "AbortError") this.showProblem(`Couldn't look in that folder: ${error.message}`);
		}
	}

	// The browser only asks for permission after a click, so the window has a button for folders which need it
	async updateLocked() {
		this.window.locked = await this.folders.getLocked(this.getFiles().map((file) => file.path));
	}

	// Asks to read each remembered folder, only until everything is found
	async searchRemembered() {
		try {
			const before = this.getFiles().length;
			for (const folder of this.window.locked) {
				if (this.getFiles().length === 0) break;
				// It fails if the click was too long ago, after looking in a big folder. The button stays, to carry on from there
				const permission = await folder.requestPermission({ mode: "read" }).catch(() => "prompt");
				if (permission !== "granted") break;
				this.studio.setStatus(`Looking in ${folder.name}...`, false, true);
				await this.find(await readFolder(folder));
			}
			await this.updateLocked();
			const message = `Found ${count(before - this.getFiles().length, "file")}.`;
			this.studio.setStatus(message);
			this.window.show(message);
		} catch (error) {
			this.showProblem(`Couldn't look in the remembered folders: ${error.message}`);
		}
	}

	// Tries the most likely files first. Being the same length is what confirms it's the right one.
	// Returns the names of files which matched but weren't the right length
	async find(candidates) {
		const different = [];
		for (const file of this.getFiles()) {
			let isDifferent = false;
			for (const candidate of rankMatches(file.path, candidates)) {
				try {
					const blob = await candidate.getFile();
					const contents = await this.studio.files.read(file.kind, blob);
					if (!this.getFiles().includes(file)) break;
					if (file.duration === null || isSameLength(contents.duration, file.duration)) {
						this.studio.files.fill(file, candidate.path, blob, contents);
						break;
					}
					isDifferent = true;
				} catch (error) {
					// It's something else, such as a transcript with the same name, or it can't be read
				}
			}
			if (isDifferent && this.getFiles().includes(file)) different.push(file.name);
		}
		return different;
	}
}
