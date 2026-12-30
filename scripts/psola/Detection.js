// Finds the voice using any mix of methods. Each part of a recording can use a different one

import { trackBands } from "./Dio.js";
import { lagMethods, trackLags } from "./LagMethods.js";
import { findPeaks } from "./PeakFinder.js";
import { trackCrossings } from "./ZeroCrossings.js";

function useLags(id) {
	return function(audio, options) {
		return findPeaks(audio, options, trackLags(audio, lagMethods[id], options));
	};
}

// Sorted from worst to best and grouped by quality, see docs/psola.md for how they were compared.
// To add one, give it a function which returns chains of peaks, like findPeaks does
export const methods = [
	{ id: "zcr", quality: "Low", name: "Zero-crossing rate (ZCR)", find: function(audio, options) {
		return findPeaks(audio, options, trackCrossings(audio, options));
	} },
	{ id: "acf", quality: "Medium", name: "Autocorrelation (ACF)", find: useLags("acf") },
	{ id: "ncc", quality: "Medium", name: "Normalized cross-correlation (NCC)", find: useLags("ncc") },
	{ id: "mpm", quality: "Medium", name: "McLeod (MPM)", find: useLags("mpm") },
	{ id: "yin", quality: "Medium", name: "YIN", find: useLags("yin") },
	{ id: "dio", quality: "High", name: "Filtered zero crossings (DIO)", find: function(audio, options) {
		return findPeaks(audio, options, trackBands(audio, options));
	} },
	{ id: "amdf", quality: "High", name: "Average magnitude difference (AMDF)", find: useLags("amdf") },
	{ id: "pyin", quality: "High", name: "Probabilistic YIN (pYIN)", find: useLags("pyin") },
	{ id: "peaks", quality: "High", name: "Peak matching", find: function(audio, options) {
		return findPeaks(audio, options);
	} }
];

export const detectionDefaults = {
	method: "peaks",
	minPitch: 60, // Hz
	maxPitch: 600, // Hz
	silence: 0.01, // Volume which counts as silence, relative to the loud parts
	trackJumpCost: 0.5, // Cost of moving by one octave between measurements. Peak matching has its own
	trackSwitchCost: 0.1 // Cost of changing between pitched and unpitched
};

const MARGIN = 0.1; // Extra seconds to look at around each part, as a method needs to see what's nearby

function isSame(a, b) {
	return Object.keys(Object.assign({}, a, b)).every(function(key) {
		return a[key] === b[key];
	});
}

function lastOf(list) {
	return list[list.length - 1];
}

// Two methods can put their peaks on different sides of where they meet, leaving a gap which isn't a whole period.
// Joins them if the voice carries on, so the seam isn't heard as noise
function joinChains(before, after) {
	const period = (lastOf(before) - before[before.length - 2] + after[1] - after[0]) / 2;
	const gap = after[0] - lastOf(before);
	if (gap > period * 1.6) return false;
	before.push(...(gap < period * 0.6 ? after.slice(1) : after));
	return true;
}

export class Detection {
	constructor(audio, settings) {
		this.audio = audio;
		this.cache = [];
		// Parts never overlap or leave gaps, and are sorted by time
		this.parts = [{ start: 0, end: audio.length, settings: Object.assign({}, detectionDefaults, settings) }];
	}

	// Changes the settings between two positions, or everywhere. Settings left out stay as they were
	set(settings, start = 0, end = this.audio.length) {
		const first = Math.max(0, Math.round(start));
		const last = Math.min(this.audio.length, Math.round(end));
		if (last <= first) return;
		const parts = [];
		function add(start, end, settings) {
			if (end <= start) return;
			const previous = lastOf(parts);
			if (previous && isSame(previous.settings, settings)) {
				previous.end = end;
			} else {
				parts.push({ start: start, end: end, settings: settings });
			}
		}
		for (const part of this.parts) {
			add(part.start, Math.min(part.end, first), part.settings);
			add(Math.max(part.start, first), Math.min(part.end, last), Object.assign({}, part.settings, settings));
			add(Math.max(part.start, last), part.end, part.settings);
		}
		this.parts = parts;
	}

	// The settings between two positions. Any which vary are left out
	get(start = 0, end = this.audio.length) {
		const inside = this.parts.filter(function(part) {
			return part.start < end && part.end > start;
		});
		const shared = {};
		for (const key in inside[0].settings) {
			const value = inside[0].settings[key];
			if (inside.every((part) => part.settings[key] === value)) shared[key] = value;
		}
		return shared;
	}

	// Detecting is slow, so reuse earlier results which cover this part
	findPart(part) {
		let found = this.cache.find(function(entry) {
			return entry.start <= part.start && entry.end >= part.end && isSame(entry.settings, part.settings);
		});
		if (!found) {
			const method = methods.find(function(method) {
				return method.id === part.settings.method;
			});
			if (!method) throw new Error(`Unknown pitch detection method: ${part.settings.method}`);
			const margin = MARGIN * this.audio.sampleRate;
			const audio = this.audio.slice(part.start - margin, part.end + margin);
			found = Object.assign({ chains: method.find(audio, part.settings) }, part);
			this.cache.push(found);
		}
		return found.chains.map(function(chain) {
			return chain.filter(function(peak) {
				return peak >= part.start && peak < part.end;
			});
		}).filter(function(chain) {
			return chain.length > 1;
		});
	}

	// Returns a list of chains, each with the position of every peak in one stretch of voice
	findChains() {
		const chains = [];
		for (const part of this.parts) {
			this.findPart(part).forEach(function(chain, i) {
				if (i === 0 && chains.length > 0 && joinChains(lastOf(chains), chain)) return;
				chains.push(chain);
			});
		}
		return chains;
	}
}
