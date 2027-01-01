// Probabilistic YIN, by Mauch and Dixon, 2014. The votes are from their paper, and most settings are from the program they
// released. See "pYIN" in docs/psola.md for what's different and why
//
// 1. YIN gives a cost to every period, and has to pick one threshold for which are good enough. This tries 100 of them instead. Each
//    votes for the shortest period under it, as every multiple of a period also repeats. The votes become probabilities
// 2. The pitch is split into narrow steps, and the most likely path through them wins. It can only move a little at a time, so it can't
//    jump by an octave. It carries on moving while there's no voice, so the pitch can be different afterwards

import { findDips, Frame, lagMethods } from "./LagMethods.js";

const HOP = 256 / 44100; // Seconds between measurements
const WINDOW = 0.02; // Seconds of audio to compare, or one period of the lowest pitch if that's longer. The original has 0.023, which loses voices whose pitch changes very quickly
const THRESHOLDS = 100;
const STRICTNESS = 11.33; // Higher means low thresholds get more of the votes. This is the second number of a beta distribution, and the first is 2
const LEAST_VOTE = 0.01; // How much of the unused votes go to the best period
const STEPS = 60; // In each octave
const REACH = 12; // How many steps the pitch can move between measurements. The original has 5, which skips more voice. From 15 it can jump by an octave
const TRUST = 0.5; // How much to believe the votes about whether there's a voice
const UNVOICED = 0.6; // How much to count there being no voice, so less is skipped. The original has 1
const SWITCH = 0.01; // How likely a voice is to start or stop

// How many of the votes are for thresholds above each one, from 0 to 1
function countVotes() {
	const votes = Array.from({ length: THRESHOLDS }, (_, i) => (i + 1) / THRESHOLDS).map((threshold) => threshold * Math.pow(1 - threshold, STRICTNESS - 1));
	const total = votes.reduce((sum, vote) => sum + vote, 0);
	let above = 0;
	return votes.reverse().map((vote) => above += vote / total).reverse();
}

const VOTES = countVotes();

// Turns dips from YIN into { lag, probability }. They add up to how likely it is that there's a voice
function judgeDips(dips) {
	if (dips.length === 0) return [];
	let used = 0;
	let best = 0;
	const judged = dips.map(({ lag, cost }, i) => {
		if (cost < dips[best].cost) best = i;
		// Shorter periods already took the votes for every threshold they're under
		const votes = VOTES[Math.floor(cost * THRESHOLDS)] || 0;
		const probability = Math.max(0, votes - used);
		used += probability;
		return { lag: lag, probability: probability };
	});
	judged[best].probability += (1 - used) * LEAST_VOTE;
	return judged.filter(({ probability }) => probability > 0);
}

// How likely each move is, which is less the further it goes. These are logarithms, like every score below
const MOVES = Array.from({ length: REACH * 2 + 1 }, (_, i) => Math.log((REACH + 1 - Math.abs(i - REACH)) / ((REACH + 1) * (REACH + 1))));
const STAYS = Math.log(1 - SWITCH);
const SWITCHES = Math.log(SWITCH);

// Finds the most likely path. Each moment is a list of { lag, probability }, and the lags returned are 0 where there's no voice.
// Every step of pitch has two states: voiced, then unvoiced "count" later
export function findLikelyPath(moments, minLag, maxLag) {
	const count = Math.ceil(STEPS * Math.log2(maxLag / minLag)) + 1;
	const getStep = (lag) => Math.round(STEPS * Math.log2(maxLag / lag));
	let scores = new Float64Array(count * 2);
	const origins = moments.map((dips) => {
		const next = new Float64Array(count * 2).fill(-Infinity);
		const origin = new Uint16Array(count * 2);
		const arrive = (state, step, toVoiced, toUnvoiced, likelihood) => {
			for (let from = Math.max(0, step - REACH); from <= Math.min(count - 1, step + REACH); from++) {
				const move = MOVES[from - step + REACH] + likelihood;
				const voiced = scores[from] + move + toVoiced;
				const unvoiced = scores[from + count] + move + toUnvoiced;
				if (voiced > next[state]) {
					next[state] = voiced;
					origin[state] = from;
				}
				if (unvoiced > next[state]) {
					next[state] = unvoiced;
					origin[state] = from + count;
				}
			}
		};
		let total = 0;
		for (const { lag, probability } of dips) {
			const step = getStep(lag);
			if (step < 0 || step >= count) continue;
			total += probability;
			arrive(step, step, STAYS, SWITCHES, Math.log(probability * TRUST));
		}
		const unvoiced = Math.log((1 - total * TRUST) * UNVOICED / count);
		for (let step = 0; step < count; step++) {
			arrive(step + count, step, SWITCHES, STAYS, unvoiced);
		}
		scores = next;
		return origin;
	});
	const path = new Float32Array(moments.length);
	let state = scores.indexOf(Math.max(...scores));
	for (let i = moments.length - 1; i >= 0; i--) {
		if (state < count) path[i] = moments[i].find(({ lag }) => getStep(lag) === state).lag;
		state = origins[i][state];
	}
	return path;
}

// Returns the same as trackLags in LagMethods.js
export function trackPyin(audio, options) {
	const samples = audio.small;
	const hop = HOP * audio.smallRate;
	const minLag = Math.max(2, Math.floor(audio.smallRate / options.maxPitch));
	const maxLag = Math.ceil(audio.smallRate / options.minPitch) + 1;
	const frame = new Frame(samples, Math.max(maxLag, Math.round(WINDOW * audio.smallRate)), maxLag);
	const costs = new Float64Array(maxLag + 1);
	const quietest = audio.smallLoudness * options.silence;
	const moments = [];
	for (let center = 0; center < samples.length; center += hop) {
		frame.center = center;
		if (frame.volume > quietest) {
			costs.fill(1);
			lagMethods.yin.measure(frame, costs, minLag, maxLag);
			moments.push(judgeDips(findDips(costs, minLag, maxLag)));
		} else {
			moments.push([]);
		}
	}
	return { hop: hop, periods: findLikelyPath(moments, minLag - 1, maxLag) };
}
