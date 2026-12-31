// Files from presets. Their path is their link, so sessions can download them again. See Presets.js for reading presets

import { Downloads } from "./Downloads.js";
import { KINDS } from "./Layers.js";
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
			chosen.forEach(({ preset, recordings }) => this.add(preset, recordings));
		});
	}

	// Adds recordings from a preset to its folder, and downloads whatever isn't already here
	async add(preset, recordings) {
		const library = this.library;
		let folder = library.folders.find((folder) => folder.url === preset.url);
		if (!folder) {
			folder = { id: library.createId("folder"), name: preset.name, url: preset.url, order: getNextOrder(), isOpen: true };
			library.folders.push(folder);
		}
		const files = recordings.flatMap((recording) => this.addRecording(folder, recording));
		this.studio.links.apply();
		this.studio.setStatus(`Downloading ${folder.name}...`);
		await this.downloads.add(files);
		const failed = files.filter((file) => file.status === "failed").length;
		this.studio.setStatus(`Downloaded ${folder.name}${failed > 0 ? `, but ${count(failed, "file")} failed` : ""}`, failed > 0);
	}

	// Lists one recording's files and links them, unless the user already has them. Returns the ones to download
	addRecording(folder, recording) {
		const library = this.library;
		const find = (path) => library.listed.find((file) => file.path === path);
		const audio = recording.audio && find(recording.audio);
		// It could already have a transcript, from a session or chosen by the user
		const kinds = KINDS.filter((kind) => recording[kind] && !(kind === "transcript" && audio && library.getLink(audio.id)));
		const added = [];
		const files = kinds.map((kind) => {
			let file = find(recording[kind]);
			if (!file) {
				file = this.studio.files.add(library.add(kind, recording[kind], { status: "waiting", title: kinds.length === 1 ? recording.name : null }));
				added.push(file);
			}
			if (file.folder === null) file.folder = folder.id;
			return file;
		});
		// Both being here already means the user unlinked them
		if (added.length > 0 && library.getLinkProblem(files) === null) library.link(files, recording.name);
		return files.filter((file) => added.includes(file) || file.status === "missing");
	}

	// Clips could already be using it, if it was missing from their session
	finish(file) {
		if (file.status !== "ready" || (this.studio.files.countClips([file.id]) === 0 && this.studio.tabs.getFileTabs(file.id).length === 0)) return;
		if (file.kind === "audio") this.studio.files.prepare(file);
		else this.studio.timing.set(file, file.tiers);
		this.studio.update();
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
			const answer = await this.studio.ask(`${name} uses ${count(strange.length, "file")} from ${hosts.slice(0, 5).join(", ")}${hosts.length > 5 ? ` and ${count(hosts.length - 5, "other site")}` : ""}. Download ${strange.length === 1 ? "it" : "them"}?`, [["Download", "download"], ["Not now", "cancel"]]);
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
