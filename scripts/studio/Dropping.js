// Dragging things onto the page: files from the Files panel or anywhere else, and alternatives from the Sentence panel

import { getLength, getPieces } from "./ClipStrip.js";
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
				this.setPreview(isOnTimeline ? [{ ...this.getPlace(e), duration: getLength(getPieces(this.library, dragged.option.runs)) }] : []);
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
			const projects = files.filter((file) => file.name.endsWith(".phomeme"));
			if (projects.length > 0) {
				// Request handles during the drop event, before awaiting any imports.
				const items = [...e.dataTransfer.items].filter((item) => item.kind === "file");
				const handles = projects.map((project) => {
					const item = items[files.indexOf(project)];
					return item?.getAsFileSystemHandle?.().catch(() => null);
				});
				// Audio goes first, so the sessions can find it
				const audio = files.filter((file) => !projects.includes(file));
				if (audio.length > 0) await this.studio.files.import(audio);
				for (const [index, project] of projects.entries()) {
					const handle = await handles[index];
					await this.studio.saving.open(project, handle?.kind === "file" && handle.name === project.name ? handle : null);
				}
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
		const box = getElement("lanesWindow").getBoundingClientRect();
		const row = this.view.toRow(e.clientY - box.top);
		return { row: row, start: this.input.snapTime(Math.max(0, this.view.toTime(e.clientX - box.left)), mouseMatches("ignoreSnap", e), [this.view.playhead], row) };
	}
}
