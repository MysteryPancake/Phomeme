// Editing what's on the timeline: clips, ranges, gaps and tracks. The edits themselves are in Clips.js and
// this module decides what they're done to

import { addTrack, canRippleCutRange, canSplit, canTrim, clipEnd, closeGap, copyClips, detachRange, getRangeClips, linkClips, linkedIds, unlinkClips, cutRange, duplicateRange, findById, moveClips, overwriteClips, pasteClips, pasteOnRow, placeSources, removeClips, removeTrack, reverseClips, rippleCutRange, ripplePasteClips, ripplePasteOnRow, rippleRemoveClips, rippleTrim, trimEnd, trimStart } from "./Clips.js";
import { canUngroup, ungroupClips } from "./ClipParts.js";
import { editBoundaries, findJoinable, findJoinableAt, findOverlap, isJoined, keepHalves, keepMerged, meets, overlaps } from "./Neighbours.js";
import { count, getElement } from "./Page.js";
import { findSection } from "./Sections.js";
import { splitAt } from "./Sentences.js";
import { applyClipPlan } from "./SplitTool.js";
import { loadSetting, saveSetting } from "./Storage.js";

const RIPPLE_KEY = "phomeme-ripple-all-tracks"; // Where the browser remembers it
const OVERWRITE_KEY = "phomeme-overwrite";
const EVERY_EDGE_KEY = "phomeme-every-edge";

export class ClipEditing {
	constructor(studio) {
		this.studio = studio;
		const { project, library, view, input } = studio;
		Object.assign(this, { project, library, view, input });
		this.copied = { nextId: 1, clips: [], rows: [], groups: [], sentences: [] };
		this.input.ripplesAllTracks = loadSetting(RIPPLE_KEY) === true;
		this.input.overwrites = loadSetting(OVERWRITE_KEY) === true;
		getElement("overwrite").setAttribute("aria-pressed", this.input.overwrites);
		this.input.editsEveryEdge = loadSetting(EVERY_EDGE_KEY) === true;
		getElement("everyEdge").setAttribute("aria-pressed", this.input.editsEveryEdge);
	}

	toggleOverwrite() {
		const input = this.input;
		input.overwrites = !input.overwrites;
		getElement("overwrite").setAttribute("aria-pressed", input.overwrites);
		saveSetting(OVERWRITE_KEY, input.overwrites);
		this.studio.setStatus(input.overwrites ? "Clips replace what they land on" : "Clips which overlap fade into each other");
	}

	toggleEveryEdge() {
		const input = this.input;
		input.editsEveryEdge = !input.editsEveryEdge;
		getElement("everyEdge").setAttribute("aria-pressed", input.editsEveryEdge);
		saveSetting(EVERY_EDGE_KEY, input.editsEveryEdge);
		this.studio.setStatus(input.editsEveryEdge ? "Dragging an edge changes everything selected" : "The outer edges of what's selected change it as one");
		this.view.queueDraw(); // For the brackets
	}

	// Call this at the end of any edit which can put clips on top of others. It does nothing unless Overwrite is on
	overwrite(state, project = this.project) {
		if (this.input.overwrites) overwriteClips(state, project.before);
	}

	// Runs an edit which returns new clips, and selects them. Ripple edits make room, so they never land on anything
	changeAndSelect(edit, makesRoom = false) {
		let created = [];
		this.project.change((state) => {
			created = edit(state);
			if (!makesRoom) this.overwrite(state);
		});
		if (created.length > 0) this.studio.select(new Set(created.map((clip) => clip.id)));
	}

	// Runs an edit which splits or joins clips, and leaves the same things selected, including notes and what was clicked last. The function gets
	// the state and the selected clips, and returns which should be selected now
	changeAndKeep(edit) {
		const { studio, view } = this;
		const { selection, range, isRangeActive } = view;
		const { area } = studio;
		const notes = studio.pianoRoll.editing.remember();
		let kept = selection;
		this.project.change((state) => { kept = edit(state, selection); });
		kept = new Set([...kept].filter((id) => findById(this.project.state.clips, id)));
		if (isRangeActive) studio.selectRange(range);
		else if (kept.size !== view.selection.size || [...kept].some((id) => !view.selection.has(id))) studio.select(kept);
		if (studio.area !== area) studio.setArea(area);
		if (notes) studio.pianoRoll.editing.follow({ ...notes, clips: new Set() }); // The clips are done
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
		getElement("splitTool").setAttribute("aria-pressed", tool === "split");
		getElement("rippleTool").setAttribute("aria-pressed", tool === "ripple");
		getElement("slipTool").setAttribute("aria-pressed", tool === "slip");
		getElement("driftTool").setAttribute("aria-pressed", tool === "drift");
		getElement("glideTool").setAttribute("aria-pressed", tool === "glide");
		this.view.queueDraw(); // The piano roll shows glides, and where notes meet
	}

	// What the split command would do, as { time, clips, separate }. The last is clips which meet there, to separate instead. If the mouse is over a clip that's where it splits, along with everything else which is selected if
	// that clip is. Otherwise it's at the playhead, for the selected clips, or all of them if none are
	get splitPlace() {
		const { selected } = this.studio;
		if (this.hovered) return this.findCut(this.input.hover);
		const time = this.view.playhead;
		const clips = selected.length > 0 ? selected : this.project.state.clips;
		const ids = findJoinableAt(this.project.state, time, (first, second) => isJoined(first, second) || overlaps(first, second));
		const tracks = new Set(clips.filter((clip) => ids.has(clip.id)).map((clip) => clip.track));
		const separate = this.project.state.clips.filter((clip) => ids.has(clip.id) && tracks.has(clip.track));
		return { time, clips: clips.filter((clip) => canSplit(clip, time) && !separate.includes(clip)), separate };
	}

	// The clip under the mouse, or null. Dragging has its own uses for the mouse, so splitting then is at the playhead
	get hovered() {
		const { hover, isDragging } = this.input;
		const hit = hover && !isDragging && this.view.findClip(hover.x, hover.y);
		return hit ? hit.clip : null;
	}

	// The point is { x, y, noSnap }, and has to be over a clip
	findCut({ x, y, noSnap }) {
		const { clip } = this.view.findClip(x, y);
		const overlap = findOverlap(this.project.state, clip, this.view.toTime(x));
		if (overlap) return { time: this.input.snapOverlap(overlap, { x, y, noSnap }), clips: [], separate: overlap };
		const edge = this.input.splitting.findEdge(clip, x);
		if (edge && edge.pair) return { time: edge.pair[1].start, clips: [], separate: isJoined(...edge.pair) ? edge.pair : [] };
		const clips = this.view.selection.has(clip.id) ? this.studio.selected : [clip];
		const time = this.view.toTime(x);
		const snapped = this.input.snapTime(time, noSnap, [], this.view.toRow(y));
		// Close to the edge of a clip it would snap to that, where there's nothing to split
		const place = canSplit(clip, snapped) ? snapped : time;
		return { time: place, clips: clips.filter((clip) => canSplit(clip, place)) };
	}

	// Whether splitting is for notes. The mouse decides if it's over the piano roll or a clip, or else whichever was used last
	get splitsNotes() {
		if (this.studio.pianoRoll.editing.hover) return true;
		return this.studio.area === "notes" && !this.hovered;
	}

	get canSplit() {
		if (this.splitsNotes) return this.studio.pianoRoll.editing.cut !== null;
		const { clips, separate = [] } = this.splitPlace;
		return clips.length > 0 || separate.length > 0;
	}

	split(cut) {
		if (!cut && this.splitsNotes) {
			this.studio.pianoRoll.editing.split();
			return;
		}
		const { time, clips, separate = [] } = cut || this.splitPlace;
		if (!clips.length && !separate.length) {
			this.studio.setStatus(this.hovered ? "That's too close to the edge to split" : "Put the mouse or playhead over a clip first", "warning");
			return;
		}
		this.changeAndKeep((state, selection) => {
			editBoundaries(state, new Set(separate.map((clip) => clip.id)), "separate", { time });
			return keepHalves(state, selection, splitAt(state, new Set(clips.map((clip) => clip.id)), time));
		});
		this.studio.setStatus(separate.length ? "Separated the clips" : `Split ${count(clips.length, "clip")}`);
	}

	// The clips which the ends of the selected time go through, including any linked to those it covers
	get rangeCuts() {
		if (!this.view.isRangeActive) return [];
		const { state } = this.project;
		const { start, end } = this.view.range;
		const ids = linkedIds(state, findSection(state, this.view.range));
		return state.clips.filter((clip) => ids.has(clip.id) && ((start > 0 && canSplit(clip, start)) || canSplit(clip, end)));
	}

	// Splits clips at both ends of the selected time, and selects the pieces inside instead of the time. Then the Clip panel only changes those
	splitRange() {
		const { range, isRangeActive } = this.view;
		const ids = isRangeActive ? findSection(this.project.state, range) : new Set();
		if (ids.size === 0) {
			this.studio.setStatus("Select some time on a clip first", "warning");
			return;
		}
		const { length } = this.rangeCuts;
		if (length === 0) {
			this.studio.select(ids);
			this.studio.setStatus("The clips already begin and end there", "warning");
			return;
		}
		// Splitting at 0:00 would leave a piece which can't be reached
		const inside = { ...range, start: range.start > 0 ? range.start : -Infinity };
		let pieces = [];
		this.project.change((state) => { pieces = detachRange(state, ids, inside, splitAt); });
		this.studio.select(new Set(pieces.map((clip) => clip.id)));
		this.studio.setStatus(`Split ${count(length, "clip")}`);
	}

	// The clips on both sides of the edge or crossfade at a point, as IDs, or null. Crossfades can be big, so if both clips are selected it's for the whole selection instead
	findMeeting(point) {
		const ids = this.input.findContinuedClips(point);
		if (ids) return ids;
		const hit = this.view.findClip(point.x, point.y);
		const overlap = hit && findOverlap(this.project.state, hit.clip, this.view.toTime(point.x));
		return overlap && !overlap.every(({ id }) => this.view.selection.has(id)) ? new Set(overlap.map(({ id }) => id)) : null;
	}

	// What joining would affect, as IDs. That's the clips which meet under the mouse, those which are selected, or those which meet at the playhead
	get joinable() {
		const ids = this.input.hover && this.findMeeting(this.input.hover);
		if (ids) return ids;
		const { selection } = this.view;
		if (this.studio.area === "clips" && selection.size > 1) {
			if (findJoinable(this.project.state, selection).length) return selection;
			if (findJoinable(this.project.state, selection, meets).length) return new Set();
		}
		return findJoinableAt(this.project.state, this.view.playhead);
	}

	// Like splitting, but between clips the mouse has to be at their edge
	get joinsNotes() {
		if (this.studio.pianoRoll.editing.hover) return true;
		return this.studio.area === "notes" && !(this.input.hover && this.findMeeting(this.input.hover));
	}

	get canJoin() {
		return this.joinsNotes ? this.studio.pianoRoll.editing.canJoin : this.joinable.size > 0;
	}

	// Join first, then merge if the recording continues
	join(ids, afterJoin) {
		if (!ids && this.joinsNotes) {
			this.studio.pianoRoll.editing.join();
			return;
		}
		ids = ids || this.joinable;
		if (ids.size > 0) this.changeAndKeep((state, selection) => {
			const kept = keepMerged(state, selection, ids);
			const clips = editBoundaries(state, ids, "join");
			if (afterJoin) afterJoin(state, clips);
			return kept;
		});
		else this.studio.setStatus("Only clips which touch or overlap can be joined", "warning");
	}

	// What clicking with the split tool does, from find in ClipSplitting. The same clips stay selected, so it can be used several times in a row
	useSplitTool(plan) {
		if (plan.type === "none") {
			this.studio.setStatus(plan.message, "warning");
			return;
		}
		this.changeAndKeep((state, selection) => applyClipPlan(state, plan, selection));
		const done = { separate: "Separated the clips", join: "Joined the clips", merge: "Merged the clips" };
		this.studio.setStatus(done[plan.type] || `Split ${count(plan.ids.size, "clip")}`);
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
			this.overwrite(state);
		});
	}

	canTrimToPlayhead(isStart) {
		return this.studio.selected.some((clip) => canTrim(this.project.state, clip, this.view.playhead, isStart));
	}

	trimToPlayhead(isStart) {
		const ids = this.view.selection;
		this.project.change((state) => {
			for (const clip of state.clips.filter((clip) => ids.has(clip.id))) {
				if (canTrim(state, clip, this.view.playhead, isStart)) (isStart ? trimStart : trimEnd)(state, clip, this.view.playhead);
			}
			this.overwrite(state); // It can also make them longer
		});
	}

	// The selected clips which the playhead is inside
	get rippleTrimmed() {
		const time = this.view.playhead;
		return this.studio.selected.filter((clip) => time > clip.start && time < clipEnd(clip));
	}

	rippleTrimToPlayhead(isStart) {
		const time = this.view.playhead;
		const { selection } = this.view;
		const trimmed = this.rippleTrimmed;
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

	// Like deleting, this is for notes if they were used last, and never the clip they're in
	get canCopy() {
		return this.studio.area === "notes" ? this.studio.pianoRoll.editing.canDelete : this.studio.copyable.length > 0;
	}

	copy() {
		if (!this.canCopy) return;
		if (this.studio.area === "notes") {
			this.studio.pianoRoll.editing.copy();
			return;
		}
		const clips = this.studio.copyable;
		this.copied = copyClips(this.project.state, clips, this.view.isRangeActive ? this.view.range.top : null);
		if (!this.studio.tabs.isFile) return;
		const [kind, ...others] = Object.keys(this.studio.tabs.current.files);
		if (!others.length) for (const clip of this.copied.clips) clip.kind = kind;
	}

	cut() {
		if (!this.canCopy) return;
		this.copy();
		if (this.studio.area === "notes") {
			this.studio.pianoRoll.editing.delete();
		} else if (this.view.isRangeActive) {
			this.deleteRange();
		} else {
			this.deleteClips();
		}
	}

	rippleCut() {
		if (!this.canCopy) return;
		this.copy();
		if (this.studio.area !== "notes") this.studio.setArea("clips");
		this.rippleDelete();
	}

	paste(isRipple = false) {
		const time = this.view.playhead;
		const row = this.studio.activeRow;
		this.changeAndSelect((state) => isRipple ? ripplePasteOnRow(state, this.copied, time, row, this.input.ripplesAllTracks) : pasteOnRow(state, this.copied, time, row), isRipple);
		// It might have been blank until now
		this.studio.activateRow(row);
	}

	// Like copying, this is for notes if they were used last
	get canDuplicate() {
		return this.studio.area === "notes" ? this.studio.pianoRoll.editing.canDelete : this.studio.selected.length > 0;
	}

	// The selected time moves to the copy, so doing it again carries on from there
	duplicate(isRipple = false) {
		if (this.studio.area === "notes") {
			this.studio.pianoRoll.editing.duplicate(isRipple);
			return;
		}
		if (this.view.isRangeActive) {
			const { range } = this.view;
			if (this.studio.copyable.length === 0) return;
			this.changeAndSelect((state) => duplicateRange(state, range, isRipple, this.input.ripplesAllTracks), isRipple);
			if (this.input.isDragging) return; // Whatever is being held stays where it is
			this.studio.selectRange({ ...range, start: range.end, end: range.end + range.end - range.start });
			this.studio.finishRange();
			return;
		}
		const clips = this.studio.selected;
		if (clips.length === 0) return;
		const time = Math.max(...clips.map(clipEnd));
		this.changeAndSelect((state) => isRipple ? ripplePasteClips(state, clips, time, this.input.ripplesAllTracks) : pasteClips(state, clips, time), isRipple);
	}

	/* Deleting */

	get canDelete() {
		if (this.studio.area === "files") return this.studio.files.list.selection.size > 0;
		if (this.studio.tabs.isFile) return Boolean(this.studio.timing.selected);
		if (this.studio.area === "tracks") return this.view.activeTrack !== null;
		if (this.studio.area === "notes") return this.studio.pianoRoll.editing.canDelete; // Never the clip they're in, as that would be a surprise
		return this.studio.copyable.length > 0 || this.view.gap !== null;
	}

	delete() {
		if (this.studio.area === "files") {
			this.studio.files.deleteEntries();
		} else if (this.studio.tabs.isFile) {
			this.studio.timing.remove();
		} else if (this.studio.area === "notes") {
			this.studio.pianoRoll.editing.delete();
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
		if (this.studio.area === "notes") return this.studio.pianoRoll.editing.canDelete;
		if (this.studio.area !== "clips") return false;
		if (this.view.isRangeActive) return canRippleCutRange(this.project.state, this.view.range, this.input.ripplesAllTracks);
		return this.studio.copyable.length > 0 || this.view.gap !== null;
	}

	// Deletes from the timeline and closes the gap it leaves. Files and tracks have nothing to close
	rippleDelete() {
		if (this.studio.area === "notes") this.studio.pianoRoll.editing.delete(true);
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
		saveSetting(RIPPLE_KEY, input.ripplesAllTracks);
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

	get canUngroup() {
		return this.studio.selected.some((clip) => canUngroup(this.project.state, clip));
	}

	// The new clips aren't selected, so any of them can be dragged away by itself
	ungroup() {
		if (!this.canUngroup) {
			this.studio.setStatus("None of the selected clips have several files", "warning");
			return;
		}
		let ungrouped = 0;
		this.project.change((state) => ungrouped = ungroupClips(state, this.view.selection));
		this.studio.setStatus(`Ungrouped ${count(ungrouped, "clip")}`);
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
