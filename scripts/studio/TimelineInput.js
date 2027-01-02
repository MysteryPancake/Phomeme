// Editing the timeline with the mouse

import { uiBounds, uiX, uiY } from "./UiScale.js";
import { getBoundaries } from "./Boundaries.js";
import { clipEnd, findById, findSnap, fromRecordingTime, getRangeClips, linkedIds, MIN_DURATION, toRecordingTime, yToRow } from "./Clips.js";
import { resetFade, setFadeMiddle } from "./Crossfades.js";
import { mouseMatches } from "./MouseBindings.js";
import { snapToGrid } from "./Grid.js";
import { canMoveLabel, findBlock, isLabelInside, SHORTEST_LABEL } from "./Labels.js";
import { touches } from "./ClipJoins.js";
import { canJoin, isJoined, joinedNeighbour, findNeighbour, findSharedEdges } from "./Neighbours.js";
import { SMALLEST_LABEL } from "./ClipDrawing.js";
import { findEdgesTogether, findGroup } from "./Together.js";
import { findSection, findSectionEdges } from "./Sections.js";
import { ClipSplitting, getSplitCursor } from "./SplitTool.js";
import { createDrag, Drag, DRAG_START, SNAP_REACH } from "./TimelineDrags.js";

const RANGE_REACH = 5; // How close to an end of the range counts as grabbing it
const JOIN_REACH = 4; // Pixels from the edge between two clips which join them when double clicked. The rest still selects words
const SAME_TIME = 1e-6; // Seconds between an end of the range and the edge of a clip which are in the same place

export class TimelineInput {
	// The actions are { openClip(clip, time), openSentence(clip, time), select(ids), selectGap(track, time), activateTrack(id), activateRow(row), seek(time), startSeek(), endSeek(), setRange(range), join(ids), useSplitTool(plan), selectRange(range), finishRange(), clearRange(),
	// scaleTracks(e), slide(state, first, second, distance, active), selectLabel(label, extend), splitLabel(label, time) }
	constructor(view, project, actions) {
		this.view = view;
		this.project = project;
		this.actions = actions;
		this.overwrites = false; // Whether clips cut away what they land on, instead of fading into it
		this.editsEveryEdge = false; // Whether dragging an edge changes the same end of everything selected, instead of changing it as one from its outer edges. The piano roll uses this too
		this.ripplesAllTracks = false; // Whether ripple edits move the clips on every track, or only the edited ones
		this.canSnap = false; // To the grid
		this.snapsTo = { clips: true, words: true, phonemes: true }; // These work without the grid, but only when they're close
		this.chosenTool = "select"; // Or "split", see SplitTool.js, or "slip", which moves the recording inside clips instead of the clips, or "ripple", where trimming a clip also moves the ones after it, or "drift" or "glide", which are for the piano roll
		this.hover = null; // Where the mouse last was
		this.drag = null;
		this.rulerDrag = null;
		this.isCtrlHeld = false; // Pinching a trackpad says Ctrl is held when it isn't
		this.splitting = new ClipSplitting(this);
		this.view.drawSplitTool = (context, lanes) => !this.view.isSingle && this.splitting.draw(context, lanes);
		this.view.onGlide = () => this.updateDrag();
		this.view.getTrimEdge = () => this.findTrimEdge();
		this.view.getFadeHandle = () => this.findFadeHandle();
		this.view.getFadeClips = () => this.findFadeClips();
		this.addListeners();
	}

	get isDragging() {
		return Boolean(this.drag || this.rulerDrag);
	}

	// If clips are being moved or trimmed, instead of a range or the playhead. The split tool only changes them once the mouse is let go
	get isEditing() {
		return Boolean(this.drag && !["range", "split"].includes(this.drag.type));
	}

	// The others are for clips, so they do nothing to a recording. The drift and glide tools are only for notes, so clips can still be selected
	get tool() {
		return this.view.isSingle || ["drift", "glide"].includes(this.chosenTool) ? "select" : this.chosenTool;
	}

	// Whether moving an edge also moves later clips. That's the only difference between the ripple edit tool and the select tool, and the key for changing one
	// clip by itself turns it off
	isRippling(point) {
		return this.tool === "ripple" && !point.moveAlone;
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
		lanes.addEventListener("pointerleave", () => {
			if (this.drag) return;
			this.hover = null;
			this.view.queueDraw();
		});
		lanes.addEventListener("dblclick", (e) => this.doubleClick(e));
		// Refresh the cursor and active boundary when the held keys change.
		for (const type of ["keydown", "keyup"]) {
			window.addEventListener(type, (e) => {
				this.isCtrlHeld = e.ctrlKey || e.metaKey;
				if (e.repeat) return;
				const keys = this.getMouseKeys(e);
				let changed = false;
				for (const point of [this.hover, this.drag && this.drag.point]) {
					if (!point || !Object.keys(keys).some((key) => point[key] !== keys[key])) continue;
					Object.assign(point, keys);
					changed = true;
				}
				if (!changed) return;
				if (this.drag && this.drag.usesKeys) this.apply();
				else if (this.hover && !this.drag) this.showCursor(this.hover);
			});
		}

		ruler.addEventListener("pointerdown", (e) => this.pressRuler(e));
		ruler.addEventListener("pointermove", (e) => this.moveOnRuler(e));
		ruler.addEventListener("pointerup", () => this.releaseRuler());
		ruler.addEventListener("pointercancel", () => this.cancel());

		// The scroller has both the lanes and the track list
		for (const element of [scroller, ruler, overview.canvas]) {
			element.addEventListener("wheel", (e) => this.turnWheel(e, element), { passive: false });
		}
		scroller.addEventListener("scroll", () => this.updateDrag());
		window.addEventListener("blur", () => this.isCtrlHeld = false);
	}

	// The piano roll uses this too, where its keys are like the track list
	turnWheel(e, element, pianoNotes = null) {
		if (e.defaultPrevented) return; // A knob or number in the track list used it, or the piano keys
		const isScroller = element !== this.view.ruler && element !== this.view.overview.canvas;
		const left = uiBounds(pianoNotes || (isScroller ? this.view.lanes : element)).left;
		const scale = pianoNotes ? this.view.width / Math.max(1, pianoNotes.clientWidth) : 1;
		// The browser scrolls more smoothly, but it has its own uses for the wheel with keys held
		const hasKeys = e.ctrlKey || e.metaKey || e.shiftKey || e.altKey;
		const isPinch = e.ctrlKey && !this.isCtrlHeld && Math.abs(e.deltaY) < 50;
		// The track list and piano keys always scroll by themselves, whatever the wheel does elsewhere
		const isOverList = isScroller && (uiX(e) < left || (pianoNotes && e.target !== pianoNotes)) && !hasKeys;
		// Like over the piano keys
		if (element === this.view.scroller && uiX(e) < left && (e.ctrlKey || e.metaKey) && !isPinch && !this.view.isSingle) {
			this.actions.scaleTracks(e);
			return;
		}
		const isVertical = !isPinch && (isOverList || mouseMatches("scrollTracks", e));
		// Some browsers turn the wheel sideways while Shift is held, which isn't the same as a trackpad moving sideways
		const isSideways = !e.shiftKey && Math.abs(e.deltaX) > Math.abs(e.deltaY);
		const distance = e.deltaY || e.deltaX;
		if (isScroller && isVertical && !isSideways && !hasKeys && !this.view.isSingle) return;
		e.preventDefault();
		if (isSideways && !isPinch && !mouseMatches("scrollAcross", e)) {
			this.view.isCentring = false;
			this.view.setView(this.view.scroll + e.deltaX * scale * this.view.zoom, this.view.zoom, null, true);
		} else if (!isPinch && (mouseMatches("scrollAcross", e) || (isVertical && this.view.isSingle))) {
			// Recordings have no tracks to move between
			this.view.scrollByPixels((isSideways ? e.deltaX : distance) * scale);
			return;
		} else if (isVertical) {
			element.scrollTop += distance;
		} else if (isPinch || mouseMatches("wheelZoom", e)) {
			// Over the track list, this zooms around the left edge of the lanes
			const x = Math.max(0, uiX(e) - left) * scale;
			const amount = Math.exp(distance * (isPinch ? 0.01 : 0.002)); // Pinching has much smaller steps
			if (element === this.view.overview.canvas) {
				this.view.glideTo(this.view.overview.toFraction(x), amount);
			} else if (this.view.isCentring && !this.isDragging) {
				this.view.zoomBy(amount);
			} else {
				this.view.zoomAt(x, amount);
			}
			return;
		}
		this.updateDrag();
	}

	updateDrag() {
		if (this.drag) this.apply();
		if (this.rulerDrag) this.applyRuler();
	}

	/* The ruler moves the playhead */

	pressRuler(e) {
		if (e.button !== 0 || this.isDragging) return;
		this.view.ruler.setPointerCapture(e.pointerId);
		this.rulerDrag = { x: uiX(e) - uiBounds(this.view.ruler).left, noSnap: mouseMatches("ignoreSnap", e) };
		this.actions.startSeek();
		this.applyRuler();
		this.scrollRulerNearEdges();
	}

	moveOnRuler(e) {
		if (!this.rulerDrag) return;
		this.rulerDrag.x = uiX(e) - uiBounds(this.view.ruler).left;
		this.rulerDrag.noSnap = mouseMatches("ignoreSnap", e);
		this.applyRuler();
	}

	applyRuler() {
		const { view } = this;
		const time = this.snapTime(view.toTime(this.rulerDrag.x), this.rulerDrag.noSnap);
		this.actions.seek(Math.min(view.reach, time));
	}

	// Even if the view doesn't follow the playhead, as that's only about playing and recording
	scrollRulerNearEdges() {
		requestAnimationFrame(() => {
			if (!this.rulerDrag) return;
			const { width, zoom, scroll } = this.view;
			const sideways = Math.max(0, this.rulerDrag.x - width) + Math.min(0, this.rulerDrag.x);
			if (sideways !== 0) {
				this.view.isCentring = false;
				this.view.setView(scroll + sideways * zoom * 0.2, zoom, null, true);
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

	getMouseKeys(e) {
		return {
			noSnap: mouseMatches("ignoreSnap", e),
			splitRange: mouseMatches("splitPiece", e),
			splitWord: mouseMatches("splitWord", e),
			splitWordKey: mouseMatches("splitWord", e, true),
			stretch: mouseMatches("stretchWord", e),
			stretchClip: mouseMatches("stretchClip", e),
			stretchInside: mouseMatches("stretchInside", e),
			moveAlone: mouseMatches("moveAlone", e),
			switchOverwrite: mouseMatches("switchOverwrite", e),
			separate: mouseMatches("separateLabels", e),
			extendLabels: mouseMatches("extendRange", e),
			splitAll: mouseMatches("splitAll", e)
		};
	}

	getPoint(e) {
		const box = uiBounds(this.view.lanes);
		return { x: uiX(e) - box.left, y: uiY(e) - box.top, ...this.getMouseKeys(e) };
	}

	// Only single view edits transcript timing.
	findTarget(point) {
		const { x, y, stretch, separate } = point;
		const hit = this.view.findClip(x, y);
		const target = { hit };
		const fade = hit && !this.view.isSingle && this.tool !== "slip" && !point.splitRange && this.view.findFadeHandle(x, y);
		if (fade) return { hit: { clip: fade.clip, part: "fade" }, fade: fade };
		const shared = this.findSharedEdge(x, y);
		if (shared) return { hit: shared, isShared: true };
		if (!hit) return target;
		if (!this.view.isSingle) {
			if (hit.part === "body" && this.view.findLabel(x, y, true)) target.hit = { clip: hit.clip, part: "bar" };
			return target;
		}
		if (this.tool !== "select") return target;
		const found = this.view.findTranscript(x, y);
		if (!found || (!found.tier && hit.part !== "body")) return target;
		const { clip, tiers, tier } = found;
		const edge = this.view.findBoundary(x, y, found);
		if (edge && (tier || stretch || separate || !this.getRangeEnd(x, y))) {
			target.timing = { clip: clip, tiers: tiers, edge: edge };
		} else if (tier && !stretch && !separate && hit.part === "body") {
			const time = toRecordingTime(clip, this.view.toTime(x));
			const label = this.view.getLabel(clip, this.view.toRow(y), tier, time);
			const tierIndex = tiers.findIndex((item) => item.labels === tier.labels);
			const block = this.findSelectedBlock(clip, tiers);
			// Labels too small to see can still be dragged with the rest, but those only partly in the range move by themselves
			const isInBlock = block && (label ? isLabelInside(tier.labels[label.index], block) : time >= block.start && time <= block.end);
			if (isInBlock && !this.getRangeEnd(x, y)) target.timing = { clip: clip, tiers: tiers, block: block };
			else if (label && canMoveLabel(tiers, tierIndex, label.index)) target.timing = { clip: clip, tiers: tiers, tier: tierIndex, index: label.index };
		}
		return target;
	}

	// The labels inside the range in single view, which slide together. It's null if there are less than two
	findSelectedBlock(clip, tiers) {
		const range = this.view.getLabelRange(clip);
		return range && findBlock(tiers, range);
	}

	// The IDs of the clips which change together when an edge of one is dragged. That's everything selected if it is too, but not if the selected time chose them. The keys
	// for stretching one clip by itself leave out the rest, and so does the slip tool unless it's changing every edge. While dragging it stays the same, whatever gets selected by other commands
	getTogether(clip) {
		const only = new Set([clip.id]);
		const point = this.drag ? this.drag.point : this.hover;
		if (this.view.isSingle || (this.tool === "slip" && !this.editsEveryEdge) || (this.tool !== "slip" && point?.moveAlone && point.stretchClip)) return only;
		if (this.drag) return this.drag.together?.has(clip.id) ? this.drag.together : only;
		return this.view.selection.has(clip.id) && !this.view.isRangeActive ? this.view.selection : only;
	}

	// What changes as one when dragging an edge, from findGroup in Together.js, or null
	findGroup(held, isStart, state = this.project.state) {
		const clip = findById(state.clips, held.id);
		return clip && !this.editsEveryEdge ? findGroup(state, this.getTogether(clip), clip, isStart) : null;
	}

	// Every edge which moves when dragging one, as { clip, isStart }. Clips which touch share theirs while stretching, and linked clips are changed together
	findMovingEdges(held, isStart, isAlone, state = this.project.state) {
		const clip = findById(state.clips, held.id);
		if (!clip) return [];
		const point = this.drag ? this.drag.point : this.hover;
		const isStretching = this.tool !== "slip" && Boolean(point?.stretchClip);
		const together = findEdgesTogether(state, this.getTogether(clip), clip, isStart, { isStretching, isRipple: isAlone, isEvery: this.editsEveryEdge });
		if (together) return together;
		if (!isAlone && joinedNeighbour(state, clip, isStart)) return findSharedEdges(state, clip, isStart);
		const ids = linkedIds(state, new Set([clip.id]));
		return state.clips.filter((other) => ids.has(other.id)).map((other) => ({ clip: other, isStart: isStart }));
	}

	// Which edges are being moved, or would be by dragging from where the mouse is, as { edges, isRipple }. It's null if there aren't any
	findTrimEdge() {
		const describe = (clip, part, isRipple, { moveAlone, stretchClip }) => part === "start" || part === "end" ?
			{ edges: this.findMovingEdges(clip, part === "start", isRipple || moveAlone || !stretchClip), isRipple: isRipple } : null;
		const section = this.drag ? this.drag.section : this.hover && !this.rulerDrag && !this.findTarget(this.hover).fade && this.findSectionEnd(this.hover);
		if (section) {
			const point = this.drag ? this.drag.point : this.hover;
			const isRipple = this.isRippling(point);
			const options = { isStretching: point.stretchClip, isAlone: isRipple || point.moveAlone };
			return { edges: findSectionEdges(this.project.state, this.view.range || section.range, section.isStart, options), isRipple: isRipple };
		}
		const handles = this.findHandles();
		if (handles) return { edges: [true, false].map((isStart) => ({ clip: handles.clip, isStart: isStart, isFaint: handles.held !== (isStart ? "start" : "end") })), isRipple: false };
		const slide = this.drag ? this.drag.slide : this.hover && !this.rulerDrag && this.findSlide(this.hover);
		if (slide) {
			const active = this.drag?.activeSlide || slide;
			const sides = [active.first, active.second].map((id, i) => ({ clip: findById(this.project.state.clips, id), isStart: i === 1 })).filter(({ clip }) => clip);
			return { edges: sides, isRipple: false };
		}
		const describeHandle = (clip, part) => part === "start" || part === "end" ? { edges: this.findMovingEdges(clip, part === "start", true), isRipple: false } : null;
		if (this.drag?.isSlip) return describeHandle(this.drag.clip, this.drag.handle);
		if (this.drag) return this.drag.clip ? describe(this.drag.clip, this.drag.type, this.drag.isRipple, this.drag.point) : null;
		if (!this.hover || this.rulerDrag || this.tool === "split") return null;
		if (this.tool === "slip") {
			const { hit } = this.findTarget(this.hover);
			return hit && describeHandle(hit.clip, hit.part);
		}
		const junction = this.findJunction(this.hover);
		if (junction) {
			const { clip: { track }, start, time, end } = junction;
			const sides = [{ clip: { track, start: start, duration: time - start }, isStart: false }, { clip: { track, start: time, duration: end - time }, isStart: true }];
			const isRipple = this.isRippling(this.hover);
			return { edges: this.hover.moveAlone || isRipple ? [sides[junction.isStart ? 1 : 0]] : sides, isRipple: isRipple };
		}
		const { hit, timing } = this.findTarget(this.hover);
		if (!hit || timing || this.getRangeEnd(this.hover.x, this.hover.y) || this.findPiece(this.hover)) return null;
		return describe(hit.clip, hit.part, this.isRippling(this.hover), this.hover);
	}

	// The boundary between two words inside a clip which would be stretched from a point, for splitJunction in Neighbours.js, or null. Silence beside a
	// word counts as one too. The ripple edit tool only stretches the side which is pressed, so the other isn't split from the rest. Inside the selected time it's only for the ends, as the same keys move the rest
	findJunction(point) {
		const { x, y } = point;
		if (!point.stretchClip || this.view.isSingle || this.tool === "slip" || this.findSharedEdge(x, y) || this.findSectionEnd(point)) return null;
		const hit = this.view.findClip(x, y);
		const found = hit && hit.part === "body" && this.view.findTranscript(x, y);
		if (!found || !found.tiers.length) return null;
		const { clip, tiers } = found;
		const edge = this.view.findBoundary(x, y, { clip: clip, tier: null, shown: found.shown.filter(({ labels }) => labels === tiers[0].labels) });
		if (!edge) return null;
		const time = fromRecordingTime(clip, edge.time);
		if (time - clip.start < MIN_DURATION || clipEnd(clip) - time < MIN_DURATION) return null;
		const { range } = this.view;
		const row = this.view.toRow(y);
		if (point.splitRange && range && row >= range.top && row <= range.bottom && time > range.start + SAME_TIME && time < range.end - SAME_TIME) return null;
		const times = getBoundaries(clip, [tiers[0]]);
		const isStart = this.view.toTime(x) > time;
		const isRipple = this.tool === "ripple";
		return {
			clip: clip,
			start: isRipple && isStart ? time : Math.max(clip.start, ...times.filter((other) => other < time - SHORTEST_LABEL / 2)),
			time: time,
			end: isRipple && !isStart ? time : Math.min(clipEnd(clip), ...times.filter((other) => other > time + SHORTEST_LABEL / 2)),
			isStart: isStart
		};
	}

	// The clip whose ends are handles for stretching inside it, while the key for that is held with the slip tool, as { clip, held }. That's "start" or "end" if
	// one of them is being dragged or pointed at, or else null. They come before dotted lines and crossfades, so clips in a sentence have them too
	findHandles(point = this.hover) {
		if (this.drag) {
			const { isSlip, handle, type, clip, point } = this.drag;
			const now = isSlip && handle && type !== "slide" && point.stretchInside && findById(this.project.state.clips, clip.id);
			return now ? { clip: now, held: handle } : null;
		}
		if (!point || this.rulerDrag || this.tool !== "slip" || this.view.isSingle || !point.stretchInside) return null;
		const { hit } = this.findTarget(point);
		return hit ? { clip: hit.clip, held: ["start", "end"].includes(hit.part) ? hit.part : null } : null;
	}

	// Which two clips the slip tool would slide the edge between from a point, as { first, second } with their IDs, or null. That's where there's a dotted line or a
	// crossfade. Anywhere else it slides the recording
	findSlide({ x, y }) {
		const hit = this.tool === "slip" && !this.view.isSingle && this.view.findClip(x, y);
		if (!hit) return null;
		const { before, after } = this.view.edges.get(hit.clip.id) || {};
		const time = this.view.toTime(x);
		const isPressed = (fade, part) => fade && fade.first && fade.second && (hit.part === part || (!fade.isJoin && time >= fade.start && time <= fade.end));
		const fade = [[before, "start"], [after, "end"]].filter(([fade, part]) => isPressed(fade, part)).map(([fade]) => fade)[0];
		if (fade) return { first: fade.first.id, second: fade.second.id };
		const ids = this.findContinuedClips({ x, y }, isJoined);
		if (!ids) return null;
		const [first, second] = [...ids].map((id) => findById(this.project.state.clips, id)).sort((a, b) => a.start - b.start);
		return { first: first.id, second: second.id };
	}

	// Where a crossfade would be cut from a point, which has to be inside it
	snapOverlap([first, second], { x, y, noSnap }, extra = []) {
		const time = this.view.toTime(x);
		const snapped = this.snapTime(time, noSnap, extra, this.view.toRow(y));
		return snapped >= second.start && snapped <= clipEnd(first) ? snapped : time;
	}

	// Both sides of the pointed boundary. An empty set blocks falling back to another edit when J cannot merge here.
	findContinuedClips({ x, y }, matches = canJoin) {
		const hit = this.view.isSingle ? null : this.view.findClip(x, y);
		if (!hit || (hit.part !== "start" && hit.part !== "end")) return null;
		const isStart = hit.part === "start";
		const neighbour = findNeighbour(this.project.state, hit.clip, isStart);
		if (!neighbour) return null;
		const pair = isStart ? [neighbour, hit.clip] : [hit.clip, neighbour];
		if (matches(...pair)) return new Set([hit.clip.id, neighbour.id]);
		return matches === canJoin && touches(...pair) ? new Set() : null;
	}

	// The clips which show the handles of their fades. While dragging one, it's only the clip it belongs to, wherever the mouse goes
	findFadeClips() {
		if (this.drag) return this.drag.fade ? [this.drag.clip] : [];
		return this.hover && !this.rulerDrag && !["slip", "split"].includes(this.tool) ? this.view.findFadeClips(this.hover.x, this.hover.y) : [];
	}

	// Which part of a fade is being dragged, or is under the mouse
	findFadeHandle() {
		if (this.drag) return this.drag.fade || null;
		return this.hover && !this.rulerDrag && this.tool !== "split" && this.findTarget(this.hover).fade || null;
	}

	showCursor(point) {
		this.view.queueDraw(); // For the brackets on the edge under the mouse
		if (this.view.isSingle && this.chosenTool === "split" && this.view.findLabel(point.x, point.y, true)) {
			this.view.lanes.style.cursor = "crosshair";
			return;
		}
		const plan = this.tool === "split" && this.splitting.find(point);
		if (plan) {
			this.view.lanes.style.cursor = getSplitCursor(plan);
			return;
		}
		const { x, y } = point;
		const { hit, timing, fade } = this.findTarget(point);
		if (fade) {
			this.view.lanes.style.cursor = fade.part === "corner" ? "ew-resize" : "ns-resize";
			return;
		}
		if (timing) {
			const resize = timing.edge;
			this.view.lanes.style.cursor = resize ? "ew-resize" : "grab";
			return;
		}
		if (this.findJunction(point) || this.findSectionEnd(point)) {
			this.view.lanes.style.cursor = this.isRippling(point) ? "col-resize" : "ew-resize";
			return;
		}
		const rangeEnd = this.getRangeEnd(x, y);
		const part = rangeEnd || (hit && hit.part);
		const resize = this.isRippling(point) && !rangeEnd ? "col-resize" : "ew-resize";
		if (this.findHandles(point)?.held) {
			this.view.lanes.style.cursor = "col-resize";
			return;
		}
		const isEdge = part === "start" || part === "end" || (this.tool === "slip" && hit);
		this.view.lanes.style.cursor = this.findPiece(point) ? "grab" : isEdge ? resize : part === "bar" ? "grab" : "text";
	}

	// What dragging would split out of its clip, as { ids, range }, or null. Inside the selected range that's everything in it, if
	// the keys for that are held. Otherwise it's the word or phoneme whose label is under the mouse. Dragging the rest of a word
	// selects a range, so that only splits it out with a key
	findPiece(point) {
		const { x, y, splitRange, splitWord, splitWordKey } = point;
		const hit = this.view.findClip(x, y);
		if (!(splitRange || splitWord) || this.tool === "slip" || !hit || this.view.isSingle || this.findJunction(point) || this.findSectionEnd(point)) return null;
		// Stretching the edge of a clip also works when the selected time ends there
		if (point.stretchClip && (hit.part === "start" || hit.part === "end") && this.findSharedEdge(x, y)) return null;
		const { range } = this.view;
		const [time, row] = [this.view.toTime(x), this.view.toRow(y)];
		const isInside = range && time >= range.start && time <= range.end && row >= range.top && row <= range.bottom;
		if (splitRange && isInside && getRangeClips(this.project.state, range).some((clip) => clip.id === hit.clip.id)) {
			return { ids: new Set(this.project.state.clips.map((clip) => clip.id)), range: range };
		}
		// The edges of clips and the range keep their own uses
		if (!splitWord || hit.part !== "body" || this.findRangeEnd(x, y)) return null;
		const label = this.view.findLabel(x, y, !splitWordKey);
		return label && { ids: new Set([hit.clip.id]), range: { top: row, bottom: row, start: label.start, end: label.end } };
	}

	// The edge of a clip which is in the same place as the end of the range at a point, as { clip, part }, or null. Dragging moves both, like in Audacity
	findSharedEdge(x, y) {
		const rangeEnd = this.view.isSingle || this.tool === "split" ? null : this.findRangeEnd(x, y);
		const track = rangeEnd && this.project.state.tracks[this.view.toRow(y)];
		if (!track) return null;
		const isShared = (clip, part) => Math.abs((part === "start" ? clip.start : clipEnd(clip)) - this.view.range[rangeEnd]) < SAME_TIME;
		const hit = this.view.findClip(x, y);
		if (hit && (hit.part === "start" || hit.part === "end") && isShared(hit.clip, hit.part)) return hit;
		// The mouse can be slightly outside. Where clips touch, this is the one inside the range
		const clip = this.project.state.clips.findLast((clip) => clip.track === track.id && isShared(clip, rangeEnd));
		return clip ? { clip: clip, part: rangeEnd } : null;
	}

	// The end of the selected time which would trim or stretch everything in it from a point, as { range, isStart }, or null. Stretching works anywhere on it, but
	// without the key for that it has to be on the edge of a clip too, or else it only changes the range. A dimmed range leaves the clips to be changed by themselves
	findSectionEnd(point) {
		const { range } = this.view;
		if (this.view.isSingle || !["select", "ripple"].includes(this.tool) || !this.view.isRangeActive) return null;
		const rangeEnd = this.findRangeEnd(point.x, point.y);
		if (!rangeEnd || (!point.stretchClip && !this.findSharedEdge(point.x, point.y)) || range.end - range.start < MIN_DURATION) return null;
		return findSection(this.project.state, range).size > 0 ? { range: range, isStart: rangeEnd === "start" } : null;
	}

	// Which end of the range would be dragged by itself from a point, or null
	getRangeEnd(x, y) {
		return this.findSharedEdge(x, y) ? null : this.findRangeEnd(x, y);
	}

	// Which end of the range is at a point, or null if it's neither
	findRangeEnd(x, y) {
		const range = this.view.range;
		if (!range || !this.view.isBesideRange(x, y)) return null;
		// Slipping and splitting are for the clip instead
		if (["slip", "split"].includes(this.tool) && this.view.findClip(x, y)) return null;
		const start = this.view.toX(range.start);
		const end = this.view.toX(range.end);
		const toStart = Math.abs(x - start);
		const toEnd = Math.abs(x - end);
		// Leaves the middle of small ranges free, to drag the phoneme inside
		const reach = x > start && x < end ? Math.min(RANGE_REACH, (end - start) / 4) : RANGE_REACH;
		if (Math.min(toStart, toEnd) > reach) return null;
		return toStart < toEnd ? "start" : "end";
	}

	// The time of whichever edge is being pressed, or null. Anything new with edges which can be dragged belongs here, so clicking
	// one moves the playhead to it
	getEdgeTime({ hit, timing, fade }, rangeEnd) {
		if (fade) return fade.time;
		if (rangeEnd) return this.view.range[rangeEnd];
		if (timing) return timing.edge ? fromRecordingTime(timing.clip, timing.edge.time) : null;
		if (!hit) return null;
		return { start: hit.clip.start, end: clipEnd(hit.clip) }[hit.part] ?? null;
	}

	// Which clips pressing one selects. The bar along the top of a sentence is for all of it, but its labels are for one clip
	getHitIds({ clip, isSentence }) {
		return new Set(isSentence ? this.project.state.clips.filter((other) => other.sentence === clip.sentence).map((other) => other.id) : [clip.id]);
	}

	// The split shortcut is read on press. Boundary shortcuts can change while dragging.
	press(e) {
		if (e.button !== 0 || this.isDragging) return;
		const point = this.getPoint(e);
		if (this.view.isSingle && this.chosenTool === "split") {
			const label = this.view.findLabel(point.x, point.y, true);
			if (label) {
				this.actions.splitLabel(label, this.view.toTime(point.x));
				return;
			}
		}
		if (this.tool === "split" && this.splitting.press(e, point)) return;
		const { hit, timing, fade, isShared } = this.findTarget(point);
		const { selection, range } = this.view;
		const piece = timing || fade ? null : this.findPiece(point);
		const rangeEnd = piece || timing || fade ? null : this.getRangeEnd(point.x, point.y);
		const isAdding = mouseMatches("addClips", e);
		this.actions.activateRow(this.view.toRow(point.y));
		this.view.lanes.setPointerCapture(e.pointerId);
		this.drag = new Drag(this, {
			type: timing ? (timing.edge ? "boundary" : "label") : rangeEnd || !hit || hit.part === "body" ? "range" : hit.part,
			clip: hit && hit.clip,
			startX: point.x,
			startY: point.y,
			startTime: this.view.toTime(point.x),
			startRow: this.view.toRow(point.y),
			kept: isAdding ? new Set(selection) : new Set(),
			hitIds: hit ? this.getHitIds(hit) : new Set(),
			wasSelected: hit && [...this.getHitIds(hit)].every((id) => selection.has(id)),
			isAdding: isAdding,
			keepsRange: mouseMatches("keepRange", e),
			timing: timing,
			fade: fade,
			isShared: Boolean(isShared) && !piece,
			rangeEnd: rangeEnd,
			edgeTime: this.getEdgeTime({ hit, timing, fade }, rangeEnd),
			fixed: rangeEnd && (rangeEnd === "start" ? range.end : range.start), // The other end stays still
			before: { selection: selection, range: range, isRangeActive: this.view.isRangeActive },
			moved: false,
			point: point
		});
		// Clicking does the same as usual, so these only begin once it's dragged
		this.drag.isSlip = this.tool === "slip" && hit !== null;
		this.drag.handle = this.drag.isSlip && ["start", "end"].includes(hit.part) ? hit.part : null;
		this.drag.slide = this.drag.isSlip ? this.findSlide(point) : null;
		this.drag.toDetach = piece;
		this.drag.toStretch = timing || fade ? null : this.findJunction(point);
		this.drag.toSection = timing || fade ? null : this.findSectionEnd(point);
		this.drag.canRipple = this.tool === "ripple" && !piece && (this.drag.type === "start" || this.drag.type === "end") && !rangeEnd;
		if (!this.drag.isSlip && (this.drag.type === "bar" || this.drag.type === "label" || piece)) this.view.lanes.style.cursor = "grabbing";
		if (hit && !timing && this.drag.type !== "range" && !this.drag.wasSelected && !this.drag.isShared) {
			this.actions.select(new Set([...this.drag.kept, ...this.drag.hitIds]));
		}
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
		const drag = createDrag(this.drag);
		this.drag = drag;
		drag.moved = true;
		// Adding tracks makes more room to scroll, so without a limit holding a clip at the bottom would add them forever
		drag.lastRow = yToRow(this.project.state.tracks, this.view.scroller.scrollHeight - 1);
		drag.start();
		this.scrollNearEdges();
	}

	// Changing a fade changes the same end of every selected clip which has sound. One member of a link can be used by itself, like in the Clip panel
	findFadesTogether(clip) {
		const { view } = this;
		const isAlone = view.mixClip !== null || !view.selection.has(clip.id);
		return isAlone ? [clip] : this.project.state.clips.filter((other) => view.selection.has(other.id) && view.getFiles(other).audio);
	}

	// Runs another edit without ending the drag, so shortcuts work while holding a clip. Dragging always starts again
	// from how things were at the beginning, which would lose the edit. So this finishes what was dragged so far, then
	// carries on from the result. Each part is its own undo
	interrupt(edit) {
		if (this.drag && this.drag.timing) return;
		if (this.isEditing) this.drag.interrupt(edit);
		else edit();
	}

	// Keeps scrolling while something is held past the edge of the view
	scrollNearEdges() {
		requestAnimationFrame(() => {
			if (!this.drag || !this.drag.moved || this.drag.type === "slip") return;
			const { x, y } = this.drag.point;
			const { width, scroller, zoom, scroll } = this.view;
			const sideways = Math.max(0, x - width) + Math.min(0, x);
			// Moving the end of a range doesn't change its rows
			const down = this.drag.rangeEnd || this.drag.section ? 0 : Math.max(0, y - scroller.clientHeight) + Math.min(0, y);
			if (sideways !== 0) this.view.isCentring = false;
			if (sideways !== 0 || down !== 0) {
				this.view.setView(scroll + sideways * zoom * 0.2, zoom, null, true);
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
		if (!this.view.getFiles(clip).transcript) return [];
		const tiers = this.view.getTiers(clip);
		const used = tiers.filter((tier, i) => i === 0 ? this.snapsTo.words : i === tiers.length - 1 && this.snapsTo.phonemes);
		return getBoundaries(clip, used, includesHidden, SMALLEST_LABEL * this.view.zoom);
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

	apply() {
		const { drag } = this;
		if (drag.moved) drag.apply(this.view.toTime(drag.point.x) - drag.startTime);
	}

	release() {
		const { drag } = this;
		if (!drag) return;
		if (this.view.isSingle) this.actions.selectLabel?.(drag.moved ? null : this.view.findLabel(drag.point.x, drag.point.y, true), drag.point.extendLabels);
		if (drag.moved) {
			drag.release();
			return;
		}
		this.click();
		this.finish();
	}

	// Letting go without dragging moves the playhead there, whatever was pressed. On an edge it goes exactly to it. The name of a
	// clip is the exception, as that only selects it, and so is choosing several clips
	click() {
		const { type, clip, wasSelected, hitIds, isAdding, keepsRange, kept, startTime, startRow, rangeEnd, edgeTime, timing, point, isShared } = this.drag;
		if (isShared) {
			this.actions.seek(edgeTime); // The same as clicking an end of the range, which keeps it
			return;
		}
		const isClip = type !== "range" && !timing;
		if (!isClip) {
			// Keeping the range also keeps the selected clips, which Delete, Cut and Copy then affect instead of the range
			if (!rangeEnd) this.actions.select(keepsRange ? new Set(this.view.selection) : new Set());
		} else if (wasSelected) {
			// Pressing a selected clip might have been the start of moving them all, so this waits until now
			if (isAdding) for (const id of linkedIds(this.project.state, hitIds)) kept.delete(id);
			// Double clicking a fade resets it for everything selected, so the first click can't change that
			if (isAdding || type !== "fade" || this.view.isRangeActive) this.actions.select(isAdding ? kept : hitIds);
		}
		if (type === "bar" || (isClip && isAdding)) return;
		if (!keepsRange && !rangeEnd) this.actions.clearRange(); // Clicking an end of the range keeps it
		this.actions.seek(edgeTime ?? this.snapTime(startTime, point.noSnap, [], startRow));
	}

	// Double clicking the dotted line between two clips joins them, and part of a fade resets it. Double clicking a phoneme selects its time, and anywhere else within a word selects the word's. Between words it
	// selects all of the clip's. On the clip's title, it changes what it says, or opens the recording if it has no words.
	// Between clips, it selects the gap
	doubleClick(e) {
		const { x, y } = this.getPoint(e);
		if (this.isDragging || (this.tool === "split" && this.view.findClip(x, y))) return;
		const { fade } = this.findTarget(this.getPoint(e));
		if (fade) {
			const clips = this.findFadesTogether(fade.clip);
			this.project.change((state) => {
				for (const { id } of clips) (fade.part === "middle" ? setFadeMiddle : resetFade)(state, id, fade.isStart);
			});
			return;
		}
		const continued = !mouseMatches("extendRange", e) && this.findContinuedClips({ x, y });
		if (continued?.size) {
			const clips = [...continued].map((id) => findById(this.project.state.clips, id));
			if (clips.some((clip) => [clip.start, clipEnd(clip)].some((time) => Math.abs(this.view.toX(time) - x) <= JOIN_REACH))) {
				this.actions.join(continued);
				return;
			}
		}
		// Labels count even at the edge of a clip, or there would be little of a short phoneme left to click
		const label = this.view.findLabel(x, y);
		const hit = this.view.findClip(x, y);
		if (hit && this.view.isInBar(y)) {
			if (hit.isSentence || this.view.getTitle(hit.clip)) this.actions.openSentence(hit.clip, this.view.toTime(x));
			else this.actions.openClip(hit.clip, this.view.toTime(x));
			return;
		}
		const row = this.view.toRow(y);
		const track = this.project.state.tracks[row];
		const extend = mouseMatches("extendRange", e);
		if (!hit && track && !extend) this.actions.selectGap(track.id, this.view.toTime(x));
		if (!label && !(hit && hit.part === "body")) return;
		const { start, end } = label || { start: Math.max(0, hit.clip.start), end: clipEnd(hit.clip) };
		const old = this.view.range;
		this.actions.selectRange(extend && old ?
			{ top: Math.min(row, old.top), bottom: Math.max(row, old.bottom), start: Math.min(start, old.start), end: Math.max(end, old.end) } :
			{ top: row, bottom: row, start: start, end: end });
		this.actions.finishRange();
		if (this.view.isSingle && !extend) this.actions.selectLabel?.(label);
	}

	cancel() {
		if (this.rulerDrag) {
			this.rulerDrag = null;
			this.actions.endSeek();
		}
		if (!this.drag) return;
		const { moved, before, restoresRange } = this.drag;
		this.project.cancel();
		if (restoresRange && moved) {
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
		this.view.snapLine = this.view.dragLabel = null;
		this.view.queueDraw();
	}
}
