// Lines up the peaks of two voices while one fades into the other. Otherwise their waves would cancel out, or sound like two people.
// The peaks begin where the first voice has them and end where the second does, and the pitch glides between the two on the way, as fast as one fades into the other.
// Either voice can stop and start again on the way, so every time when both have one is lined up

import { Kind } from "./PitchMarks.js";
import { renderGrains, windows, renderDefaults } from "./Psola.js";

const LONGEST_JUMP = 1.7; // How much longer than the period beside it a gap can be, before it's a break in the voice
const FEWEST_PEAKS = 3;
const SHORTEST = 0.5; // Periods which both voices need to share. There's no room to move anything in less
const SEARCH_STEPS = 50;
const QUIETEST = 0.2; // How much of the mix a voice has to be for the other to follow it when that one starts or stops
const RAMP = 4; // Periods for the pitch to leave or reach a voice which carries on by itself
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

// Every time when both have a voice, as a list of { first, second, start, end } in order. They never overlap
function findShared(firstChains, secondChains, from, to) {
	const shared = [];
	for (const first of firstChains) {
		for (const second of secondChains) {
			const start = Math.max(from, first[0], second[0]);
			const end = Math.min(to, first[first.length - 1], second[second.length - 1]);
			if (end > start) shared.push({ first, second, start, end });
		}
	}
	return shared.sort((a, b) => a.start - b.start);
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

// Which voice doesn't move at the edge of a time they share, as 0 for the first or 1 for the second. It's whichever carries on past there, so it stays in step with
// the rest of itself. If both do, or that one is nearly silent, it's the louder one
function findLeader(carriesOn, mix) {
	const louder = mix < 0.5 ? 0 : 1;
	if (carriesOn[0] === carriesOn[1]) return louder;
	const leader = carriesOn[0] ? 0 : 1;
	return (leader === 0 ? 1 - mix : mix) < QUIETEST ? louder : leader;
}

// Where to put the peaks of both, or null if there isn't room. The first two and last two belong to one of the voices, so what's outside them doesn't move.
// getMix is how much of the second voice is heard at a position, from 0 to 1
function planPeaks({ first, second, start, end }, getMix) {
	const voices = [first, second];
	const leaders = [findLeader(voices.map((chain) => chain[0] < start), getMix(start)), findLeader(voices.map((chain) => chain[chain.length - 1] > end), getMix(end))];
	const [opening, closing] = leaders.map((leader) => voices[leader]);
	const begin = opening.findIndex((peak) => peak >= start);
	const finish = closing.findLastIndex((peak) => peak <= end);
	const [from, to] = [opening[begin], closing[finish]];
	if (begin === -1 || finish === -1 || !(to > from)) return null;
	// At both edges the pitch is the leader's, or it would jump there
	const ramps = [opening[begin + 1] - from, to - closing[finish - 1]].map((period) => Math.min((to - from) / 2, (period || Infinity) * RAMP));
	const mix = (position) => {
		const wanted = getMix(position);
		const [side, distance] = position - from < to - position ? [0, position - from] : [1, to - position];
		const progress = Math.min(1, distance / ramps[side]);
		return leaders[side] + (wanted - leaders[side]) * progress * progress * (3 - 2 * progress);
	};
	// How much each place changes to fit a whole number of periods. It's nothing at both ends, or the pitch would jump where the join begins and finishes
	const getWeight = (position) => Math.pow(Math.sin(Math.PI * (position - from) / (to - from)), 2);
	// The pitch of each voice only changes at its own peaks, so between those only the fade does
	const edges = [...new Set([from, ...[...first, ...second].filter((peak) => peak > from && peak < to), to])].sort((a, b) => a - b);
	const pieces = [];
	let [phase, room] = [0, 0]; // How many periods have passed, and the same with the weights
	for (let i = 1; i < edges.length; i++) {
		const middle = (edges[i - 1] + edges[i]) / 2;
		const rates = [getRate(first, middle), getRate(second, middle)];
		const size = (edges[i] - edges[i - 1]) / CURVE_STEPS;
		for (let step = 0; step < CURVE_STEPS; step++) {
			const left = edges[i - 1] + size * step;
			const right = left + size;
			const [slow, fast] = [left, right].map((position) => rates[0] + (rates[1] - rates[0]) * mix(position));
			pieces.push({ left, right, slow, fast });
			phase += (slow + fast) / 2 * size;
			room += (slow * getWeight(left) + fast * getWeight(right)) / 2 * size;
		}
	}
	if (phase < SHORTEST) return null;
	// A whole number of periods has to fit, so the pitch changes slightly, the most in the middle
	const count = Math.max(1, Math.round(phase));
	const change = (count - phase) / room;
	let total = 0;
	for (const piece of pieces) {
		piece.slow *= 1 + change * getWeight(piece.left);
		piece.fast *= 1 + change * getWeight(piece.right);
		piece.phase = total;
		total += (piece.slow + piece.fast) / 2 * (piece.right - piece.left);
	}
	const peaks = [from];
	for (let i = 1; i < count; i++) {
		const wanted = total * i / count; // They only differ by rounding errors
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
	if (begin > 0) peaks.unshift(opening[begin - 1]);
	if (finish < closing.length - 1) peaks.push(closing[finish + 1]);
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

// Moves a voice's peaks. Everything before the first and after the last is left as it was in "before", which can already have others moved
function movePeaks({ channels }, before, chain, peaks, settings) {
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
			samples[i] += before[channel][i] * (1 - share);
		}
	});
	return moved;
}

// Takes two voices as { channels, marks }, which are already in the same place in time, and what to line up. Everything is in samples.
// The channels need some extra on both sides of it, as far as the longest period. The marks are where their peaks are.
// getMix is from planPeaks, and without it the pitch glides evenly. Returns both again, with the same length, or null if they don't both have a voice for long enough
export function alignVoices(first, second, from, to, { interpolation = renderDefaults.interpolation, window = renderDefaults.window, getMix } = {}) {
	const voices = [first, second];
	const mix = getMix || ((position) => Math.max(0, Math.min(1, (position - from) / (to - from))));
	let results = null;
	for (const shared of findShared(findChains(first.marks), findChains(second.marks), from, to)) {
		const peaks = planPeaks(shared, mix);
		if (!peaks) continue;
		const last = results || voices;
		const moved = [shared.first, shared.second].map((chain, i) => movePeaks(voices[i], last[i].channels, chain, peaks, { interpolation, window }));
		if (!moved.every(Boolean)) continue;
		results = moved.map((channels, i) => {
			const { marks } = last[i];
			return { channels: channels, marks: [...marks.filter((mark) => mark < peaks[0]), ...peaks, ...marks.filter((mark) => mark > peaks[peaks.length - 1])] };
		});
	}
	return results;
}
