// Editing the timeline with the mouse

import { getBoundaries, snapSlip } from "./Boundaries.js";
import { clipEnd, detachRange, findById, findSnap, fromRecordingTime, getRangeClips, moveClips, rippleEdit, slipClips, trimEnd, trimStart, yToRow } from "./Clips.js";
import { isCtrl } from "./Controls.js";
import { snapToGrid } from "./Grid.js";
import { extractLayerPart, getLayerParts, moveLayerPart, trimLayerPart } from "./Layers.js";
import { isWordEdge, moveBoundary, stretchWords } from "./Labels.js";
import { SMALLEST_LABEL } from "./TimelineView.js";

const SNAP_REACH = 8; // Pixels
const DRAG_START = 3; // Pixels before a click becomes a drag
const SMALLEST_VISIBLE = 14; // Pixels of a clip which can't be dragged past the start
const RANGE_REACH = 5; // How close to an end of the range counts as grabbing it

export class TimelineInput {
	// The actions are { openClip(clip, time, part, kind), toggleLayers(clip), selectLayer(found), select(ids), selectGap(track, time), activateTrack(id), activateRow(row), seek(time), startSeek(), endSeek(), setRange(range), selectRange(range), finishRange(), clearRange() }
	constructor(view, project, actions) {
		this.view = view;
		this.project = project;
		this.actions = actions;
		this.ripplesAllTracks = true; // Whether ripple edits move the clips on every track, or only the edited ones
		this.canSnap = false; // To the grid
		this.snapsTo = { clips: true, words: true, phonemes: true }; // These work without the grid, but only when they're close
		this.chosenTool = "select"; // Or "slip", which moves the recording inside clips instead of the clips, or "ripple", where trimming a clip also moves the ones after it
		this.hover = null; // Where the mouse last was
		this.drag = null;
		this.rulerDrag = null;
		this.addListeners();
	}

	get isDragging() {
		return Boolean(this.drag || this.rulerDrag);
	}

	// If clips are being moved or trimmed, instead of a range or the playhead
	get isEditing() {
		return Boolean(this.drag && this.drag.type !== "range");
	}

	// The others are for clips, so they do nothing to a recording
	get tool() {
		return this.view.isSingle ? "select" : this.chosenTool;
	}

	setTool(tool) {
		this.chosenTool = tool;
		if (this.hover && !this.drag) this.showCursor(this.hover);
	}

	addListeners() {
		const { lanes, ruler, scroller, overview } = this.view;
		lanes.addEventListener("pointerdown", (e) => this.press(e));
		lanes.addEventListener("pointermove", (e) => this.move(e));
		lanes.addEventListener("pointerup", (e) => this.release(e));
		lanes.addEventListener("pointercancel", () => this.cancel());
		lanes.addEventListener("dblclick", (e) => this.doubleClick(e));
		// The cursor shows what holding Ctrl would do, even if the mouse is still. So does the timing of a label being dragged
		for (const type of ["keydown", "keyup"]) {
			window.addEventListener(type, (e) => {
				if (e.repeat || !["Control", "Meta", "Shift"].includes(e.key)) return;
				const isDown = type === "keydown";
				for (const point of [this.hover, this.drag && this.drag.point]) {
					if (point) point[e.key === "Shift" ? "isShift" : "isCtrl"] = isDown;
				}
				if (this.drag && this.drag.type === "boundary") this.apply();
				else if (this.hover && !this.drag) this.showCursor(this.hover);
			});
		}

		ruler.addEventListener("pointerdown", (e) => this.pressRuler(e));
		ruler.addEventListener("pointermove", (e) => this.moveOnRuler(e));
		ruler.addEventListener("pointerup", () => this.releaseRuler());
		ruler.addEventListener("pointercancel", () => this.cancel());

		for (const element of [lanes, ruler, overview.canvas]) {
			element.addEventListener("wheel", (e) => this.turnWheel(e, element), { passive: false });
		}
	}

	turnWheel(e, element) {
		e.preventDefault();
		if (e.altKey) {
			this.view.scroller.scrollTop += e.deltaY;
		} else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
			this.view.isCentring = false;
			this.view.setView(this.view.scroll + (e.deltaX || e.deltaY) * this.view.zoom, this.view.zoom);
		} else {
			const x = e.clientX - element.getBoundingClientRect().left;
			// Pinching a trackpad counts as Ctrl and scrolling, in much smaller steps
			const amount = Math.exp(e.deltaY * (e.ctrlKey && Math.abs(e.deltaY) < 50 ? 0.01 : 0.002));
			if (element === this.view.overview.canvas) {
				this.view.glideTo(this.view.overview.toFraction(x), amount);
			} else if (this.view.isCentring && !this.isDragging) {
				this.view.zoomBy(amount);
			} else {
				this.view.zoomAt(x, amount);
			}
		}
		if (this.drag) this.apply();
		if (this.rulerDrag) this.applyRuler();
	}

	/* The ruler moves the playhead */

	pressRuler(e) {
		if (e.button !== 0 || this.isDragging) return;
		this.view.ruler.setPointerCapture(e.pointerId);
		this.rulerDrag = { x: e.clientX - this.view.ruler.getBoundingClientRect().left, noSnap: e.altKey };
		this.actions.startSeek();
		this.applyRuler();
		this.scrollRulerNearEdges();
	}

	moveOnRuler(e) {
		if (!this.rulerDrag) return;
		this.rulerDrag.x = e.clientX - this.view.ruler.getBoundingClientRect().left;
		this.rulerDrag.noSnap = e.altKey;
		this.applyRuler();
	}

	applyRuler() {
		const { view } = this;
		// If the view can't scroll to it, the playhead stops at the edge
		const x = view.followsPlayhead ? this.rulerDrag.x : Math.max(0, Math.min(view.width, this.rulerDrag.x));
		const time = this.snapTime(view.toTime(x), this.rulerDrag.noSnap);
		this.actions.seek(Math.min(this.view.length, time));
	}

	scrollRulerNearEdges() {
		if (!this.view.followsPlayhead) return;
		requestAnimationFrame(() => {
			if (!this.rulerDrag) return;
			const { width, zoom, scroll } = this.view;
			const sideways = Math.max(0, this.rulerDrag.x - width) + Math.min(0, this.rulerDrag.x);
			if (sideways !== 0) {
				this.view.isCentring = false;
				this.view.setView(scroll + sideways * zoom * 0.2, zoom);
				this.applyRuler();
			}
			this.scrollRulerNearEdges();
		});
	}

	releaseRuler() {
		if (!this.rulerDrag) return;
		this.rulerDrag = null;
		this.actions.endSeek();
	}

	/* The tracks */

	getPoint(e) {
		const box = this.view.lanes.getBoundingClientRect();
		return { x: e.clientX - box.left, y: e.clientY - box.top, noSnap: e.altKey, isCtrl: isCtrl(e), isShift: e.shiftKey };
	}

	// The same as the view's, except words and phonemes count as the bar, so dragging them moves the whole clip.
	// Only the labels themselves do, as ranges are selected by dragging the waveform
	findHandle(x, y) {
		const hit = this.view.findClip(x, y);
		return hit && hit.part === "body" && !this.view.isSingle && this.view.findLabel(x, y, true) ? { clip: hit.clip, part: "bar" } : hit;
	}

	// Where a word or phoneme starts or ends. Through the waveform, the ends of the range come first unless a key which
	// only affects labels is held
	findBoundary({ x, y, isCtrl, isShift }) {
		const boundary = this.view.findBoundary(x, y);
		return boundary && (boundary.isOnRow || isCtrl || isShift || !this.getRangeEnd(x, y)) ? boundary : null;
	}

	showCursor(point) {
		const { x, y } = point;
		const layer = this.view.findLayer(x, y);
		if (layer) {
			this.view.lanes.style.cursor = layer.part === "body" ? "grab" : "ew-resize";
			return;
		}
		const hit = this.findHandle(x, y);
		const rangeEnd = this.getRangeEnd(x, y);
		const part = rangeEnd || (hit && hit.part);
		const resize = this.tool === "ripple" && !rangeEnd ? "col-resize" : "ew-resize";
		const isEdge = this.findBoundary(point) || part === "start" || part === "end" || (this.tool === "slip" && hit);
		this.view.lanes.style.cursor = this.findPiece(point) ? "grab" : part === "arrow" ? "pointer" : isEdge ? resize : part === "bar" ? "grab" : "text";
	}

	// What dragging would split out of its clip while holding Ctrl, as { ids, range }, or null. Inside the selected range
	// that's everything in it, and otherwise it's the word or phoneme under the mouse
	findPiece({ x, y, isCtrl }) {
		const hit = this.view.findClip(x, y);
		if (!isCtrl || this.tool === "slip" || !hit || this.view.isSingle) return null;
		const { range } = this.view;
		const [time, row] = [this.view.toTime(x), this.view.toRow(y)];
		const isInside = range && time >= range.start && time <= range.end && row >= range.top && row <= range.bottom;
		if (isInside && getRangeClips(this.project.state, range).some((clip) => clip.id === hit.clip.id)) {
			return { ids: new Set(this.project.state.clips.map((clip) => clip.id)), range: range };
		}
		// The edges of clips and the range keep their own uses
		const label = hit.part === "body" && !this.getRangeEnd(x, y) ? this.view.findLabel(x, y) : null;
		return label && { ids: new Set([hit.clip.id]), range: { top: row, bottom: row, start: label.start, end: label.end } };
	}

	// Which end of the range is at a point, or null if it's neither
	getRangeEnd(x, y) {
		const range = this.view.range;
		if (!range || !this.view.isBesideRange(x, y)) return null;
		// These tools are for the clip instead
		const hit = this.view.findClip(x, y);
		if (hit && (this.tool === "slip" || (this.tool === "ripple" && (hit.part === "start" || hit.part === "end")))) return null;
		const start = this.view.toX(range.start);
		const end = this.view.toX(range.end);
		const toStart = Math.abs(x - start);
		const toEnd = Math.abs(x - end);
		// Leaves the middle of small ranges free, to drag the phoneme inside
		const reach = x > start && x < end ? Math.min(RANGE_REACH, (end - start) / 4) : RANGE_REACH;
		if (Math.min(toStart, toEnd) > reach) return null;
		return toStart < toEnd ? "start" : "end";
	}

	// The bar along the top of a clip moves it, and so do its words and phonemes. Its edges trim it, and anywhere else selects a range of time. Holding Ctrl
	// moves only the range, or a word or phoneme. With the slip tool, dragging any part of a clip slides its recording. Clicking does the same as usual.
	// The ripple edit tool only changes what dragging the edges of clips does.
	// The ends of the range come before the edges of clips, which can still be trimmed from the bar.
	// In a recording, dragging the line where a word or phoneme starts or ends changes its timing, and everything else selects a range.
	// Everything at that time moves together, unless Shift is held, which separates two labels that touch.
	// Holding Ctrl stretches whole words, with their phonemes. Both keys can be pressed or released while dragging
	press(e) {
		if (e.button !== 0 || this.isDragging) return;
		const point = this.getPoint(e);
		const layer = this.view.findLayer(point.x, point.y);
		if (layer) {
			this.pressLayer(e, point, layer);
			return;
		}
		const hit = this.findHandle(point.x, point.y);
		if (hit && hit.part === "arrow") {
			this.actions.toggleLayers(hit.clip);
			return;
		}
		const { selection, range } = this.view;
		const piece = this.findPiece(point);
		const boundary = this.findBoundary(point);
		const rangeEnd = piece || boundary ? null : this.getRangeEnd(point.x, point.y);
		const isAdding = e.shiftKey || e.ctrlKey || e.metaKey;
		this.actions.activateRow(this.view.toRow(point.y));
		this.view.lanes.setPointerCapture(e.pointerId);
		this.drag = {
			type: boundary ? "boundary" : rangeEnd || !hit || hit.part === "body" ? "range" : hit.part,
			clip: hit && hit.clip,
			startX: point.x,
			startY: point.y,
			startTime: this.view.toTime(point.x),
			startRow: this.view.toRow(point.y),
			kept: isAdding ? new Set(selection) : new Set(),
			wasSelected: hit && selection.has(hit.clip.id),
			isAdding: isAdding,
			boundary: boundary,
			rangeEnd: rangeEnd,
			fixed: rangeEnd && (rangeEnd === "start" ? range.end : range.start), // The other end stays still
			before: { selection: selection, range: range, isRangeActive: this.view.isRangeActive },
			moved: false,
			point: point
		};
		// Clicking does the same as usual, so these only begin once it's dragged
		this.drag.isSlip = this.tool === "slip" && hit !== null;
		this.drag.toDetach = piece;
		this.drag.isRipple = this.tool === "ripple" && !piece && (this.drag.type === "start" || this.drag.type === "end") && !rangeEnd;
		if (!this.drag.isSlip && (this.drag.type === "bar" || piece)) this.view.lanes.style.cursor = "grabbing";
		if (hit && !["range", "boundary"].includes(this.drag.type) && !this.drag.wasSelected) {
			this.actions.select(new Set([...this.drag.kept, hit.clip.id]));
		}
	}

	// Layers of open clips can be moved and trimmed by themselves, or dragged onto another track to take them out.
	// Clicking one also moves the playhead, to split it there
	pressLayer(e, point, layer) {
		const { selection, range, isRangeActive } = this.view;
		this.actions.activateRow(this.view.toRow(point.y));
		this.view.lanes.setPointerCapture(e.pointerId);
		this.actions.selectLayer(layer);
		this.drag = {
			type: "layer",
			clip: layer.clip,
			layer: layer,
			startX: point.x,
			startY: point.y,
			startTime: this.view.toTime(point.x),
			startRow: this.view.toRow(point.y),
			tracks: this.project.state.tracks, // Taking a layer out makes the track shorter, which would move other tracks under the mouse
			before: { selection: selection, range: range, isRangeActive: isRangeActive },
			moved: false,
			point: point
		};
		if (!["start", "end"].includes(layer.part)) this.view.lanes.style.cursor = "grabbing";
	}

	move(e) {
		const point = this.getPoint(e);
		this.hover = point;
		if (!this.drag) {
			this.showCursor(point);
			return;
		}
		this.drag.point = point;
		if (!this.drag.moved) {
			if (Math.hypot(point.x - this.drag.startX, point.y - this.drag.startY) < DRAG_START) return;
			this.start();
		}
		this.apply();
	}

	start() {
		const drag = this.drag;
		drag.moved = true;
		// Adding tracks makes more room to scroll, so without a limit holding a clip at the bottom would add them forever
		drag.lastRow = yToRow(this.project.state.tracks, this.view.scroller.scrollHeight - 1);
		if (drag.toDetach) this.pickUpPiece();
		if (drag.isSlip) {
			drag.type = "slip";
			// Pressing below its name doesn't select it
			if (!this.view.selection.has(drag.clip.id)) this.actions.select(new Set([...drag.kept, drag.clip.id]));
		}
		this.prepare();
		if (drag.type === "range" && !drag.rangeEnd) drag.fixed = Math.max(0, drag.startTime + this.snap([drag.startTime], { nearby: this.findBoundaries(drag.startTime, drag.startRow, drag.startRow) }));
		this.scrollNearEdges();
	}

	// Splits something out of its clips. From then on it's the same as dragging a clip by its bar
	pickUpPiece() {
		const drag = this.drag;
		drag.piece = drag.toDetach;
		drag.type = "bar";
		// It would stay behind around the gap
		this.actions.clearRange();
	}

	prepare() {
		const drag = this.drag;
		if (drag.type === "boundary") {
			this.project.begin();
			const playhead = this.snapsTo.clips ? [this.view.playhead] : [];
			drag.moveTargets = [...playhead, ...this.getBoundaries(drag.clip).filter((time) => Math.abs(time - drag.boundary.time) > 1e-4)];
			// Phonemes inside a stretched word move too, so there's nothing to line up with where they used to be
			drag.stretchTargets = isWordEdge(this.project.state.tiers, drag.boundary.time) ? playhead : drag.moveTargets;
			drag.targets = drag.moveTargets;
			return;
		}
		if (drag.type === "layer") {
			this.project.begin();
			const { state } = this.project;
			drag.targets = this.snapsTo.clips ? [0, this.view.playhead, ...state.clips.filter((clip) => clip.id !== drag.clip.id).flatMap((clip) => [clip.start, clipEnd(clip)])] : [];
			getLayerParts(state, drag.clip).forEach((layer, i) => layer.parts.forEach((part, index) => {
				if (i === drag.layer.layer && index === drag.layer.index) return;
				if (this.snapsTo.clips) drag.targets.push(part.start, clipEnd(part));
				if (layer.kind === "transcript") drag.targets.push(...this.getPartBoundaries(part));
			}));
			return;
		}
		if (drag.type !== "range") {
			this.project.begin();
			if (drag.piece) {
				let pieces = [];
				this.project.update((state) => {
					pieces = detachRange(state, drag.piece.ids, drag.piece.range);
				});
				const track = this.project.state.tracks[drag.startRow];
				drag.clip = pieces.find((clip) => clip.track === track.id && clip.start <= drag.startTime && clipEnd(clip) >= drag.startTime) || pieces[0];
				this.actions.select(new Set(pieces.map((clip) => clip.id)));
			}
			// The clips might have been selected by a range, but now it's them which are being edited
			this.actions.select(this.view.selection);
		}
		// Only line up with things which aren't moving
		const moving = drag.type === "range" ? new Set() : drag.type === "bar" ? this.view.selection : new Set([drag.clip.id]);
		if (drag.isRipple) {
			for (const clip of this.project.state.clips) {
				if (clip.track === drag.clip.track && clip.start > drag.clip.start) moving.add(clip.id);
			}
		}
		drag.targets = this.snapsTo.clips ? [0, this.view.playhead] : [];
		for (const clip of this.project.state.clips) {
			if (moving.has(clip.id)) continue;
			if (this.snapsTo.clips) drag.targets.push(clip.start, clipEnd(clip));
			if (drag.type !== "range") drag.targets.push(...this.getBoundaries(clip)); // Ranges depend on which rows they cover
		}
		// Everything after the end moves with it, including the rest of any clips it's in the middle of
		if (drag.isRipple && this.ripplesAllTracks) drag.targets = drag.targets.filter((time) => time <= clipEnd(drag.clip) + 1e-6 || time === this.view.playhead);
		// The start of the clip stays still, so there's nothing for it to line up with except its own words and phonemes
		if (drag.isRipple && drag.type === "start") drag.targets = [];
	}

	// Runs another edit without ending the drag, so shortcuts work while holding a clip. Dragging always starts again
	// from how things were at the beginning, which would lose the edit. So this finishes what was dragged so far, then
	// carries on from the result. Each part is its own undo
	interrupt(edit) {
		const drag = this.drag;
		if (drag && drag.type === "layer") return; // The edit could change which layer is being held
		if (!this.isEditing) {
			edit();
			return;
		}
		const find = (id) => findById(this.project.state.clips, id);
		// When sliding, what's being held is the recording instead of the clip
		// Rippling the start doesn't move it, but changes how much of the clip is left
		const getEdge = (clip) => drag.isRipple && drag.type === "start" ? -clip.duration : drag.type === "slip" ? fromRecordingTime(clip, 0) : drag.type === "end" ? clipEnd(clip) : clip.start;
		const getRow = (clip) => this.project.state.tracks.findIndex((track) => track.id === clip.track);
		if (drag.moved) this.project.commit();
		drag.piece = null; // It's been cut out now
		const moved = find(drag.clip.id);
		// Keep hold of the same place, even if snapping put the clip somewhere else
		drag.startTime += getEdge(moved) - getEdge(drag.clip);
		drag.startRow += getRow(moved) - getRow(drag.clip);
		const selection = this.view.selection;
		edit();
		if (this.drag !== drag) return;
		let clip = find(drag.clip.id);
		if (!clip) {
			this.finish();
			return;
		}
		// Splitting gives the end which is being held to a new clip
		if (drag.type === "end" && clipEnd(clip) !== clipEnd(moved)) {
			clip = this.project.state.clips.find((other) => other.track === moved.track && other.group === moved.group && Math.abs(clipEnd(other) - clipEnd(moved)) < 1e-9) || clip;
		}
		// Pasting selects the new clips, but the old ones are still being held
		if (!this.view.selection.has(clip.id)) this.actions.select(new Set([...selection, clip.id]));
		drag.clip = clip;
		drag.wasSelected = false; // Releasing shouldn't change the selection now
		if (!drag.moved) return;
		this.prepare();
		this.apply();
	}

	// Keeps scrolling while something is held past the edge of the view
	scrollNearEdges() {
		requestAnimationFrame(() => {
			if (!this.drag || !this.drag.moved || this.drag.type === "slip") return;
			const { x, y } = this.drag.point;
			const { width, scroller, zoom, scroll } = this.view;
			const sideways = Math.max(0, x - width) + Math.min(0, x);
			// Moving the end of a range doesn't change its rows
			const down = this.drag.rangeEnd ? 0 : Math.max(0, y - scroller.clientHeight) + Math.min(0, y);
			if (sideways !== 0) this.view.isCentring = false;
			if (sideways !== 0 || down !== 0) {
				this.view.setView(scroll + sideways * zoom * 0.2, zoom);
				scroller.scrollTop += down * 0.2;
				this.apply();
			}
			this.scrollNearEdges();
		});
	}

	get isSnapping() {
		return this.canSnap || Object.values(this.snapsTo).includes(true);
	}

	// Where a clip's words and phonemes start and end, if it snaps to them. The first tier is words and the last is
	// phonemes. Ones too small to have lines around them are left out, or it would seem to stick to nothing
	getBoundaries(clip, includesHidden) {
		return this.view.getTranscripts(clip).flatMap(({ part }) => this.getPartBoundaries(part, includesHidden));
	}

	// The part has to be from a transcript's layer
	getPartBoundaries(part, includesHidden) {
		const tiers = this.view.getTiers(part);
		const used = tiers.filter((tier, i) => i === 0 ? this.snapsTo.words : i === tiers.length - 1 && this.snapsTo.phonemes);
		return getBoundaries(part, used, includesHidden, SMALLEST_LABEL * this.view.zoom);
	}

	// The words and phonemes for a single time in some rows. Inside a clip with a transcript, other tracks don't count
	findBoundaries(time, top = 0, bottom = Infinity) {
		const { tracks, clips } = this.project.state;
		const rows = new Set(tracks.slice(top, bottom + 1).map((track) => track.id));
		const own = clips.filter((clip) => rows.has(clip.track) && time >= clip.start && time <= clipEnd(clip)).flatMap((clip) => this.getBoundaries(clip));
		return own.length > 0 ? own : clips.flatMap((clip) => this.getBoundaries(clip));
	}

	// How far to move something so one of its edges lines up. The targets and "nearby" times have to be close. The grid
	// moves the first edge to the closest line however far it is, unless one of those is closer. The line will be
	// between "low" and "high". Lines are counted from "origin"
	getSnap(edges, targets, { low = -Infinity, high = Infinity, nearby = [], origin = 0 } = {}) {
		const close = [...targets, ...nearby];
		const move = findSnap(edges, close, SNAP_REACH * this.view.zoom);
		if (!this.canSnap) return move;
		const isBeside = move !== 0 || edges.some((edge) => close.some((target) => Math.abs(target - edge) < 1e-9));
		const toGrid = origin + snapToGrid(edges[0] - origin, this.view.getSnapSize(), low - origin, high - origin) - edges[0];
		return isBeside && Math.abs(move) <= Math.abs(toGrid) ? move : toGrid;
	}

	// For the playhead, and anything else which is a single time. The row is for things on a track
	snapTime(time, noSnap, others = [], row = undefined) {
		if (noSnap) return time;
		const targets = this.snapsTo.clips ? [0, ...others, ...this.project.state.clips.flatMap((clip) => [clip.start, clipEnd(clip)])] : [];
		return Math.max(0, time + this.getSnap([time], targets, { nearby: this.findBoundaries(time, row, row) }));
	}

	snap(edges, options = {}) {
		const move = this.drag.point.noSnap ? 0 : this.getSnap(edges, this.drag.targets, options);
		this.view.snapLine = null;
		if (move !== 0) {
			// Show what it lined up with
			const line = [...this.drag.targets, ...(options.nearby || [])].find((target) => edges.some((edge) => Math.abs(edge + move - target) < 1e-9));
			this.view.snapLine = line === undefined ? null : line;
		}
		return move;
	}

	// Words and phonemes snap to the ends of the clip when they're close
	snapSlip(clip, distance) {
		const boundaries = this.getBoundaries(clip, true);
		const toLabel = snapSlip(clip, boundaries, distance, SNAP_REACH * this.view.zoom);
		// With the grid, the distance snaps instead of the recording's start, which is usually hidden. So it moves in whole steps
		const other = this.canSnap ? snapToGrid(distance, this.view.getSnapSize()) : distance;
		if (toLabel === null || (this.canSnap && Math.abs(toLabel - distance) > Math.abs(other - distance))) return other;
		// Show which end of the clip it lined up with
		this.view.snapLine = [clip.start, clipEnd(clip)].find((end) => boundaries.some((time) => Math.abs(time + toLabel - end) < 1e-9));
		return toLabel;
	}

	apply() {
		const { type, clip, point, startTime, startRow, moved, piece, isRipple } = this.drag;
		if (!moved) return;
		const moveBy = this.view.toTime(point.x) - startTime;
		if (type === "range") {
			const { fixed, rangeEnd, before } = this.drag;
			const row = Math.min(this.drag.lastRow, this.view.toRow(point.y));
			const { top, bottom } = rangeEnd ? before.range : { top: Math.min(startRow, row), bottom: Math.max(startRow, row) };
			const time = Math.max(0, Math.min(this.view.length, this.view.toTime(point.x)));
			const move = this.snap([time], { nearby: this.findBoundaries(time, top, bottom) });
			// Rounding could leave a tiny range when both ends are on the same boundary
			const snapped = Math.abs(time + move - fixed) < 1e-6 ? fixed : time + move;
			this.actions.selectRange({ top: top, bottom: bottom, start: Math.min(fixed, snapped), end: Math.max(fixed, snapped) });
		} else if (type === "bar") {
			// Moving a clip straight up or down shouldn't change its time
			const isStill = Math.abs(moveBy) < DRAG_START * this.view.zoom && this.isSnapping && !point.noSnap;
			if (isStill) this.view.snapLine = null;
			const time = isStill ? 0 : moveBy + this.snap([clip.start + moveBy, clipEnd(clip) + moveBy]);
			const rows = Math.min(this.drag.lastRow, this.view.toRow(point.y)) - startRow;
			this.project.update((state) => {
				if (piece) detachRange(state, piece.ids, piece.range); // Every update starts again, but gives the same IDs
				moveClips(state, this.view.selection, time, rows, SMALLEST_VISIBLE * this.view.zoom);
			});
		} else if (type === "layer") {
			this.applyLayer(moveBy);
		} else if (type === "boundary") {
			const { time: from, side } = this.drag.boundary;
			this.drag.targets = point.isCtrl ? this.drag.stretchTargets : this.drag.moveTargets;
			const wanted = from + moveBy + this.snap([from + moveBy]);
			const to = Math.min(wanted, Math.max(from, clipEnd(clip)));
			this.project.update((state) => {
				const { tiers, time } = (point.isCtrl ? stretchWords : moveBoundary)(state.tiers, from, to, point.isShift ? side : null);
				state.tiers = tiers;
				if (Math.abs(time - wanted) > 1e-9) this.view.snapLine = null; // Something was in the way
			});
		} else if (type === "slip") {
			this.view.snapLine = null;
			const distance = point.noSnap ? moveBy : this.snapSlip(clip, moveBy);
			this.project.update((state) => slipClips(state, this.view.selection, distance));
		} else {
			const edge = (type === "start" ? clip.start : clipEnd(clip)) + moveBy;
			// When rippling the start, the amount trimmed is in whole steps of the grid
			const origin = isRipple && type === "start" ? clip.start : 0;
			const time = edge + this.snap([edge], { origin: origin, nearby: this.getBoundaries(clip, true), ...(type === "start" ? { high: clipEnd(clip) } : { low: clip.start }) });
			// What lined up is moved back to the start of the clip
			if (isRipple && type === "start" && this.view.snapLine !== null) this.view.snapLine = clip.start;
			this.project.update((state) => {
				const held = findById(state.clips, clip.id);
				if (isRipple) {
					rippleEdit(state, held, time, type === "start", this.ripplesAllTracks);
				} else {
					(type === "start" ? trimStart : trimEnd)(state, held, time);
				}
			});
		}
	}

	applyLayer(moveBy) {
		const drag = this.drag;
		const { clip: { id }, layer, index, bounds, part } = drag.layer;
		const isTrim = part === "start" || part === "end";
		const edges = part === "start" ? [bounds.start] : part === "end" ? [clipEnd(bounds)] : [bounds.start, clipEnd(bounds)];
		const isStill = !isTrim && Math.abs(moveBy) < DRAG_START * this.view.zoom && this.isSnapping && !drag.point.noSnap;
		if (isStill) this.view.snapLine = null;
		const move = isStill ? 0 : moveBy + this.snap(edges.map((edge) => edge + moveBy));
		const row = Math.min(drag.lastRow, Math.max(0, yToRow(drag.tracks, drag.point.y + this.view.scroller.scrollTop)));
		this.project.update(function(state) {
			const clip = findById(state.clips, id);
			drag.extracted = null;
			if (isTrim) {
				trimLayerPart(state, clip, layer, index, edges[0] + move, part === "start");
			} else if (row === drag.startRow) {
				moveLayerPart(state, clip, layer, index, move);
			} else {
				drag.extracted = extractLayerPart(state, clip, layer, index, move, row).id;
			}
		});
	}

	release() {
		if (!this.drag) return;
		const { type, clip, moved, wasSelected, isAdding, kept, startTime, startRow, rangeEnd, point } = this.drag;
		if (type === "layer") {
			const { extracted, layer } = this.drag;
			this.project.commit();
			if (moved && extracted) {
				this.actions.select(new Set([extracted]));
				this.actions.activateTrack(findById(this.project.state.clips, extracted).track);
			} else if (!moved && layer.part === "body") {
				this.actions.seek(this.snapTime(startTime, point.noSnap, [], startRow));
			}
		} else if (type === "range" || (type === "boundary" && !moved)) {
			if (moved) {
				this.actions.finishRange();
			} else if (!rangeEnd) {
				// Only the bar and labels select a clip, so clicking the rest of it is like clicking empty space
				this.actions.select(kept);
				if (!isAdding) this.actions.clearRange();
				this.actions.seek(this.snapTime(startTime, point.noSnap, [], startRow));
			}
		} else if (moved) {
			this.project.commit();
			if (type === "bar") this.actions.activateTrack(findById(this.project.state.clips, clip.id).track);
		} else if (wasSelected) {
			// Pressing a selected clip might have been the start of moving them all, so this waits until now
			if (isAdding) kept.delete(clip.id);
			this.actions.select(isAdding ? kept : new Set([clip.id]));
		}
		this.finish();
	}

	// Double clicking a phoneme selects its time, and anywhere else within a word selects the word's. Between words it
	// selects all of the clip's. On the clip's name, it shows or hides the layers, like
	// the arrow. Double clicking a layer opens only that part of the recording. So does the name if the clip has no layers to show.
	// Holding Shift or Ctrl extends the range to reach it. Between clips, it selects the gap
	doubleClick(e) {
		const { x, y } = this.getPoint(e);
		if (this.isDragging) return;
		const layer = this.view.findLayer(x, y);
		if (layer) {
			if (layer.part === "body") this.actions.openClip(layer.clip, this.view.toTime(x), layer.bounds, layer.kind);
			return;
		}
		// Labels count even at the edge of a clip, or there would be little of a short phoneme left to click
		const label = this.view.findLabel(x, y);
		const hit = this.view.findClip(x, y);
		if (hit && hit.part === "bar") {
			if (this.view.canOpen(hit.clip)) this.actions.toggleLayers(hit.clip);
			else this.actions.openClip(hit.clip, this.view.toTime(x));
			return;
		}
		const row = this.view.toRow(y);
		const track = this.project.state.tracks[row];
		if (!hit && track && !e.shiftKey && !isCtrl(e)) this.actions.selectGap(track.id, this.view.toTime(x));
		if (!label && !(hit && hit.part === "body")) return;
		const { start, end } = label || { start: Math.max(0, hit.clip.start), end: clipEnd(hit.clip) };
		const old = this.view.range;
		this.actions.selectRange((e.shiftKey || isCtrl(e)) && old ?
			{ top: Math.min(row, old.top), bottom: Math.max(row, old.bottom), start: Math.min(start, old.start), end: Math.max(end, old.end) } :
			{ top: row, bottom: row, start: start, end: end });
		this.actions.finishRange();
	}

	cancel() {
		if (this.rulerDrag) {
			this.rulerDrag = null;
			this.actions.endSeek();
		}
		if (!this.drag) return;
		const { type, moved, before, piece } = this.drag;
		this.project.cancel();
		if ((type === "range" || piece) && moved) {
			if (before.isRangeActive) {
				this.actions.selectRange(before.range);
			} else {
				this.actions.setRange(before.range);
				this.actions.select(before.selection);
			}
		}
		this.finish();
	}

	finish() {
		this.showCursor(this.drag.point);
		this.drag = null;
		this.view.snapLine = null;
		this.view.queueDraw();
	}
}
