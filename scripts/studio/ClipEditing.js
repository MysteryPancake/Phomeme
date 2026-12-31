// Editing what's on the timeline: clips, their layers, ranges, gaps and tracks. The edits themselves are in Clips.js and
// Layers.js, and this decides what they're done to

import { addTrack, canRippleCutRange, canSplit, canTrim, clipEnd, closeGap, copyClips, createLayer, cutRange, findById, moveClips, pasteClips, pasteOnRow, placeSources, removeClips, removeTrack, reverseClips, rippleCutRange, ripplePasteClips, ripplePasteOnRow, rippleRemoveClips, rippleTrim, splitClips, trimEnd, trimStart } from "./Clips.js";
import { canSplitLayer, canUnlink, followLinks, linkClips, removeLayerPart, resetLinks, splitLayerPart, unlinkClips } from "./Layers.js";
import { count, getElement } from "./Page.js";

const RIPPLE_KEY = "phomeme-ripple-all-tracks"; // Where the browser remembers it

export class ClipEditing {
	constructor(studio) {
		this.studio = studio;
		const { project, library, view, input } = studio;
		Object.assign(this, { project, library, view, input });
		this.copied = { nextId: 1, clips: [], rows: [], groups: [] };
		try {
			this.input.ripplesAllTracks = window.localStorage.getItem(RIPPLE_KEY) !== "false";
		} catch (error) {
			// The browser doesn't allow storage, so it starts turned on
		}
	}

	// Runs an edit which returns new clips, and selects them
	changeAndSelect(edit) {
		let created = [];
		this.project.change(function(state) {
			created = edit(state);
		});
		if (created.length > 0) this.studio.select(new Set(created.map((clip) => clip.id)));
	}

	changeSelected(edit) {
		const ids = this.view.selection;
		this.project.change(function(state) {
			for (const clip of state.clips.filter((clip) => ids.has(clip.id))) {
				edit(state, clip);
			}
		});
	}

	undo() {
		this.view.layer = null; // It could be a different one now
		this.project.undo();
		this.studio.setStatus("Ready"); // The last message might not be true any more
	}

	redo() {
		this.view.layer = null;
		this.project.redo();
		this.studio.setStatus("Ready");
	}

	setTool(tool) {
		this.input.setTool(tool);
		getElement("selectTool").setAttribute("aria-pressed", tool === "select");
		getElement("rippleTool").setAttribute("aria-pressed", tool === "ripple");
		getElement("slipTool").setAttribute("aria-pressed", tool === "slip");
	}

	// With nothing selected, this is whatever is under the playhead
	get splittable() {
		return (this.studio.selected.length > 0 ? this.studio.selected : this.project.state.clips).filter((clip) => canSplit(clip, this.view.playhead));
	}

	get canSplit() {
		const chosen = this.studio.selectedLayer;
		return chosen ? canSplitLayer(this.project.state, chosen.clip, chosen.layer, chosen.index, this.view.playhead) : this.splittable.length > 0;
	}

	split() {
		if (this.studio.selectedLayer) {
			this.changeChosenLayer((state, clip, layer, index) => splitLayerPart(state, clip, layer, index, this.view.playhead));
			return;
		}
		const { selection, range, isRangeActive } = this.view;
		this.changeAndSelect((state) => splitClips(state, new Set(this.splittable.map((clip) => clip.id)), this.view.playhead));
		if (!this.input.isDragging) return;
		// Normally only the right halves are selected, but then splitting again while dragging would miss the rest
		if (isRangeActive) {
			this.studio.selectRange(range);
		} else {
			this.studio.select(selection.size > 0 ? new Set([...selection, ...this.view.selection]) : selection);
		}
	}

	moveToPlayhead(isStart) {
		this.changeSelected((state, clip) => moveClips(state, new Set([clip.id]), this.view.playhead - (isStart ? clip.start : clipEnd(clip)), 0));
	}

	canTrimToPlayhead(isStart) {
		return this.studio.selected.some((clip) => canTrim(this.project.state, clip, this.view.playhead, isStart));
	}

	trimToPlayhead(isStart) {
		this.changeSelected((state, clip) => {
			if (canTrim(state, clip, this.view.playhead, isStart)) (isStart ? trimStart : trimEnd)(state, clip, this.view.playhead);
		});
	}

	rippleTrimToPlayhead(isStart) {
		const time = this.view.playhead;
		const { selection } = this.view;
		const trimmed = this.studio.selected.filter((clip) => time > clip.start && time < clipEnd(clip));
		if (trimmed.length === 0) return;
		this.project.change((state) => rippleTrim(state, selection, time, isStart, this.input.ripplesAllTracks));
		// Whatever was at the playhead has moved back to where the clip begins
		if (isStart) this.studio.playback.seek(Math.min(...trimmed.map((clip) => clip.start)));
	}

	// If everything selected is reversed
	get isReversed() {
		return this.studio.selected.length > 0 && this.studio.selected.every((clip) => clip.reversed);
	}

	// Clips which are different all become reversed first
	toggleReverse() {
		if (this.studio.selected.length === 0) return;
		const isReversed = !this.isReversed;
		this.project.change((state) => reverseClips(state, this.view.selection, isReversed));
	}

	place(sources, row, time) {
		if (sources.length === 0) return;
		const wasEmpty = this.project.state.clips.length === 0;
		this.changeAndSelect((state) => placeSources(state, sources, row, time));
		this.studio.activateTrack(this.studio.selected[0].track);
		if (wasEmpty) this.view.showAll();
	}

	/* Copying */

	copy() {
		const clips = this.studio.copyable;
		if (clips.length === 0) return;
		this.copied = copyClips(this.project.state, clips, this.view.isRangeActive ? this.view.range.top : null);
		if (!this.studio.tabs.isFile) return;
		// Tabs with one file of a recording don't know about the others, but sessions do. This keeps only the one which was open.
		// Files which aren't linked are copied whole, the same as dragging them in
		const [kind, ...others] = Object.keys(this.studio.tabs.current.files);
		if (others.length === 0 && this.library.getLink(this.studio.tabs.current.files[kind])) this.copied.clips.forEach((clip) => Object.assign(clip, { layers: [createLayer(kind, findById(this.copied.groups, clip.group))] }));
		followLinks(this.copied, (id) => this.library.getLinked(id));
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
		if (this.studio.copyable.length === 0) return;
		this.copy();
		this.studio.setArea("clips");
		this.rippleDelete();
	}

	paste(isRipple = false) {
		const time = this.view.playhead;
		const row = this.studio.activeRow;
		this.changeAndSelect((state) => isRipple ? ripplePasteOnRow(state, this.copied, time, row, this.input.ripplesAllTracks) : pasteOnRow(state, this.copied, time, row));
		// It might have been blank until now
		this.studio.activateRow(row);
	}

	duplicate(isRipple = false) {
		const clips = this.studio.selected;
		if (clips.length === 0) return;
		const time = Math.max(...clips.map(clipEnd));
		this.changeAndSelect((state) => isRipple ? ripplePasteClips(state, clips, time, this.input.ripplesAllTracks) : pasteClips(state, clips, time));
	}

	/* Deleting */

	get canDelete() {
		if (this.studio.area === "files") return this.studio.files.list.selection.size > 0;
		if (this.studio.area === "tracks") return this.view.activeTrack !== null;
		return this.studio.copyable.length > 0 || this.view.gap !== null || this.view.layer !== null;
	}

	delete() {
		if (this.studio.area === "files") {
			this.studio.files.deleteEntries();
		} else if (this.studio.tabs.isFile) {
			return;
		} else if (this.studio.area === "tracks") {
			this.deleteTrack(this.view.activeTrack);
		} else if (this.studio.selectedLayer) {
			this.changeChosenLayer(removeLayerPart);
			this.view.layer = null; // Otherwise pressing Delete again would delete another
		} else if (this.view.gap) {
			this.deleteGap();
		} else if (this.view.isRangeActive) {
			this.deleteRange();
		} else {
			this.deleteClips();
		}
	}

	get canRippleDelete() {
		if (this.studio.area !== "clips") return false;
		if (this.view.isRangeActive) return canRippleCutRange(this.project.state, this.view.range, this.input.ripplesAllTracks);
		return this.studio.copyable.length > 0 || this.view.gap !== null;
	}

	// Deletes from the timeline and closes the gap it leaves. Files and tracks have nothing to close
	rippleDelete() {
		if (this.studio.area !== "clips") return;
		const { range, gap, selection } = this.view;
		if (gap) {
			this.deleteGap();
		} else if (this.view.isRangeActive) {
			this.studio.clearRange();
			this.project.change((state) => rippleCutRange(state, range, this.input.ripplesAllTracks));
		} else {
			this.project.change((state) => rippleRemoveClips(state, selection, this.input.ripplesAllTracks));
		}
	}

	toggleRipple() {
		const input = this.input;
		input.ripplesAllTracks = !input.ripplesAllTracks;
		try {
			window.localStorage.setItem(RIPPLE_KEY, input.ripplesAllTracks);
		} catch (error) {
			// It still works until the page is closed
		}
	}

	deleteGap() {
		const gap = this.view.gap;
		this.project.change((state) => closeGap(state, gap, this.input.ripplesAllTracks));
	}

	deleteRange() {
		const range = this.view.range;
		this.studio.clearRange();
		this.project.change((state) => cutRange(state, range));
	}

	deleteClips() {
		this.project.change((state) => removeClips(state, this.view.selection));
	}

	/* Layers and linking, see Layers.js */

	changeChosenLayer(edit) {
		const { clip, layer, index } = this.studio.selectedLayer;
		this.project.change((state) => edit(state, findById(state.clips, clip.id), layer, index));
	}

	// Which clips could show or hide their layers
	get openable() {
		return this.studio.selected.filter((clip) => clip.isOpen || canUnlink(this.project.state, clip));
	}

	toggleLayers(ids, isOpen) {
		this.project.change((state) => {
			for (const clip of state.clips) {
				if (!ids.has(clip.id)) continue;
				if (!isOpen) {
					delete clip.isOpen;
				} else if (canUnlink(state, clip)) {
					clip.isOpen = true;
				}
			}
		});
	}

	get isShowingLayers() {
		return this.openable.length > 0 && this.openable.every((clip) => clip.isOpen);
	}

	get unlinkable() {
		return this.studio.selected.filter((clip) => canUnlink(this.project.state, clip));
	}

	get canLink() {
		if (this.studio.area !== "files") return this.studio.selected.length > 1;
		const files = this.studio.files.getSelected();
		return files.length > 1 && files.some((file) => !this.library.getLink(file.id));
	}

	// These mean the files instead, if the Files panel was used last
	link() {
		if (this.studio.area === "files") {
			this.studio.links.link(this.studio.files.getSelected());
			return;
		}
		if (this.studio.selected.length > 1) this.changeAndSelect((state) => linkClips(state, this.view.selection));
	}

	get canUnlink() {
		return this.studio.area === "files" ? this.studio.files.getSelected().some((file) => this.library.getLink(file.id)) : this.unlinkable.length > 0;
	}

	unlink() {
		if (this.studio.area === "files") {
			this.studio.links.unlink(this.studio.files.getSelected());
			return;
		}
		if (this.unlinkable.length > 0) this.changeAndSelect((state) => unlinkClips(state, this.view.selection));
	}

	resetLink() {
		this.project.change((state) => resetLinks(state, this.view.selection));
	}

	/* Tracks */

	addTrack() {
		this.project.change(addTrack);
		this.studio.activateTrack(this.project.state.tracks[this.project.state.tracks.length - 1].id);
	}

	changeTrack(id, edit) {
		this.project.change((state) => edit(findById(state.tracks, id)));
	}

	deleteTrack(id) {
		const track = findById(this.project.state.tracks, id);
		if (!track) return;
		const clips = this.project.state.clips.filter((clip) => clip.track === id).length;
		this.project.change((state) => removeTrack(state, id));
		this.studio.setArea("clips"); // Otherwise pressing Delete again would delete another track
		this.studio.setStatus(`Deleted ${track.name}${clips > 0 ? ` and ${count(clips, "clip")}` : ""}`);
	}
}
