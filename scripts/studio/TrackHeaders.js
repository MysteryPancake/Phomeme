// The names, buttons and dials on the left of the tracks

import { findById, getHeight, getScaleLimits, moveTrack, rowToY, scaleHeights, setHeight, TRACK_COLORS, yToRow } from "./Clips.js";
import { getDragSpeed } from "./Controls.js";
import { Meter } from "./Meter.js";
import { MixControls } from "./MixControls.js";

const DRAG_START = 4; // Pixels before a click becomes a drag
const METER_HEIGHT = 104; // Tracks shorter than these hide some of their controls
const MIX_HEIGHT = 70;
const NAME_HEIGHT = 24;
const WHEEL_PAUSE = 500; // Milliseconds before scrolling again is another undo

function createToggle(text, label, onClick) {
	const button = document.createElement("button");
	button.textContent = text;
	button.title = label;
	button.setAttribute("aria-label", label);
	button.addEventListener("click", onClick);
	return button;
}

export class TrackHeaders {
	// The actions are { activate(id), pick(id), layOut() }. Picking means the track itself was clicked, not one of its controls. Laying out
	// makes enough room to scroll after their heights change
	constructor(container, project, actions) {
		this.container = container;
		this.project = project;
		this.actions = actions;
		this.headers = new Map(); // Kept between updates, so typing and dragging aren't interrupted
		this.drag = null;
		this.resizing = null; // While dragging a track's bottom edge: { id, y, height }
		this.wheel = null; // While scrolling to resize every track: { before, amount, timer }
		this.addDragging();
		this.addResizing();
		this.addScaling();
	}

	changeTrack(id, edit) {
		this.project.change((state) => edit(findById(state.tracks, id)));
	}

	create(id) {
		const header = { element: document.createElement("div") };
		header.element.className = "track";
		header.element.dataset.id = id;

		header.name = document.createElement("input");
		header.name.type = "text";
		header.name.readOnly = true;
		header.name.tabIndex = -1;
		header.name.setAttribute("aria-label", "Track name");
		header.name.addEventListener("blur", () => {
			if (header.name.readOnly) return;
			header.name.readOnly = true;
			this.changeTrack(id, function(track) {
				track.name = header.name.value.trim() || track.name;
			});
		});
		header.name.addEventListener("keydown", (e) => {
			if (e.key === "Escape") header.name.value = findById(this.project.state.tracks, id).name;
			if (e.key === "Enter" || e.key === "Escape") header.name.blur();
		});

		header.mute = createToggle("M", "Mute", () => this.changeTrack(id, function(track) {
			track.muted = !track.muted;
		}));
		header.solo = createToggle("S", "Solo", () => this.changeTrack(id, function(track) {
			track.solo = !track.solo;
		}));
		const buttons = document.createElement("div");
		buttons.className = "group";
		buttons.append(header.mute, header.solo);

		header.mix = new MixControls(this.project, (state, name, edit) => {
			const track = findById(state.tracks, id);
			track[name] = edit(track[name]);
		});
		header.element.append(header.name, buttons, header.mix.element, this.createMeter(header), this.createEdge());
		return header;
	}

	createMeter(header) {
		const canvas = document.createElement("canvas");
		canvas.className = "meter";
		canvas.setAttribute("aria-label", "Level");
		canvas.addEventListener("dblclick", (e) => e.stopPropagation()); // Clicking clears it, so doing it twice shouldn't rename
		header.meter = new Meter(canvas, true);
		return canvas;
	}

	createEdge() {
		const edge = document.createElement("div");
		edge.className = "edge";
		return edge;
	}

	resetHeight(id) {
		this.changeTrack(id, function(track) {
			delete track.height;
		});
	}

	// Pairs of a meter and its track's ID
	getMeters() {
		return [...this.headers].map(([id, header]) => [header.meter, id]);
	}

	rename(id) {
		const name = this.headers.get(id).name;
		name.readOnly = false;
		name.focus();
		name.select();
	}

	// The track at an element, and if it's the track itself instead of one of its controls
	find(target) {
		const element = target.closest(".track");
		if (!element) return null;
		return { id: Number(element.dataset.id), isBare: !target.closest("button, .control, input:not([readonly])") };
	}

	addDragging() {
		const container = this.container;
		container.addEventListener("pointerdown", (e) => {
			const found = this.find(e.target);
			if (!found) return;
			this.actions.activate(found.id);
			if (!found.isBare) return;
			this.actions.pick(found.id);
			if (e.button === 0) this.drag = { id: found.id, x: e.clientX, y: e.clientY, moved: false };
		});
		// These are on the window because a fast mouse can leave before it counts as dragging. Capturing it any earlier
		// would send clicks to the container. The headers can't capture it, because they get rearranged on the way
		window.addEventListener("pointermove", (e) => {
			const drag = this.drag;
			if (!drag) return;
			const isStarting = !drag.moved;
			if (isStarting && Math.abs(e.clientY - drag.y) < DRAG_START) return;
			drag.y = e.clientY;
			if (!isStarting) return this.moveDragged();
			drag.moved = true;
			// Adding tracks makes more room to scroll, so without a limit holding it at the bottom would add them forever
			drag.lastRow = yToRow(this.project.state.tracks, container.parentElement.scrollHeight - 1);
			drag.tracks = this.project.state.tracks;
			container.setPointerCapture(e.pointerId);
			this.project.begin();
			container.classList.add("dragging");
			this.moveDragged();
			this.scrollNearEdges();
		});
		window.addEventListener("pointerup", () => {
			if (this.drag && this.drag.moved) this.project.commit();
			this.finishDrag();
		});
		window.addEventListener("pointercancel", () => this.cancel());
		container.addEventListener("dblclick", (e) => {
			const found = this.find(e.target);
			if (found && found.isBare) this.rename(found.id);
		});
	}

	// These go first, so pressing an edge doesn't also move or rename the track
	addResizing() {
		this.container.addEventListener("pointerdown", (e) => {
			if (e.button !== 0 || !e.target.matches(".edge")) return;
			e.stopImmediatePropagation();
			const { id } = this.find(e.target);
			this.actions.activate(id);
			e.target.setPointerCapture(e.pointerId);
			this.resizing = { id: id, y: e.clientY, height: getHeight(findById(this.project.state.tracks, id)) };
			this.project.begin();
		}, true);
		this.container.addEventListener("pointermove", (e) => {
			const resizing = this.resizing;
			if (!resizing) return;
			resizing.height += (e.clientY - resizing.y) * getDragSpeed(e);
			resizing.y = e.clientY;
			this.project.update((state) => setHeight(findById(state.tracks, resizing.id), resizing.height));
		});
		this.container.addEventListener("pointerup", () => {
			if (this.resizing) this.project.commit();
			this.resizing = null;
		});
		this.container.addEventListener("dblclick", (e) => {
			if (!e.target.matches(".edge")) return;
			e.stopImmediatePropagation();
			this.resetHeight(this.find(e.target).id);
		}, true);
	}

	// Scrolling is the same as a drag, which ends after a pause or once anything else is pressed. So it's a single undo
	addScaling() {
		// Resizing can put a knob under the mouse, which would use the wheel itself
		this.container.addEventListener("wheel", (e) => {
			if (!this.wheel || !(e.ctrlKey || e.metaKey)) return;
			e.stopPropagation();
			this.turnWheel(e);
		}, { capture: true, passive: false });
		window.addEventListener("pointerdown", () => this.finishWheel(), true);
		window.addEventListener("keydown", (e) => {
			if (e.key !== "Control" && e.key !== "Meta") this.finishWheel();
		}, true);
	}

	// Something else could have finished it already, by changing the project
	get isScaling() {
		return this.wheel !== null && this.project.session.before === this.wheel.before;
	}

	// Makes every track taller or shorter, and keeps what's under the mouse in place
	turnWheel(e) {
		e.preventDefault();
		if (!this.isScaling) {
			this.finishWheel();
			if (this.project.isChanging || e.buttons !== 0 || this.project.state.tracks.length === 0) return;
			this.wheel = { before: this.project.state, amount: 1, timer: null };
			this.project.begin();
		}
		const { wheel } = this;
		const { low, high } = getScaleLimits(wheel.before.tracks);
		wheel.amount = Math.max(low, Math.min(high, wheel.amount * Math.exp(-(e.deltaY || e.deltaX) * 0.002)));
		clearTimeout(wheel.timer);
		wheel.timer = setTimeout(() => this.finishWheel(), WHEEL_PAUSE);

		const scroller = this.container.parentElement;
		const { tracks } = this.project.state;
		const y = e.clientY - this.container.getBoundingClientRect().top;
		const row = yToRow(tracks, y);
		const fraction = (y - rowToY(tracks, row)) / getHeight(tracks[row]);
		const top = scroller.scrollTop;
		this.project.update((state) => scaleHeights(state.tracks, wheel.amount));
		this.actions.layOut();
		const now = this.project.state.tracks;
		scroller.scrollTop = top + rowToY(now, row) + fraction * getHeight(now[row]) - y;
	}

	finishWheel() {
		if (!this.wheel) return;
		clearTimeout(this.wheel.timer);
		if (this.isScaling) this.project.commit();
		this.wheel = null;
	}

	moveDragged() {
		// Uses the heights from before it moved. Otherwise swapping with a taller track could put the mouse over that
		// track again, and they'd keep swapping back
		const row = yToRow(this.drag.tracks, this.drag.y - this.container.getBoundingClientRect().top);
		this.project.update((state) => moveTrack(state, this.drag.id, Math.min(this.drag.lastRow, row)));
	}

	scrollNearEdges() {
		requestAnimationFrame(() => {
			if (!this.drag) return;
			const scroller = this.container.parentElement;
			const box = scroller.getBoundingClientRect();
			const past = Math.max(0, this.drag.y - box.bottom + 20) + Math.min(0, this.drag.y - box.top - 20);
			if (past !== 0) {
				scroller.scrollTop += past * 0.2;
				this.moveDragged();
			}
			this.scrollNearEdges();
		});
	}

	finishDrag() {
		this.container.classList.remove("dragging");
		this.drag = null;
	}

	cancel() {
		this.finishWheel();
		if (this.resizing || (this.drag && this.drag.moved)) this.project.cancel();
		this.resizing = null;
		this.finishDrag();
	}

	update(activeTrack) {
		const tracks = this.project.state.tracks;
		for (const [id, header] of this.headers) {
			if (findById(tracks, id)) continue;
			header.element.remove();
			this.headers.delete(id);
		}
		tracks.forEach((track, i) => {
			if (!this.headers.has(track.id)) this.headers.set(track.id, this.create(track.id));
			const header = this.headers.get(track.id);
			if (this.container.children[i] !== header.element) this.container.insertBefore(header.element, this.container.children[i] || null);
			header.element.style.setProperty("--color", TRACK_COLORS[track.color].color);
			header.element.classList.toggle("active", track.id === activeTrack);
			const height = getHeight(track);
			header.element.style.height = `${height - 1}px`; // The gap below it is the margin
			// The controls stay at the top, however tall it is. Only the smallest tracks have less space above them
			header.element.style.paddingTop = `${Math.min(10, (height - 1 - NAME_HEIGHT) / 2)}px`;
			header.element.classList.toggle("noMeter", height < METER_HEIGHT);
			header.element.classList.toggle("noMix", height < MIX_HEIGHT);
			if (header.name.readOnly) header.name.value = track.name;
			for (const [button, isOn] of [[header.mute, track.muted], [header.solo, track.solo]]) {
				button.classList.toggle("on", isOn);
				button.setAttribute("aria-pressed", isOn);
			}
			header.mix.show([track.volume], [track.pan]);
		});
		// Lines up the empty rows below the last track
		this.container.style.backgroundPositionY = `${rowToY(tracks, tracks.length)}px`;
	}
}
