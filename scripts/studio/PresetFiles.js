// Files from presets. Their path is their link, so sessions can download them again. See Presets.js for reading presets

import { Downloads } from "./Downloads.js";
import { ExportWindow } from "./ExportWindow.js";
import { KINDS } from "./Recordings.js";
import { count, getElement } from "./Page.js";
import { checkLink, isFromPreset, isLink } from "./Presets.js";
import { PresetWindow } from "./PresetWindow.js";
import { getNextOrder } from "./Tab.js";

export class PresetFiles {
	constructor(studio) {
		this.studio = studio;
		const { library } = studio;
		Object.assign(this, { library });
		this.downloads = new Downloads(() => this.studio.files.queueUpdate(), (file) => this.finish(file));
		this.window = new PresetWindow(getElement("addPreset"), window.localStorage, "phomeme-presets", (chosen) => {
			this.studio.docking.open("files");
			this.add(chosen);
		});
		this.exportWindow = new ExportWindow(getElement("exportPreset"), {
			ask: (text, buttons) => this.studio.ask(text, buttons),
			prepare: (file) => this.studio.files.prepare(file),
			onFinish: (message) => this.studio.setStatus(message)
		});
	}

	// Exports the recordings which some files are in. If they're all from the same preset, it begins with its details
	showExport(files) {
		if (files.length === 0) {
			this.studio.setStatus("There are no files to export", true);
			return;
		}
		const recordings = this.library.getRecordings().filter((recording) => recording.files.some((file) => files.includes(file))).sort((a, b) => a.files[0].order - b.files[0].order);
		const [id, ...others] = new Set(recordings.map(({ files }) => files[0].folder));
		const folder = others.length === 0 && this.library.folders.find((folder) => folder.id === id);
		this.exportWindow.show(recordings, folder || {});
	}

	// Adds recordings from presets, as { preset, recordings }. They all download at once
	add(chosen) {
		const added = [];
		this.studio.fileHistory.record(chosen.length === 1 ? "adding a preset" : "adding presets", () => {
			for (const { preset, recordings } of chosen) added.push(this.list(preset, recordings));
			this.studio.fileGroups.apply();
		});
		return Promise.all(added.map(({ folder, files }) => this.download(folder, files)));
	}

	// Lists recordings in their preset's folder. Returns whichever files aren't already here. Folders are hidden while they're empty
	list(preset, recordings) {
		const library = this.library;
		let folder = library.folders.find((folder) => folder.url === preset.url);
		if (!folder) {
			folder = { id: library.createId("folder"), name: preset.name, author: preset.author, description: preset.description, url: preset.url, order: getNextOrder(), isOpen: true };
			library.folders.push(folder);
		}
		const byPath = new Map(); // The first listed file with each path, as there can be thousands to look for
		for (const file of library.listed) {
			if (!byPath.has(file.path)) byPath.set(file.path, file);
		}
		return { folder: folder, files: recordings.flatMap((recording) => this.addRecording(folder, recording, byPath)) };
	}

	async download(folder, files) {
		this.studio.setStatus(`Downloading ${folder.name}...`);
		await this.downloads.add(files);
		if (files.length > 0 && !files.some((file) => file.isListed)) return; // Undone or deleted
		const failed = files.filter((file) => file.status === "failed").length;
		this.studio.setStatus(`Downloaded ${folder.name}${failed > 0 ? `, but ${count(failed, "file")} failed` : ""}`, failed > 0);
	}

	// Lists one recording's files and groups them, unless the user already has them. Returns the ones to download
	addRecording(folder, recording, byPath) {
		const library = this.library;
		const audio = recording.audio && byPath.get(recording.audio);
		// It could already have another transcript or video, from a session or chosen by the user
		const grouped = audio ? library.getGroupFiles(audio.id) : {};
		const kinds = KINDS.filter((kind) => recording[kind] && (!grouped[kind] || library.get(grouped[kind]).path === recording[kind]));
		const added = [];
		const files = kinds.map((kind) => {
			let file = byPath.get(recording[kind]);
			if (!file) {
				file = this.studio.files.add(library.add(kind, recording[kind], { status: "waiting", title: kinds.length === 1 ? recording.name : null }));
				byPath.set(file.path, file);
				added.push(file);
			}
			if (file.folder === null) file.folder = folder.id;
			return file;
		});
		// Both being here already means the user ungrouped them
		if (added.length > 0 && library.getGroupProblem(files) === null) library.group(files, recording.name);
		return files.filter((file) => added.includes(file) || file.status === "missing");
	}

	// Clips could already be using it, if it was missing from their session
	finish(file) {
		if (file.status !== "ready" || (this.studio.files.countClips([file.id]) === 0 && this.studio.tabs.getFileTabs(file.id).length === 0)) return;
		if (file.kind !== "transcript") this.studio.files.prepare(file);
		else this.studio.timing.set(file, file.tiers);
		this.studio.update();
	}

	// Downloads stop if their file is deleted, so this is for when it comes back
	resume(files) {
		const stopped = files.filter((file) => file.folder && file.status === "missing" && isLink(file.path));
		if (stopped.length > 0) this.downloads.add(stopped);
	}

	retry(files) {
		return this.downloads.add(files.filter((file) => file.status === "failed" && isLink(file.path)));
	}

	// Sessions can come from anyone, so it asks before using any site which isn't from a preset in the list
	async downloadMissing(files, name) {
		const online = files.filter((file) => file.status === "missing" && isLink(file.path));
		await this.window.ready;
		const strange = online.filter((file) => !isFromPreset(checkLink(file.path), this.window.presets));
		if (strange.length > 0) {
			const hosts = [...new Set(strange.map((file) => new URL(file.path).host))];
			const answer = await this.studio.ask(`${name} uses ${count(strange.length, "file")} from ${hosts.slice(0, 5).join(", ")}${hosts.length > 5 ? ` and ${count(hosts.length - 5, "other site")}` : ""}. Download ${strange.length === 1 ? "it" : "them"}?`, [["Download", "download"]]);
			if (answer !== "download") online.splice(0, online.length, ...online.filter((file) => !strange.includes(file)));
		}
		if (online.length === 0) return;
		this.studio.setStatus(`Downloading ${online.length === 1 ? online[0].name : count(online.length, "file")}...`);
		await this.downloads.add(online.filter((file) => file.status === "missing"));
		for (const file of online) {
			if (file.status === "ready") await this.studio.files.prepare(file);
		}
	}
}
