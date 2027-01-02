// Draws clips onto a canvas: their waveforms, images, words, phonemes, peaks and spectrograms. TimelineView.js and ClipStrip.js extend this, so
// clips look the same in both. It only knows about the clips it's given, and nothing about the page or the mouse

import { pixelRatio } from "./UiScale.js";
import { getWordKey } from "../mixing/Corpus.js";
import { clipEnd, findById, fromRecordingTime, getSourceEnd, getStretch, isShifted, removeExtension, toRecordingTime, TRACK_COLORS } from "./Clips.js";
import { getClipSound, getGains, getMix, getNaturalMiddle, USUAL_MATCH } from "./Crossfades.js";
import { gainFromDecibels, isSilenced } from "./Engine.js";
import { isLabelInside } from "./Labels.js";
import { getClipFiles, getLeadKind, KINDS } from "./Recordings.js";
import { getScaleLines, toHeight } from "../audio/Spectrum.js";
import { findFirst, findReach, LOWEST_PITCH, measurePitch } from "./PitchLines.js";
import { renderDefaults, windows } from "../psola/Psola.js";
import { findFirstLabel } from "./Transcripts.js";

export const NAME_HEIGHT = 17;
export const TIER_HEIGHT = 16;
export const SMALLEST_LABEL = 9; // Pixels before a label gets lines and text
export const BRACKET_WIDTH = 2;
export const LONGEST_ARM = 12; // Pixels for the top and bottom of brackets
export const DOT_SPACING = 3; // Pixels for each dot between clips, and each space
export const MOST_SAMPLES = 30; // For each pixel, before the dots on peaks would run together
const MOST_WINDOW_SAMPLES = 20; // The same for PSOLA windows, which overlap
const WINDOW_STEP = 2; // Pixels between the points of each one
const LONGEST_PIXEL = 0.05; // Seconds in each pixel, before the pitch line would scribble over itself
const DOT_SIZE = 2; // Pixels from the middle to the edge
const SCALE_GAP = 24; // The least room between lines on the spectrogram
const LABEL_ROOM = 16; // The height of their labels, above each line
const LONGEST_DRAGGED = 2; // Seconds of fade to line up the peaks of while it's being dragged
const FADE_POINTS = 32; // How many lines each curve is made of
const LONGEST_PERIOD = 1.7; // How many periods apart two peaks can be before the pitch line breaks
export const LOADING_COLORS = { color: "#8a9199", background: "#272b30", selected: "#444a52" }; // Like those of tracks, for clips which are loading
const MIX_LIMIT = 128 * 1024 * 1024; // Bytes of mixed fades to remember. They're half the size of the fades they're from, which have twice this in Crossfades.js
const FONT = "11px \"Segoe UI Variable Text\", \"Segoe UI\", system-ui, sans-serif";

const BESIDE = 0.1; // Seconds of peaks to find past the edges of the screen, as the pitch depends on those on both sides
const SAME_PEAK = 0.0002; // Seconds. Rounding can put a peak on both sides of where a fade begins or ends

// Everything about a run from findRuns besides which part of the recording it is
function describeSettings({ start, end, at, ...settings }) {
	return JSON.stringify(settings);
}

// The pitch of every peak which doesn't have one yet, as measurePitch gives. The others can be from the recording instead of the sound, so how far apart they are from
// these means nothing
function measureUnknown(dots) {
	const measured = dots.map(() => ({ pitch: null, isStart: true }));
	for (let i = 0; i < dots.length; i++) {
		const from = i;
		while (i < dots.length && dots[i].pitch === undefined) i++;
		if (i > from) measured.splice(from, i - from, ...measurePitch(dots.slice(from, i).map(({ time }) => time)));
	}
	return measured;
}

// Where one clip takes over from another while they fade, as a time. Everything below their names changes there
export function getSeam(fade) {
	return fade.isJoin ? fade.second.start : (fade.start + fade.end) / 2;
}

// Both sides of a fade added together, as { buffer, marks, reaches }. The volumes are of each clip
function mixFade({ sounds, marks, reaches }, volumes) {
	const [{ length, sampleRate }] = sounds;
	const numberOfChannels = Math.max(...sounds.map((sound) => sound.numberOfChannels));
	const buffer = new AudioBuffer({ numberOfChannels, length, sampleRate });
	for (let channel = 0; channel < numberOfChannels; channel++) {
		const [first, second] = sounds.map((sound) => sound.getChannelData(Math.min(channel, sound.numberOfChannels - 1)));
		buffer.copyToChannel(first.map((value, i) => value * volumes[0] + second[i] * volumes[1]), channel);
	}
	// They're in the same places wherever they could be lined up
	const isShown = [(mark) => mark < length / 2, (mark) => mark >= length / 2];
	return { buffer: buffer, marks: marks.flatMap((list, side) => list.filter(isShown[side])), reaches: reaches.flatMap((list, side) => list.filter((_, i) => isShown[side](marks[side][i]))) };
}

function getSize({ buffer }) {
	return buffer.length * buffer.numberOfChannels * 4;
}

export function setSize(canvas) {
	const ratio = pixelRatio();
	const width = canvas.clientWidth;
	const height = canvas.clientHeight;
	canvas.width = Math.round(width * ratio);
	canvas.height = Math.round(height * ratio);
	const context = canvas.getContext("2d");
	context.setTransform(ratio, 0, 0, ratio, 0, 0);
	context.font = FONT;
	context.textBaseline = "middle";
	return { context, width, height };
}

// A [ or ] with its back at a pixel. The arm is how far it reaches inwards, including the back. None of it overlaps, as it's usually see-through
export function drawBracket(context, x, top, height, arm, isStart, thickness = BRACKET_WIDTH) {
	context.fillRect(isStart ? x : x - thickness, top, thickness, height);
	for (const y of [top, top + height - thickness]) {
		context.fillRect(isStart ? x + thickness : x - arm, y, arm - thickness, thickness);
	}
}

export class ClipDrawing {
	constructor(project, library) {
		this.project = project;
		this.library = library;
		this.isSingle = false; // If it's showing one whole recording, which fills the height, instead of a session
		this.showsPitch = true; // If waveforms have dots on the peaks of the voice, and the spectrogram has a line for its pitch
		this.showsWindows = false; // If waveforms have the PSOLA window around each peak
		this.spectrogramScale = "cents"; // Or "hertz", which only changes the labels
		this.textWidths = new Map(); // Measuring text is slow, and labels repeat
		this.fittedText = new Map(); // The same for titles which are too long
		this.titles = new WeakMap(); // What clips say, by the tiers it's from
		this.playable = new Set(); // The IDs of clips which have been ready to hear, see hasBeenReady
		this.runs = new Map(); // The clips which were stretched or had their pitch changed, from findRuns
		this.edges = new Map(); // The fades of clips, from findEdges
		this.mixes = new Map(); // What both clips of a fade sound like together, by their IDs, see getMixedWave. Those used longest ago are first
		this.mixSize = 0; // Bytes of those
		this.frameFades = null; // What getFade found during this frame, by fade, as every clip asks several times. Null while nothing is being drawn
		this.matches = new Map(); // How alike the clips of each fade were, by their IDs
		this.recording = null; // The clip being recorded, which isn't in the project yet: { clip, name, sampleRate, peaks }
		this.continued = new Set(); // Clips with a dotted left edge, from findContinued
		this.selection = new Set(); // Clip IDs
		this.lastSounds = new Map(); // See createViewState in TimelineView.js
		this.scroll = 0; // Seconds
		this.zoom = 0.05; // Seconds per pixel
	}

	/* What the timeline has and other drawings don't. They need their own width, in pixels */

	// The bar along the top of each clip
	get nameHeight() {
		return 0;
	}

	get spectrogramHeight() {
		return 0;
	}

	// Which labels look selected, as a { start, end } in the recording
	getLabelRange() {
		return null;
	}

	/* Drawing */

	toTime(x) {
		return this.scroll + x * this.zoom;
	}

	toX(time) {
		return (time - this.scroll) / this.zoom;
	}

	getFiles(clip) {
		if (this.recording && clip === this.recording.clip) return { audio: true };
		return getClipFiles(this.project.state, clip);
	}

	getName(clip) {
		if (this.recording && clip === this.recording.clip) return this.recording.name;
		const name = removeExtension(findById(this.project.state.groups, clip.group).name);
		const [kind, ...others] = Object.keys(this.getFiles(clip));
		return kind !== "audio" && !others.length ? `${name} (${kind})` : name;
	}

	// What a clip says, or empty if it has no words
	getTitle(clip) {
		const { audio, transcript } = this.getFiles(clip);
		const file = audio && transcript && !clip.reversed && this.library.get(transcript);
		if (!file || !file.tiers || file.tiers.length === 0) return "";
		if (!this.titles.has(file.tiers)) this.titles.set(file.tiers, new Map());
		const titles = this.titles.get(file.tiers);
		const [from, to] = [clip.offset, getSourceEnd(clip)];
		const key = `${from} ${to}`;
		if (!titles.has(key)) {
			if (titles.size > 1000) titles.clear();
			const { labels } = file.tiers[0];
			const words = labels.filter(({ label }) => getWordKey(label));
			const inside = words.filter(({ start, end }) => Math.min(end, to) - Math.max(start, from) > (end - start) / 2);
			titles.set(key, (inside.length > 0 ? inside : words.filter(({ start, end }) => start < to && end > from)).map(({ label }) => label.trim()).join(" "));
		}
		return titles.get(key);
	}

	// Cuts off the end of text which is too long, with dots
	fitText(context, text, width) {
		const space = Math.max(0, Math.floor(width));
		text = text.slice(0, space + 1); // No letter is thinner than a pixel, and clips can say thousands of words
		const key = `${space} ${text}`;
		if (!this.fittedText.has(key)) {
			if (this.fittedText.size > 1000) this.fittedText.clear();
			const fits = (text) => context.measureText(text).width <= space;
			let [low, high] = [0, text.length];
			if (fits(text)) {
				low = high;
			} else {
				while (low < high) {
					const middle = Math.ceil((low + high) / 2);
					if (fits(`${text.slice(0, middle).trimEnd()}\u2026`)) low = middle;
					else high = middle - 1;
				}
			}
			this.fittedText.set(key, low === text.length ? text : low === 0 ? "" : `${text.slice(0, low).trimEnd()}\u2026`);
		}
		return this.fittedText.get(key);
	}

	// There's no buffer while it's being recorded, or if the file is missing
	getAudio(clip) {
		if (this.recording && clip.id === null) return this.recording;
		const { name, files } = findById(this.project.state.groups, clip.group);
		const { buffer, peaks } = this.library.get(files.audio);
		return { name: name, buffer: buffer, sampleRate: buffer ? buffer.sampleRate : 1, peaks: peaks, isMissing: this.library.isMissing(files.audio) };
	}

	isClipMissing(kind, clip) {
		if (this.recording && clip.id === null) return false;
		return this.library.isMissing(findById(this.project.state.groups, clip.group).files[kind]);
	}

	// If what a clip shows isn't here yet, because it's being downloaded, decoded or read, or its sound is being stretched or shifted for the first time. Those which failed or are missing aren't loading
	isLoading(clip) {
		if (this.recording && clip.id === null) return false;
		const files = this.getFiles(clip);
		const main = getLeadKind(files);
		const { status, blob, buffer } = this.library.get(files[main]);
		if (main === "audio" && buffer) return !this.hasBeenReady(clip);
		this.playable.delete(clip.id); // If its recording was forgotten, its sound could have been too
		if (["waiting", "downloading"].includes(status)) return true;
		if (main === "audio") return Boolean(blob) && status === "ready";
		const thumbnail = this.getThumbnail(files);
		return Boolean(thumbnail) && !thumbnail.bitmap && !thumbnail.hasFailed;
	}

	// If a clip whose recording has loaded could be heard at any point. Opening a session has to make the sound of those which were stretched or shifted, and
	// they're silent until then. Ones which are changed later keep their colour, as the last sound is still shown
	hasBeenReady(clip) {
		if (this.playable.has(clip.id)) return true;
		const run = this.runs.get(clip.id);
		const { shifter } = this.library;
		if (!run && isShifted(clip)) return false; // The runs are from before it was
		if (run && shifter.isComing(shifter.getKey(run))) return false;
		this.playable.add(clip.id);
		return true;
	}

	getTiers(clip) {
		return this.library.get(this.getFiles(clip).transcript).tiers;
	}

	// If a clip's labels have nothing to go around. In single view, SinglePicture.js shows its video or image between them
	isOnlyLabels({ audio, video, image }) {
		return !audio && !(this.isSingle && (video || image));
	}

	// Which tiers are shown between two heights, and how far down. The first goes above the waveform and the last below,
	// which are words and phonemes in every format so far. A transcript open by itself has no waveform to go around, so they
	// share all of the height. "lineTop" is where the lines between labels start, and they always go down to the bottom
	getTierRows(tiers, top, height, isAlone = false) {
		// Small tracks only have room for the waveform, or the words if there isn't one
		const isSmall = height < TIER_HEIGHT * 3;
		const shown = isSmall ? tiers.slice(0, isAlone && height >= TIER_HEIGHT ? 1 : 0) : tiers.length > 1 ? [tiers[0], tiers[tiers.length - 1]] : tiers;
		if (isAlone && this.isSingle) {
			const size = height / shown.length;
			return shown.map(({ labels }, i) => ({ labels: labels, y: top + i * size, height: size, lineTop: top + i * size }));
		}
		return shown.map(({ labels }, i) => ({ labels: labels, y: i === 0 ? top : top + height - TIER_HEIGHT, height: TIER_HEIGHT, lineTop: top }));
	}

	// Clips which fade into each other look like one below their names, as each only draws its own side of where it takes over
	drawClip(context, clip, lane) {
		const { track, y, height: clipHeight } = lane;
		const start = this.toX(clip.start);
		const end = this.toX(clipEnd(clip));
		if (end < 0 || start > this.width) return;
		const colors = this.isLoading(clip) ? LOADING_COLORS : TRACK_COLORS[track.color];
		const files = this.getFiles(clip);
		const main = KINDS.find((kind) => files[kind]);
		const isMissing = this.isClipMissing(main, clip);
		const isSelected = this.selection.has(clip.id);
		const left = Math.max(0, start);
		const right = Math.min(this.width, end);
		const width = Math.max(1, right - left);
		const { before, after } = this.edges.get(clip.id) || {};
		const isFollowing = Boolean(before && before.first);
		// Whole pixels, or there would be a faint line between them
		const bodyLeft = isFollowing ? Math.max(0, Math.round(this.toX(getSeam(before)))) : left;
		const bodyRight = after && after.second ? Math.min(this.width, Math.round(this.toX(getSeam(after)))) : left + width;
		const bodyTop = y + this.nameHeight;
		const alpha = isSilenced(this.project.state, track) ? 0.4 : 1;
		context.globalAlpha = alpha;
		context.fillStyle = isMissing ? (isSelected ? "#74333a" : "#4a2226") : (isSelected ? colors.selected : colors.background);
		if (bodyRight > bodyLeft) context.fillRect(bodyLeft, bodyTop, bodyRight - bodyLeft, clipHeight - this.nameHeight);
		context.fillStyle = isSelected ? "#ffffff" : colors.color;
		context.fillRect(left, y, width, this.nameHeight);
		if (bodyRight > bodyLeft) this.drawRow(context, clip, files, bodyLeft, Math.min(this.width, bodyRight), bodyTop, clipHeight - this.nameHeight, colors.color);
		if (width > 14 && this.nameHeight > 0 && !clip.sentence) {
			context.save();
			context.beginPath();
			context.rect(left, y, width - 4, NAME_HEIGHT);
			context.clip();
			context.fillStyle = "#07090c";
			context.fillText(this.fitText(context, isMissing ? `Missing: ${this.getName(clip)}` : this.getTitle(clip) || this.getName(clip), width - 9), left + 5, y + NAME_HEIGHT / 2);
			context.restore();
		}
		// A dark line at the start separates clips which touch. Those which fade only have it beside their names
		context.fillStyle = "#07090c";
		if (width > 3) {
			if (this.continued.has(clip.id)) this.drawDots(context, Math.round(start), y, clipHeight);
			else context.fillRect(start, y, 1, isFollowing && !before.isJoin ? this.nameHeight : clipHeight);
		}
		context.globalAlpha = 1;
	}

	// The line between joined clips, so they look like one. It has to show over the lines between words
	drawDots(context, x, y, height) {
		for (let top = 0; top < height; top += DOT_SPACING * 2) {
			context.fillStyle = "#07090c";
			context.fillRect(x, y + top, 1, Math.min(DOT_SPACING, height - top));
			if (top < this.nameHeight || top + DOT_SPACING >= height) continue;
			context.fillStyle = "rgba(255, 255, 255, 0.8)";
			context.fillRect(x, y + top + DOT_SPACING, 1, Math.min(DOT_SPACING, height - top - DOT_SPACING));
		}
	}

	// A waveform, a transcript, or both together. In single view there's also a spectrogram below them
	drawRow(context, clip, files, left, right, top, fullHeight, color) {
		const { audio, transcript } = files;
		const { spectrogramHeight } = this;
		const height = fullHeight - spectrogramHeight;
		const rows = transcript ? this.getTierRows(this.getTiers(clip), top, height, this.isOnlyLabels(files))
			.map((row) => ({ ...row, labels: this.getLabels(clip, row.labels, left, right) })) : [];
		this.drawLabelBoxes(context, rows, top, height);
		const margin = rows.length > 0 ? TIER_HEIGHT : 0; // On both sides, to keep it in the middle
		if (audio && !this.getAudio(clip).isMissing) {
			const pieces = this.getShownWaves(clip, left, right);
			for (const piece of pieces) this.drawPiece(context, piece, color, top + margin, height - margin * 2);
			if (this.showsWindows && clip.id !== null) this.drawWindows(context, clip, this.library.get(audio), left, right, top + margin, height - margin * 2);
			if (this.showsPitch && clip.id !== null) this.drawPeaks(context, clip, this.library.get(audio), pieces, top + margin, height - margin * 2);
		}
		const thumbnail = this.getThumbnail(files);
		if (thumbnail && thumbnail.bitmap) this.drawThumbnail(context, clip, thumbnail.bitmap, left, right, top + margin, height - margin - (rows.length > 1 ? TIER_HEIGHT : 0));
		if (spectrogramHeight > 0) this.drawSpectrogram(context, clip, this.library.get(audio), color, left, right, top + height, spectrogramHeight);
		this.drawLabels(context, rows, top, height, top + fullHeight);
	}

	// The image on a clip, from ImageCache, or null if it has none. Sound is shown instead if there's any, and the Video panel prefers videos too
	getThumbnail({ audio, video, image }) {
		if (audio || video || !image || this.isSingle) return null;
		const { blob, status } = this.library.get(image);
		return blob && status === "ready" ? this.library.thumbnails.get(blob) : null;
	}

	// Once at the start of the clip, or the left of the screen if it starts before that, like its name. The colour of selected clips shows through
	drawThumbnail(context, clip, bitmap, left, right, top, height) {
		if (height <= 0) return;
		context.save();
		context.beginPath();
		context.rect(left, top, right - left, height);
		context.clip();
		if (this.selection.has(clip.id)) context.globalAlpha *= 0.6;
		context.drawImage(bitmap, left, top, height * bitmap.width / bitmap.height, height);
		context.restore();
	}

	// The labels in view, as { from, to, label } in pixels. When zoomed out, those which would share a pixel are skipped.
	// "startsHere" and "endsHere" are false where the clip or the window cuts one off. "isSelected" is for those which slide together
	getLabels(clip, labels, left, right) {
		const toX = (time) => this.toX(fromRecordingTime(clip, time));
		// Reversed clips go through their labels from right to left
		const [first, last] = (clip.reversed ? [right, left] : [left, right]).map((x) => toRecordingTime(clip, this.toTime(x)));
		const range = this.getLabelRange(clip);
		const visible = [];
		let drawnTo = null;
		for (let i = findFirstLabel(labels, first); i < labels.length && labels[i].start < last; i++) {
			const [start, end] = [toX(labels[i].start), toX(labels[i].end)].sort((a, b) => a - b);
			const from = Math.max(left, start);
			const to = Math.min(right, end);
			const edge = clip.reversed ? from : to;
			if (to <= from || (drawnTo !== null && Math.abs(edge - drawnTo) < 1)) continue;
			drawnTo = edge;
			const selection = this.isSingle && this.labelSelection;
			const active = selection && selection.tiers[selection.tier].labels === labels && i >= selection.index && i <= selection.last;
			visible.push({ from: from, to: to, active, label: labels[i].label, startsHere: start >= left, endsHere: end <= right, isSelected: range !== null && isLabelInside(labels[i], range) });
		}
		return visible;
	}

	// The transcript wraps around the waveform, so each word is one box with its sound inside: words along the top,
	// phonemes along the bottom, and lines through the waveform joining them. This part goes behind the waveform
	drawLabelBoxes(context, rows, top, height) {
		for (const { labels, y, height: rowHeight } of rows) {
			for (const { from, to, isSelected } of labels) {
				const width = Math.max(1, to - from);
				if (y === top) {
					context.fillStyle = "rgba(255, 255, 255, 0.07)";
					context.fillRect(from, top, width, height);
				}
				context.fillStyle = `rgba(255, 255, 255, ${isSelected ? 0.3 : 0.1})`;
				context.fillRect(from, y, width, rowHeight);
			}
		}
	}

	// This part goes in front. Text is only drawn where it fits, and lines where they wouldn't hide the waveform
	drawLabels(context, rows, top, height, bottom) {
		const lines = new Map(); // From pixels to { strength, lineTop }, as words and phonemes share some
		for (const { labels, y, height: rowHeight, lineTop } of rows) {
			for (const { from, to, label, startsHere, endsHere, active } of labels) {
				const size = to - from;
				if (size < SMALLEST_LABEL) continue;
				if (active) {
					context.strokeStyle = "#ffffff";
					context.lineWidth = 1;
					context.strokeRect(Math.round(from) + 0.5, y + 0.5, Math.max(1, Math.round(to) - Math.round(from) - 1), rowHeight - 1);
				}
				const strength = y === top ? 0.46 : 0.24;
				for (const x of [startsHere && Math.round(from), endsHere && Math.round(to)]) {
					if (x !== false && !(lines.has(x) && lines.get(x).strength >= strength)) lines.set(x, { strength: strength, lineTop: lineTop });
				}
				if (!this.textWidths.has(label)) this.textWidths.set(label, context.measureText(label).width);
				const width = this.textWidths.get(label);
				if (width > size - 3) continue;
				context.fillStyle = "#ffffff";
				context.fillText(label, (from + to - width) / 2, y + rowHeight / 2 + 1);
			}
		}
		for (const [x, { strength, lineTop }] of lines) {
			context.fillStyle = `rgba(255, 255, 255, ${strength})`;
			context.fillRect(x, lineTop, 1, bottom - lineTop); // They carry on through the spectrogram
		}
	}

	// What to draw for a clip's sound, as { buffer, peaks, rate, isBackwards, marks, reaches, toSample(time), toTime(sample) }. The times are the project's,
	// and the rate is how many samples there are for each second of it. Clips which were stretched or had their pitch changed show
	// the sound which was made for them, and its marks are the samples with a peak of the voice, with reaches for how far their windows go. Until that's ready, it's their recording stretched to fit
	getWave(clip) {
		const { shifter } = this.library;
		const run = this.runs.get(clip.id);
		const sound = run && shifter.find(run);
		if (sound) {
			const { sampleRate } = sound;
			// It's already backwards if it should be
			return { buffer: sound, peaks: this.library.shifter.getPeaks(sound), rate: sampleRate, isBackwards: false, marks: this.library.shifter.getMarks(sound), reaches: this.library.shifter.getReaches(sound),
				toSample: (time) => (time - run.at) * sampleRate, toTime: (sample) => run.at + sample / sampleRate };
		}
		const { buffer, sampleRate, peaks } = this.getAudio(clip);
		const isSilent = run && this.isLoading(clip); // A flat line, like while it's decoded, or it would look ready to play
		return { buffer: isSilent ? null : buffer, peaks: isSilent ? null : peaks, rate: sampleRate / getStretch(clip), isBackwards: Boolean(clip.reversed),
			toSample: (time) => toRecordingTime(clip, time) * sampleRate, toTime: (sample) => fromRecordingTime(clip, sample / sampleRate) };
	}

	// The last sound which was finished for a clip, moved and stretched to where the same parts of the recording are now. It's like what
	// getWave returns, along with the run it was made from, the { from, to } it covers in the project, and isSame if it has the same settings, so only which part it covers can be different. Null if there isn't one, or it isn't needed.
	// While dragging, sounds are finished after the clip has already changed again, so this remembers everything which was asked for since
	getLastWave(clip) {
		const { shifter } = this.library;
		const run = this.runs.get(clip.id);
		if (!run) {
			// A drag can pass through the original sound, but ending there means the recording is right
			if (!this.project.isChanging) this.lastSounds.delete(clip.id);
			return null;
		}
		const key = shifter.getKey(run);
		if (key === null) return null;
		const asked = (this.lastSounds.get(clip.id) || []).filter((other) => other.key !== key && other.run.audio === run.audio);
		asked.push({ key: key, run: run });
		const newest = asked.findLastIndex((other) => shifter.made.get(other.key));
		this.lastSounds.set(clip.id, asked.filter((other, i) => i === newest || (i > newest && (other.key === key || shifter.isComing(other.key)))));
		if (newest === -1 || shifter.made.has(key)) return null;
		const last = asked[newest];
		const sound = shifter.made.get(last.key);
		const { isReversed, stretches } = last.run;
		// Only reuse a part whose old waveform has a single rate.
		const middle = (clip.offset + getSourceEnd(clip)) / 2;
		const part = stretches?.find((span) => middle >= span.start && middle < span.end) || last.run;
		if (stretches && part === last.run) return null;
		const { start, end, stretch } = part;
		let offset = 0;
		if (stretches) {
			for (const span of stretches) {
				if (isReversed ? span.start >= end : span.end <= start) offset += (span.end - span.start) * span.stretch * sound.sampleRate;
			}
		}
		const rate = sound.sampleRate * stretch; // Samples for each second of the recording
		const [from, to] = [start, end].map((time) => fromRecordingTime(clip, time)).sort((a, b) => a - b);
		return {
			run: last.run, buffer: sound, peaks: shifter.getPeaks(sound), rate: rate / getStretch(clip), isBackwards: Boolean(clip.reversed) !== isReversed, marks: shifter.getMarks(sound), reaches: shifter.getReaches(sound), from: from, to: to, isSame: describeSettings(last.run) === describeSettings(run),
			toSample: (time) => offset + (isReversed ? end - toRecordingTime(clip, time) : toRecordingTime(clip, time) - start) * rate,
			toTime: (sample) => fromRecordingTime(clip, isReversed ? end - (sample - offset) / rate : start + (sample - offset) / rate)
		};
	}

	// Both sides of a fade, or null if something isn't ready. While dragging, a rough one is made for every frame. That's too slow for long fades, which wait until they're let go of.
	// Rough ones are also made while the sound of either clip is, or the fade would change back for a moment after letting go
	getFade(fade) {
		if (!this.frameFades) return this.findFade(fade);
		if (!this.frameFades.has(fade)) this.frameFades.set(fade, this.findFade(fade));
		return this.frameFades.get(fade);
	}

	findFade(fade) {
		const { isChanging, state } = this.project;
		const { shifter, crossfades } = this.library;
		const clips = [fade.first, fade.second];
		const isRough = isChanging || clips.some((clip) => clip && this.runs.has(clip.id) && !shifter.find(this.runs.get(clip.id)));
		if (isRough && (fade.end - fade.start > LONGEST_DRAGGED || !crossfades.isKnown(state, fade, this.runs))) return null;
		const sounds = clips.map((clip) => {
			if (!clip) return null;
			const run = this.runs.get(clip.id);
			const buffer = run ? shifter.find(run) : this.getAudio(clip).buffer;
			if (run && !buffer) return this.getLastSound(clip, fade);
			return buffer && getClipSound(clip, run, buffer, buffer.sampleRate);
		});
		if (sounds.some((sound, i) => clips[i] && !sound)) return null;
		return crossfades.make(state, fade, this.runs, sounds, sounds.find(Boolean).buffer.sampleRate, shifter.interpolation, isRough);
	}

	// The last finished sound of a shifted clip, for a fade which is being dragged. It's like what getClipSound returns, or null if it can't be used.
	// It might not reach the end of the fade yet, but this clip is nearly silent there
	getLastSound(clip, { start, end }) {
		const last = this.getLastWave(clip);
		const middle = (start + end) / 2;
		if (!last || last.isBackwards || Math.abs(last.rate / last.buffer.sampleRate - 1) > 1e-6 || last.from > middle || last.to < middle) return null;
		return { buffer: last.buffer, position: Math.round(last.toSample(clip.start)) };
	}

	// What to draw between two places on screen, as { wave, left, right, getVolume }. The last is only there if it's fading and the wave isn't
	getWaves(clip, left, right) {
		const { before, after } = this.edges.get(clip.id) || {};
		if (!before && !after) return this.getWholeWaves(clip, left, right);
		const pieces = [];
		const add = (from, to, getPieces) => {
			[from, to] = [Math.max(left, from), Math.min(right, to)];
			if (to > from) pieces.push(...getPieces(from, to));
		};
		add(before ? this.toX(before.end) : left, after ? this.toX(after.start) : right, (from, to) => this.getWholeWaves(clip, from, to));
		for (const [fade, side] of [[before, 1], [after, 0]]) {
			if (!fade) continue;
			add(this.toX(fade.start), this.toX(fade.end), (from, to) => {
				const made = this.getFade(fade);
				if (!made) {
					const [middle, match] = [this.getMiddle(fade), this.getMatch(fade)];
					const getVolume = (time) => getGains((time - fade.start) / (fade.end - fade.start), middle, match)[side];
					return this.getWholeWaves(clip, from, to).map((piece) => ({ ...piece, getVolume: getVolume }));
				}
				const sound = made.sounds[side];
				const { sampleRate } = sound;
				return [{ left: from, right: to, wave: { buffer: sound, peaks: this.library.shifter.getPeaks(sound), rate: sampleRate, isBackwards: false, marks: made.marks[side], reaches: made.reaches[side],
					toSample: (time) => time * sampleRate - made.from, toTime: (sample) => (sample + made.from) / sampleRate } }];
			});
		}
		return pieces;
	}

	// The same without any fades. While a change is being made that's the last finished sound, with the
	// recording wherever the clip has been made longer than it
	getWholeWaves(clip, left, right) {
		const wave = this.getWave(clip);
		const last = this.getLastWave(clip);
		if (!last) return [{ wave: wave, left: left, right: right }];
		const [from, to] = [last.from, last.to].map((time) => Math.max(left, Math.min(right, this.toX(time))));
		return [{ wave: wave, left: left, right: from }, { wave: last, left: from, right: to }, { wave: wave, left: to, right: right }].filter((piece) => piece.right - piece.left > 0.5);
	}

	// Both clips of a fade as one sound, which already has their volumes. It's like what getWave returns, or null if it isn't ready
	getMixedWave(fade) {
		const made = this.getFade(fade);
		if (!made) return null;
		const volumes = [fade.first, fade.second].map((clip) => gainFromDecibels(clip.volume));
		const key = `${fade.first.id} ${fade.second.id}`;
		let mix = this.mixes.get(key);
		const isNew = !mix || mix.sounds.deref() !== made.sounds || mix.volumes.join() !== volumes.join();
		if (mix) this.forgetMix(key);
		// Only a weak reference, so Crossfades.js can still forget the sounds
		if (isNew) mix = { ...mixFade(made, volumes), sounds: new WeakRef(made.sounds), volumes: volumes };
		this.mixes.set(key, mix);
		this.mixSize += getSize(mix);
		for (const old of this.mixes.keys()) {
			if (this.mixSize <= MIX_LIMIT || old === key) break;
			this.forgetMix(old);
		}
		const { sampleRate } = mix.buffer;
		return { buffer: mix.buffer, peaks: this.library.shifter.getPeaks(mix.buffer), rate: sampleRate, isBackwards: false, marks: mix.marks, reaches: mix.reaches,
			toSample: (time) => time * sampleRate - made.from, toTime: (sample) => (sample + made.from) / sampleRate };
	}

	forgetMix(key) {
		this.mixSize -= getSize(this.mixes.get(key));
		this.mixes.delete(key);
	}

	// What to draw for a clip, from getWaves, along with the { volume } of each piece in decibels. Where it's fading into another clip it's both of them together,
	// with "others" being the pieces of the other clip if they haven't been mixed yet, and "fade" being the fade if they have. "unmixed" is the fade if they haven't
	getShownWaves(clip, left, right) {
		const pieces = [];
		const { before, after } = this.edges.get(clip.id) || {};
		const [start, end] = [before && before.first ? this.toX(before.end) : left, after && after.second ? this.toX(after.start) : right].map((x) => Math.max(left, Math.min(right, x)));
		const add = (from, to, fade) => {
			if (to <= from) return;
			const wave = fade && this.getMixedWave(fade);
			if (wave) {
				pieces.push({ wave: wave, left: from, right: to, volume: 0, fade: fade });
				return;
			}
			const other = fade && (fade.first.id === clip.id ? fade.second : fade.first);
			const others = other && !this.getAudio(other).isMissing ? this.getWaves(other, from, to).map((piece) => ({ ...piece, volume: other.volume })) : [];
			pieces.push(...this.getWaves(clip, from, to).map((piece) => ({ ...piece, volume: clip.volume, others: others, unmixed: other && fade })));
		};
		add(left, start, before);
		add(start, end, null);
		add(Math.max(start, end), right, after);
		return pieces;
	}

	// How loud a fade is halfway through, which is the second clip if there are two
	getMiddle(fade) {
		return fade.middle ?? getNaturalMiddle(this.getMatch(fade));
	}

	// How alike both clips of a fade are, or null if there's only one. It's what it was last time until it's known again
	getMatch(fade) {
		if (!fade.first || !fade.second) return null;
		const key = `${fade.first.id} ${fade.second.id}`;
		const made = this.getFade(fade);
		if (made) this.matches.set(key, made.match);
		return this.matches.get(key) ?? USUAL_MATCH;
	}

	// Each clip has a curve from silent at the bottom to its full volume at the top. What's above it is darker. Two make an X, which isn't darker so they look like one clip
	drawFade(context, fade, top, height) {
		const [start, end] = [this.toX(fade.start), this.toX(fade.end)];
		const [middle, match] = [this.getMiddle(fade), this.getMatch(fade)];
		const points = Array.from({ length: FADE_POINTS + 1 }, (_, i) => ({ x: start + (end - start) * i / FADE_POINTS, gains: getGains(i / FADE_POINTS, middle, match).map((gain, side) => [fade.first, fade.second][side] ? gain : 0) }));
		const toY = (gain) => top + height * (1 - gain);
		if (!fade.first || !fade.second) {
			context.fillStyle = "rgba(0, 0, 0, 0.3)";
			context.beginPath();
			context.moveTo(start, top);
			for (const { x, gains } of points) context.lineTo(x, toY(Math.max(...gains)));
			context.lineTo(end, top);
			context.fill();
		}
		context.strokeStyle = "#ffffff";
		context.lineWidth = 1.5;
		context.beginPath();
		[fade.first, fade.second].forEach((clip, side) => {
			if (clip) points.forEach(({ x, gains }, i) => context[i === 0 ? "moveTo" : "lineTo"](x, toY(gains[side])));
		});
		context.stroke();
		context.lineWidth = 1;
	}

	drawPiece(context, piece, color, top, height) {
		const { wave, left, right, volume, others = [], getVolume = () => 1 } = piece;
		const { buffer, isBackwards } = wave;
		const middle = top + height / 2;
		const size = height / 2 * gainFromDecibels(volume);
		const perPixel = this.zoom * wave.rate;
		const limit = (value) => Math.max(-height / 2, Math.min(height / 2, value * size));
		// Which sample is at x
		const toSample = (x) => wave.toSample(this.toTime(x));
		const [from, to] = isBackwards ? [right, left] : [left, right];
		if (perPixel < 2 && buffer && others.length === 0) {
			const samples = buffer.getChannelData(0);
			context.strokeStyle = color;
			context.beginPath();
			const shift = isBackwards ? 1 : 0; // Played backwards, a sample starts where it used to end
			for (let i = Math.max(0, Math.floor(toSample(from)) - shift); i <= Math.min(samples.length - 1, Math.ceil(toSample(to))); i++) {
				const x = this.toX(wave.toTime(i + shift));
				context.lineTo(Math.max(left, Math.min(right, x)), middle - limit(samples[i] * getVolume(this.toTime(x))));
			}
			context.stroke();
			return;
		}
		context.fillStyle = color;
		const first = Math.floor(left);
		for (let x = first; x < right; x++) {
			let [low, high] = this.readPiece(piece, x);
			const other = others.find((other) => x + 0.5 >= other.left && x + 0.5 < other.right);
			if (other) {
				// Nothing knows how they'll line up yet, so this is as loud as they could be together
				const level = gainFromDecibels(other.volume - volume);
				const added = this.readPiece(other, x);
				low += added[0] * level;
				high += added[1] * level;
			}
			context.fillRect(x, middle - limit(high) - 0.5, 1, limit(high) - limit(low) + 1);
		}
	}

	// The lowest and highest samples of a piece in one pixel, before its clip's volume
	readPiece({ wave, getVolume = () => 1 }, x) {
		const { peaks, isBackwards } = wave;
		if (!peaks) return [0, 0];
		const [from, to] = [x, x + 1].map((x) => wave.toSample(this.toTime(x)));
		peaks.read(isBackwards ? to : from, isBackwards ? from : to);
		const fade = getVolume(this.toTime(x + 0.5));
		return [peaks.low * fade, peaks.high * fade];
	}

	// A dot on each peak of the voice, once there's room to tell them apart. Clips which were stretched or shifted have the peaks of their new sound
	// The pieces are from getShownWaves
	drawPeaks(context, clip, file, pieces, top, height) {
		for (const piece of pieces) this.drawPiecePeaks(context, clip, file, piece, top, height);
	}

	drawPiecePeaks(context, clip, file, { wave, left, right, volume, getVolume = () => 1 }, top, height) {
		if (!wave.buffer || this.zoom * wave.rate > MOST_SAMPLES) return;
		const [start, end] = [left, right].map((x) => toRecordingTime(clip, this.toTime(x))).sort((a, b) => a - b);
		const positions = wave.marks || this.library.pitchLines.find(file, start, end).flatMap(({ times }) => times.map((time) => time * wave.buffer.sampleRate));
		const samples = wave.buffer.getChannelData(0);
		const size = height / 2 * gainFromDecibels(volume);
		context.fillStyle = "#ffffff";
		for (const position of positions) {
			const x = this.toX(wave.toTime(position));
			if (x < left || x > right) continue;
			const value = Math.max(-height / 2, Math.min(height / 2, (samples[Math.round(position)] || 0) * getVolume(this.toTime(x)) * size));
			context.beginPath();
			context.arc(x, top + height / 2 - value, DOT_SIZE, 0, Math.PI * 2);
			context.fill();
		}
	}

	// The PSOLA window around each peak, as a line from the bottom to the top and back like a fade. Clips which weren't shifted show the ones they would use
	drawWindows(context, clip, file, left, right, top, height) {
		const shape = windows[clip.window || renderDefaults.window];
		context.save();
		context.strokeStyle = "rgba(255, 255, 255, 0.5)";
		context.lineWidth = 1.5;
		for (const { wave, left: from, right: to } of this.getShownWaves(clip, left, right)) {
			if (!wave.buffer || this.zoom * wave.rate > MOST_WINDOW_SAMPLES) continue;
			const { sampleRate } = wave.buffer;
			// Windows can reach in from just outside
			const [start, end] = [from, to].map((x) => toRecordingTime(clip, this.toTime(x))).sort((a, b) => a - b);
			const marks = wave.marks || this.library.pitchLines.find(file, start - 1 / LOWEST_PITCH, end + 1 / LOWEST_PITCH).flatMap(({ times }) => times.map((time) => time * sampleRate));
			const toX = (sample) => this.toX(wave.toTime(sample));
			context.save();
			context.beginPath();
			context.rect(from, top, to - from, height);
			context.clip();
			context.beginPath();
			marks.forEach((mark, i) => {
				const reach = wave.reaches ? wave.reaches[i] : findReach(marks, i, sampleRate / LOWEST_PITCH);
				if (!reach) return;
				const [first, middle, last] = [mark - reach[0], mark, mark + reach[1]].map(toX).sort((a, b) => a - b); // It could be backwards
				if (last < from || first > to) return;
				context.moveTo(first, top + height * (1 - shape(0)));
				for (const [low, high, isRising] of [[first, middle, true], [middle, last, false]]) {
					const count = Math.ceil(Math.min(FADE_POINTS * 2, (high - low) / WINDOW_STEP));
					for (let j = 1; j <= count; j++) context.lineTo(low + (high - low) * j / count, top + height * (1 - shape(isRising ? j / count : 1 - j / count)));
				}
			});
			context.stroke();
			context.restore();
		}
		context.restore();
	}

	drawSpectrogram(context, clip, file, color, left, right, top, height) {
		const [start, end] = [left, right].map((x) => toRecordingTime(clip, this.toTime(x)));
		context.save();
		context.beginPath();
		context.rect(left, top, right - left, height);
		context.clip();
		context.fillStyle = "#000000";
		context.fillRect(left, top, right - left, height);
		if (end > start) this.library.spectrogram.draw(context, file, start, end, (time) => this.toX(fromRecordingTime(clip, time)), top, height);
		const toY = (frequency) => top + height * (1 - toHeight(frequency));
		for (const { frequency, label } of getScaleLines(this.spectrogramScale, SCALE_GAP / height)) {
			const y = Math.round(toY(frequency));
			context.fillStyle = "rgba(255, 255, 255, 0.18)";
			context.fillRect(left, y, right - left, 1);
			if (y - top < LABEL_ROOM) continue;
			context.lineJoin = "round";
			context.strokeStyle = "rgba(0, 0, 0, 0.8)";
			context.lineWidth = 3;
			context.strokeText(label, left + 5, y - 8);
			context.fillStyle = "#ffffff";
			context.fillText(label, left + 5, y - 8);
		}
		if (this.showsPitch && this.zoom <= LONGEST_PIXEL) this.drawPitch(context, clip, file, color, start, end, toY);
		context.restore();
	}

	// If the last sound which was made for a clip has the pitch it should have now. Recordings always do
	hasRightPitch(clip) {
		const run = this.runs.get(clip.id);
		if (!run || this.library.shifter.find(run)) return true;
		const last = this.getLastWave(clip);
		return last !== null && last.isSame;
	}

	// The pitch of what's heard, as a list of { time, pitch, isStart } in the project, for the line on the piano roll. They're the same peaks as the dots on the waveform, so anything which
	// moves those changes this too, such as fades. While the sound of a changed note is being made its dots are out of date, so those are worked out
	// from the recording, where getPitch gets the pitch and time of each one, and its clip.
	// Clips which fade into each other have one line, so the peaks just past the fade come from the other clip. Without those, each would have another pitch at its edge
	getHeardPitch(clip, file, left, right, getPitch) {
		const reach = BESIDE / this.zoom;
		const { before, after } = this.edges.get(clip.id) || {};
		const peaks = this.findHeardPeaks(clip, file, left, right, getPitch).filter(({ time }) => !(before && before.first && time < before.start) && !(after && after.second && time >= after.end));
		for (const [fade, other, edge] of [[before, before && before.first, before && this.toX(before.start) - reach], [after, after && after.second, after && this.toX(after.end)]]) {
			if (!other || this.getAudio(other).isMissing || edge > right + reach || edge + reach < left - reach) continue;
			const [start, end] = [edge, edge + reach].map((x) => this.toTime(x));
			const found = this.findHeardPeaks(other, this.library.get(this.getFiles(other).audio), edge, edge + reach, getPitch);
			peaks.push(...found.filter(({ time }) => time >= start && time < end && (time < fade.start || time >= fade.end)));
		}
		const found = peaks.sort((a, b) => a.time - b.time);
		const dots = found.filter(({ time }, i) => i === 0 || time - found[i - 1].time > SAME_PEAK);
		const measured = measureUnknown(dots);
		return dots.map(({ time, pitch, period }, i) => {
			if (pitch === undefined && i > 0 && dots[i - 1].pitch === undefined) return { time: time, ...measured[i] };
			// Peaks further apart than their pitch have noise or silence between them
			const periods = [i - 1, i].map((j) => j < 0 ? 0 : dots[j].period ?? (measured[j].pitch ? 1 / measured[j].pitch : 0));
			return { time: time, pitch: pitch ?? measured[i].pitch, isStart: i === 0 || time - dots[i - 1].time >= LONGEST_PERIOD * Math.max(...periods) };
		}).filter(({ pitch }) => pitch !== null);
	}

	// The peaks of one clip, as a list of { time, pitch, period }. The last two are only there if its sound doesn't have its own peaks
	findHeardPeaks(clip, file, left, right, getPitch) {
		const reach = BESIDE / this.zoom;
		const peaks = [];
		for (const { wave, left: from, right: to, fade, unmixed } of this.getShownWaves(clip, Math.max(this.toX(clip.start), left - reach), Math.min(this.toX(clipEnd(clip)), right + reach))) {
			const [start, end] = [from, to].map((x) => this.toTime(x));
			// The line carries on to the edges of the clip, so there's no hole where it was split
			const earliest = start - clip.start < SAME_PEAK ? start - BESIDE : start;
			const latest = clipEnd(clip) - end < SAME_PEAK ? end + BESIDE : end;
			const add = (time, known) => {
				if (time >= earliest && time < latest) peaks.push({ time: time, ...known });
			};
			const isRight = (fade ? [fade.first, fade.second] : [clip]).every((clip) => this.hasRightPitch(clip));
			if (unmixed || (fade && !isRight)) {
				for (const { time, ...known } of this.estimateFade(fade || unmixed, fade ? wave : null, getPitch)) add(time, known);
				continue;
			}
			if (wave.marks && isRight) {
				for (const mark of wave.marks) add(wave.toTime(mark));
				continue;
			}
			const [first, last] = [start, end].map((time) => toRecordingTime(clip, time)).sort((a, b) => a - b);
			for (const { times, pitches } of this.library.pitchLines.find(file, first, last)) {
				times.forEach((time, i) => add(fromRecordingTime(clip, time), { pitch: getPitch(pitches[i], time, clip), period: getStretch(clip) / pitches[i] }));
			}
		}
		return peaks;
	}

	// The same for a whole fade between two clips whose sound isn't ready. Both clips get the same ones. If there's a rough fade, made from the last finished sounds, its
	// peaks are used with however much the pitch has changed since. Fitting a whole number of periods bends the pitch, and only those peaks know how.
	estimateFade(fade, wave, getPitch) {
		const clips = [fade.first, fade.second];
		const getNow = this.createGlide(fade, clips, getPitch);
		if (wave) {
			const getLast = this.createGlide(fade, clips.map((clip) => {
				const last = this.getLastWave(clip);
				return last ? last.run : clip;
			}), getPitch);
			const times = wave.marks.map((mark) => wave.toTime(mark));
			return measurePitch(times).flatMap(({ pitch }, i) => {
				if (pitch === null) return [];
				const [now, last] = [getNow(times[i]), getLast(times[i])];
				return [{ time: times[i], pitch: now && last ? pitch * now / last : pitch, period: 1 / pitch }];
			});
		}
		return clips.flatMap((clip) => this.findRecorded(clip, fade).flatMap(({ times, pitches }) => times.map((time, i) => {
			const place = fromRecordingTime(clip, time);
			return { time: place, pitch: getNow(place), period: getStretch(clip) / pitches[i] };
		}))).filter(({ pitch }) => pitch !== null);
	}

	// What's known about the pitch of a clip's recording during a fade
	findRecorded(clip, { start, end }) {
		const [first, last] = [start, end].map((time) => toRecordingTime(clip, time)).sort((a, b) => a - b);
		return this.library.pitchLines.find(this.library.get(this.getFiles(clip).audio), first, last);
	}

	// Returns a function which gives the pitch at a time during a fade, going from one clip to the other like alignVoices does. It's null if neither has a voice there.
	// The settings are the notes and pitch of each clip, for getPitch
	createGlide(fade, settings, getPitch) {
		const [middle, match] = [this.getMiddle(fade), this.getMatch(fade)];
		const sides = [fade.first, fade.second].map((clip, side) => {
			const lines = this.findRecorded(clip, fade);
			return (time) => {
				const place = toRecordingTime(clip, time);
				for (const { times, pitches } of lines) {
					const next = findFirst(times, place);
					const [before, after] = [next - 1, next].map((i) => i >= 0 && i < times.length && Math.abs(times[i] - place) < LONGEST_PERIOD / pitches[i] ? i : null);
					if (before === null && after === null) continue;
					const progress = before === null ? 1 : after === null ? 0 : (place - times[before]) / (times[after] - times[before]);
					return getPitch(pitches[before ?? after] * (1 - progress) + pitches[after ?? before] * progress, place, settings[side]);
				}
				return null;
			};
		});
		return (time) => {
			const [first, second] = sides.map((getSide) => getSide(time));
			if (first === null || second === null) return first ?? second;
			return first + (second - first) * getMix((time - fade.start) / (fade.end - fade.start), middle, match);
		};
	}

	// It's on the same scale as the spectrogram, so it follows the lowest harmonic of the voice. The outline makes it stand out from the
	// bright colours there. The piano roll draws its own, from getHeardPitch
	drawPitch(context, clip, file, color, start, end, toY) {
		const path = new Path2D();
		for (const { times, pitches } of this.library.pitchLines.find(file, start, end)) {
			for (let i = 0; i < times.length; i++) {
				// Peaks further apart than their pitch have noise or silence between them
				const carriesOn = i > 0 && times[i] - times[i - 1] < LONGEST_PERIOD / pitches[i];
				path[carriesOn ? "lineTo" : "moveTo"](this.toX(fromRecordingTime(clip, times[i])), toY(pitches[i]));
			}
		}
		context.lineJoin = "round";
		for (const [style, width] of [["rgba(0, 0, 0, 0.8)", 5], [color, 2]]) {
			context.strokeStyle = style;
			context.lineWidth = width;
			context.stroke(path);
		}
	}
}
