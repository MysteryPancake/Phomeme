// Editing the timeline with the mouse

import { clipEnd, findById, findSnap, moveClips, trimEnd, trimStart } from "./Clips.js";
import { isCtrl } from "./Controls.js";
import { TRACK_HEIGHT } from "./TimelineView.js";

const SNAP_REACH = 8; // Pixels
const DRAG_START = 3; // Pixels before a click becomes a drag
const SMALLEST_VISIBLE = 14; // Pixels of a clip which can't be dragged past the start
const RANGE_REACH = 5; // How close to an end of the range counts as grabbing it
const SHORTEST_RANGE = 0.01; // Seconds. Looping less than this would just buzz

export class TimelineInput {
	// The actions are { select(ids), selectGap(track, time), activateTrack(id), seek(time), startSeek(), endSeek(), setRange(range), finishRange(), clearRange() }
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

	addListeners() {
		const { lanes, ruler, scroller, overview } = this.view;
		lanes.addEventListener("pointerdown", (e) => this.press(e));
		lanes.addEventListener("pointermove", (e) => this.move(e));
		lanes.addEventListener("pointerup", (e) => this.release(e));
		lanes.addEventListener("pointercancel", () => this.cancel());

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
			const x = element === this.view.overview.canvas ? this.view.width / 2 : e.clientX - element.getBoundingClientRect().left;
			// Pinching a trackpad counts as Ctrl and scrolling, in much smaller steps
			const amount = Math.exp(e.deltaY * (e.ctrlKey && Math.abs(e.deltaY) < 50 ? 0.01 : 0.002));
			if (this.view.isCentring && !this.isDragging) {
				this.view.zoomBy(amount);
			} else {
				this.view.zoomAt(x, amount);
			}
		}
		if (this.drag) this.apply();
		if (this.rulerDrag && this.rulerDrag.moved) this.applyRuler();
	}

	/* The ruler moves the playhead. Holding Ctrl selects a range instead */

	// Which end of the range is at x, or "new" if it's neither
	getRangePart(x) {
		const range = this.view.range;
		if (!range) return "new";
		const toStart = Math.abs(x - this.view.toX(range.start));
		const toEnd = Math.abs(x - this.view.toX(range.end));
		if (Math.min(toStart, toEnd) > RANGE_REACH) return "new";
		return toStart < toEnd ? "start" : "end";
	}

	pressRuler(e) {
		if (e.button !== 0 || this.isDragging) return;
		const x = e.clientX - this.view.ruler.getBoundingClientRect().left;
		this.view.ruler.setPointerCapture(e.pointerId);
		if (isCtrl(e)) {
			this.startRange(x, e.altKey);
			return;
		}
		this.rulerDrag = { part: "playhead", x: x, moved: true };
		this.actions.startSeek();
		this.applyRuler();
		this.scrollRulerNearEdges();
	}

	startRange(x, noSnap) {
		const range = this.view.range;
		const part = this.getRangePart(x);
		this.rulerDrag = { part: part, x: x, startX: x, startTime: this.view.toTime(x), noSnap: noSnap, moved: false, before: range };
		// The other end stays still
		if (part === "start") this.rulerDrag.fixed = range.end;
		if (part === "end") this.rulerDrag.fixed = range.start;
	}

	moveOnRuler(e) {
		const x = e.clientX - this.view.ruler.getBoundingClientRect().left;
		const drag = this.rulerDrag;
		if (!drag) {
			this.view.ruler.style.cursor = isCtrl(e) && this.getRangePart(x) !== "new" ? "ew-resize" : "";
			return;
		}
		drag.x = x;
		drag.noSnap = e.altKey;
		if (!drag.moved) {
			if (Math.abs(x - drag.startX) < DRAG_START) return;
			drag.moved = true;
			if (drag.part === "new") drag.fixed = this.snapOnRuler(drag.startTime);
			this.scrollRulerNearEdges();
		}
		this.applyRuler();
	}

	snapOnRuler(time) {
		if (!this.canSnap || this.rulerDrag.noSnap) return time;
		const targets = [0, this.view.playhead, ...this.project.state.clips.flatMap((clip) => [clip.start, clipEnd(clip)])];
		return time + findSnap([time], targets, SNAP_REACH * this.view.zoom);
	}

	applyRuler() {
		const { part, x, fixed } = this.rulerDrag;
		const time = Math.max(0, Math.min(this.view.length, this.view.toTime(x)));
		if (part === "playhead") {
			this.actions.seek(time);
			return;
		}
		const snapped = this.snapOnRuler(time);
		this.view.snapLine = snapped === time ? null : snapped;
		const start = Math.min(fixed, snapped);
		this.actions.setRange({ start: start, end: Math.max(fixed, snapped, start + SHORTEST_RANGE) });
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
		const drag = this.rulerDrag;
		if (!drag) return;
		this.rulerDrag = null;
		this.view.snapLine = null;
		this.view.queueDraw();
		if (drag.part === "playhead") {
			this.actions.endSeek();
		} else if (drag.moved) {
			this.actions.finishRange();
		} else if (drag.part === "new") {
			this.actions.clearRange();
		}
	}

	/* The tracks */

	getPoint(e) {
		const box = this.view.lanes.getBoundingClientRect();
		return { x: e.clientX - box.left, y: e.clientY - box.top, noSnap: e.altKey };
	}

	showCursor({ x, y }) {
		const hit = this.view.findClip(x, y);
		this.view.lanes.style.cursor = !hit ? "default" : hit.part === "body" ? "grab" : "ew-resize";
	}

	press(e) {
		if (e.button !== 0 || this.isDragging) return;
		const point = this.getPoint(e);
		const hit = this.view.findClip(point.x, point.y);
		const selection = this.view.selection;
		const isAdding = e.shiftKey || e.ctrlKey || e.metaKey;
		const track = this.project.state.tracks[this.view.toRow(point.y)];
		if (track) this.actions.activateTrack(track.id);
		this.view.lanes.setPointerCapture(e.pointerId);
		this.drag = {
			type: hit ? hit.part : "box",
			clip: hit && hit.clip,
			startX: point.x,
			startY: point.y,
			startTime: this.view.toTime(point.x),
			startTop: point.y + this.view.scroller.scrollTop,
			startRow: this.view.toRow(point.y),
			kept: isAdding ? new Set(selection) : new Set(),
			wasSelected: hit && selection.has(hit.clip.id),
			isAdding: isAdding,
			moved: false,
			point: point
		};
		if (hit && hit.part === "body") this.view.lanes.style.cursor = "grabbing";
		if (hit && !this.drag.wasSelected) {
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
		drag.lastRow = Math.ceil(this.view.scroller.scrollHeight / TRACK_HEIGHT) - 1;
		if (drag.type !== "box") {
			this.project.begin();
			// Only line up with things which aren't moving
			const moving = drag.type === "body" ? this.view.selection : new Set([drag.clip.id]);
			drag.targets = [0, this.view.playhead];
			for (const clip of this.project.state.clips) {
				if (!moving.has(clip.id)) drag.targets.push(clip.start, clipEnd(clip));
			}
		}
		this.scrollNearEdges();
	}

	// Keeps scrolling while something is held past the edge of the view
	scrollNearEdges() {
		requestAnimationFrame(() => {
			if (!this.drag || !this.drag.moved) return;
			const { x, y } = this.drag.point;
			const { width, scroller, zoom, scroll } = this.view;
			const sideways = Math.max(0, x - width) + Math.min(0, x);
			const down = Math.max(0, y - scroller.clientHeight) + Math.min(0, y);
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
		const { type, clip, point, startTime, startRow, moved } = this.drag;
		if (!moved) return;
		const moveBy = this.view.toTime(point.x) - startTime;
		if (type === "box") {
			this.selectBox();
		} else if (type === "body") {
			const time = moveBy + this.snap([clip.start + moveBy, clipEnd(clip) + moveBy]);
			const rows = Math.min(this.drag.lastRow, this.view.toRow(point.y)) - startRow;
			this.project.update((state) => moveClips(state, this.view.selection, time, rows, SMALLEST_VISIBLE * this.view.zoom));
		} else {
			const edge = (type === "start" ? clip.start : clipEnd(clip)) + moveBy;
			const time = edge + this.snap([edge]);
			this.project.update(function(state) {
				(type === "start" ? trimStart : trimEnd)(state, findById(state.clips, clip.id), time);
			});
		}
	}

	selectBox() {
		const { startTime, startTop, point, kept } = this.drag;
		const times = [startTime, Math.max(0, this.view.toTime(point.x))].sort((a, b) => a - b);
		const heights = [startTop, Math.max(0, point.y + this.view.scroller.scrollTop)].sort((a, b) => a - b);
		this.view.box = { start: times[0], end: times[1], top: heights[0], bottom: heights[1] };
		const state = this.project.state;
		const tracks = new Set(state.tracks.filter(function(track, row) {
			return row * TRACK_HEIGHT < heights[1] && (row + 1) * TRACK_HEIGHT > heights[0];
		}).map((track) => track.id));
		const inside = state.clips.filter((clip) => tracks.has(clip.track) && clip.start < times[1] && clipEnd(clip) > times[0]);
		this.actions.select(new Set([...kept, ...inside.map((clip) => clip.id)]));
	}

	release() {
		if (!this.drag) return;
		const { type, clip, moved, wasSelected, isAdding, kept, startTime, startRow } = this.drag;
		if (moved) {
			this.project.commit();
			if (type === "body") this.actions.activateTrack(findById(this.project.state.clips, clip.id).track);
		} else if (type === "box") {
			this.actions.select(kept);
			this.actions.seek(startTime);
			const track = this.project.state.tracks[startRow];
			if (track && !isAdding) this.actions.selectGap(track.id, startTime);
		} else if (wasSelected) {
			// Pressing a selected clip might have been the start of moving them all, so this waits until now
			if (isAdding) kept.delete(clip.id);
			this.actions.select(isAdding ? kept : new Set([clip.id]));
		}
		this.finish();
	}

	cancel() {
		if (this.rulerDrag) {
			const { part, before } = this.rulerDrag;
			this.rulerDrag = null;
			this.view.snapLine = null;
			if (part === "playhead") {
				this.actions.endSeek();
			} else {
				this.actions.setRange(before);
			}
		}
		if (!this.drag) return;
		this.project.cancel();
		this.finish();
	}

	finish() {
		this.showCursor(this.drag.point);
		this.drag = null;
		this.view.box = null;
		this.view.snapLine = null;
		this.view.queueDraw();
	}
}
