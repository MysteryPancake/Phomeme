// Editing what's on the timeline: clips, ranges, gaps and tracks. The edits themselves are in Clips.js and
// this module decides what they're done to

import { addTrack, canRippleCutRange, canSplit, canTrim, clipEnd, closeGap, copyClips, getRangeClips, linkClips, unlinkClips, cutRange, findById, moveClips, pasteClips, pasteOnRow, placeSources, removeClips, removeTrack, reverseClips, rippleCutRange, ripplePasteClips, ripplePasteOnRow, rippleRemoveClips, rippleTrim, splitClips, trimEnd, trimStart } from "./Clips.js";
import { findJoinable, mergeClips } from "./Neighbours.js";
import { count, getElement } from "./Page.js";

const RIPPLE_KEY = "phomeme-ripple-all-tracks"; // Where the browser remembers it

export class ClipEditing {
	constructor(studio) {
		this.studio = studio;
		const { project, library, view, input } = studio;
		Object.assign(this, { project, library, view, input });
		this.copied = { nextId: 1, clips: [], rows: [], groups: [], sentences: [] };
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

	// The Files panel has its own undo, so this is for whichever changed last
	undo() {
		this.step("undoStack", "undo", "Undid");
	}

	redo() {
		this.step("redoStack", "redo", "Redid");
	}

	step(stack, name, verb) {
		const history = this.studio.fileHistory;
		if (!history.isLast(stack, this.project)) {
			this.studio.mixing.followUndo(() => this.project[name]());
			this.studio.setStatus("Ready"); // The last message might not be true any more
			return;
		}
		const { label } = history[stack][history[stack].length - 1];
		history[name]();
		this.studio.setStatus(`${verb} ${label}`);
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
		return this.splittable.length > 0;
	}

	split() {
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

	// What joining would affect, as IDs. That's the clips on both sides of the edge under the mouse, or those which are selected
	get joinable() {
		const ids = this.input.hover && this.input.findContinuedClips(this.input.hover);
		if (ids) return ids;
		const { selection } = this.view;
		return this.studio.area === "clips" && findJoinable(this.project.state, selection).length > 0 ? selection : new Set();
	}

	// Only clips which carry on from each other in the recording can be joined
	join(ids = this.joinable) {
		if (ids.size > 0) this.changeAndSelect((state) => mergeClips(state, ids));
		else this.studio.setStatus("Only clips with a dotted line between them can be joined");
	}

	moveToPlayhead(isStart) {
		this.project.change((state) => {
			const selected = state.clips.filter((clip) => this.view.selection.has(clip.id));
			const moved = new Set();
			for (const clip of selected) {
				if (clip.link && moved.has(clip.link)) continue;
				const members = clip.link ? selected.filter((item) => item.link === clip.link) : [clip];
				const edge = isStart ? Math.min(...members.map((item) => item.start)) : Math.max(...members.map(clipEnd));
				moveClips(state, new Set([clip.id]), this.view.playhead - edge, 0);
				moved.add(clip.link);
			}
		});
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
		const isFirst = this.project.state.clips.length === 0 && this.view.showsAll;
		this.changeAndSelect((state) => placeSources(state, sources, row, time));
		this.studio.activateTrack(this.studio.selected[0].track);
		if (isFirst) this.view.keepShowingAll();
	}

	/* Copying */

	copy() {
		const clips = this.studio.copyable;
		if (clips.length === 0) return;
		this.copied = copyClips(this.project.state, clips, this.view.isRangeActive ? this.view.range.top : null);
		if (!this.studio.tabs.isFile) return;
		const [kind, ...others] = Object.keys(this.studio.tabs.current.files);
		if (!others.length) for (const clip of this.copied.clips) clip.kind = kind;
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
		return this.studio.copyable.length > 0 || this.view.gap !== null;
	}

	delete() {
		if (this.studio.area === "files") {
			this.studio.files.deleteEntries();
		} else if (this.studio.tabs.isFile) {
			return;
		} else if (this.studio.area === "tracks") {
			this.deleteTrack(this.view.activeTrack);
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

	// The clips which are selected or touched by the range, as IDs. Undoing can bring back clips in the range without selecting them
	get wholeClips() {
		if (this.studio.area !== "clips") return new Set();
		const clips = this.view.isRangeActive ? getRangeClips(this.project.state, this.view.range) : this.studio.selected;
		return new Set(clips.map((clip) => clip.id));
	}

	// Deletes all of each clip, even if only part is in the range. The range stays, so it can still loop
	deleteWhole() {
		const ids = this.wholeClips;
		if (ids.size > 0) this.project.change((state) => removeClips(state, ids));
	}

	get canLink() {
		const clips = this.studio.selected;
		return clips.length > 1 && clips.some((clip) => !clip.link || clip.link !== clips[0].link);
	}

	link() {
		this.project.change((state) => linkClips(state, this.view.selection));
	}

	get canUnlink() {
		return this.studio.selected.some((clip) => clip.link);
	}

	unlink() {
		this.project.change((state) => unlinkClips(state, this.view.selection));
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
