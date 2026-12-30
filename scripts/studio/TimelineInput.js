// Editing the timeline with the mouse

import { clipEnd, detachRange, findById, findSnap, MIN_DURATION, moveClips, trimEnd, trimStart, yToRow } from "./Clips.js";

const SNAP_REACH = 8; // Pixels
const DRAG_START = 3; // Pixels before a click becomes a drag
const SMALLEST_VISIBLE = 14; // Pixels of a clip which can't be dragged past the start
const RANGE_REACH = 5; // How close to an end of the range counts as grabbing it

export class TimelineInput {
	// The actions are { select(ids), selectGap(track, time), activateTrack(id), activateRow(row), seek(time), startSeek(), endSeek(), setRange(range), selectRange(range), finishRange(), clearRange() }
	constructor(view, project, actions) {
		this.view = view;
		this.project = project;
		this.actions = actions;
		this.canSnap = true;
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

	addListeners() {
		const { lanes, ruler, scroller, overview } = this.view;
		lanes.addEventListener("pointerdown", (e) => this.press(e));
		lanes.addEventListener("pointermove", (e) => this.move(e));
		lanes.addEventListener("pointerup", (e) => this.release(e));
		lanes.addEventListener("pointercancel", () => this.cancel());
		lanes.addEventListener("dblclick", (e) => this.selectWholeClip(e));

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
		this.rulerDrag = { x: e.clientX - this.view.ruler.getBoundingClientRect().left };
		this.actions.startSeek();
		this.applyRuler();
		this.scrollRulerNearEdges();
	}

	moveOnRuler(e) {
		if (!this.rulerDrag) return;
		this.rulerDrag.x = e.clientX - this.view.ruler.getBoundingClientRect().left;
		this.applyRuler();
	}

	applyRuler() {
		this.actions.seek(Math.max(0, Math.min(this.view.length, this.view.toTime(this.rulerDrag.x))));
	}

	scrollRulerNearEdges() {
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
		return { x: e.clientX - box.left, y: e.clientY - box.top, noSnap: e.altKey };
	}

	showCursor({ x, y }) {
		const hit = this.view.findClip(x, y);
		const part = this.getRangeEnd(x, y) || (hit && hit.part);
		const isEdge = part === "start" || part === "end";
		this.view.lanes.style.cursor = isEdge ? "ew-resize" : part === "bar" || this.view.findLabel(x, y) ? "grab" : "text";
	}

	// Which end of the range is at a point, or null if it's neither
	getRangeEnd(x, y) {
		const range = this.view.range;
		if (!range || !this.view.isBesideRange(x, y)) return null;
		const start = this.view.toX(range.start);
		const end = this.view.toX(range.end);
		const toStart = Math.abs(x - start);
		const toEnd = Math.abs(x - end);
		// Leaves the middle of small ranges free, to drag the phoneme inside
		const reach = x > start && x < end ? Math.min(RANGE_REACH, (end - start) / 4) : RANGE_REACH;
		if (Math.min(toStart, toEnd) > reach) return null;
		return toStart < toEnd ? "start" : "end";
	}

	// The bar along the top of a clip moves it, its edges trim it, labels move that part of it, and anywhere else selects
	// a range of time.
	// The ends of the range come before the edges of clips, which can still be trimmed from the bar
	press(e) {
		if (e.button !== 0 || this.isDragging) return;
		const point = this.getPoint(e);
		const hit = this.view.findClip(point.x, point.y);
		const { selection, range } = this.view;
		const rangeEnd = this.getRangeEnd(point.x, point.y);
		const isAdding = e.shiftKey || e.ctrlKey || e.metaKey;
		this.actions.activateRow(this.view.toRow(point.y));
		this.view.lanes.setPointerCapture(e.pointerId);
		this.drag = {
			type: rangeEnd || !hit || hit.part === "body" ? "range" : hit.part,
			clip: hit && hit.clip,
			startX: point.x,
			startY: point.y,
			startTime: this.view.toTime(point.x),
			startRow: this.view.toRow(point.y),
			kept: isAdding ? new Set(selection) : new Set(),
			wasSelected: hit && selection.has(hit.clip.id),
			isAdding: isAdding,
			rangeEnd: rangeEnd,
			fixed: rangeEnd && (rangeEnd === "start" ? range.end : range.start), // The other end stays still
			before: { selection: selection, range: range, isRangeActive: this.view.isRangeActive },
			moved: false,
			point: point
		};
		// Clicking a label selects a range too, so it only becomes a clip being moved once it's dragged
		this.drag.isLabel = this.drag.type === "range" && !rangeEnd && this.view.findLabel(point.x, point.y) !== null;
		if (this.drag.type === "bar" || this.drag.isLabel) this.view.lanes.style.cursor = "grabbing";
		if (hit && this.drag.type !== "range" && !this.drag.wasSelected) {
			this.actions.select(new Set([...this.drag.kept, hit.clip.id]));
		}
	}

	move(e) {
		const point = this.getPoint(e);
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
		if (drag.isLabel) this.pickUpLabel();
		this.prepare();
		if (drag.type === "range" && !drag.rangeEnd) drag.fixed = Math.max(0, drag.startTime + this.snap([drag.startTime]));
		this.scrollNearEdges();
	}

	// Drags a word or phoneme out of its clip, or everything in the range if it's part of that. From then on it's the
	// same as dragging a clip by its bar
	pickUpLabel() {
		const drag = this.drag;
		// The view or clips might have changed since it was pressed
		const label = this.view.findLabel(this.view.toX(drag.startTime), drag.startY);
		if (!label) return;
		const { range, isRangeActive } = drag.before;
		const isInside = isRangeActive && label.row >= range.top && label.row <= range.bottom && label.start > range.start - MIN_DURATION && label.end < range.end + MIN_DURATION;
		drag.piece = isInside ? { ids: new Set(this.project.state.clips.map((clip) => clip.id)), range: range } :
			{ ids: new Set([label.clip.id]), range: { top: label.row, bottom: label.row, start: label.start, end: label.end } };
		drag.type = "bar";
		// It would stay behind around the gap
		this.actions.clearRange();
	}

	prepare() {
		const drag = this.drag;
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
		drag.targets = [0, this.view.playhead];
		for (const clip of this.project.state.clips) {
			if (!moving.has(clip.id)) drag.targets.push(clip.start, clipEnd(clip));
		}
	}

	// Runs another edit without ending the drag, so shortcuts work while holding a clip. Dragging always starts again
	// from how things were at the beginning, which would lose the edit. So this finishes what was dragged so far, then
	// carries on from the result. Each part is its own undo
	interrupt(edit) {
		const drag = this.drag;
		if (!this.isEditing) {
			edit();
			return;
		}
		const find = (id) => findById(this.project.state.clips, id);
		const getEdge = (clip) => drag.type === "end" ? clipEnd(clip) : clip.start;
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
			if (!this.drag || !this.drag.moved) return;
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

	snap(edges) {
		const move = this.canSnap && !this.drag.point.noSnap ? findSnap(edges, this.drag.targets, SNAP_REACH * this.view.zoom) : 0;
		this.view.snapLine = null;
		if (move !== 0) {
			// Show what it lined up with
			this.view.snapLine = this.drag.targets.find((target) => edges.some((edge) => Math.abs(edge + move - target) < 1e-9));
		}
		return move;
	}

	apply() {
		const { type, clip, point, startTime, startRow, moved, piece } = this.drag;
		if (!moved) return;
		const moveBy = this.view.toTime(point.x) - startTime;
		if (type === "range") {
			const { fixed, rangeEnd, before } = this.drag;
			const row = Math.min(this.drag.lastRow, this.view.toRow(point.y));
			const { top, bottom } = rangeEnd ? before.range : { top: Math.min(startRow, row), bottom: Math.max(startRow, row) };
			const time = Math.max(0, Math.min(this.view.length, this.view.toTime(point.x)));
			const snapped = time + this.snap([time]);
			this.actions.selectRange({ top: top, bottom: bottom, start: Math.min(fixed, snapped), end: Math.max(fixed, snapped) });
		} else if (type === "bar") {
			const time = moveBy + this.snap([clip.start + moveBy, clipEnd(clip) + moveBy]);
			const rows = Math.min(this.drag.lastRow, this.view.toRow(point.y)) - startRow;
			this.project.update((state) => {
				if (piece) detachRange(state, piece.ids, piece.range); // Every update starts again, but gives the same IDs
				moveClips(state, this.view.selection, time, rows, SMALLEST_VISIBLE * this.view.zoom);
			});
		} else {
			const edge = (type === "start" ? clip.start : clipEnd(clip)) + moveBy;
			const time = edge + this.snap([edge]);
			this.project.update(function(state) {
				(type === "start" ? trimStart : trimEnd)(state, findById(state.clips, clip.id), time);
			});
		}
	}

	// Clicking a word or phoneme selects its time. Holding Shift or Ctrl extends the range to reach it
	selectLabel({ row, start, end }) {
		const { isAdding, before } = this.drag;
		const range = { top: row, bottom: row, start: start, end: end };
		if (isAdding && before.isRangeActive) {
			range.top = Math.min(row, before.range.top);
			range.bottom = Math.max(row, before.range.bottom);
			range.start = Math.min(start, before.range.start);
			range.end = Math.max(end, before.range.end);
		}
		this.actions.selectRange(range);
		this.actions.finishRange();
	}

	release() {
		if (!this.drag) return;
		const { type, clip, moved, wasSelected, isAdding, kept, startTime, startRow, rangeEnd, point } = this.drag;
		// Even at the edge of a range or clip, or there would be little of a short phoneme left to click
		const label = moved ? null : this.view.findLabel(point.x, point.y);
		if (label) {
			this.selectLabel(label);
		} else if (type === "range") {
			if (moved) {
				this.actions.finishRange();
			} else if (!rangeEnd) {
				// Only the bar selects a clip, so clicking the rest of it is like clicking empty space
				this.actions.select(kept);
				if (!isAdding) this.actions.clearRange();
				this.actions.seek(startTime);
				const track = this.project.state.tracks[startRow];
				if (track && !isAdding) this.actions.selectGap(track.id, startTime);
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

	// Double clicking below a clip's name selects all of its time, except on a label, which is already selected
	selectWholeClip(e) {
		const { x, y } = this.getPoint(e);
		const hit = this.view.findClip(x, y);
		if (!hit || hit.part !== "body" || this.isDragging || this.view.findLabel(x, y)) return;
		const row = this.view.toRow(y);
		this.actions.selectRange({ top: row, bottom: row, start: Math.max(0, hit.clip.start), end: clipEnd(hit.clip) });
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
