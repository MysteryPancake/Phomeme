// Edits to the labels of a transcript. Tiers are never changed in place: every edit returns new ones, which share whatever
// stayed the same. The imported tiers are kept beside the edited ones, so the timing can be reset.
// Imported labels initially use their index as their ID. Structural edits keep it on surviving labels
// and use negative IDs for additions, so a reset never picks a different word after an insertion.
// The first tier is words. Phonemes stay inside their word, and those which touch inside a word stay joined

import { findFirstLabel } from "./Transcripts.js";

export const SHORTEST_LABEL = 0.01; // Seconds
const SHORTEST_STRETCHED = 0.001; // For phonemes inside a word which is being stretched
const SAME_TIME = 1e-4; // Adding up the lengths of phonemes isn't exact

function isSameTime(a, b) {
	return Math.abs(a - b) < SAME_TIME;
}

// The word a label from another tier belongs to, if any. It goes by the middle, as imported times can be slightly off
function findWord(tiers, { start, end }) {
	const time = (start + end) / 2;
	const word = tiers[0].labels[findFirstLabel(tiers[0].labels, time)];
	return word && time > word.start && time < word.end ? word : null;
}

// Whether two lists of tiers match, including their times and text. It's fast if they share most of their labels
export function areSameTiers(first, second) {
	return first === second || (haveSameLabels(first, second) && first.every((tier, i) => tier.labels === second[i].labels ||
		tier.labels.every((label, j) => label === second[i].labels[j] || (label.label === second[i].labels[j].label && label.start === second[i].labels[j].start && label.end === second[i].labels[j].end))));
}

// Whether they only differ in their times and text
export function haveSameLabels(first, second) {
	return first.length === second.length && first.every((tier, i) => tier.name === second[i].name && tier.labels.length === second[i].labels.length &&
		(tier.labels === second[i].labels || tier.labels.every((label, j) => (label.id ?? j) === (second[i].labels[j].id ?? j))));
}

export function emptyTranscript() {
	return [{ name: "words", labels: [] }, { name: "phones", labels: [] }];
}

// Replace an interval without moving audio. A label spanning the interval keeps both outside pieces.
// Word edits preserve phonemes, splitting only those which would straddle a new word edge.
export function addLabel(tiers, tier, start, end, text) {
	if (end - start < SHORTEST_LABEL - SAME_TIME || !text.trim()) return tiers;
	const result = tiers.slice();
	if (tier === 1 && result.length === 1) result.push({ name: "phones", labels: [] });
	if (!result[tier]) return tiers;
	if (tier > 0 && result[0].labels.some((word) => word.start < end - SAME_TIME && word.end > start + SAME_TIME &&
		(word.start > start + SAME_TIME || word.end < end - SAME_TIME))) return tiers;
	return result.map((item, i) => {
		if (i !== tier && (tier !== 0 || i !== result.length - 1)) return item;
		let id = item.labels.reduce((low, label) => Math.min(low, label.id ?? 0), 0);
		const labels = [];
		item.labels.forEach((label, index) => {
			const old = { ...label, id: label.id ?? index };
			if (label.end <= start || label.start >= end) return labels.push(old);
			let kept = false;
			const keep = (a, b) => {
				if (b - a < SAME_TIME) return;
				labels.push({ ...old, id: kept ? --id : old.id, start: a, end: b });
				kept = true;
			};
			keep(label.start, start);
			if (i !== tier) keep(Math.max(label.start, start), Math.min(label.end, end));
			keep(end, label.end);
		});
		if (i === tier) labels.push({ start, end, label: text.trim(), id: --id });
		labels.sort((a, b) => a.start - b.start);
		return { ...item, labels };
	});
}

export function deleteLabels(tiers, tier, first, last = first, keepPhones = false) {
	const selected = tiers[tier].labels;
	const { start } = selected[first];
	const { end } = selected[last];
	return tiers.map((item, i) => {
		if (i !== tier && (tier !== 0 || i !== tiers.length - 1 || keepPhones)) return item;
		const labels = item.labels.map((label, j) => ({ ...label, id: label.id ?? j }));
		if (i !== tier) return { ...item, labels: labels.filter((label) => {
			const word = findWord(tiers, label);
			return !word || word.start < start || word.end > end;
		}) };
		if (tier > 0) {
			// Limit expansion at either end to the word the neighbour belongs to.
			const left = labels[first - 1];
			const right = labels[last + 1];
			const before = findWord(tiers, selected[first]);
			const after = findWord(tiers, selected[last]);
			const a = left && isSameTime(left.end, start) && findWord(tiers, left) === before;
			const b = right && isSameTime(right.start, end) && findWord(tiers, right) === after;
			const share = a && b && before === after;
			if (a) left.end = share ? (start + end) / 2 : Math.min(end, before?.end ?? end);
			if (b) right.start = share ? (start + end) / 2 : Math.max(start, after?.start ?? start);
		}
		labels.splice(first, last - first + 1);
		return { ...item, labels };
	});
}

// Changes what a label says
export function renameLabel(tiers, tier, index, text) {
	return tiers.map((item, i) => i !== tier ? item : { ...item, labels: item.labels.map((label, j) => j === index ? { ...label, label: text } : label) });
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
// neighbours stay joined. With a side, only starts or only ends move, which separates words that touch.
// Labels can't pass each other or vanish, so it stops at the closest time which is possible. Returns { tiers, time }
export function moveBoundary(tiers, from, to, side = null) {
	let low = 0;
	let high = Infinity;
	if (side && tiers.length > 0 && tiers[0].labels.some((word) => from > word.start + SAME_TIME && from < word.end - SAME_TIME)) side = null;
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
	// Words can't leave their phonemes behind, and phonemes can't leave their word
	for (const { labels } of tiers.slice(1)) {
		for (const label of labels) {
			const word = findWord(tiers, label);
			if (!word) continue;
			const starts = [canMove(word, "start"), canMove(label, "start")];
			const ends = [canMove(word, "end"), canMove(label, "end")];
			if (starts[0] && !starts[1]) high = Math.min(high, Math.max(label.start, from));
			if (starts[1] && !starts[0]) low = Math.max(low, Math.min(word.start, from));
			if (ends[0] && !ends[1]) low = Math.max(low, Math.min(label.end, from));
			if (ends[1] && !ends[0]) high = Math.min(high, Math.max(word.end, from));
		}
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

// Whether a label can slide. A phoneme at the start or end of its word can't, as that would leave a gap inside the word or go
// outside it. If it's the only one, the whole word slides instead
export function canMoveLabel(tiers, tier, index) {
	const label = tiers[tier].labels[index];
	const word = tier > 0 && findWord(tiers, label);
	return !word || isSameTime(label.start, word.start) === isSameTime(label.end, word.end);
}

// Whether all of a label is between two times
export function isLabelInside(label, { start, end }) {
	return label.start >= start - SAME_TIME && label.end <= end + SAME_TIME;
}

// The time covered by every label which is completely inside a range, as { start, end }. It's null if there are less than two
export function findBlock(tiers, range) {
	const inside = tiers.flatMap(({ labels }) => labels.filter((label) => isLabelInside(label, range)));
	if (inside.length < 2) return null;
	return inside.reduce((block, { start, end }) => ({ start: Math.min(block.start, start), end: Math.max(block.end, end) }), { start: Infinity, end: -Infinity });
}

// Slides everything between two times together, in every tier. Where the block begins or ends inside a word, the phonemes
// touching it get longer or shorter to stay joined. A word which is only partly in the block has the edge inside it moved.
// Anything else stays still and is in the way
export function moveBlock(tiers, { start: from, end: to }, distance, low = 0, high = Infinity) {
	const isInsideWord = (time) => tiers[0].labels.some((word) => time > word.start + SAME_TIME && time < word.end - SAME_TIME);
	const joinsStart = isInsideWord(from);
	const joinsEnd = isInsideWord(to);
	let minimum = low - from;
	let maximum = high - to;
	// Whether the start and end of each label move
	const moves = tiers.map(({ labels }) => labels.map(function(label) {
		if (isLabelInside(label, { start: from, end: to })) return { start: true, end: true };
		const { start, end } = label;
		const move = {
			start: start > from - SAME_TIME && (joinsEnd ? start < to + SAME_TIME : start < to - SAME_TIME),
			end: end < to + SAME_TIME && (joinsStart ? end > from - SAME_TIME : end > from + SAME_TIME)
		};
		const space = Math.max(0, end - start - SHORTEST_LABEL);
		if (move.start && !move.end) maximum = Math.min(maximum, space);
		if (move.end && !move.start) minimum = Math.max(minimum, -space);
		return move;
	}));
	// Stops one time from passing a later one, unless they move together
	const keepOrder = function(first, firstMoves, second, secondMoves) {
		if (firstMoves === secondMoves) return;
		const space = Math.max(0, second - first);
		if (firstMoves) maximum = Math.min(maximum, space);
		else minimum = Math.max(minimum, -space);
	};
	tiers.forEach(({ labels }, i) => labels.forEach(function(label, j) {
		const move = moves[i][j];
		const next = labels[j + 1];
		if (next) keepOrder(label.end, move.end, next.start, moves[i][j + 1].start);
		const word = i > 0 && (move.start || move.end || (label.end > from - SAME_TIME && label.start < to + SAME_TIME)) && findWord(tiers, label);
		if (!word) return;
		const wordMove = moves[0][tiers[0].labels.indexOf(word)];
		keepOrder(word.start, wordMove.start, label.start, move.start);
		keepOrder(label.end, move.end, word.end, wordMove.end);
	}));
	const move = Math.max(Math.min(0, minimum), Math.min(Math.max(0, maximum), distance));
	if (!move) return { tiers: tiers, distance: 0 };
	return { distance: move, tiers: tiers.map((tier, i) => ({ ...tier, labels: tier.labels.map(function(label, j) {
		const { start, end } = moves[i][j];
		return start || end ? { ...label, start: label.start + (start ? move : 0), end: label.end + (end ? move : 0) } : label;
	}) })) };
}

// Slides a label. Words carry everything inside them, and don't move their neighbours
export function moveLabel(tiers, tier, index, distance, low = 0, high = Infinity) {
	const label = tiers[tier].labels[index];
	const word = tier > 0 && findWord(tiers, label);
	if (word) {
		if (!canMoveLabel(tiers, tier, index)) return { tiers: tiers, distance: 0 };
		if (isSameTime(label.start, word.start)) return moveLabel(tiers, 0, tiers[0].labels.indexOf(word), distance, low, high);
		return moveBlock(tiers, label, distance);
	}
	let minimum = low - label.start;
	let maximum = high - label.end;
	const ranges = tiers.map(({ labels }, i) => {
		if (tier !== 0 && i !== tier) return null;
		let first = index;
		let last = index;
		if (i !== tier) {
			first = labels.findIndex((other) => findWord(tiers, other) === label);
			if (first < 0) return null;
			last = first;
			while (last + 1 < labels.length && findWord(tiers, labels[last + 1]) === label) last++;
		}
		if (first > 0) minimum = Math.max(minimum, labels[first - 1].end - labels[first].start);
		if (last + 1 < labels.length) maximum = Math.min(maximum, labels[last + 1].start - labels[last].end);
		return { first: first, last: last };
	});
	const move = Math.max(Math.min(0, minimum), Math.min(Math.max(0, maximum), distance));
	if (!move) return { tiers: tiers, distance: 0 };
	return { distance: move, tiers: tiers.map((item, i) => {
		if (!ranges[i]) return item;
		const { first, last } = ranges[i];
		const labels = item.labels.slice();
		for (let j = first; j <= last; j++) {
			const { start, end } = labels[j];
			labels[j] = { ...labels[j], start: start + move, end: end + move };
		}
		return { ...item, labels: labels };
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
	const findStretched = (label, name) => isSameTime(label[name], from) ? undefined : words.find((word) => isInside(label[name], word));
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
				if (canMove(label, name) || findStretched(label, name)) continue;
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
		const word = findStretched(label, name);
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

// Puts a label and everything inside it back to how they were imported, along with the timing of whatever touches it. If that would make
// labels overlap or leave their word, those are put back too
export function resetLabel(tiers, imported, tierIndex, index) {
	const target = tiers[tierIndex].labels[index];
	if (target.id < 0) return tiers;
	if (!haveSameLabels(tiers, imported)) {
		const source = imported;
		imported = tiers.map((tier, i) => ({ ...tier, labels: tier.labels.map((label, j) =>
			source[i]?.labels[label.id ?? j] || label) }));
	}
	const { start, end } = target;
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
	const words = imported.map(({ labels }, i) => i === 0 ? [] : labels.map((label) => imported[0].labels.indexOf(findWord(imported, label))));
	const texts = new Set([imported[tierIndex].labels[index]]); // Those which also get their text back
	tiers.forEach(({ labels }, i) => labels.forEach(function(label, j) {
		// Older edits could have taken phonemes out of their word
		const isOwn = tierIndex === 0 && words[i][j] === index;
		if (!isOwn && (label.start < start - SAME_TIME || label.end > end + SAME_TIME)) return;
		resetTime(label.start);
		resetTime(label.end);
		if (i > tierIndex) texts.add(imported[i].labels[j]);
	}));
	while (true) {
		const result = tiers.map((tier, i) => ({ ...tier, labels: tier.labels.map(function(label, j) {
			const reset = resets[i][j];
			const original = imported[i].labels[j];
			return reset.start || reset.end ? { ...label, label: texts.has(original) ? original.label : label.label, start: reset.start ? original.start : label.start, end: reset.end ? original.end : label.end } : label;
		}) }));
		let isChanged = false;
		result.forEach(({ labels }, i) => labels.forEach(function(label, j) {
			const old = tiers[i].labels;
			if (label.end <= label.start) isChanged = [resetTime(old[j].start), resetTime(old[j].end)].includes(true) || isChanged;
			if (j > 0 && labels[j - 1].end > label.start + SAME_TIME) isChanged = [resetTime(old[j - 1].end), resetTime(old[j].start)].includes(true) || isChanged;
			const word = i > 0 && result[0].labels[words[i][j]];
			if (word && (label.start < word.start - SAME_TIME || label.end > word.end + SAME_TIME)) {
				const { start, end } = tiers[0].labels[words[i][j]];
				isChanged = [old[j].start, old[j].end, start, end].map(resetTime).includes(true) || isChanged;
			}
		}));
		if (!isChanged) {
			// A newly added neighbour can occupy part of the original interval.
			if (result.some(({ labels }) => labels.some((label, i) => label.end <= label.start || (i && labels[i - 1].end > label.start + SAME_TIME)))) return tiers;
			return result;
		}
	}
}
