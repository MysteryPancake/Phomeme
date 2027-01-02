// Where words and phonemes start and end on the timeline, for snapping to them

import { clipEnd, fromRecordingTime, getSourceEnd } from "./Clips.js";
import { findFirstLabel } from "./Transcripts.js";

// The project's times for every label in some tiers. Normally only those inside the clip, but trimming and slipping can
// also reach the ones it hides. Labels under the shortest length are left out
export function getBoundaries(clip, tiers, includesHidden = false, shortest = 0) {
	const first = includesHidden ? 0 : clip.offset;
	const last = includesHidden ? Infinity : getSourceEnd(clip);
	const times = [];
	for (const { labels } of tiers) {
		for (let i = findFirstLabel(labels, first); i < labels.length && labels[i].start <= last; i++) {
			if (labels[i].end - labels[i].start < shortest) continue;
			for (const time of [labels[i].start, labels[i].end]) {
				if (time >= first && time <= last) times.push(fromRecordingTime(clip, time));
			}
		}
	}
	return times;
}

// How far to slip a clip so a boundary lands on one of its ends, or null if none are close to how far it was dragged.
// The boundaries should include hidden ones
export function snapSlip(clip, boundaries, distance, reach) {
	let best = null;
	for (const time of boundaries) {
		for (const end of [clip.start, clipEnd(clip)]) {
			const off = Math.abs(end - time - distance);
			if (off < reach && (best === null || off < Math.abs(best - distance))) best = end - time;
		}
	}
	return best;
}

// The same for stretching inside a clip, where only the end which isn't still has anything new to line up with. Returns the ratio to stretch by
export function snapInside(clip, boundaries, ratio, isStartStill, reach) {
	const [still, end] = isStartStill ? [clip.start, clipEnd(clip)] : [clipEnd(clip), clip.start];
	let best = null;
	let closest = reach;
	for (const time of boundaries) {
		if ((time - still) * (end - still) <= 0) continue;
		const off = Math.abs(still + (time - still) * ratio - end);
		if (off >= closest) continue;
		closest = off;
		best = (end - still) / (time - still);
	}
	return best;
}
