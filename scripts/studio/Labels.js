// Edits to the timing of a transcript. Tiers are never changed in place: every edit returns new ones, which share whatever
// stayed the same. The imported tiers are kept beside the edited ones, so the timing can be reset.
// Edits only change times, so the two always have the same labels in the same order

import { findFirstLabel } from "./Transcripts.js";

export const SHORTEST_LABEL = 0.01; // Seconds
const SHORTEST_STRETCHED = 0.001; // For phonemes inside a word which is being stretched
const SAME_TIME = 1e-4; // Adding up the lengths of phonemes isn't exact

function isSameTime(a, b) {
	return Math.abs(a - b) < SAME_TIME;
}

// Whether two lists of tiers match, including their times. It's fast if they share most of their labels
export function areSameTiers(first, second) {
	return first === second || (haveSameLabels(first, second) && first.every((tier, i) => tier.labels === second[i].labels ||
		tier.labels.every((label, j) => label === second[i].labels[j] || (label.start === second[i].labels[j].start && label.end === second[i].labels[j].end))));
}

// Whether they only differ in their times
export function haveSameLabels(first, second) {
	return first.length === second.length && first.every((tier, i) => tier.name === second[i].name && tier.labels.length === second[i].labels.length &&
		tier.labels.every((label, j) => label.label === second[i].labels[j].label));
}

// The closest start or end of a label, as { time, side, distance }, or null if none are within reach. The side is "start" or "end".
// Where two labels touch, it's the side of the label which the time is inside. Labels under the shortest length are left out
export function findEdge(labels, time, reach, shortest = 0) {
	let best = null;
	for (let i = findFirstLabel(labels, time - reach); i < labels.length && labels[i].start <= time + reach; i++) {
		const { start, end } = labels[i];
		if (end - start < shortest) continue;
		const isInside = time >= start && time <= end;
		// Leaves the middle of small labels free
		const limit = isInside ? Math.min(reach, (end - start) / 4) : reach;
		for (const side of ["start", "end"]) {
			const distance = Math.abs(labels[i][side] - time);
			if (distance > limit) continue;
			if (!best || distance < best.distance - SAME_TIME || (isInside && distance < best.distance + SAME_TIME)) best = { time: labels[i][side], side: side, distance: distance };
		}
	}
	return best;
}

// Moves every start and end which is at the same time, in every tier, so words stay lined up with their phonemes and
// neighbours stay joined. With a side, only starts or only ends move, which separates labels that touch.
// Labels can't pass each other or vanish, so it stops at the closest time which is possible. Returns { tiers, time }
export function moveBoundary(tiers, from, to, side = null) {
	let low = 0;
	let high = Infinity;
	const canMove = (label, name) => (side === null || side === name) && isSameTime(label[name], from);
	for (const { labels } of tiers) {
		labels.forEach(function(label, i) {
			const [previous, next] = [labels[i - 1], labels[i + 1]];
			// Imported labels can already be shorter than the limit, or overlap
			const shortest = Math.min(SHORTEST_LABEL, label.end - label.start);
			if (canMove(label, "start")) {
				high = Math.min(high, label.end - shortest);
				if (previous && !canMove(previous, "end")) low = Math.max(low, Math.min(previous.end, from));
			}
			if (canMove(label, "end")) {
				low = Math.max(low, label.start + shortest);
				if (next && !canMove(next, "start")) high = Math.min(high, Math.max(next.start, from));
			}
		});
	}
	const time = Math.max(low, Math.min(high, to));
	return { time: time, tiers: tiers.map(function(tier) {
		if (!tier.labels.some((label) => canMove(label, "start") || canMove(label, "end"))) return tier;
		return { ...tier, labels: tier.labels.map(function(label) {
			const [start, end] = [canMove(label, "start"), canMove(label, "end")];
			return start || end ? { ...label, start: start ? time : label.start, end: end ? time : label.end } : label;
		}) };
	}) };
}

// Whether a word starts or ends at a time. The first tier is words
export function isWordEdge(tiers, time) {
	return tiers.length > 0 && tiers[0].labels.some(({ start, end }) => isSameTime(start, time) || isSameTime(end, time));
}

// The same as moving a boundary, except the words on either side are stretched like clips, so everything inside them is
// spread out evenly instead of only the closest phoneme changing. Their other ends stay still.
// Times which aren't the edge of a word move as usual
export function stretchWords(tiers, from, to, side = null) {
	const canMove = (label, name) => (side === null || side === name) && isSameTime(label[name], from);
	const words = tiers.length === 0 ? [] : tiers[0].labels.filter((word) => word.end - word.start > SAME_TIME && (canMove(word, "start") || canMove(word, "end")));
	if (words.length === 0) return moveBoundary(tiers, from, to, side);
	const isInside = (time, word) => time > word.start + SAME_TIME && time < word.end - SAME_TIME;
	// The word which a start or end is stretched with, if any
	const findWord = (label, name) => isSameTime(label[name], from) ? undefined : words.find((word) => isInside(label[name], word));
	let low = 0;
	let high = Infinity;
	for (const word of words) {
		const length = word.end - word.start;
		let shortest = Math.min(SHORTEST_LABEL, length);
		for (const { labels } of tiers) {
			for (const label of labels) {
				const size = label.end - label.start;
				if (size <= 0 || label.start < word.start - SAME_TIME || label.end > word.end + SAME_TIME) continue;
				shortest = Math.max(shortest, length * Math.min(1, SHORTEST_STRETCHED / size));
			}
		}
		if (canMove(word, "start")) high = Math.min(high, word.end - shortest);
		if (canMove(word, "end")) low = Math.max(low, word.start + shortest);
	}
	// Anything which stays still is in the way
	for (const { labels } of tiers) {
		for (const label of labels) {
			for (const name of ["start", "end"]) {
				if (canMove(label, name) || findWord(label, name)) continue;
				const time = label[name];
				const isSqueezed = canMove(label, name === "start" ? "end" : "start");
				const space = isSqueezed ? Math.min(SHORTEST_LABEL, label.end - label.start) : 0;
				if (isSameTime(time, from)) {
					if (name === "start") high = Math.min(high, from);
					else low = Math.max(low, from);
				} else if (time > from) {
					high = Math.min(high, time - space);
				} else {
					low = Math.max(low, time + space);
				}
			}
		}
	}
	const time = Math.max(low, Math.min(high, to));
	const moveTime = function(label, name) {
		if (canMove(label, name)) return time;
		const word = findWord(label, name);
		if (!word) return label[name];
		const fixed = canMove(word, "start") ? word.end : word.start;
		return fixed + (label[name] - fixed) * (time - fixed) / (from - fixed);
	};
	return { time: time, tiers: tiers.map(function(tier) {
		const labels = tier.labels.map(function(label) {
			const [start, end] = [moveTime(label, "start"), moveTime(label, "end")];
			return start === label.start && end === label.end ? label : { ...label, start: start, end: end };
		});
		return labels.every((label, i) => label === tier.labels[i]) ? tier : { ...tier, labels: labels };
	}) };
}

// Puts a label and everything inside it back to its imported timing, along with whatever touches it. If that would make
// labels overlap, those are put back too
export function resetLabel(tiers, imported, tierIndex, index) {
	const { start, end } = tiers[tierIndex].labels[index];
	const resets = tiers.map(({ labels }) => labels.map(() => ({ start: false, end: false })));
	const resetTime = function(time) {
		let isNew = false;
		tiers.forEach(({ labels }, i) => labels.forEach(function(label, j) {
			for (const side of ["start", "end"]) {
				if (resets[i][j][side] || !isSameTime(label[side], time)) continue;
				resets[i][j][side] = true;
				isNew = true;
			}
		}));
		return isNew;
	};
	for (const { labels } of tiers) {
		for (const label of labels) {
			if (label.start < start - SAME_TIME || label.end > end + SAME_TIME) continue;
			resetTime(label.start);
			resetTime(label.end);
		}
	}
	while (true) {
		const result = tiers.map((tier, i) => ({ ...tier, labels: tier.labels.map(function(label, j) {
			const reset = resets[i][j];
			const original = imported[i].labels[j];
			return reset.start || reset.end ? { ...label, start: reset.start ? original.start : label.start, end: reset.end ? original.end : label.end } : label;
		}) }));
		let isChanged = false;
		result.forEach(({ labels }, i) => labels.forEach(function(label, j) {
			const old = tiers[i].labels;
			if (label.end <= label.start) isChanged = [resetTime(old[j].start), resetTime(old[j].end)].includes(true) || isChanged;
			if (j > 0 && labels[j - 1].end > label.start + SAME_TIME) isChanged = [resetTime(old[j - 1].end), resetTime(old[j].start)].includes(true) || isChanged;
		}));
		if (!isChanged) return result;
	}
}
