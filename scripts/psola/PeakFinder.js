// Finds the peaks of a voice directly, instead of guessing the pitch first and looking for peaks which fit.
//
// 1. Every bump in the waveform which could be a pitch peak is a candidate
// 2. Any two candidates a sensible distance apart are compared. If the audio around both looks the same,
//    they are probably one period apart
// 3. The chain of candidates with the best total score wins. Chains prefer matching shapes, steady spacing and tall peaks
//
// The pitch is then just the distance between peaks. There is no FFT, so nothing is rounded to frequency bins.
//
// Methods like YIN work the other way around. They find a pitch for every moment, which can be passed in here as a guide.
// The same search then finds the real peaks which fit it

export const peakDefaults = {
	voicing: 0.6, // How different neighbouring periods can be before it counts as noise, from 0 to 1
	silence: 0.01, // Volume which counts as silence, relative to the loud parts
	width: 0.75, // How much audio to compare on each side of a peak, in periods
	slide: 0.15, // How far a peak can wobble, in periods
	slideCost: 0.5, // Preference for peaks which don't wobble
	hold: 0.05, // How strongly marks stick to the peaks, compared to keeping the spacing steady
	shortCost: 0.05, // Preference for short periods, as every multiple of a period also matches
	heightReward: 0.05, // Preference for the tallest peaks
	jumpCost: 0.005, // Seconds of perfect voice needed to make up for a jump of one octave
	startCost: 0.003 // Seconds of perfect voice needed to make up for starting a new chain
};

// The guide already decided where the voice is, so accept nearly anything which fits it
const guidedOptions = { voicing: 1.5, shortCost: 0 };
const GUIDE_RANGE = 1.25; // How far the peaks can be from the guide, as a ratio

// Finds every bump which could be a peak. The real peak isn't always taller than the bumps beside it, so keep them all
function findCandidates(samples, polarity, maxPeriod, quietest) {
	const candidates = [];
	for (let i = 1; i < samples.length - 1; i++) {
		const height = samples[i] * polarity;
		if (height > quietest && height >= samples[i - 1] * polarity && height > samples[i + 1] * polarity) {
			candidates.push({ position: i, height: height, relativeHeight: 0, links: [] });
		}
	}
	// Compare each height to its neighbours
	let first = 0;
	for (let i = 0; i < candidates.length; i++) {
		while (candidates[first].position < candidates[i].position - maxPeriod) first++;
		let highest = 0;
		for (let j = first; j < candidates.length && candidates[j].position <= candidates[i].position + maxPeriod; j++) {
			highest = Math.max(highest, candidates[j].height);
		}
		candidates[i].relativeHeight = candidates[i].height / highest;
	}
	return candidates;
}

// How alike the audio is around two positions, from -1 to 1. Big differences in volume count against it,
// as the ringing after a voice stops also repeats, but fades much faster than a voice does
function similarity(samples, a, b, reach) {
	const start = Math.max(-reach, -a);
	const end = Math.min(reach, samples.length - 1 - b);
	const count = end - start + 1;
	let sumA = 0;
	let sumB = 0;
	let squaresA = 0;
	let squaresB = 0;
	let products = 0;
	for (let i = start; i <= end; i++) {
		const valueA = samples[a + i];
		const valueB = samples[b + i];
		sumA += valueA;
		sumB += valueB;
		squaresA += valueA * valueA;
		squaresB += valueB * valueB;
		products += valueA * valueB;
	}
	const energy = squaresA - sumA * sumA / count + squaresB - sumB * sumB / count;
	return energy > 0 ? 2 * (products - sumA * sumB / count) / energy : 0;
}

// The tallest point can wobble between periods, so this slides the second position to where the audio matches best
function bestMatch(samples, a, b, reach, slide) {
	const start = similarity(samples, a, b, reach);
	let best = { difference: 1 - start, shift: 0 };
	for (const direction of [-1, 1]) {
		let last = start;
		for (let i = 1; i <= slide; i++) {
			const next = similarity(samples, a, b + i * direction, reach);
			if (next <= last) break;
			last = next;
			if (1 - next < best.difference) best = { difference: 1 - next, shift: i * direction };
		}
	}
	return best;
}

// Links are pairs of candidates which could be one period apart. Each one remembers the best chain leading to it
function findBestChains(samples, candidates, limitsAt, sampleRate, options) {
	let ended = { score: 0, link: null }; // The best result with no chain in progress
	let waiting = []; // Finished links, until the candidates reach their end
	for (let i = 0; i < candidates.length; i++) {
		const from = candidates[i];
		// Chains which end here or earlier can be followed by a new one
		waiting = waiting.filter(function(link) {
			if (link.to.position > from.position) return true;
			if (link.score > ended.score) ended = { score: link.score, link: link };
			return false;
		});
		const before = ended;
		const { minPeriod, maxPeriod } = limitsAt(from.position);
		for (let j = i + 1; j < candidates.length; j++) {
			const to = candidates[j];
			const gap = to.position - from.position;
			if (gap > maxPeriod) break;
			if (gap < minPeriod) continue;
			const match = bestMatch(samples, from.position, to.position, Math.round(gap * options.width), Math.round(gap * options.slide));
			const difference = match.difference + options.slideCost * Math.abs(match.shift) / gap;
			const period = gap + match.shift;
			// Hopeless links would only slow things down
			if (difference > options.voicing * 2) continue;
			const height = (from.relativeHeight + to.relativeHeight) / 2 - 1;
			const quality = options.voicing - difference - options.shortCost * Math.log2(gap / minPeriod) + options.heightReward * height;
			const link = { from: from, to: to, period: period, score: before.score - options.startCost, previous: null, earlier: before.link };
			for (const previous of from.links) {
				const score = previous.score - options.jumpCost * Math.abs(Math.log2(period / previous.period));
				if (score > link.score) {
					link.score = score;
					link.previous = previous;
				}
			}
			link.score += quality * gap / sampleRate;
			to.links.push(link);
			waiting.push(link);
		}
		from.links = null;
	}
	for (const link of waiting) {
		if (link.score > ended.score) ended = { score: link.score, link: link };
	}

	const chains = [];
	let link = ended.link;
	while (link) {
		const chain = { peaks: [link.to.position], periods: [] };
		while (true) {
			chain.peaks.push(link.from.position);
			chain.periods.push(link.period);
			if (!link.previous) break;
			link = link.previous;
		}
		chain.peaks.reverse();
		chain.periods.reverse();
		chains.push(chain);
		link = link.earlier;
	}
	return chains.reverse();
}

// Measures the distance between two matching positions to a fraction of a sample
function measurePeriod(samples, position, guess, reach, slide) {
	let best = guess;
	let highest = -Infinity;
	for (let period = guess - slide; period <= guess + slide; period++) {
		const match = similarity(samples, position, position + period, reach);
		if (match > highest) {
			highest = match;
			best = period;
		}
	}
	const before = similarity(samples, position, position + best - 1, reach);
	const after = similarity(samples, position, position + best + 1, reach);
	const curve = before + after - 2 * highest;
	const offset = curve < 0 ? (before - after) / (2 * curve) : 0;
	return best + Math.max(-0.5, Math.min(0.5, offset));
}

// Peaks wobble, but the period is steady. This finds the positions which stay closest to both, using least squares.
// Each position only depends on its neighbours, so one pass forwards and one backwards solves it exactly
function settle(peaks, periods, hold) {
	const last = peaks.length - 1;
	const ratios = [];
	const values = [];
	for (let i = 0; i <= last; i++) {
		let diagonal = hold;
		let value = hold * peaks[i];
		if (i > 0) {
			diagonal += 1;
			value += periods[i - 1];
		}
		if (i < last) {
			diagonal += 1;
			value -= periods[i];
		}
		if (i > 0) {
			diagonal -= ratios[i - 1];
			value += values[i - 1];
		}
		ratios.push(1 / diagonal);
		values.push(value / diagonal);
	}
	for (let i = last - 1; i >= 0; i--) {
		values[i] += ratios[i] * values[i + 1];
	}
	return values;
}

// Returns a list of chains. Each is a list of positions in samples, one for every pitch period.
// Positions can be between samples. The guide is { hop, periods } from another method, and is optional
export function findPeaks(audio, settings, guide) {
	const options = Object.assign({}, peakDefaults, guide ? guidedOptions : {}, settings);
	const { small, smooth, step, smallRate } = audio;
	const range = {
		minPeriod: Math.max(2, Math.floor(smallRate / options.maxPitch)),
		maxPeriod: Math.ceil(smallRate / options.minPitch)
	};
	function limitsAt(position) {
		if (!guide) return range;
		const period = guide.periods[Math.min(guide.periods.length - 1, Math.round(position / guide.hop))];
		// No gap can fit between these limits, so nothing is found where there's no pitch
		return period > 0 ? { minPeriod: period / GUIDE_RANGE, maxPeriod: period * GUIDE_RANGE } : { minPeriod: 1, maxPeriod: 0 };
	}
	const candidates = findCandidates(small, audio.polarity, range.maxPeriod, audio.smallLoudness * options.silence);
	const chains = findBestChains(small, candidates, limitsAt, smallRate, options);
	return chains.map(function(chain) {
		const peaks = chain.peaks.map(function(position) {
			return position * step;
		});
		const periods = chain.periods.map(function(period, i) {
			const guess = period * step;
			return measurePeriod(smooth, peaks[i], guess, Math.round(guess * options.width), step);
		});
		return settle(peaks, periods, options.hold).map(function(position) {
			return position + audio.offset;
		});
	});
}
