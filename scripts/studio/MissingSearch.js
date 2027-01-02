// Finding missing files. Sessions only refer to their audio and videos, and browsers can't open a file from its path. MissingFiles.js is the
// window for it

import { isSameLength, rankMatches, readFolder } from "./FileFinder.js";
import { Folders } from "./Folders.js";
import { KeptFiles, toCandidate } from "./KeptFiles.js";
import { MissingFiles } from "./MissingFiles.js";
import { count, getElement, pickFiles } from "./Page.js";
import { isLink } from "./Presets.js";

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
		this.kept = new KeptFiles("phomeme-files");
		this.lastLocated = null; // Lets the browser suggest the folder it was in
	}

	// Files from presets only count if a session needs them, as the rest can be downloaded again
	getFiles() {
		return this.library.listed.filter((file) => this.library.isMissing(file.id) && ((file.status === "missing" && !isLink(file.path)) || this.studio.files.countClips([file.id]) > 0));
	}

	getMatching() {
		return this.kept.getMatching(this.getFiles().map((file) => file.path));
	}

	// For opening sessions. Looks in every remembered file and folder which can be read without asking. Then it asks about the files which are still needed,
	// if the browser lets it. If not, the window has a button for them
	async searchAllowed() {
		if (this.getFiles().length === 0) return;
		for (const handle of await this.getMatching()) {
			if (await this.kept.isAllowed(handle)) await this.find([toCandidate(handle)]);
		}
		if (this.getFiles().length > 0) {
			await this.folders.searchAllowed(async (files) => {
				await this.find(files);
				return this.getFiles().length === 0;
			});
		}
		await this.askForKept();
		await this.updateLocked();
	}

	// Returns whether the user or browser refused one
	async askForKept() {
		for (const handle of await this.getMatching()) {
			if (!(await this.getMatching()).includes(handle)) continue; // Another one was the right file
			if (!await this.kept.isAllowed(handle) && !await this.kept.request(handle)) return true;
			await this.find([toCandidate(handle)]);
		}
		return false;
	}

	async show() {
		await this.updateLocked();
		this.window.show("Locate a file, or look for them all in a folder");
	}

	// The status bar is hard to notice behind the window
	showProblem(message) {
		this.studio.setStatus(message, "error");
		if (this.window.dialog.open) this.window.show(message, Boolean(this.lastLocated), "error");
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
			this.studio.setStatus(`Reading ${blob.name}...`, "busy");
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
			if (handle) await this.kept.add(handle); // Or it would be missing again the next time the session is opened
			this.studio.setStatus(`Found ${blob.name}`);
			await this.updateLocked();
			const others = this.getFiles().length;
			this.window.show(`Found ${blob.name}. The other ${others === 1 ? "file" : `${others} files`} might be in the same folder`, Boolean(handle));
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
				this.studio.setStatus("Looking for missing files...", "busy");
				files = await readFolder(folder);
			} else {
				files = (await pickFiles("folderFiles")).map((file) => ({ path: file.webkitRelativePath, getFile: async () => file }));
				this.folders.addFiles(files);
				this.studio.setStatus("Looking for missing files...", "busy");
			}
			const before = this.getFiles().length;
			const different = await this.find(files);
			await this.updateLocked();
			const found = before - this.getFiles().length;
			const problem = different.length > 0 ? `${different[0]}${different.length > 1 ? ` and ${count(different.length - 1, "other")}` : ""} had a different length` : "";
			const message = [found > 0 || !problem ? `Found ${count(found, "file")}` : "", problem].filter(Boolean).join(". ");
			const tone = problem || found === 0 ? "warning" : "";
			this.studio.setStatus(message, tone);
			this.window.show(message, false, tone);
		} catch (error) {
			if (error.name !== "AbortError") this.showProblem(`Couldn't look in that folder: ${error.message}`);
		}
	}

	// The browser only asks for permission after a click, so the window has a button for files and folders which need it
	async updateLocked() {
		this.window.lockedFiles = [];
		for (const handle of await this.getMatching()) if (!await this.kept.isAllowed(handle)) this.window.lockedFiles.push(handle);
		this.window.locked = await this.folders.getLocked(this.getFiles().map((file) => file.path));
	}

	// Asks to read each remembered file, then each folder, only until everything is found
	async searchRemembered() {
		try {
			const before = this.getFiles().length;
			const isRefused = await this.askForKept();
			for (const folder of isRefused ? [] : this.window.locked) {
				if (this.getFiles().length === 0) break;
				// It fails if the click was too long ago, after looking in a big folder. The button stays, to carry on from there
				if (!await this.folders.request(folder)) break;
				this.studio.setStatus(`Looking in ${folder.name}...`, "busy");
				await this.find(await readFolder(folder));
			}
			await this.updateLocked();
			const found = before - this.getFiles().length;
			const message = `Found ${count(found, "file")}`;
			const tone = found === 0 ? "warning" : "";
			this.studio.setStatus(message, tone);
			this.window.show(message, false, tone);
		} catch (error) {
			this.showProblem(`Couldn't look in the remembered places: ${error.message}`);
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
