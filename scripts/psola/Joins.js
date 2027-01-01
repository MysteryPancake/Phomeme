// Lines up the peaks of two voices while one fades into the other. Otherwise their waves would cancel out, or sound like two people.
// The peaks begin where the first voice has them and end where the second does, and the pitch glides between the two on the way, as fast as one fades into the other

import { Kind } from "./PitchMarks.js";
import { renderGrains, windows, renderDefaults } from "./Psola.js";

const LONGEST_JUMP = 1.7; // How much longer than the period beside it a gap can be, before it's a break in the voice
const FEWEST_PEAKS = 3;
const SHORTEST = 0.5; // Periods which both voices need to share. There's no room to move anything in less
const SEARCH_STEPS = 50;
const CURVE_STEPS = 4; // Straight lines to follow the fade with, between each pair of peaks

// Splits peaks wherever the voice stops
export function findChains(marks) {
	const chains = [];
	let chain = [];
	for (let i = 0; i < marks.length; i++) {
		if (chain.length > 0) {
			const gap = marks[i] - marks[i - 1];
			const beside = chain.length > 1 ? marks[i - 1] - chain[chain.length - 2] : marks[i + 1] - marks[i];
			if (gap > beside * LONGEST_JUMP) {
				chains.push(chain);
				chain = [];
			}
		}
		chain.push(marks[i]);
	}
	chains.push(chain);
	return chains.filter((chain) => chain.length >= FEWEST_PEAKS);
}

// The longest time when both have a voice, as { first, second, start, end }, or null
function findShared(firstChains, secondChains, from, to) {
	let best = null;
	for (const first of firstChains) {
		for (const second of secondChains) {
			const start = Math.max(from, first[0], second[0]);
			const end = Math.min(to, first[first.length - 1], second[second.length - 1]);
			if (end > start && (!best || end - start > best.end - best.start)) best = { first, second, start, end };
		}
	}
	return best;
}

// Which gap between peaks a position is in
function findGap(chain, position) {
	let i = 0;
	while (i < chain.length - 2 && chain[i + 1] <= position) i++;
	return i;
}

function getRate(chain, position) {
	const i = findGap(chain, position);
	return 1 / (chain[i + 1] - chain[i]);
}

// Where to put the peaks of both, or null if there isn't room. The first two and last two belong to one of the voices, so what's outside them doesn't move.
// getMix is how much of the second voice is heard at a position, from 0 to 1. Without it, the pitch glides evenly
function planPeaks({ first, second, start, end }, getMix) {
	const begin = first.findIndex((peak) => peak >= start);
	const finish = second.findLastIndex((peak) => peak <= end);
	const [from, to] = [first[begin], second[finish]];
	if (begin === -1 || finish === -1 || !(to > from)) return null;
	const mix = getMix || ((position) => (position - from) / (to - from));
	// The pitch of each voice only changes at its own peaks, so between those only the fade does
	const edges = [...new Set([from, ...[...first, ...second].filter((peak) => peak > from && peak < to), to])].sort((a, b) => a - b);
	const pieces = [];
	let phase = 0; // How many periods have passed
	for (let i = 1; i < edges.length; i++) {
		const middle = (edges[i - 1] + edges[i]) / 2;
		const rates = [getRate(first, middle), getRate(second, middle)];
		const size = (edges[i] - edges[i - 1]) / CURVE_STEPS;
		for (let step = 0; step < CURVE_STEPS; step++) {
			const left = edges[i - 1] + size * step;
			const right = left + size;
			const [slow, fast] = [left, right].map((position) => rates[0] + (rates[1] - rates[0]) * mix(position));
			pieces.push({ left, right, slow, fast, phase });
			phase += (slow + fast) / 2 * size;
		}
	}
	if (phase < SHORTEST) return null;
	// A whole number of periods has to fit, so the pitch changes slightly all the way along
	const count = Math.max(1, Math.round(phase));
	const peaks = [from];
	for (let i = 1; i < count; i++) {
		const wanted = phase * i / count;
		const { left, right, slow, fast, phase: before } = pieces.findLast((piece) => piece.phase <= wanted);
		let [low, high] = [0, right - left];
		for (let step = 0; step < SEARCH_STEPS; step++) {
			const middle = (low + high) / 2;
			if (before + slow * middle + (fast - slow) * middle * middle / (2 * (right - left)) < wanted) low = middle;
			else high = middle;
		}
		peaks.push(left + (low + high) / 2);
	}
	peaks.push(to);
	if (begin > 0) peaks.unshift(first[begin - 1]);
	if (finish < second.length - 1) peaks.push(second[finish + 1]);
	return peaks;
}

// The sound of a voice at a position, from the peaks on both sides of it. Null if the voice isn't there
function createGrain(chain, position) {
	const i = findGap(chain, position);
	const period = chain[i + 1] - chain[i];
	const progress = (position - chain[i]) / period;
	if (progress < -0.5 || progress > 1.5) return null;
	const createPart = (peak, amount) => ({
		source: chain[peak], amount: amount,
		before: peak > 0 ? chain[peak] - chain[peak - 1] : period,
		after: peak < chain.length - 1 ? chain[peak + 1] - chain[peak] : period
	});
	const isPeak = (value) => Math.abs(progress - value) < 1e-6;
	const parts = progress <= 0 || isPeak(0) ? [createPart(i, 1)] : progress >= 1 || isPeak(1) ? [createPart(i + 1, 1)] : [createPart(i, 1 - progress), createPart(i + 1, progress)];
	return { kind: Kind.VOICED, output: position, reversed: false, parts: parts };
}

// Moves a voice's peaks. Everything before the first and after the last is left as it was
function movePeaks({ channels }, chain, peaks, settings) {
	const grains = peaks.map((peak) => createGrain(chain, peak)).filter(Boolean);
	if (grains.length < 2) return null;
	const length = channels[0].length;
	const moved = renderGrains(channels, grains, length, settings);
	const shape = windows[settings.window];
	const [first, last] = [grains[0], grains[grains.length - 1]];
	const [left, right] = [Math.max(...first.parts.map((part) => part.left)), Math.max(...last.parts.map((part) => part.right))];
	moved.forEach((samples, channel) => {
		for (let i = 0; i < length; i++) {
			const share = i < first.output ? shape(Math.max(0, 1 - (first.output - i) / left)) : i > last.output ? shape(Math.max(0, 1 - (i - last.output) / right)) : 1;
			samples[i] += channels[channel][i] * (1 - share);
		}
	});
	return moved;
}

// Takes two voices as { channels, marks }, which are already in the same place in time, and what to line up. Everything is in samples.
// The channels need some extra on both sides of it, as far as the longest period. The marks are where their peaks are.
// getMix is from planPeaks. Returns both again, with the same length, or null if they don't both have a voice for long enough
export function alignVoices(first, second, from, to, { interpolation = renderDefaults.interpolation, window = renderDefaults.window, getMix } = {}) {
	const shared = findShared(findChains(first.marks), findChains(second.marks), from, to);
	const peaks = shared && planPeaks(shared, getMix);
	if (!peaks) return null;
	const results = [[first, shared.first], [second, shared.second]].map(([voice, chain]) => {
		const channels = movePeaks(voice, chain, peaks, { interpolation, window });
		return channels && { channels: channels, marks: [...voice.marks.filter((mark) => mark < peaks[0]), ...peaks, ...voice.marks.filter((mark) => mark > peaks[peaks.length - 1])] };
	});
	return results.every(Boolean) ? results : null;
}
