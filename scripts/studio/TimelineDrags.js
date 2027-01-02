// Each kind of drag on the timeline. TimelineInput.js decides what was pressed, as a Drag. Once the mouse moves far enough, createDrag replaces that with
// one of the others, which decides what moves, what it lines up with, and what happens when it's let go of

import { getBoundaries, snapInside, snapSlip } from "./Boundaries.js";
import { clipEnd, detachRange, findById, fromRecordingTime, getEdge, getSourceEnd, getStretch, linkedIds, moveClips, overwriteClips, slipClips, stretchInside, toRecordingTime } from "./Clips.js";
import { getCorners, moveFadeMiddles, moveFades } from "./Crossfades.js";
import { formatStretch } from "./MixControls.js";
import { snapToGrid } from "./Grid.js";
import { isWordEdge, moveBlock, moveBoundary, moveLabel, stretchWords } from "./Labels.js";
import { splitJunction } from "./Neighbours.js";
import { moveEdges, moveEdgesWithSound } from "./Together.js";
import { findCrossing, findSection, findSectionEdges, stretchSection, trimSection } from "./Sections.js";

export const SNAP_REACH = 8; // Pixels
export const DRAG_START = 3; // Pixels before a click becomes a drag
const SMALLEST_VISIBLE = 14; // Pixels of a clip which can't be dragged past the start
const SHORTEST_BESIDE = 0.2; // Seconds beside a section which make up for stretching it. Less than that barely could, so short pauses and the ends of words count as part of the next word
const SAME_TIME = 1e-6; // Seconds between an end of the range and the edge of a clip which are in the same place

// Something which is being held. By itself it's only what was pressed, and hasn't moved yet. The values are from press in TimelineInput.js
export class Drag {
	constructor(input, values) {
		const { view, project, actions } = input;
		Object.assign(this, values, { input, view, project, actions });
	}

	// Whether pressing or letting go of a key halfway can change what it does
	get usesKeys() {
		return true;
	}

	// Whether the selected time moved with it
	get movesRange() {
		return false;
	}

	// Whether cancelling has to put back the selection and the selected time
	get restoresRange() {
		return this.movesRange;
	}

	// The key for switching Overwrite works, except where the same key usually means changing one clip by itself
	get canSwitchOverwrite() {
		return this.input.tool !== "ripple" && !this.point.stretchClip;
	}

	start() {
		this.prepare();
	}

	// Begins an edit. This happens again if another edit interrupts it, see interrupt
	prepare() {
		this.project.begin();
		this.split();
		// The clips might have been selected by a range, but now it's them which are being edited
		this.actions.select(this.view.selection);
		this.prepared = this.project.state;
		this.following = this.findFollowing();
		this.findTargets();
	}

	findFollowing() {
		return null;
	}

	split() {} // For those which split clips before changing them

	apply() {} // Takes how many seconds the mouse has moved. Only clicks do nothing

	save() {
		this.project.commit();
		if (this.movesRange) this.actions.finishRange();
	}

	release() {
		this.save();
		this.input.finish();
	}

	/* Lining up */

	// The IDs of the clips which are moving, as it only lines up with things which aren't
	getMoving() {
		return linkedIds(this.prepared, new Set([this.clip.id]));
	}

	findTargets() {
		this.targets = this.collectTargets(this.getMoving());
	}

	// The state is from before anything moved
	collectTargets(moving, { isPlayheadMoving = false, hasLabels = true } = {}) {
		const { input, view } = this;
		const targets = input.snapsTo.clips ? [0, ...(isPlayheadMoving ? [] : [view.playhead])] : [];
		for (const clip of this.prepared.clips) {
			if (moving.has(clip.id)) continue;
			if (input.snapsTo.clips) targets.push(clip.start, clipEnd(clip));
			if (hasLabels) targets.push(...input.getBoundaries(clip));
		}
		return targets;
	}

	// How far to move so one of the edges lines up, see getSnap in TimelineInput.js
	snap(edges, options = {}) {
		const move = this.point.noSnap ? 0 : this.input.getSnap(edges, this.targets, options);
		this.view.snapLine = null;
		if (move !== 0) {
			// Show what it lined up with
			const line = [...this.targets, ...(options.nearby || [])].find((target) => edges.some((edge) => Math.abs(edge + move - target) < 1e-9));
			this.view.snapLine = line === undefined ? null : line;
		}
		return move;
	}

	/* Changing clips */

	// For dragging clips or their edges. The key switches it for as long as it's held
	overwriteUnder(state, before = this.prepared) {
		if (this.input.overwrites !== (this.canSwitchOverwrite && Boolean(this.point.switchOverwrite))) overwriteClips(state, before);
	}

	// What was pressed is also selected, as pressing below its name doesn't do that
	selectPressed() {
		if (!this.view.selection.has(this.clip.id)) this.actions.select(new Set([...this.kept, this.clip.id]));
	}

	// Pressing an edge which is also an end of the range only selects its clip once it's dragged
	selectShared() {
		if (this.isShared && !this.view.selection.has(this.clip.id)) this.actions.select(this.hitIds);
	}

	// Keeps hold of the same place after an edit is finished halfway, even if snapping put the clip somewhere else
	holdPlace(moved) {
		this.startTime += this.getHeldEdge(moved) - this.getHeldEdge(this.clip);
	}

	getHeldEdge(clip) {
		return getEdge(clip, this.type !== "end");
	}

	// Finishes what was dragged so far, runs another edit, then carries on from the result
	interrupt(edit) {
		const { input, project, view } = this;
		const find = (id) => findById(project.state.clips, id);
		const getRow = (clip) => project.state.tracks.findIndex((track) => track.id === clip.track);
		if (this.moved) project.commit();
		this.piece = this.junction = null; // It's been cut out now
		const moved = find(this.clip.id);
		if (!moved) { // Rippling every track can cut all of it out
			edit();
			if (input.drag === this) input.finish();
			return;
		}
		this.holdPlace(moved);
		this.startRow += getRow(moved) - getRow(this.clip);
		const selection = view.selection;
		const together = [...(this.together || [])].map(find).filter(Boolean).map((clip) => ({ ...clip }));
		edit();
		if (input.drag !== this) return;
		// Splitting gives the end which is being held to a new clip
		const follow = (old) => {
			const clip = find(old.id);
			if (!clip || this.type !== "end" || clipEnd(clip) === clipEnd(old)) return clip;
			return project.state.clips.find((other) => other.track === old.track && other.group === old.group && Math.abs(clipEnd(other) - clipEnd(old)) < 1e-9) || clip;
		};
		const clip = follow(moved);
		if (!clip) {
			input.finish();
			return;
		}
		if (this.together) {
			// Changing as one needs every piece of them, but otherwise it's only those with the same ends
			const isPiece = (other, old) => other.track === old.track && other.group === old.group && other.start > old.start - SAME_TIME && clipEnd(other) < clipEnd(old) + SAME_TIME;
			const pieces = input.editsEveryEdge ? together.map(follow).filter(Boolean) : project.state.clips.filter((other) => together.some((old) => isPiece(other, old)));
			this.together = new Set([clip, ...pieces].map(({ id }) => id));
		}
		// Pasting selects the new clips, but the old ones are still being held
		if (!view.selection.has(clip.id)) this.actions.select(new Set([...selection, clip.id]));
		this.clip = clip;
		this.wasSelected = false; // Releasing shouldn't change the selection now
		if (!this.moved) return;
		this.prepare();
		input.apply();
	}
}

// Selecting time, or moving one end of what's selected
class RangeDrag extends Drag {
	get usesKeys() {
		return false;
	}

	get restoresRange() {
		return true;
	}

	start() {
		super.start();
		if (this.rangeEnd) return;
		const { startTime, startRow } = this;
		this.fixed = Math.max(0, startTime + this.snap([startTime], { nearby: this.input.findBoundaries(startTime, startRow, startRow) }));
	}

	prepare() {
		this.prepared = this.project.state;
		this.findTargets();
	}

	// The words and phonemes depend on which rows it covers
	findTargets() {
		this.targets = this.collectTargets(new Set(), { hasLabels: false });
	}

	apply() {
		const { view, point, startRow, fixed, rangeEnd, before } = this;
		const row = Math.min(this.lastRow, view.toRow(point.y));
		const { top, bottom } = rangeEnd ? before.range : { top: Math.min(startRow, row), bottom: Math.max(startRow, row) };
		const time = Math.max(0, Math.min(view.reach, view.toTime(point.x)));
		const move = this.snap([time], { nearby: this.input.findBoundaries(time, top, bottom) });
		// Rounding could leave a tiny range when both ends are on the same boundary
		const snapped = Math.abs(time + move - fixed) < 1e-6 ? fixed : time + move;
		this.actions.selectRange({ top: top, bottom: bottom, start: Math.min(fixed, snapped), end: Math.max(fixed, snapped) });
	}

	save() {
		this.actions.finishRange();
	}
}

// Moving clips by their bars, or a piece from findPiece, which is split out of its clips first
class MoveDrag extends Drag {
	get restoresRange() {
		return Boolean(this.piece);
	}

	get canSwitchOverwrite() {
		return true;
	}

	start() {
		if (this.toDetach) {
			this.piece = this.toDetach;
			this.type = "bar";
			// It would stay behind around the gap
			this.actions.clearRange();
		}
		super.start();
	}

	split() {
		const { piece, project, startTime } = this;
		if (!piece) return;
		let pieces = [];
		project.update((state) => {
			pieces = detachRange(state, piece.ids, piece.range);
		});
		const track = project.state.tracks[this.startRow];
		this.clip = pieces.find((clip) => clip.track === track.id && clip.start <= startTime && clipEnd(clip) >= startTime) || pieces[0];
		this.actions.select(new Set(pieces.map((clip) => clip.id)));
	}

	getMoving() {
		return this.view.selection;
	}

	apply(moveBy) {
		const { input, view, clip, point, piece } = this;
		// Moving a clip straight up or down shouldn't change its time
		const isStill = Math.abs(moveBy) < DRAG_START * view.zoom && input.isSnapping && !point.noSnap;
		if (isStill) view.snapLine = null;
		const time = isStill ? 0 : moveBy + this.snap([clip.start + moveBy, clipEnd(clip) + moveBy]);
		const rows = Math.min(this.lastRow, view.toRow(point.y)) - this.startRow;
		this.project.update((state) => {
			if (piece) detachRange(state, piece.ids, piece.range); // Every update starts again, but gives the same IDs
			moveClips(state, view.selection, time, rows, SMALLEST_VISIBLE * view.zoom);
			this.overwriteUnder(state);
		});
	}

	save() {
		super.save();
		this.actions.activateTrack(findById(this.project.state.clips, this.clip.id).track);
	}
}

// For both kinds of dragging the start or end of a clip, where the type is which end
class EndDrag extends Drag {
	get isStart() {
		return this.type === "start";
	}

	get movesRange() {
		return Boolean(this.following);
	}

	get restoresRange() {
		return Boolean(this.following || this.junction || this.isNarrowed);
	}

	// The keys can also add to the selection, but only what was pressed should change. The same goes for clips which were only selected by a range
	narrow() {
		this.isNarrowed = this.before.isRangeActive;
		if (!this.wasSelected || this.isNarrowed) this.actions.select(new Set([this.clip.id]));
		this.together = this.view.selection;
	}

	// Selecting a range puts the playhead at its start, and it follows
	collectTargets(moving) {
		const { following, view } = this;
		return super.collectTargets(moving, { isPlayheadMoving: following && following.start && Math.abs(view.playhead - following.range.start) < 1e-4 });
	}

	// Which ends of the range are in the same place as the edges of the clip, so they can move together, as { range, start, end }. The start and end are
	// the names of edges, or null for those which stay still. It's null if neither moves
	findFollowing() {
		const { clip, view } = this;
		const { range } = view;
		const row = this.project.state.tracks.findIndex((track) => track.id === clip.track);
		if (!range || view.isSingle || row < range.top || row > range.bottom) return null;
		const findEdge = (time) => Math.abs(clip.start - time) < SAME_TIME ? "start" : Math.abs(clipEnd(clip) - time) < SAME_TIME ? "end" : null;
		const [start, end] = [findEdge(range.start), findEdge(range.end)];
		return start || end ? { range, start, end } : null;
	}

	moveRangeWithClip() {
		const { following } = this;
		const now = following && findById(this.project.state.clips, this.clip.id);
		if (!now) return;
		const edges = { start: Math.max(0, now.start), end: clipEnd(now) };
		const { range } = following;
		const start = following.start ? edges[following.start] : range.start;
		const end = following.end ? edges[following.end] : range.end;
		// The end which moves stops at the one which doesn't
		const moved = { ...range, start: following.end ? start : Math.min(start, end), end: Math.max(start, end) };
		if (this.before.isRangeActive) this.actions.selectRange(moved);
		else this.actions.setRange(moved);
	}
}

// Trimming or stretching, including from a boundary inside a clip, which is split there first
class EdgeDrag extends EndDrag {
	start() {
		const { input, view, toStretch } = this;
		if (toStretch) {
			// From then on it's the same as stretching a clip by its edge
			this.junction = toStretch;
			this.type = toStretch.isStart ? "start" : "end";
			this.isShared = false;
			this.canRipple = input.tool === "ripple";
			view.lanes.style.cursor = input.isRippling(this.point) ? "col-resize" : "ew-resize";
		}
		this.selectShared();
		if (!this.junction) this.narrow();
		super.start();
	}

	split() {
		if (!this.junction) return;
		this.project.update((state) => { this.clip = splitJunction(state, this.junction); });
		this.actions.select(new Set([this.clip.id]));
	}

	// This changes if the keys for stretching or moving one clip by itself are pressed or let go of halfway
	getMode() {
		const { moveAlone, stretchClip } = this.point;
		const isRipple = Boolean(this.canRipple) && !moveAlone;
		return { isRipple: isRipple, isAlone: isRipple || moveAlone || !stretchClip, isStretching: Boolean(stretchClip), changing: this.input.getTogether(this.clip).size };
	}

	findTargets() {
		Object.assign(this, this.getMode());
		const { input, view, clip, isRipple } = this;
		const { ripplesAllTracks } = input;
		this.group = input.findGroup(clip, this.isStart, this.prepared);
		this.edges = input.findMovingEdges(clip, this.isStart, this.isAlone, this.prepared);
		super.findTargets();
		if (!isRipple) return;
		// Everything after the end moves with it, including the rest of any clips it's in the middle of
		if (ripplesAllTracks) this.targets = this.targets.filter((time) => time <= Math.min(...this.edges.map(({ clip }) => clipEnd(clip))) + 1e-6 || time === view.playhead);
		// The start of the clip stays still, so there's nothing for it to line up with except its own words and phonemes
		// Others being edited before it move it too, so its edge wouldn't end up where it snapped
		if (this.isStart || this.edges.some((edge) => (ripplesAllTracks || edge.clip.track === clip.track) && edge.clip.start < clip.start - SAME_TIME)) this.targets = [];
	}

	getMoving() {
		const moving = new Set(this.edges.map(({ clip }) => clip.id));
		const { group } = this;
		if (group && this.isStretching) for (const id of group.ids) moving.add(id);
		if (!this.isRipple) return moving;
		if (group) for (const clip of this.prepared.clips) if (group.tracks.includes(clip.track) && clip.start > group.start) moving.add(clip.id);
		const starts = new Map(); // Of the first clip being edited on each track
		for (const { clip } of this.edges) starts.set(clip.track, Math.min(clip.start, starts.get(clip.track) ?? Infinity));
		for (const clip of this.prepared.clips) if (clip.start > starts.get(clip.track)) moving.add(clip.id);
		return moving;
	}

	// Rippling the start doesn't move it, but changes how much of the clip is left
	getHeldEdge(clip) {
		return this.isRipple && this.isStart ? -clip.duration : super.getHeldEdge(clip);
	}

	apply(moveBy) {
		const { input, view, clip, point, isStart } = this;
		const mode = this.getMode();
		if (Object.keys(mode).some((name) => this[name] !== mode[name])) this.findTargets();
		const { isRipple } = mode;
		const edge = getEdge(clip, isStart) + moveBy;
		// When rippling the start, the amount trimmed is in whole steps of the grid
		const origin = isRipple && isStart ? clip.start : 0;
		// Words and phonemes move while stretching, so they can't be lined up with
		const { isStretching, group } = this;
		const inside = group ? this.prepared.clips.filter(({ id }) => group.ids.has(id)) : [clip];
		const nearby = isStretching ? [] : inside.flatMap((clip) => input.getBoundaries(clip, true));
		const time = edge + this.snap([edge], { origin: origin, nearby: nearby, ...(isStart ? { high: group ? group.end : clipEnd(clip) } : { low: group ? group.start : clip.start }) });
		// What lined up is moved back to the start of the clip
		if (isRipple && isStart && view.snapLine !== null) view.snapLine = clip.start;
		this.project.update((state) => {
			if (this.junction) splitJunction(state, this.junction); // Every update starts again, but gives the same IDs
			const held = findById(state.clips, clip.id);
			moveEdges(state, input.getTogether(clip), held, time, isStart, { isStretching, isAlone: point.moveAlone, isRipple, allTracks: input.ripplesAllTracks, isEvery: input.editsEveryEdge });
			if (!isRipple) this.overwriteUnder(state);
		});
		this.moveRangeWithClip();
	}
}

// Dragging an end of a clip with the slip tool, which moves its sound too, or stretches inside it while the key for that is held
class HandleDrag extends EndDrag {
	start() {
		const { handle, point } = this;
		this.type = handle;
		this.slide = null;
		// The key for stretching can also add to the selection, but only what was pressed should stretch
		if (point.stretchInside && !this.wasSelected) this.actions.select(this.hitIds);
		this.selectPressed();
		this.selectShared();
		if (!point.stretchInside) this.narrow();
		super.start();
	}

	getMoving() {
		return new Set(this.input.findMovingEdges(this.clip, this.isStart, true, this.prepared).map(({ clip }) => clip.id));
	}

	holdPlace(moved) {
		if (this.point.stretchInside) this.startTime = this.view.toTime(this.point.x); // Its ends didn't move
		else super.holdPlace(moved);
	}

	apply(moveBy) {
		const { view, point } = this;
		view.snapLine = view.dragLabel = null;
		view.lanes.style.cursor = point.stretchInside ? "col-resize" : "ew-resize";
		if (point.stretchInside) this.applyInside(moveBy);
		else this.applyEnd(moveBy);
		this.moveRangeWithClip();
	}

	// Moves one end of a clip and its sound, and the other stays still. Words and phonemes can also line up with the end which stays
	applyEnd(moveBy) {
		const { input, view, clip, targets, isStart } = this;
		const [edge, still] = [getEdge(clip, isStart), getEdge(clip, !isStart)];
		const nearby = input.getBoundaries(clip, true).map((time) => edge + still - time);
		const time = edge + moveBy + this.snap([edge + moveBy], { nearby: nearby, ...(isStart ? { high: still } : { low: still }) });
		if (view.snapLine !== null && !targets.includes(view.snapLine)) view.snapLine = still;
		this.project.update((state) => {
			moveEdgesWithSound(state, input.getTogether(clip), findById(state.clips, clip.id), time, isStart);
			this.overwriteUnder(state);
		});
	}

	// Stretches inside the clip, or every selected one if it's changing every edge. The sound which was at that end follows the mouse, and the other end keeps its sound
	applyInside(moveBy) {
		const { input, view, project, clip, point } = this;
		const isStartStill = !this.isStart;
		const held = isStartStill ? clip.duration : -clip.duration;
		const toRatio = (distance) => Math.max(0, (held + distance) / held);
		const isOnGrid = input.canSnap && !point.noSnap;
		let ratio = toRatio(isOnGrid ? snapToGrid(moveBy, view.getSnapSize()) : moveBy);
		const wanted = toRatio(moveBy);
		const toLabel = point.noSnap ? null : snapInside(clip, input.getBoundaries(clip, true), wanted, isStartStill, SNAP_REACH * view.zoom);
		const isOnLabel = toLabel !== null && (!isOnGrid || Math.abs(toLabel - wanted) <= Math.abs(ratio - wanted));
		if (isOnLabel) ratio = toLabel;
		project.update((state) => stretchInside(state, input.editsEveryEdge ? view.selection : linkedIds(state, new Set([clip.id])), ratio, isStartStill));
		const stretch = getStretch(findById(project.state.clips, clip.id));
		// It doesn't line up if it reached a limit first
		if (isOnLabel && Math.abs(stretch / getStretch(clip) - ratio) < 1e-5) view.snapLine = getEdge(clip, !isStartStill);
		view.dragLabel = { text: formatStretch((stretch - 1) * 100), x: point.x, y: point.y };
	}
}

// Sliding the recording inside clips
class SlipDrag extends Drag {
	start() {
		this.type = "slip";
		this.selectPressed();
		super.start();
	}

	// What's being held is the recording instead of the clip
	holdPlace(moved) {
		this.startTime = fromRecordingTime(moved, toRecordingTime(this.clip, this.startTime));
	}

	apply(moveBy) {
		this.view.snapLine = null;
		const distance = this.point.noSnap ? moveBy : this.snapDistance(moveBy);
		this.project.update((state) => slipClips(state, this.view.selection, distance));
	}

	// Words and phonemes snap to the ends of the clip when they're close
	snapDistance(distance) {
		const { input, view, clip } = this;
		const boundaries = input.getBoundaries(clip, true);
		const toLabel = snapSlip(clip, boundaries, distance, SNAP_REACH * view.zoom);
		// With the grid, the distance snaps instead of the recording's start, which is usually hidden. So it moves in whole steps
		const other = input.canSnap ? snapToGrid(distance, view.getSnapSize()) : distance;
		if (toLabel === null || (input.canSnap && Math.abs(toLabel - distance) > Math.abs(other - distance))) return other;
		// Show which end of the clip it lined up with
		view.snapLine = [clip.start, clipEnd(clip)].find((end) => boundaries.some((time) => Math.abs(time + toLabel - end) < 1e-9));
		return toLabel;
	}
}

// Sliding the edge between two clips, from findSlide
class SlideDrag extends Drag {
	get usesKeys() {
		return false;
	}

	start() {
		this.type = "slide";
		this.selectPressed();
		this.clip = findById(this.project.state.clips, this.slide.second); // Its start is what moves
		this.selectShared();
		super.start();
	}

	getMoving() {
		return linkedIds(this.prepared, new Set([this.clip.id, this.slide.first]));
	}

	apply(moveBy) {
		const { input, slide: { first: firstId, second: secondId } } = this;
		const [first, second] = [firstId, secondId].map((id) => findById(this.prepared.clips, id));
		// Words stay where they are, unless the speeds have to change
		const nearby = getStretch(first) === getStretch(second) ? [first, second].flatMap((clip) => input.getBoundaries(clip, true)) : [];
		const distance = moveBy + this.snap([...new Set([second.start, clipEnd(first)])].map((time) => time + moveBy), { nearby: nearby });
		this.activeSlide = { first: firstId, second: secondId };
		this.project.update((state) => { this.actions.slide(state, firstId, secondId, distance, this.activeSlide); });
	}
}

// Dragging the corner or middle of a fade, which changes the same end of every selected clip
class FadeDrag extends Drag {
	prepare() {
		if (!this.corners) this.findFades(); // Only once, as the distance is from where the drag began
		super.prepare();
	}

	findFades() {
		const { view, fade } = this;
		const clips = this.input.findFadesTogether(this.clip);
		this.corners = getCorners(this.project.state, new Set(clips.map(({ id }) => id)), fade.isStart);
		const fades = clips.map(({ id }) => [id, (view.edges.get(id) || {})[fade.isStart ? "before" : "after"]]).filter(([, found]) => found);
		this.middles = new Map(fades.map(([id, found]) => [id, view.getMiddle(found)]));
	}

	apply(moveBy) {
		const { fade, project } = this;
		if (fade.part === "middle") {
			const up = (this.startY - this.point.y) / fade.height;
			project.update((state) => moveFadeMiddles(state, this.middles, fade.isStart, up));
			return;
		}
		const time = fade.time + moveBy;
		const to = time + this.snap([time], { nearby: this.input.getBoundaries(this.clip) });
		project.update((state) => moveFades(state, this.corners, fade.isStart, to - fade.time));
	}
}

// Dragging an end of the selected time, from findSectionEnd. It changes everything in it, and the time follows
export class SectionDrag extends Drag {
	get movesRange() {
		return true;
	}

	start() {
		this.section = this.toSection;
		this.type = "section";
		this.isShared = false;
		super.start();
	}

	// What it lines up with is found every time it moves
	prepare() {
		this.project.begin();
		this.prepared = this.project.state;
	}

	// Returns what its own words and phonemes could line up with
	findTargets(isRipple, isStretching) {
		const { section: { range, isStart }, prepared: state, input, view } = this;
		const ids = findSection(state, range);
		const edges = findSectionEdges(state, range, isStart, { isStretching, isAlone: isRipple || this.point.moveAlone });
		const inside = state.clips.filter((clip) => ids.has(clip.id));
		const moving = linkedIds(state, new Set([...(isStretching ? ids : []), ...edges.map(({ clip }) => clip.id).filter(Boolean)]));
		this.targets = this.collectTargets(moving, { isPlayheadMoving: isStart && Math.abs(view.playhead - range.start) < 1e-4 });
		if (isRipple) this.targets = isStart ? [] : this.targets.filter((time) => time <= range.end + 1e-6 || time === view.playhead);
		// Words and phonemes move while stretching, so they can't be lined up with
		return isStretching ? [] : inside.flatMap((clip) => input.getBoundaries(clip, true));
	}

	// How far the rest of each clip which carries on past the end can stretch, which is up to its next word
	findLimits() {
		const { section: { range, isStart }, view } = this;
		const edge = isStart ? range.start : range.end;
		return findCrossing(this.prepared, range, isStart).flatMap((clip) => {
			if (!view.getFiles(clip).transcript) return [];
			const times = getBoundaries(clip, view.getTiers(clip).slice(0, 1)).filter((time) => isStart ? time < edge - SHORTEST_BESIDE : time > edge + SHORTEST_BESIDE);
			return times.length > 0 ? [{ id: clip.id, time: isStart ? Math.max(...times) : Math.min(...times) }] : [];
		});
	}

	apply(moveBy) {
		const { section: { range, isStart }, point, input, view } = this;
		const isRipple = input.isRippling(point);
		const isStretching = Boolean(point.stretchClip);
		const nearby = this.findTargets(isRipple, isStretching);
		const edge = isStart ? range.start : range.end;
		// When rippling the start, the amount is in whole steps of the grid
		const options = { nearby: nearby, origin: isRipple && isStart ? edge : 0, ...(isStart ? { high: range.end } : { low: range.start }) };
		const time = edge + moveBy + this.snap([edge + moveBy], options);
		if (isRipple && isStart && view.snapLine !== null) view.snapLine = edge; // What lined up is moved back to there
		const limits = isStretching ? this.findLimits() : [];
		let changed = range;
		this.project.update((state) => {
			const settings = { isRipple, isAlone: point.moveAlone, allTracks: input.ripplesAllTracks, limits };
			if (isStretching) {
				const result = stretchSection(state, range, time, isStart, settings);
				changed = result.range;
				if (!isRipple) this.overwriteUnder(state, result.before);
			} else {
				changed = trimSection(state, range, time, isStart, settings);
				if (!isRipple) this.overwriteUnder(state);
			}
		});
		view.lanes.style.cursor = isRipple ? "col-resize" : "ew-resize";
		this.actions.selectRange(changed);
	}

	// What's held is the end of the range instead of a clip
	interrupt(edit) {
		const { input, view, section } = this;
		if (this.moved) this.project.commit();
		const getLength = ({ start, end }) => end - start;
		const longer = getLength(view.range) - getLength(section.range);
		this.startTime += section.isStart ? -longer : longer;
		edit();
		if (input.drag !== this) return;
		if (!view.range) {
			input.finish();
			return;
		}
		this.section = { ...section, range: view.range };
		this.prepare();
		input.apply();
	}
}

// Dragging labels or the boundaries between them in single view
export class TimingDrag extends Drag {
	get usesKeys() {
		return this.type === "boundary";
	}

	get movesRange() {
		return Boolean(this.timing.block);
	}

	prepare() {
		const { input, view } = this;
		this.project.begin();
		const { clip, tiers, edge, block, tier, index } = this.timing;
		const label = block || (!edge && tiers[tier].labels[index]);
		const first = edge ? edge.time : label.start;
		const last = edge ? edge.time : label.end;
		const ends = [first, last].map((time) => fromRecordingTime(clip, time)).sort((a, b) => a - b);
		this.edges = ends;
		// Selecting a range puts the playhead at its start, and it follows when the range is moved
		const isFollowing = block && Math.abs(view.playhead - this.before.range.start) < 1e-4;
		const playhead = input.snapsTo.clips && !isFollowing ? [view.playhead] : [];
		this.moveTargets = [...playhead, ...input.getBoundaries(this.clip).filter((time) => time < ends[0] - 1e-4 || time > ends[1] + 1e-4)];
		this.stretchTargets = edge && isWordEdge(tiers, edge.time) ? playhead : this.moveTargets;
	}

	// Snap in timeline time, then edit the source transcript. Reversed parts run in the opposite direction
	apply(moveBy) {
		const { view, point, before } = this;
		const { clip, tiers, edge, block, tier, index } = this.timing;
		this.targets = point.stretch ? this.stretchTargets : this.moveTargets;
		const move = moveBy + this.snap(this.edges.map((time) => time + moveBy));
		const distance = clip.reversed ? -move : move;
		const end = getSourceEnd(clip);
		let result;
		if (edge) {
			const to = Math.max(clip.offset, Math.min(end, edge.time + distance));
			result = (point.stretch ? stretchWords : moveBoundary)(tiers, edge.time, to, point.separate ? edge.side : null);
			if (Math.abs(result.time - edge.time - distance) > 1e-9) view.snapLine = null;
		} else {
			result = block ? moveBlock(tiers, block, distance, clip.offset, end) : moveLabel(tiers, tier, index, distance, clip.offset, end);
			if (Math.abs(result.distance - distance) > 1e-9) view.snapLine = null;
		}
		if (block) {
			// The range can reach past the labels, but not past the ends of the clip
			const moved = clip.reversed ? -result.distance : result.distance;
			const limit = (time) => Math.max(clip.start, Math.min(clipEnd(clip), time + moved));
			this.actions.setRange({ ...before.range, start: limit(before.range.start), end: limit(before.range.end) });
		}
		this.project.update((state) => { state.tiers = result.tiers; });
	}
}

// Holding the split tool, which only splits once it's let go of. It never counts as a click
export class SplitDrag extends Drag {
	constructor(input, point) {
		super(input, { type: "split", startY: point.y, point: point, moved: true });
	}

	apply() {
		this.input.showCursor({ ...this.point, y: this.startY });
	}

	release() {
		this.input.splitting.release();
	}
}

function chooseDrag({ type, point, timing, fade, isSlip, handle, slide, toSection, toDetach, toStretch }) {
	if (toSection) return SectionDrag;
	if (toDetach) return MoveDrag;
	if (toStretch) return EdgeDrag;
	if (isSlip) return slide && !(handle && point.stretchInside) ? SlideDrag : handle ? HandleDrag : SlipDrag;
	if (timing) return TimingDrag;
	if (fade) return FadeDrag;
	return { bar: MoveDrag, start: EdgeDrag, end: EdgeDrag }[type] || RangeDrag;
}

// What a press becomes when it's dragged. To add another kind of drag, decide that it was pressed in press in TimelineInput.js, then choose its class here
export function createDrag(pressed) {
	return new (chooseDrag(pressed))(pressed.input, pressed);
}
