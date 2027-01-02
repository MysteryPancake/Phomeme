// Dragging things onto the page: files from the Files panel or anywhere else, and alternatives from the Sentence panel

import { uiBounds, uiX, uiY } from "./UiScale.js";
import { mouseMatches } from "./MouseBindings.js";
import { getElement } from "./Page.js";
import { isTranscript } from "./Transcripts.js";

export class Dropping {
	constructor(studio) {
		this.studio = studio;
		const { library, view, input } = studio;
		Object.assign(this, { library, view, input });
		const lanes = getElement("lanesWindow");
		window.addEventListener("dragover", (e) => {
			const hasFiles = e.dataTransfer.types.includes("Files");
			const { dragged } = this.studio.mixing.panel;
			if (!hasFiles && !dragged && this.studio.files.dragged.length === 0) return;
			const isOnTimeline = lanes.contains(e.target) && !this.studio.tabs.isFile;
			if (dragged) {
				e.preventDefault();
				e.dataTransfer.dropEffect = isOnTimeline ? "copy" : "none";
				this.setPreview(isOnTimeline ? [{ ...this.getPlace(e), duration: this.studio.mixing.previews.create(dragged.option).length }] : []);
				return;
			}
			if (!e.defaultPrevented) e.dataTransfer.dropEffect = "copy"; // The Files panel has already chosen when reordering
			e.preventDefault();
			// The length of a file isn't known until it's imported
			const durations = hasFiles ? [2 * this.view.zoom] : this.studio.files.dragged.map(({ file }) => this.library.getSource(file).duration || 2 * this.view.zoom);
			const place = this.getPlace(e);
			this.setPreview(isOnTimeline ? durations.map((duration, i) => ({ row: place.row + i, start: place.start, duration: duration })) : []);
		});
		window.addEventListener("dragleave", (e) => {
			if (!e.relatedTarget) this.setPreview([]);
		});
		window.addEventListener("drop", async (e) => {
			const files = [...e.dataTransfer.files];
			const { dragged } = this.studio.mixing.panel;
			if (dragged) {
				e.preventDefault();
				this.setPreview([]);
				if (!lanes.contains(e.target) || this.studio.tabs.isFile) return;
				const { row, start } = this.getPlace(e);
				this.studio.mixing.placeAlternative(dragged.target, dragged.option, row, start);
				return;
			}
			if (files.length === 0 && this.studio.files.dragged.length === 0) return;
			e.preventDefault();
			this.setPreview([]);
			const place = lanes.contains(e.target) && !this.studio.tabs.isFile ? this.getPlace(e) : null;
			// One transcript dropped onto a recording is for that one, whatever it's called
			const audio = files.length === 1 && isTranscript(files[0].name) ? this.studio.files.findAudio(e) : null;
			if (audio) {
				await this.studio.fileGroups.useTranscript(audio, files[0]);
				return;
			}
			// Request handles during the drop event, before awaiting any imports.
			const items = [...e.dataTransfer.items].filter((item) => item.kind === "file");
			const handles = files.map(async (file, i) => {
				const handle = await items[i]?.getAsFileSystemHandle?.().catch(() => null);
				return handle?.kind === "file" && handle.name === file.name ? handle : null;
			});
			const projects = files.filter((file) => file.name.endsWith(".phomeme"));
			if (files.length > projects.length) this.studio.files.keep(await Promise.all(handles));
			if (projects.length > 0) {
				// Audio goes first, so the sessions can find it
				const audio = files.filter((file) => !projects.includes(file));
				if (audio.length > 0) await this.studio.files.import(audio);
				for (const project of projects) await this.studio.saving.open(project, await handles[files.indexOf(project)]);
				return;
			}
			if (files.length > 0) {
				await this.studio.files.import(files, place);
			} else if (place) {
				const tab = this.studio.tabs.current;
				const sources = await this.studio.files.loadSources(this.studio.files.dragged);
				if (tab === this.studio.tabs.current) this.studio.editing.place(sources, place.row, place.start);
			}
		});
	}

	setPreview(preview) {
		this.view.preview = preview;
		this.view.queueDraw();
	}

	// Where files would go on the timeline if they were dropped at the mouse
	getPlace(e) {
		const box = uiBounds(getElement("lanesWindow"));
		const row = this.view.toRow(uiY(e) - box.top);
		return { row: row, start: this.input.snapTime(Math.max(0, this.view.toTime(uiX(e) - box.left)), mouseMatches("ignoreSnap", e), [this.view.playhead], row) };
	}
}
