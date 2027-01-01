// Keeps clips on their words and phonemes when the timing of a transcript is corrected. A clip stays where it is on the timeline for just as
// long, and whichever part of the recording it uses now is stretched to fill it. This only edits a session's state

import { findById, getSourceEnd, LONGEST_STRETCH, MIN_DURATION, setSource, SHORTEST_STRETCH } from "./Clips.js";
import { haveSameLabels } from "./Labels.js";
import { getClipFiles } from "./Recordings.js";
import { getParts, isMatching } from "./Sentences.js";
import { findFirstLabel } from "./Transcripts.js";

const SAME_TIME = 1e-4; // Seconds. Clips can begin very slightly beside a label

// Returns a function which finds where the start or end of something went, or null if it wasn't at the edge of a label.
// Where two labels touch, a start goes with the one which starts there, as they could have been separated
function createMover(before, after) {
	return function(time, side) {
		for (const name of side === "start" ? ["start", "end"] : ["end", "start"]) {
			for (const [i, { labels }] of before.entries()) {
				for (let j = findFirstLabel(labels, time - SAME_TIME); j < labels.length && labels[j].start <= time + SAME_TIME; j++) {
					if (Math.abs(labels[j][name] - time) < SAME_TIME) return time + after[i].labels[j][name] - labels[j][name];
				}
			}
		}
		return null;
	};
}

// Whole recordings aren't cut to their first and last words, even if those reach the ends
function isWhole(state, clip) {
	return clip.offset < SAME_TIME && getSourceEnd(clip) > findById(state.groups, clip.group).duration - SAME_TIME;
}

// Updates everything in a session, or in copied clips, which uses a transcript. The tiers are from before and after it was corrected.
// Clips follow if both of their ends are at labels, or if they play exactly what their sentence says. Any others were cut somewhere else on
// purpose, so they're left alone. Returns whether anything changed
export function followTiming(state, transcript, before, after) {
	if (before === after || !haveSameLabels(before, after)) return false;
	const groups = new Set(state.groups.filter(({ files }) => files.transcript === transcript).map(({ id }) => id));
	if (groups.size === 0) return false;
	const move = createMover(before, after);
	let isChanged = false;
	const sentences = new Map(state.sentences.map((sentence) => [sentence.id, getParts(sentence)]));
	const clips = state.clips.filter((clip) => groups.has(clip.group) && getClipFiles(state, clip).transcript);
	const matching = new Set(clips.filter((clip) => sentences.has(clip.sentence) && isMatching(clip, sentences.get(clip.sentence))));
	for (const parts of sentences.values()) {
		for (const part of parts.values()) {
			if (!groups.has(part.group)) continue;
			const [start, end] = [move(part.start, "start") ?? part.start, move(part.end, "end") ?? part.end];
			if (end - start < MIN_DURATION || (start === part.start && end === part.end)) continue;
			Object.assign(part, { start: start, end: end });
			isChanged = true;
		}
	}
	for (const clip of clips) {
		let [start, end] = [clip.offset, getSourceEnd(clip)];
		if (matching.has(clip)) {
			const parts = sentences.get(clip.sentence);
			[start, end] = [parts.get(clip.parts[0]).start, parts.get(clip.parts[clip.parts.length - 1]).end];
		} else if (!isWhole(state, clip)) {
			[start, end] = [move(start, "start"), move(end, "end")];
		}
		if (start === null || end === null || (Math.abs(start - clip.offset) < 1e-6 && Math.abs(end - getSourceEnd(clip)) < 1e-6)) continue;
		// Too much stretching isn't possible, so those stay as they were
		const stretch = clip.duration / (end - start);
		if (end - start < MIN_DURATION || stretch < SHORTEST_STRETCH || stretch > LONGEST_STRETCH) continue;
		setSource(clip, start, end);
		isChanged = true;
	}
	return isChanged;
}
