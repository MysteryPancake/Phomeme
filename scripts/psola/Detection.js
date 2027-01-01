// Finds the voice using any mix of methods. Each part of a recording can use a different one

import { trackBands } from "./Dio.js";
import { lagMethods, trackLags } from "./LagMethods.js";
import { findPeaks } from "./PeakFinder.js";
import { praatMethods, trackPraat } from "./Praat.js";
import { trackPyin } from "./Pyin.js";
import { trackCrossings } from "./ZeroCrossings.js";

function useLags(id) {
	return function(audio, options) {
		return findPeaks(audio, options, trackLags(audio, lagMethods[id], options));
	};
}

function usePraat(id) {
	return function(audio, options) {
		return findPeaks(audio, options, trackPraat(audio, praatMethods[id], options));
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
	{ id: "praat-cc", quality: "High", name: "Praat raw cross-correlation", find: usePraat("rawCc") },
	{ id: "praat-ac", quality: "High", name: "Praat raw autocorrelation", find: usePraat("rawAc") },
	{ id: "praat-filtered-cc", quality: "High", name: "Praat filtered cross-correlation", find: usePraat("filteredCc") },
	{ id: "praat-filtered-ac", quality: "High", name: "Praat filtered autocorrelation", find: usePraat("filteredAc") },
	{ id: "pyin", quality: "High", name: "Probabilistic YIN (pYIN)", find: function(audio, options) {
		return findPeaks(audio, options, trackPyin(audio, options));
	} }
];

export const detectionDefaults = {
	method: "pyin",
	minPitch: 60, // Hz
	maxPitch: 600, // Hz
	silence: 0.01, // Volume which counts as silence, relative to the loud parts
	trackJumpCost: 0.5, // Cost of moving by one octave between measurements. pYIN, DIO and Praat have their own
	trackSwitchCost: 0.1 // Cost of changing between pitched and unpitched
};

export const MARGIN = 0.1; // Extra seconds to look at around each part, as a method needs to see what's nearby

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
export function joinChains(before, after) {
	const period = (lastOf(before) - before[before.length - 2] + after[1] - after[0]) / 2;
	const gap = after[0] - lastOf(before);
	if (gap > period * 1.6) return false;
	before.push(...(gap < period * 0.6 ? after.slice(1) : after));
	return true;
}

export function findMethod(id) {
	const method = methods.find(function(method) {
		return method.id === id;
	});
	if (!method) throw new Error(`Unknown pitch detection method: ${id}`);
	return method;
}

// Only the peaks between two positions. A single one has no pitch
export function cropChains(chains, start, end) {
	return chains.map(function(chain) {
		return chain.filter(function(peak) {
			return peak >= start && peak < end;
		});
	}).filter(function(chain) {
		return chain.length > 1;
	});
}

// Parts are { start, end, settings }. They never overlap or leave gaps, and are sorted by time. These never change them in place.
// This returns parts with different settings between two positions. Settings left out stay as they were
export function changeParts(parts, settings, start, end) {
	if (end <= start) return parts;
	const changed = [];
	function add(start, end, settings) {
		if (end <= start) return;
		const previous = lastOf(changed);
		if (previous && isSame(previous.settings, settings)) {
			previous.end = end;
		} else {
			changed.push({ start: start, end: end, settings: settings });
		}
	}
	for (const part of parts) {
		add(part.start, Math.min(part.end, start), part.settings);
		add(Math.max(part.start, start), Math.min(part.end, end), Object.assign({}, part.settings, settings));
		add(Math.max(part.start, end), part.end, part.settings);
	}
	return changed;
}

// The settings between two positions. Any which vary are left out
export function getSharedSettings(parts, start, end) {
	const inside = parts.filter(function(part) {
		return part.start < end && part.end > start;
	});
	const shared = {};
	for (const key in detectionDefaults) {
		const value = inside.length > 0 ? inside[0].settings[key] : detectionDefaults[key];
		if (inside.every((part) => part.settings[key] === value)) shared[key] = value;
	}
	return shared;
}

// The parts which cover everything between two positions. The first and last reach as far as they're needed, and no parts means the defaults
export function cropParts(parts, start, end) {
	if (parts.length === 0) return [{ start: start, end: end, settings: detectionDefaults }];
	return parts.map(function(part, i) {
		return {
			start: i === 0 ? start : Math.max(start, part.start),
			end: i === parts.length - 1 ? end : Math.min(end, part.end),
			settings: part.settings
		};
	}).filter((part) => part.end > part.start);
}

export class Detection {
	constructor(audio, settings) {
		this.audio = audio;
		this.cache = [];
		this.parts = [{ start: 0, end: audio.length, settings: Object.assign({}, detectionDefaults, settings) }];
	}

	// Changes the settings between two positions, or everywhere. Settings left out stay as they were
	set(settings, start = 0, end = this.audio.length) {
		this.parts = changeParts(this.parts, settings, Math.max(0, Math.round(start)), Math.min(this.audio.length, Math.round(end)));
	}

	// The settings between two positions. Any which vary are left out
	get(start = 0, end = this.audio.length) {
		return getSharedSettings(this.parts, start, end);
	}

	// Detecting is slow, so reuse earlier results which cover this part
	findPart(part) {
		let found = this.cache.find(function(entry) {
			return entry.start <= part.start && entry.end >= part.end && isSame(entry.settings, part.settings);
		});
		if (!found) {
			const method = findMethod(part.settings.method);
			const margin = MARGIN * this.audio.sampleRate;
			const audio = this.audio.slice(part.start - margin, part.end + margin);
			found = Object.assign({ chains: method.find(audio, part.settings) }, part);
			this.cache.push(found);
		}
		return cropChains(found.chains, part.start, part.end);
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
