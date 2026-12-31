// The tempo and time signature, and the options for the grid and snapping. See Grid.js for the grid itself

import { BEAT_UNITS, FASTEST, findSnapSize, formatTempo, MOST_BEATS, parseSignature, parseTempo, SLOWEST, SNAPS } from "./Grid.js";
import { toggleMenu } from "./Menu.js";
import { addNumberEditing } from "./NumberEditing.js";
import { getElement } from "./Page.js";

const GRID_KEY = "phomeme-grid"; // Where the browser remembers these options

export class GridOptions {
	constructor(studio) {
		this.studio = studio;
		const { project, view, input } = studio;
		Object.assign(this, { project, view, input });
		try {
			const { snapId, canSnap, showsBeats, snapsTo = {} } = JSON.parse(window.localStorage.getItem(GRID_KEY)) || {};
			if (findSnapSize(snapId)) this.view.snapId = snapId;
			this.input.canSnap = canSnap === true;
			for (const name of Object.keys(this.input.snapsTo)) {
				this.input.snapsTo[name] = snapsTo[name] !== false;
			}
			this.view.showsBeats = showsBeats === true;
		} catch (error) {
			// The browser doesn't allow storage, or it's damaged
		}
		this.showSnap();
		this.addTempo();
		getElement("snapSize").addEventListener("click", () => toggleMenu(getElement("snapSize"), this.getSnapMenu()));
	}

	showSnap() {
		getElement("snap").setAttribute("aria-pressed", this.input.canSnap);
		getElement("snapSize").firstElementChild.textContent = findSnapSize(this.view.snapId).label;
	}

	change({ snapId = this.view.snapId, canSnap = this.input.canSnap, showsBeats = this.view.showsBeats, snapsTo = this.input.snapsTo }) {
		Object.assign(this.view, { snapId: snapId, showsBeats: showsBeats });
		Object.assign(this.input, { canSnap: canSnap, snapsTo: snapsTo });
		this.showSnap();
		this.view.queueDraw();
		try {
			window.localStorage.setItem(GRID_KEY, JSON.stringify({ snapId: snapId, canSnap: canSnap, showsBeats: showsBeats, snapsTo: snapsTo }));
		} catch (error) {
			// It still works until the page is closed
		}
	}

	toggleSnap() {
		this.change({ canSnap: !this.input.canSnap });
	}

	toggleBeats() {
		this.change({ showsBeats: !this.view.showsBeats });
	}

	// These don't depend on the grid, so each is switched by itself
	getSnapsToItems() {
		const { snapsTo } = this.input;
		return [["clips", "Snap to clips"], ["words", "Snap to words"], ["phonemes", "Snap to phonemes"]]
			.map(([name, label]) => ({ label: label, checked: snapsTo[name], action: () => this.change({ snapsTo: { ...snapsTo, [name]: !snapsTo[name] } }) }));
	}

	// Choosing a size turns the grid's snapping on, and shows the kind of grid which has it
	getSnapMenu() {
		const sizes = SNAPS.map((snap) => snap && { label: snap.label, checked: this.input.canSnap && this.view.snapId === snap.id, action: () => this.change({ snapId: snap.id, canSnap: true, showsBeats: snap.inBeats }) });
		return [...this.getSnapsToItems(), null, ...sizes];
	}

	showTempo() {
		const { bpm, beats, beatUnit } = this.project.state;
		for (const [id, text] of [["tempo", formatTempo(bpm)], ["beats", beats], ["beatUnit", beatUnit]]) {
			if (document.activeElement !== getElement(id)) getElement(id).value = text;
		}
	}

	// Whoever changes the tempo will want to see it
	addTempo() {
		const showBeats = () => {
			if (!this.view.showsBeats) this.toggleBeats();
		};
		const add = (id, scale, message, parse, drag) => {
			let before = null;
			addNumberEditing(getElement(id), (text) => {
				const values = parse(text);
				if (values) {
					this.studio.setStatus("Ready");
					showBeats();
					this.project.change((state) => Object.assign(state, values));
				} else {
					this.studio.setStatus(message, true);
				}
				this.studio.update();
			}, {
				getScale: () => scale,
				step: 1,
				isWhole: id !== "tempo",
				start: () => {
					before = this.project.state;
					showBeats();
					this.project.begin();
				},
				move: (amount, isFine) => this.project.update((state) => Object.assign(state, drag(before, amount, isFine))),
				end: () => this.project.commit(),
				cancel: () => this.project.cancel()
			});
		};
		const limit = (value, low, high) => Math.max(low, Math.min(high, value));
		add("tempo", 0.5, `Type a tempo from ${SLOWEST} to ${FASTEST}`, (text) => {
			const bpm = parseTempo(text);
			return bpm === null ? null : { bpm: bpm };
		}, ({ bpm }, amount, isFine) => ({ bpm: limit(isFine ? Math.round((bpm + amount) * 10) / 10 : Math.round(bpm + amount), SLOWEST, FASTEST) }));
		add("beats", 0.05, `Type a number from 1 to ${MOST_BEATS}, or a time signature such as 3/4`, (text) => parseSignature(text, this.project.state, false),
			({ beats }, amount) => ({ beats: limit(Math.round(beats + amount), 1, MOST_BEATS) }));
		add("beatUnit", 0.05, `Type ${BEAT_UNITS.slice(0, -1).join(", ")} or ${BEAT_UNITS[BEAT_UNITS.length - 1]}, or a time signature such as 3/4`, (text) => parseSignature(text, this.project.state, true),
			({ beatUnit }, amount) => ({ beatUnit: BEAT_UNITS[limit(Math.round(BEAT_UNITS.indexOf(beatUnit) + amount), 0, BEAT_UNITS.length - 1)] }));
	}
}
