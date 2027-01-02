// The Piano panel shares the visible time range with the tracks. Notes.js finds the notes and NoteEditing.js changes them.

import { uiBounds, uiY } from "./UiScale.js";
import { clipEnd, findById, fromRecordingTime, getRangeTracks, getSourceEnd, TRACK_COLORS, toRecordingTime } from "./Clips.js";
import { gainFromDecibels, isSilenced } from "./Engine.js";
import { NoteEditing } from "./NoteEditing.js";
import { touches } from "./ClipJoins.js";
import { canJoin, getBoundaryStep, isJoined } from "./Neighbours.js";
import { PADDING } from "../psola/VoiceRegions.js";
import { attachSounds, noteSpan, createMove, createShift, findChange, findNotes, findUnpitched, getMedian, getPitchBetween, getRatio, toNumber } from "./Notes.js";
import { getElement } from "./Page.js";
import { PianoKeys } from "./PianoKeys.js";
import { Spinners } from "./Spinners.js";
import { DOT_SPACING, setSize } from "./ClipDrawing.js";
import { findFirstLabel } from "./Transcripts.js";
import { Rows } from "./Tunings.js";
import { loadSetting, saveSetting } from "./Storage.js";

const KEY = "phomeme-piano-roll"; // Where the browser remembers it
const USUAL_ROW = 16; // Pixels for each semitone
const [SMALLEST_ROW, TALLEST_ROW] = [6, 48];
const MOST_ZOOM = 8; // How many times taller than that it can be for tunings with more steps
const THINNEST_LINES = 3; // Pixels in each row, before the lines between them would hide the rows
const [LOWEST, HIGHEST] = [12, 143]; // C0 to B10
const SPINNER_ROOM = 22; // Pixels a gap needs before it has a spinner
const USUAL_MIDDLE = 54; // F#3, around where voices are. It starts here, until there are notes to scroll to
const WIDEST_KEYS = 104; // Pixels. The name of the track is beside them if there's more room
const BLACK_LENGTH = 0.63; // Of a white key
const KEYS_MARGIN = 3; // Semitones past the screen, so white keys know about the black ones beside them
const HELD_COLOR = "#62b3ff"; // The same as --accent in theme.css
const SMALLEST_NAME = 12; // Pixels in a key for its name to fit
const MARGIN = 1; // Seconds to search on each side of the screen, as notes can change until all of them is known
const LOUDNESS_WINDOW = 0.016; // Seconds, or the outlines of notes would follow every wave
const LOUDNESS_STEPS = 5;
const TALLEST_NOTE = 1.5; // Rows from the middle of the loudest notes to their edge
const THINNEST_NOTE = 2; // Pixels, the same way
const QUIETEST = 0.004; // Draw quiet attachments as a thin dashed line
const TAPER = 5; // Pixels, so notes which touch look separate
const LONGEST_PIXEL = 0.015; // Seconds in each pixel, before the pitch line would hide the notes
const LINE_THICKNESS = 1.25;
const SELECTED_LIGHTNESS = 0.35; // How much white is mixed into selected notes. Much more would hide the pitch line
const MOST_KNOWN = 50; // Ways of dividing the same recording to remember, as clips can split and join notes differently
const NO_LABELS = []; // Always the same one, as getNotes only remembers notes for the same labels
const TEXT_GAP = 8; // Pixels from a note to the middle of its text

const GHOST_COLOR = "#9aa5ad";
const GHOST_STRENGTH = 0.3;
const OTHER_STRENGTH = 0.6; // Of other selected tracks, behind the one in front
const FIT_MARGIN = 2.5; // Semitones above and below the notes Auto-Fit shows, so they aren't cut off
const FIT_SPAN = 12; // The fewest semitones it shows, or a single note would fill the screen
const FIT_TIME = 120; // Milliseconds to cover most of the distance
const BUTTONS_ROOM = 66; // Pixels beside the keys for the buttons
const CUT_REACH = 1; // Pixels from a note to the edge of its clip, if it's cut there
const LEAST_HEARD = 1e-6; // Seconds of a note inside its clip, or rounding could leave notes which were cut off
const LEAST_COVERED = 0.02; // Seconds of a note a range has to cover. Words end at the closest peak, so selecting one can reach slightly into the next

export class PianoRoll {
	constructor(studio) {
		this.studio = studio;
		const { view, docking } = studio;
		for (const id of ["pianoRoll", "pianoRows", "pianoWindow", "pianoKeys", "pianoNotes", "pianoButtons"]) {
			this[id] = getElement(id);
		}
		// Drawing and hit testing use the same time conversions, even if docked at different widths.
		// Keep the shared timeline state live, but measure seconds per pixel on this canvas.
		this.view = Object.create(view, {
			width: { get: () => Math.max(1, this.pianoNotes.clientWidth) },
			zoom: { get: () => view.zoom * this.timeScale },
			queueDraw: { value: () => view.queueDraw() },
			getTicks: { value: () => view.getTicks() },
			snapLine: { get: () => view.snapLine, set: (line) => { view.snapLine = line; } }
		});
		this.timeScale = 1;
		this.rowHeight = USUAL_ROW;
		this.showsGhosts = true; // The notes of other tracks and those which aren't in the selected clips or range, which can only be looked at
		this.known = new WeakMap(); // Notes by the pieces of a pitch line they're from, which are replaced whenever they change
		this.place = null; // The tab and track which it last scrolled to
		this.hasScrolled = false;
		this.fitsNotes = true; // Auto-Fit
		this.fitted = null; // What Auto-Fit last saw, see updateFit
		this.fitGlide = null; // While it's moving: { top, bottom, target, time, scrollTop, rowHeight }
		const { docked, isShown, rowHeight, showsGhosts, fitsNotes } = loadSetting(KEY) || {};
		if (Number.isFinite(rowHeight)) this.rowHeight = Math.max(SMALLEST_ROW, Math.min(TALLEST_ROW * MOST_ZOOM, rowHeight));

		this.fitsNotes = fitsNotes !== false;
		this.showsGhosts = showsGhosts !== false;
		this.spinners = new Spinners(this.pianoNotes);
		view.onDraw = () => this.draw();
		// Older layouts kept the piano inside Timeline. Keep the user's other panel positions.
		if (!docked) {
			if (isShown === false && docking.isOpen("piano")) docking.close("piano");
			else if (isShown !== false && !docking.isOpen("piano")) docking.open("piano");
			this.save();
		}
		this.pianoRoll.addEventListener("scroll", () => this.view.queueDraw());
		this.pianoKeys.addEventListener("wheel", (e) => this.turnWheel(e), { passive: false });
		this.pianoRoll.addEventListener("wheel", (e) => studio.input.turnWheel(e, this.pianoRoll, this.pianoNotes), { passive: false });
		getElement("ghostNotes").addEventListener("click", () => this.setGhosts(!this.showsGhosts));
		getElement("autoFit").addEventListener("click", () => this.setFitting(!this.fitsNotes));
		this.showButtons();
		this.editing = new NoteEditing(this);
		this.keys = new PianoKeys(this);
		new ResizeObserver(() => view.queueDraw()).observe(this.pianoRoll);
		docking.onRender(() => {
			if (!docking.isVisible("piano")) {
				this.editing.cancel();
				this.editing.hover = null;
				this.keys.release();
				if (studio.area === "notes") studio.setArea("clips");
			}
			view.queueDraw();
		});
	}

	get isShown() {
		return this.studio.docking.isOpen("piano");
	}

	toggle() {
		const { docking } = this.studio;
		if (this.isShown) docking.close("piano");
		else docking.open("piano");
	}

	reset() {
		this.rowHeight = USUAL_ROW;
		this.showsGhosts = true;
		this.fitsNotes = true;
		this.fitted = null;
		this.showButtons();
		this.place = null;
		this.save();
		this.view.queueDraw();
	}

	save() {
		saveSetting(KEY, { docked: true, rowHeight: this.rowHeight, showsGhosts: this.showsGhosts, fitsNotes: this.fitsNotes });
	}

	/* Which tracks it shows */

	setGhosts(showsGhosts) {
		this.showsGhosts = showsGhosts;
		this.showButtons();
		this.view.queueDraw();
		this.save();
	}

	showButtons() {
		getElement("ghostNotes").setAttribute("aria-pressed", this.showsGhosts);
		getElement("autoFit").setAttribute("aria-pressed", this.fitsNotes);
	}

	// The selected range of time, or null. Notes it doesn't cover are ghosts, or hidden without those
	get range() {
		return this.view.isRangeActive ? this.view.range : null;
	}

	// What decides which notes are ghosts, or null if none are. That's { range } for a selected range of time, or else { clips } with the IDs of the selected clips.
	// Clips without any sound don't count, or selecting a video would leave nothing
	get focus() {
		const { range, view: { selection, project } } = this;
		if (range) return { range: range };
		const hasSound = selection.size > 0 && project.state.clips.some((clip) => selection.has(clip.id) && this.getFile(clip));
		return hasSound ? { clips: selection } : null;
	}

	// If any of a note is inside its clip
	isHeard(clip, { start, end }) {
		return end > clip.offset + LEAST_HEARD && start < getSourceEnd(clip) - LEAST_HEARD;
	}

	// If a note isn't a ghost. A range has to cover any of it which can be heard, and then the rest of that note is shown too
	isCovered(clip, { start, end }, focus) {
		if (!focus) return true;
		const { range, clips } = focus;
		if (clips) return clips.has(clip.id);
		const [from, to] = [start, end].map((time) => fromRecordingTime(clip, time)).sort((a, b) => a - b);
		const [first, last] = [Math.max(from, clip.start), Math.min(to, clipEnd(clip))];
		const covered = Math.min(last, range.end) - Math.max(first, range.start);
		return covered > 0 && covered >= Math.min(LEAST_COVERED, (last - first) / 2, (range.end - range.start) / 2);
	}

	// Puts muted tracks behind the rest, including those silenced by solo, as their notes are greyed out. Takes a list from front to back
	sortSilenced(list, getTrack = (track) => track) {
		const { state } = this.view.project;
		return list.sort((a, b) => isSilenced(state, getTrack(a)) - isSilenced(state, getTrack(b)));
	}

	// The tracks whose notes can be changed, with the one in front first. That's the selected track unless it's silenced, then every track in the range, or with a selected clip. Selected notes also keep theirs when one on another track is pressed
	get editable() {
		const { state } = this.view.project;
		const ids = new Set(this.range ? getRangeTracks(state, this.range) : state.clips.filter(({ id }) => this.view.selection.has(id)).map(({ track }) => track));
		for (const id of this.editing.heldTracks) ids.add(id);
		return this.sortSilenced([this.track, ...state.tracks.filter((track) => track !== this.track && ids.has(track.id)).reverse()].filter(Boolean));
	}

	// The other tracks, which are only to look at
	get ghosts() {
		if (!this.showsGhosts) return [];
		const { editable } = this;
		return this.view.project.state.tracks.filter((track) => !editable.includes(track));
	}

	// Which note is at a point, as { clip, note }, or null. Ghosts don't count, and it's the one drawn in front
	findNote(x, y) {
		for (const { clip, left, right, notes } of this.editable.flatMap((track) => this.getShown(track).reverse())) {
			if (x < left || x > right) continue;
			const note = notes.find(({ from, to, pitch }) => x >= from && x <= to && Math.abs(y - this.toY(toNumber(pitch))) <= this.noteHeight);
			if (note) return { clip: clip, note: note };
		}
		return null;
	}

	/* Moving up and down */

	get limits() {
		return { lowest: LOWEST, highest: HIGHEST };
	}

	// The rows of the session's tuning
	get tuning() {
		const { tuning } = this.view.project.state;
		if (!this.rows || this.rows.tuning !== tuning) this.rows = { tuning: tuning, rows: new Rows(tuning) };
		return this.rows.rows;
	}

	// Notes are smaller if the rows are closer together than semitones, or they'd cover several
	get noteHeight() {
		return this.rowHeight * Math.min(1, this.tuning.average);
	}

	// The middle of a note on screen. Notes can be between rows
	toY(number) {
		return (HIGHEST + 0.5 - number) * this.rowHeight - this.pianoRoll.scrollTop;
	}

	toNumber(y) {
		return HIGHEST + 0.5 - (y + this.pianoRoll.scrollTop) / this.rowHeight;
	}

	setRowHeight(height, y = this.pianoRoll.clientHeight / 2) {
		const number = this.toNumber(y);
		const zoom = Math.max(1, Math.min(MOST_ZOOM, 1 / this.tuning.average));
		this.rowHeight = Math.max(SMALLEST_ROW, Math.min(TALLEST_ROW * zoom, height));
		this.pianoRows.style.height = `${this.fullHeight}px`; // Or it might not scroll far enough
		this.pianoRoll.scrollTop += this.toY(number) - y;
		this.view.queueDraw();
		this.save();
	}

	get fullHeight() {
		return (HIGHEST - LOWEST + 1) * this.rowHeight;
	}

	// Over the keys, Ctrl changes their height. Anything else is the same as over the track list
	turnWheel(e) {
		if (!e.ctrlKey && !e.metaKey) return;
		e.preventDefault();
		this.zoomRows(e);
	}

	// Keeps what's under the mouse in place
	zoomRows(e) {
		this.setRowHeight(this.rowHeight * Math.exp(-(e.deltaY || e.deltaX) * 0.002), uiY(e) - uiBounds(this.pianoKeys).top);
	}

	/* Auto-Fit, which moves up and down and changes the height of the rows so every note on screen fits, including ghosts */

	// Turning it off leaves everything where it is
	setFitting(fitsNotes) {
		this.fitsNotes = fitsNotes;
		this.fitted = null;
		this.fitGlide = null;
		this.showButtons();
		this.view.queueDraw();
		this.save();
	}

	// The pitches at the top and bottom of the screen which fit some notes
	getFit(low, high) {
		const height = this.pianoRoll.clientHeight;
		const wanted = Math.max(FIT_SPAN, high - low + FIT_MARGIN * 2);
		const span = Math.max(height / TALLEST_ROW, Math.min(height / SMALLEST_ROW, HIGHEST - LOWEST + 1, wanted));
		const top = Math.max(LOWEST - 0.5 + span, Math.min(HIGHEST + 0.5, (low + high + span) / 2));
		return { top: top, bottom: top - span };
	}

	// Gets everything on screen, including ghosts if they're shown. It only fits them again once something else is on screen, so scrolling up or down by hand
	// stays until then. Edits only count if a note no longer fits, or everything would move after each one
	updateFit(items, now = performance.now()) {
		if (!this.fitsNotes) return;
		const { view } = this;
		if (view.project.isChanging || this.editing.drag) {
			if (this.fitGlide) this.fitGlide.time = now;
			return;
		}
		const numbers = items.flatMap(({ notes }) => notes.map(({ pitch }) => toNumber(pitch)));
		const [low, high] = numbers.reduce(([low, high], number) => [Math.min(low, number), Math.max(high, number)], [Infinity, -Infinity]);
		const last = this.fitted;
		const tab = this.studio.tabs.current;
		// Pressing a note can select another track, which isn't a reason to move
		const place = [view.scroll, view.zoom, view.width, this.pianoRoll.clientHeight, this.showsGhosts, ...this.editable.map(({ id }) => id).sort((a, b) => a - b)].join();
		const { state } = view.project;
		this.fitted = { tab, place, state, low, high };
		if (numbers.length === 0) {
			this.fitGlide = null;
			return;
		}
		const isNew = !last || last.tab !== tab || last.place !== place || last.low > last.high;
		const hasChanged = isNew || last.low !== low || last.high !== high;
		const fits = high + 0.5 <= this.toNumber(0) && low - 0.5 >= this.toNumber(this.pianoRoll.clientHeight);
		// More of the pitch can be found without anything being edited
		if (isNew || (hasChanged && (last.state === state || !fits))) {
			const from = this.isFitGliding ? this.fitGlide : { top: this.toNumber(0), bottom: this.toNumber(this.pianoRoll.clientHeight), time: now };
			this.fitGlide = { ...from, target: this.getFit(low, high), scrollTop: this.pianoRoll.scrollTop, rowHeight: this.rowHeight };
			if (!last || last.tab !== tab) this.fitGlide.time = -Infinity; // Nothing to glide from
		}
		this.stepFit(now);
	}

	// Moving up or down by hand stops it
	get isFitGliding() {
		return this.fitGlide !== null && this.fitGlide.scrollTop === this.pianoRoll.scrollTop && this.fitGlide.rowHeight === this.rowHeight;
	}

	stepFit(now) {
		if (!this.isFitGliding) this.fitGlide = null;
		const glide = this.fitGlide;
		if (!glide) return;
		const height = this.pianoRoll.clientHeight;
		const { target } = glide;
		const progress = 1 - Math.exp(-Math.max(0, now - glide.time) / FIT_TIME);
		glide.time = now;
		for (const side of ["top", "bottom"]) glide[side] += (target[side] - glide[side]) * progress;
		const isFinished = ["top", "bottom"].every((side) => Math.abs(target[side] - glide[side]) * height < (target.top - target.bottom) / 2); // Half a pixel
		const { top, bottom } = isFinished ? target : glide;
		this.rowHeight = height / (top - bottom);
		this.pianoRows.style.height = `${this.fullHeight}px`; // Or it might not scroll far enough
		this.pianoRoll.scrollTop = (HIGHEST + 0.5 - top) * this.rowHeight;
		// It can be rounded
		Object.assign(glide, { scrollTop: this.pianoRoll.scrollTop, rowHeight: this.rowHeight });
		if (isFinished) this.fitGlide = null;
		else this.view.queueDraw();
	}

	// Scrolls to some notes, unless any can already be seen
	reveal(pitches, isForced = false) {
		const numbers = pitches.map(toNumber);
		const height = this.pianoRoll.clientHeight;
		if (!isForced && numbers.some((number) => this.toY(number) > 0 && this.toY(number) < height)) return;
		this.pianoRoll.scrollTop += this.toY(getMedian(numbers)) - height / 2;
	}

	getMenu(e) {
		if (e.target === this.pianoNotes) {
			const items = this.editing.getMenuItems(e);
			if (items) return items;
		}
		const keys = e.target === this.pianoKeys;
		const reset = { label: "Reset key height", disabled: this.rowHeight === USUAL_ROW, action: () => this.setRowHeight(USUAL_ROW) };
		const shown = this.getPitches();
		return [
			...(keys ? [reset, null] : []),
			this.studio.getItem("paste"),
			this.editing.getSelectAllItem(),
			null,
			this.studio.getItem("ghostNotes"),
			this.studio.getItem("autoFit"),
			this.studio.getItem("tuning"),
			null,
			...(!keys ? [reset] : []),
			{ label: "Scroll to notes", disabled: shown.length === 0, action: () => this.reveal(shown, true) },
			this.studio.getItem("fit"),
			null,
			this.studio.getItem("pianoRoll", { label: "Hide piano roll", checked: undefined })
		];
	}

	/* Notes */

	get track() {
		return this.view.blankRow === null ? findById(this.view.project.state.tracks, this.view.activeTrack) : null;
	}

	// The words of a clip, which its notes are cut at
	getLabels(clip) {
		const { transcript } = this.view.getFiles(clip);
		const file = transcript && this.studio.library.get(transcript);
		return file && file.tiers && file.tiers.length > 0 ? file.tiers[0].labels : NO_LABELS;
	}

	// Everything known so far about a recording, as { notes, unpitched } in its own time
	getNotes(file, labels, edges, corrections) {
		const { pieces } = this.studio.library.pitchLines.getLine(file);
		if (!this.known.has(pieces)) this.known.set(pieces, new Map());
		const known = this.known.get(pieces);
		const key = edges || corrections ? JSON.stringify([edges, corrections]) : "";
		const last = known.get(key);
		if (last && last.labels === labels) return last;
		if (known.size >= MOST_KNOWN) known.clear();
		const boundaries = [...new Set(labels.flatMap(({ start, end }) => [start, end]))].sort((a, b) => a - b);
		const found = pieces.map(({ times, pitches, start, end, silence, bursts }, piece) => {
			const notes = findNotes(times, pitches, boundaries, edges).map((note) => ({ ...note, piece: piece }));
			const unpitched = findUnpitched(notes, start, end, labels, silence, corrections, bursts);
			attachSounds(notes, unpitched, silence, corrections);
			return { notes, unpitched };
		});
		const all = { labels: labels, notes: found.flatMap(({ notes }) => notes), unpitched: found.flatMap(({ unpitched }) => unpitched) };
		known.set(key, all);
		return all;
	}

	// The recording of a clip, or null if it has no sound
	getFile(clip) {
		const { audio } = this.view.getFiles(clip);
		return audio && !this.view.isClipMissing("audio", clip) ? this.studio.library.get(audio) : null;
	}

	// All the notes in the recording of a clip, even those which were trimmed off
	getClipNotes(clip) {
		return this.getNotes(this.getFile(clip), this.getLabels(clip), clip.noteEdges, clip.soundEdges).notes;
	}

	// Keeps some notes of a clip at the same height until the drag is finished, given as a list of { start, end, pitch }. Every update of a drag makes new clips, so this has to be
	// called by each one
	hold(clip, notes) {
		if (!this.held) this.held = new WeakMap();
		this.held.set(clip, notes);
	}

	// The recorded pitch of the part of a note which a clip plays, so its box stays close to the line. It's the whole note's if none of it is cut off or it can't be heard.
	// While something is being dragged it's from before that, or the box would go up and down along the line
	getInsidePitch(clip, note) {
		if (!this.isHeard(clip, note)) return note.pitch;
		const { before } = this.view.project;
		const shown = before ? this.findBefore(before, clip, note) : clip;
		if (!shown) return note.pitch;
		const { offset, noteEdges } = shown;
		const [start, end] = [Math.max(note.start, offset), Math.min(note.end, getSourceEnd(shown))];
		if (start === note.start && end === note.end) return note.pitch;
		const { times, pitches } = this.studio.library.pitchLines.getLine(this.getFile(clip)).pieces[note.piece];
		return getPitchBetween(times, pitches, noteEdges && noteEdges.slides, start, end);
	}

	// The clip which played a note before the drag. Dragging can split or copy clips, which then have new IDs. Undefined if the drag revealed it
	findBefore(before, clip, note) {
		const couldBe = before.clips.filter((other) => other.group === clip.group && this.isHeard(other, note));
		const overlap = (other) => Math.min(getSourceEnd(other), getSourceEnd(clip)) - Math.max(other.offset, clip.offset);
		return couldBe.find(({ id }) => id === clip.id) || couldBe.sort((a, b) => overlap(b) - overlap(a))[0];
	}

	// Gives notes the pitch they have in a clip, and the center it was worked out from, which is in the recording. They also get their index out of all those in the recording, and how they were changed.
	// Anything the filter leaves out is skipped before the slow part, as a clip usually only plays a few of the notes in its recording
	addShifts(clip, list, filter = () => true) {
		if (!this.view.project.isChanging) this.held = null;
		const held = this.held && this.held.get(clip) || [];
		return list.flatMap((note, index) => {
			if (!filter(note)) return [];
			const soundOnly = !this.isHeard(clip, note);
			const owner = soundOnly && this.isHeard(clip, noteSpan(note)) && this.editing.edges && this.editing.edges.family(clip, note).find((part) => this.isHeard(part.clip, note))?.clip;
			const source = owner || clip;
			const change = findChange(source.notes, note.middle ?? (note.start + note.end) / 2) || { shift: 1 };
			const { drift = 1 } = change;
			const center = this.getInsidePitch(source, note);
			const shift = getRatio(change, center); // It's different from what's stored if it was part of a longer note when its drift changed
			const middle = note.middle ?? (note.start + note.end) / 2;
			const still = held.find(({ start, end }) => middle >= start && middle <= end);
			return { ...note, soundOnly, owner, index: index, shift: shift, drift: drift, center: center, pitch: still ? still.pitch : center * (source.pitch ?? 1) * shift };
		});
	}

	// The notes of a clip which can be heard and aren't ghosts
	getHeardNotes(clip) {
		const { focus } = this;
		if (!this.getFile(clip)) return [];
		return this.addShifts(clip, this.getClipNotes(clip), (note) => this.isHeard(clip, noteSpan(note)) && this.isCovered(clip, noteSpan(note), focus));
	}

	// Every note of a track which can be heard and isn't a ghost, even off screen, as a list of { clip, note }
	getAllNotes(track) {
		return this.view.project.state.clips.filter((clip) => clip.track === track.id).flatMap((clip) => this.getHeardNotes(clip).map((note) => ({ clip: clip, note: note })));
	}

	// For scrolling to. Ghosts don't matter, and the others only do if the selected track has nothing here
	getPitches() {
		const get = (tracks) => tracks.flatMap((track) => this.getShown(track)).flatMap(({ notes }) => notes.map(({ pitch }) => pitch));
		const isEmpty = !this.track || this.getShown(this.track).length === 0;
		return get(isEmpty ? this.editable : [this.track]);
	}

	// What's on screen from a track, as a list of { clip, file, labels, left, right, notes, outside }. The notes outside the focus are separate. Each note also has { from, to } in pixels, which can be outside of
	// its clip if it was trimmed, and what addShifts gives it
	getShown(track = this.track, focus = this.focus) {
		const { view } = this;
		if (!track) return [];
		const shown = [];
		for (const clip of view.project.state.clips) {
			const left = Math.max(0, view.toX(clip.start));
			const right = Math.min(view.width, view.toX(clipEnd(clip)));
			const file = clip.track === track.id && right > left && this.getFile(clip);
			if (!file) continue;
			const labels = this.getLabels(clip);
			const { notes } = this.getNotes(file, labels, clip.noteEdges, clip.soundEdges);
			const pixels = ({ start, end }) => {
				const [from, to] = [start, end].map((time) => view.toX(fromRecordingTime(clip, time))).sort((a, b) => a - b);
				return { from, to };
			};
			const placed = this.addShifts(clip, notes, (note) => this.isHeard(clip, noteSpan(note))).map((note) => {
				const sections = note.sections.map((part) => ({ ...part, ...pixels(part) }));
				return { ...note, ...pixels(noteSpan(note)), sections };
			}).filter((note) => note.to > left && note.from < right);
			const isInside = (note) => this.isCovered(clip, noteSpan(note), focus);
			shown.push({ clip, file, labels, left, right, notes: placed.filter(isInside), outside: placed.filter((note) => !isInside(note)) });
		}
		return shown;
	}

	// Everything to draw, as a list of { track, items, isGhost } from front to back. The items are from getShown
	getLayers() {
		const tracks = this.editable.map((track) => ({ track: track, items: this.getShown(track), isGhost: false }));
		const outside = this.showsGhosts && this.focus ? tracks.map(({ track, items }) => ({ track: track, items: items.map((item) => ({ ...item, notes: item.outside })), isGhost: true })) : [];
		// What's selected has nothing to do with the other tracks
		const others = this.ghosts.map((track) => ({ track: track, items: this.getShown(track, null), isGhost: true }));
		return [...tracks, ...this.sortSilenced([...outside, ...others], ({ track }) => track)];
	}

	/* Drawing */

	// Searches the rest of every clip which can be changed. The first note moved in a clip needs the pitch of all of it, which is slow for long ones
	searchAhead() {
		const tracks = new Set(this.editable.map(({ id }) => id));
		for (const clip of this.view.project.state.clips) {
			const file = tracks.has(clip.track) && this.getFile(clip);
			if (file) this.view.library.pitchLines.prepare(file, clip.offset - PADDING, getSourceEnd(clip) + PADDING);
		}
	}

	// The view calls this whenever it draws
	draw() {
		this.editing.checkTab();
		this.editing.edges.searchSlide();
		if (!this.pianoRoll.clientHeight) return;
		this.timeScale = this.studio.view.width / this.view.width;
		this.pianoRows.style.height = `${this.fullHeight}px`;
		this.pianoWindow.style.height = `${this.pianoRoll.clientHeight}px`;
		if (!this.hasScrolled) this.pianoRoll.scrollTop += this.toY(USUAL_MIDDLE) - this.pianoRoll.clientHeight / 2;
		this.hasScrolled = true;
		const { view, track } = this;
		// What's in front is searched first, but drawn last
		const layers = this.getLayers();
		for (const { items } of layers) items.forEach((item) => this.search(item));
		const { places, bands } = this.getLoading(layers);
		this.spinners.show(places, bands);
		this.searchAhead();
		const tab = this.studio.tabs.current;
		if (!(this.place && this.place.tab === tab && this.place.track === view.activeTrack)) {
			const pitches = this.getPitches();
			if (pitches.length > 0) {
				this.place = { tab: tab, track: view.activeTrack };
				if (!this.fitsNotes) this.reveal(pitches);
			}
		}
		this.updateFit(layers.flatMap(({ items }) => items));
		this.drawKeys(track);
		const { context, width, height } = setSize(this.pianoNotes);
		this.drawRows(context, width, height);
		if (view.countsBeats) view.drawBands(context, width, height);
		view.drawGrid(context, view.getTicks(), width, height);
		for (const { track: shownTrack, items, isGhost } of layers.reverse()) {
			const strength = isGhost ? GHOST_STRENGTH : shownTrack === track ? 1 : OTHER_STRENGTH;
			context.globalAlpha = strength * (isSilenced(view.project.state, shownTrack) ? 0.4 : 1);
			for (const item of items) this.drawClip(context, item, isGhost ? GHOST_COLOR : TRACK_COLORS[shownTrack.color].color, isGhost);
			if (!isGhost) for (const { x, notes, joined } of this.findClipCuts(items)) this.drawCut(context, x, notes.map(({ note }) => note), joined);
		}
		context.globalAlpha = 1;
		this.editing.glides.draw(context);
		this.editing.edges.draw(context);
		this.editing.splitting.draw(context);
		this.editing.drawBox(context);
	}

	// The rows on screen, from the top. The margin is how many semitones to include past the edges
	getRows(margin = 0) {
		const { tuning } = this;
		const clamp = (number) => Math.max(LOWEST - 0.5, Math.min(HIGHEST + 0.5, number));
		const [high, low] = [this.toNumber(0) + margin, this.toNumber(this.pianoRoll.clientHeight) - margin].map(clamp);
		const rows = [];
		for (let index = tuning.find(high); index >= tuning.find(low); index--) {
			const [below, above] = tuning.getEdges(index).map(clamp);
			if (above - below < 1e-6) continue;
			// Whole pixels, or there would be faint lines between them
			const [y, end] = [above, below].map((edge) => Math.round(this.toY(edge)));
			rows.push({ index: index, number: tuning.getNumber(index), isBlack: tuning.isBlack(index), isMarked: tuning.isMarked(index), y: y, height: end - y });
		}
		return rows;
	}

	drawRows(context, width, height) {
		context.fillStyle = "#07090c";
		context.fillRect(0, 0, width, height);
		for (const { isBlack, isMarked, y, height } of this.getRows()) {
			context.fillStyle = isBlack ? "#10151a" : "#192027";
			context.fillRect(0, y, width, height);
			if (height < THINNEST_LINES && !isMarked) continue;
			context.fillStyle = isMarked ? "#3b464f" : "#0c1014"; // Below each C, so octaves stand out
			context.fillRect(0, y + height - 1, width, 1);
		}
	}

	// How far down each line between two white keys is, from the top. They're halfway behind any black keys between them
	getKeyLines(rows) {
		const lines = [];
		let last = null; // The white key above
		for (const row of rows) {
			if (row.isBlack) continue;
			if (last) lines.push(row.y === last.y + last.height ? row.y - 1 : Math.floor((last.y + last.height + row.y) / 2));
			last = row;
		}
		return lines;
	}

	// Where the keys are across their canvas, which also has the name of the track. The black ones are shorter
	getKeyArea(width) {
		const length = Math.min(WIDEST_KEYS, width);
		return { left: width - length, length: length, blackLength: Math.round(length * BLACK_LENGTH) };
	}

	// The row of the key at a point, or null if it's beside them. White keys reach behind the black ones, so they can be taller than their row
	findKey(x, y) {
		const { left, length, blackLength } = this.getKeyArea(this.pianoKeys.clientWidth);
		if (x < left || x >= left + length) return null;
		const rows = this.getRows(KEYS_MARGIN);
		const black = x < left + blackLength && rows.find((row) => row.isBlack && y >= row.y && y < row.y + row.height);
		if (black) return black;
		const above = this.getKeyLines(rows).filter((line) => y >= line + 1).length;
		return rows.filter(({ isBlack }) => !isBlack)[above] ?? null;
	}

	// Flat boxes like FL Studio's. White keys meet halfway behind the black ones, and every C is darker and has its name
	drawKeys(track) {
		const { context, width, height } = setSize(this.pianoKeys);
		const { left, length, blackLength } = this.getKeyArea(width);
		const { held } = this.keys;
		context.fillStyle = "#14181d";
		context.fillRect(0, 0, width, height);
		this.pianoButtons.hidden = left < BUTTONS_ROOM;
		if (track) {
			context.fillStyle = TRACK_COLORS[track.color].color;
			context.fillRect(0, 0, Math.min(6, left), height);
			context.fillStyle = "#b1bcc5";
			if (left > 30) context.fillText(this.view.fitText(context, track.name, left - 24), 16, this.pianoButtons.hidden ? 14 : 44);
		}
		const rows = this.getRows(KEYS_MARGIN);
		const lines = this.getKeyLines(rows);
		context.fillStyle = "#e3e7ea";
		context.fillRect(left, 0, length, height);
		// Each C starts at the line halfway behind the black key above it
		const names = rows.filter(({ isMarked }) => isMarked).map(({ index, y, height }) => {
			const above = lines.findLast((line) => line < y + height - 1) ?? y - 1;
			return { index: index, top: above + 1, bottom: lines.find((line) => line >= y + height - 1) ?? y + height };
		});
		context.fillStyle = "#bfc7cd";
		for (const { top, bottom } of names) context.fillRect(left, top, length, bottom - top);
		const heldWhite = rows.filter(({ isBlack }) => !isBlack).findIndex(({ index }) => index === held);
		if (heldWhite !== -1) {
			const top = heldWhite === 0 ? 0 : lines[heldWhite - 1] + 1;
			context.fillStyle = HELD_COLOR;
			context.fillRect(left, top, length, (lines[heldWhite] ?? height) - top);
		}
		context.fillStyle = "#c9d0d5";
		for (const y of lines) context.fillRect(left, y, length, 1);
		rows.forEach(({ index, isBlack, y, height }, i) => {
			if (!isBlack) return;
			context.fillStyle = index === held ? HELD_COLOR : "#242a30";
			context.fillRect(left, y, blackLength, height);
			// Other tunings can have several black keys in a row
			if (!(rows[i + 1] && rows[i + 1].isBlack) || height < THINNEST_LINES) return;
			context.fillStyle = "#48525b";
			context.fillRect(left, y + height - 1, blackLength, 1);
		});
		context.fillStyle = "#3c464e";
		context.textAlign = "right";
		for (const { index, top, bottom } of names) {
			if (bottom - top >= SMALLEST_NAME) context.fillText(this.tuning.getName(index), width - 9, (top + bottom) / 2 + 1);
		}
		context.textAlign = "left";
	}

	// The part of its recording which a clip has on screen
	getTimes({ clip, left, right }) {
		return [left, right].map((x) => toRecordingTime(clip, this.view.toTime(x))).sort((a, b) => a - b);
	}

	// Asks for the pitch of anything which isn't known yet
	search(item) {
		const [start, end] = this.getTimes(item);
		this.view.library.pitchLines.find(item.file, start - MARGIN, end + MARGIN);
	}

	// What to grey out because its notes aren't known yet, and where its spinners go, for Spinners.js. That's while a recording is downloaded or decoded, then while
	// its pitch is found. Only for what's on screen, as searching ahead can take minutes, and not for ghosts, as this would cover the notes in front.
	// Clips have one spinner each, in their biggest gap. Those on other tracks are at other heights, so they never overlap
	getLoading(layers) {
		const [places, bands] = [[], []];
		const shown = layers.filter(({ isGhost }) => !isGhost);
		shown.forEach(({ items }, row) => {
			for (const item of items) {
				const { clip, file, left, right } = item;
				const gaps = this.view.library.pitchLines.getGaps(file, ...this.getTimes(item)).filter((gap) => this.isCovered(clip, gap, this.focus)).map(({ start, end }, i) => {
					const [from, to] = [start, end].map((time) => this.view.toX(fromRecordingTime(clip, time))).sort((a, b) => a - b);
					return { key: `${clip.id} ${i}`, left: Math.max(left, from), right: Math.min(right, to) };
				});
				if (gaps.length === 0) continue;
				bands.push(...gaps);
				const biggest = gaps.reduce((best, gap) => gap.right - gap.left > best.right - best.left ? gap : best);
				if (biggest.right - biggest.left < SPINNER_ROOM) continue;
				places.push({ key: clip.id, x: (biggest.left + biggest.right) / 2, y: this.pianoRoll.clientHeight * (row + 0.5) / shown.length });
			}
		});
		return { places, bands };
	}

	// Ghosts are only shapes, or their lines and words would be in the way
	drawClip(context, item, color, isGhost) {
		const { view } = this;
		const { clip, file, labels, left, right, notes } = item;
		context.save();
		context.beginPath();
		context.rect(left, 0, right - left, this.pianoRoll.clientHeight);
		context.clip();
		const waves = view.getWaves(clip, left, right);
		const getLoudness = (x) => this.getLoudness(waves, x) * gainFromDecibels(clip.volume);
		context.fillStyle = color;
		const tops = notes.map((note) => this.drawBlob(context, note, left, right, getLoudness, !isGhost && this.editing.looksSelected(clip, note)));
		if (!isGhost && view.zoom <= LONGEST_PIXEL) {
			context.save();
			// The line is for the whole clip, but some of its notes can be ghosts
			context.beginPath();
			for (const { from, to } of this.focus ? notes : [{ from: left, to: right }]) context.rect(from, 0, to - from, this.pianoRoll.clientHeight);
			context.clip();
			this.drawPitch(context, clip, file, left, right);
			context.restore();
		}
		if (!isGhost) this.drawText(context, clip, notes, tops, labels);
		context.restore();
	}

	// Where clips touch at a note, whether joined or separate. Takes what getShown gives for a track, and returns a list of
	// { x, time, ids, notes, joined, canJoin, step }, with the IDs of both clips and the notes which reach the cut, as { clip, note }
	findClipCuts(items) {
		const cuts = [];
		for (const second of items) {
			const touching = items.filter((other) => touches(other.clip, second.clip));
			const first = touching.find((other) => isJoined(other.clip, second.clip)) || touching.at(-1);
			if (!first) continue;
			const x = this.view.toX(second.clip.start);
			const notes = [first, second].flatMap(({ clip, notes }) => notes.filter(({ from, to }) => from <= x + CUT_REACH && to >= x - CUT_REACH).map((note) => ({ clip: clip, note: note })));
			if (notes.length > 0) cuts.push({ step: getBoundaryStep(first.clip, second.clip), joined: isJoined(first.clip, second.clip), canJoin: canJoin(first.clip, second.clip), x: x, time: second.clip.start, ids: [first.clip.id, second.clip.id], notes: notes });
		}
		return cuts;
	}

	// The line goes through the dots on the clip's waveform. It has no outline, as the author asked
	drawPitch(context, clip, file, left, right) {
		// These are a clip, or what getSound gave for one
		const getPitch = (pitch, time, { notes, noteEdges, slides = noteEdges && noteEdges.slides, pitch: knob = 1 }) => {
			const moved = pitch * createMove(slides)(time);
			return moved * knob * createShift(notes)(time, moved);
		};
		context.beginPath();
		this.view.getHeardPitch(clip, file, left, right, getPitch).forEach(({ time, pitch, isStart }, i) => {
			context[i === 0 || isStart ? "moveTo" : "lineTo"](this.view.toX(time), this.toY(toNumber(pitch)));
		});
		context.lineJoin = "round";
		context.strokeStyle = "#ffffff";
		context.lineWidth = LINE_THICKNESS;
		context.stroke();
	}

	// A dotted line, like between clips which carry on from each other. Notes which were split without splitting the clip have none, as the author found it too busy, except while using the split tool. It reaches the notes on both sides if they were moved apart
	drawCut(context, x, notes, joined = true) {
		x = Math.round(x);
		const heights = notes.map(({ pitch }) => this.toY(toNumber(pitch)));
		const [top, bottom] = [Math.min(...heights) - this.noteHeight, Math.max(...heights) + this.noteHeight].map(Math.round);
		if (!joined) {
			context.fillStyle = "#07090c";
			context.fillRect(x, top, 1, bottom - top);
			return;
		}
		for (let y = top; y < bottom; y += DOT_SPACING * 2) {
			context.fillStyle = "#ffffff";
			context.fillRect(x, y, 1, Math.min(DOT_SPACING, bottom - y));
			context.fillStyle = "#07090c";
			context.fillRect(x, y + DOT_SPACING, 1, Math.max(0, Math.min(DOT_SPACING, bottom - y - DOT_SPACING)));
		}
	}

	// How loud a clip is around a pixel, before its volume
	getLoudness(waves, x) {
		const piece = waves.find(({ left, right }) => x + 0.5 >= left && x + 0.5 < right);
		if (!piece || !piece.wave.peaks) return 0;
		const { wave, getVolume = () => 1 } = piece;
		const time = this.view.toTime(x + 0.5);
		const reach = Math.max(LOUDNESS_WINDOW, this.view.zoom) / 2;
		// Once zoomed in, the average of several is smoother
		const steps = this.view.zoom < LOUDNESS_WINDOW / 2 ? LOUDNESS_STEPS : 1;
		let total = 0;
		for (let i = 0; i < steps; i++) {
			const middle = time + (i - (steps - 1) / 2) / steps * LOUDNESS_WINDOW;
			const [from, to] = [middle - reach, middle + reach].map((time) => wave.toSample(time)).sort((a, b) => a - b);
			wave.peaks.read(from, to);
			total += Math.max(wave.peaks.high, -wave.peaks.low);
		}
		return total / steps * getVolume(time);
	}

	// A note shaped by how loud it is. Returns how high it goes on screen
	drawBlob(context, { from, to, pitch, sections }, left, right, getLoudness, isSelected = false) {
		const y = this.toY(toNumber(pitch));
		const tallest = this.noteHeight * TALLEST_NOTE;
		if (y < -tallest || y > this.pianoRoll.clientHeight + tallest) return y;
		const taper = Math.min(TAPER, (to - from) / 3);
		const stripes = sections.filter((part) => part.striped && part.to > left && part.from < right);
		const [first, last] = [Math.max(left, from), Math.min(right, to)];
		const points = [];
		let most = 0;
		for (let x = Math.floor(first); x <= Math.ceil(last); x++) {
			const place = Math.max(first, Math.min(last, x));
			const loudness = getLoudness(Math.min(x, Math.ceil(right) - 1));
			// Quiet sounds would be too thin to see otherwise
			const striped = stripes.some((part) => place >= part.from && place <= part.to);
			let size = Math.max(THINNEST_NOTE, tallest * Math.sqrt(Math.min(1, loudness)));
			if (taper > 0) size *= Math.sqrt(Math.max(0, Math.min(1, (place - from) / taper, (to - place) / taper)));
			if (striped && loudness < QUIETEST) size = 1.5;
			most = Math.max(most, size);
			points.push([place, size]);
		}
		context.beginPath();
		for (const [x, size] of points) context.lineTo(x, y - size);
		for (const [x, size] of points.reverse()) context.lineTo(x, y + size);
		context.fill();
		if (isSelected) {
			context.save();
			context.globalAlpha *= SELECTED_LIGHTNESS;
			context.fillStyle = "#ffffff";
			context.fill();
			context.restore();
		}
		if (stripes.length) {
			context.save();
			context.clip();
			context.fillStyle = "rgba(7, 9, 12, 0.75)";
			for (const part of stripes) {
				const low = Math.round(Math.max(first, part.from));
				const high = Math.min(last, part.to);
				for (let x = low; x < high; x += 4) context.fillRect(x, y - tallest, Math.min(2, high - x), tallest * 2);
			}
			context.restore();
		}
		return y - most;
	}

	// What's being said, above the longest note of each word. It never goes past the sides of its word or clip, so words can't cover each other
	drawText(context, clip, notes, tops, labels) {
		const longest = new Map(); // The index of a note for each label
		notes.forEach(({ start, end, from, to }, i) => {
			const middle = (start + end) / 2;
			// Joined notes can have several words
			for (let j = findFirstLabel(labels, start); j < labels.length && labels[j].start < end; j++) {
				const label = labels[j];
				const center = (label.start + label.end) / 2;
				if (!(middle >= label.start && middle <= label.end) && !(center >= start && center <= end)) continue;
				const other = notes[longest.get(label)];
				if (!other || to - from > other.to - other.from) longest.set(label, i);
			}
		});
		context.fillStyle = "#f4f6f8";
		context.strokeStyle = "rgba(7, 9, 12, 0.8)"; // So it can be read over the pitch line
		context.lineWidth = 3;
		const words = new Map();
		for (const [label, i] of longest) words.set(i, [...(words.get(i) || []), label]);
		for (const [i, list] of words) {
			list.sort((a, b) => a.start - b.start);
			const text = list.map(({ label }) => label).join(" ");
			const width = context.measureText(text).width;
			const [from, to] = [list[0].start, list[list.length - 1].end].map((time) => fromRecordingTime(clip, time)).sort((a, b) => a - b);
			const [left, right] = [Math.max(from, clip.start), Math.min(to, clipEnd(clip))].map((time) => this.view.toX(time));
			if (width > right - left) continue;
			const x = Math.max(left, Math.min(right - width, (notes[i].from + notes[i].to - width) / 2));
			for (const draw of ["strokeText", "fillText"]) context[draw](text, x, tops[i] - TEXT_GAP);
		}
	}
}
