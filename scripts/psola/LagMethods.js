// The classic ways to find a pitch. Each slides the audio against itself, and looks for the distance ("lag") where it repeats.
// They only disagree on how to measure that, so everything else is shared.
//
// Each method turns one moment of audio into a cost for every lag, where 0 is a perfect repeat

const HOP = 0.005; // Seconds between measurements
const WINDOW = 1.5; // Audio to compare each time, in periods of the lowest pitch. Methods can have their own
const MAX_CANDIDATES = 8;

// "voicing" is the cost of deciding there's no pitch, so lower is stricter.
// "judge" can set all the costs itself, and returns the cost of no pitch.
// "octaveCost" is a preference for short periods, as every multiple of a period also repeats
export const lagMethods = {
	// Mauch and Dixon, 2014. YIN has to pick one threshold for what counts as a repeat, so this tries many and
	// lets them vote. The votes become probabilities, which also decide if there's a pitch at all
	pyin: {
		window: 1, // Any longer and it loses voices whose pitch changes quickly
		octaveCost: 0,
		jumpCost: 0.5,
		switchCost: 0.2,
		bias: 4, // How much more likely a voice is than the votes suggest, as speech is rarely a perfect repeat
		strictness: 8, // Higher means more of the votes go to low thresholds
		scale: 0.03, // Makes the probabilities comparable to the other costs
		measure: function(frame, costs, minLag, maxLag) {
			lagMethods.yin.measure(frame, costs, minLag, maxLag);
		},
		judge: function(dips) {
			const votes = dips.map(() => 0);
			const lowest = dips.reduce((best, dip, i) => dip.cost < dips[best].cost ? i : best, 0);
			let total = 0;
			for (let threshold = 0.01; threshold < 1; threshold += 0.01) {
				const vote = threshold * Math.pow(1 - threshold, this.strictness - 1);
				total += vote;
				const first = dips.findIndex((dip) => dip.cost < threshold);
				if (first >= 0) {
					votes[first] += vote;
				} else if (dips.length > 0) {
					// Nothing was good enough, but leave a small chance that the best one is right
					votes[lowest] += vote * 0.01;
				}
			}
			const costOf = (probability) => -this.scale * Math.log(Math.max(1e-6, probability));
			let voiced = 0;
			dips.forEach(function(dip, i) {
				dip.cost = costOf(votes[i] / total);
				voiced += votes[i] / total;
			});
			return costOf(1 - voiced) + this.scale * this.bias;
		}
	},
	// de Cheveigné and Kawahara, 2002. Compares each difference to the average of the shorter lags
	yin: {
		voicing: 0.6,
		octaveCost: 0.01,
		measure: function(frame, costs, minLag, maxLag) {
			let total = 0;
			for (let lag = 1; lag <= maxLag; lag++) {
				const { product, energyA, energyB, count } = frame.correlate(lag);
				const difference = count > 0 ? Math.max(0, energyA + energyB - 2 * product) / count : 0;
				total += difference;
				costs[lag] = total > 0 ? difference * lag / total : 1;
			}
		}
	},
	// McLeod and Wyvill, 2005. Keeps the best lag between each pair of zero crossings, then treats all the good ones equally
	mpm: {
		voicing: 0.6,
		octaveCost: 0.01,
		measure: function(frame, costs, minLag, maxLag) {
			for (let lag = 1; lag <= maxLag; lag++) {
				const { product, energyA, energyB } = frame.correlate(lag);
				costs[lag] = energyA + energyB > 0 ? 1 - 2 * product / (energyA + energyB) : 1;
			}
		},
		choose: function(candidates, costs) {
			const best = [];
			let previous = 0;
			for (const candidate of candidates) {
				let crossed = best.length === 0;
				for (let lag = previous; lag < candidate.lag && !crossed; lag++) {
					crossed = costs[lag] > 1;
				}
				if (crossed) {
					best.push(candidate);
				} else if (candidate.cost < best[best.length - 1].cost) {
					best[best.length - 1] = candidate;
				}
				previous = Math.floor(candidate.lag);
			}
			const highest = 1 - Math.min(...best.map(function(candidate) {
				return candidate.cost;
			}));
			for (const candidate of best) {
				if (1 - candidate.cost >= highest * 0.9) candidate.cost = 1 - highest;
			}
			return best;
		}
	},
	// Correlation, corrected for the volume of both sides
	ncc: {
		voicing: 0.6,
		octaveCost: 0.02,
		measure: function(frame, costs, minLag, maxLag) {
			for (let lag = minLag - 1; lag <= maxLag; lag++) {
				const { product, energyA, energyB } = frame.correlate(lag);
				const energy = Math.sqrt(energyA * energyB);
				costs[lag] = energy > 0 ? 1 - product / energy : 1;
			}
		}
	},
	// Plain correlation of one fixed piece of audio. Long lags have less to compare, so they always score lower.
	// The negative octave cost makes up for some of that
	acf: {
		voicing: 0.6,
		octaveCost: -0.03,
		measure: function(frame, costs, minLag, maxLag) {
			const energy = frame.correlateFixed(0);
			for (let lag = minLag - 1; lag <= maxLag; lag++) {
				costs[lag] = energy > 0 ? 1 - frame.correlateFixed(lag) / energy : 1;
			}
		}
	},
	// Adds up differences without multiplying, which mattered on old hardware
	amdf: {
		voicing: 0.7,
		pointed: true, // Without squaring, the dips are V shaped
		octaveCost: 0.02,
		measure: function(frame, costs, minLag, maxLag) {
			let total = 0;
			for (let lag = minLag - 1; lag <= maxLag; lag++) {
				costs[lag] = frame.averageDifference(lag);
				total += costs[lag];
			}
			const average = total / (maxLag - minLag + 2);
			for (let lag = minLag - 1; lag <= maxLag; lag++) {
				costs[lag] = average > 0 ? costs[lag] / average : 1;
			}
		}
	}
};

// The audio around one moment
class Frame {
	constructor(samples, size, maxLag) {
		this.samples = samples;
		this.size = size;
		this.fixedSize = size + maxLag;
		this.center = 0;
		// Running total of the energy, so the energy of any range is a single subtraction
		this.energy = new Float64Array(samples.length + 1);
		for (let i = 0; i < samples.length; i++) {
			this.energy[i + 1] = this.energy[i] + samples[i] * samples[i];
		}
	}

	energyBetween(start, end) {
		return this.energy[end] - this.energy[start];
	}

	multiply(start, end, lag) {
		const samples = this.samples;
		let product = 0;
		for (let i = start; i < end; i++) {
			product += samples[i] * samples[i + lag];
		}
		return product;
	}

	// Both sides are centered, so the result belongs to this moment whatever the lag
	range(lag) {
		const start = Math.round(this.center - (this.size + lag) / 2);
		const first = Math.max(0, start);
		return { start: first, end: Math.max(first, Math.min(this.samples.length - lag, start + this.size)) };
	}

	correlate(lag) {
		const { start, end } = this.range(lag);
		return {
			product: this.multiply(start, end, lag),
			energyA: this.energyBetween(start, end),
			energyB: this.energyBetween(start + lag, end + lag),
			count: end - start
		};
	}

	correlateFixed(lag) {
		const start = Math.round(this.center - this.fixedSize / 2);
		return this.multiply(Math.max(0, start), Math.min(this.samples.length, start + this.fixedSize) - lag, lag);
	}

	averageDifference(lag) {
		const { start, end } = this.range(lag);
		let total = 0;
		for (let i = start; i < end; i++) {
			total += Math.abs(this.samples[i] - this.samples[i + lag]);
		}
		return end > start ? total / (end - start) : 0;
	}

	get volume() {
		const { start, end } = this.range(0);
		return end > start ? Math.sqrt(this.energyBetween(start, end) / (end - start)) : 0;
	}
}

// Finds every dip in the costs. The real bottom is usually between two lags, so estimate it with a parabola or a V.
// Ignoring that favours pitches which are an octave too low
function findDips(costs, minLag, maxLag, pointed) {
	const dips = [];
	for (let lag = minLag; lag < maxLag; lag++) {
		const left = costs[lag - 1] - costs[lag];
		const right = costs[lag + 1] - costs[lag];
		if (left <= 0 || right < 0) continue;
		const width = pointed ? Math.max(left, right) : left + right;
		const shift = (left - right) / (2 * width);
		const depth = pointed ? Math.abs(left - right) / 2 : (left - right) * shift / 4;
		dips.push({ lag: lag + shift, cost: Math.max(0, costs[lag] - depth) });
	}
	return dips;
}

// Finds the path through every moment with the lowest total cost, so one bad moment can't cause a jump.
// Each moment is a list of { lag, cost }, where a lag of 0 means no pitch
export function findPath(moments, jumpCost, switchCost) {
	let totals = [0];
	let previous = [{ lag: 0 }];
	const origins = moments.map(function(moment) {
		const newTotals = [];
		const origin = moment.map(function(candidate) {
			let best = 0;
			let lowest = Infinity;
			for (let i = 0; i < previous.length; i++) {
				let cost = totals[i];
				if (previous[i].lag > 0 && candidate.lag > 0) {
					cost += jumpCost * Math.abs(Math.log2(candidate.lag / previous[i].lag));
				} else if (previous[i].lag !== candidate.lag) {
					cost += switchCost;
				}
				if (cost < lowest) {
					lowest = cost;
					best = i;
				}
			}
			newTotals.push(lowest + candidate.cost);
			return best;
		});
		totals = newTotals;
		previous = moment;
		return origin;
	});
	const path = new Float32Array(moments.length);
	let index = totals.indexOf(Math.min(...totals));
	for (let i = moments.length - 1; i >= 0; i--) {
		path[i] = moments[i][index].lag;
		index = origins[i][index];
	}
	return path;
}

// Returns { hop, periods }, with a period for every hop, or 0 for no pitch. Both are in samples of the small audio
export function trackLags(audio, method, options) {
	const samples = audio.small;
	const hop = HOP * audio.smallRate;
	const minLag = Math.max(2, Math.floor(audio.smallRate / options.maxPitch));
	const maxLag = Math.ceil(audio.smallRate / options.minPitch) + 1;
	const frame = new Frame(samples, Math.round((method.window || WINDOW) * maxLag), maxLag);
	const costs = new Float64Array(maxLag + 1);
	const quietest = audio.smallLoudness * options.silence;
	const moments = [];
	for (let center = 0; center < samples.length; center += hop) {
		frame.center = center;
		const moment = [{ lag: 0, cost: method.voicing || 0 }];
		if (frame.volume > quietest) {
			costs.fill(1);
			method.measure(frame, costs, minLag, maxLag);
			let dips = findDips(costs, minLag, maxLag, method.pointed);
			if (method.choose && dips.length > 0) dips = method.choose(dips, costs);
			if (method.judge) moment[0].cost = method.judge(dips);
			for (const dip of dips) {
				dip.cost += method.octaveCost * Math.log2(dip.lag / minLag);
			}
			dips.sort(function(a, b) {
				return a.cost - b.cost;
			});
			moment.push(...dips.slice(0, MAX_CANDIDATES));
		}
		moments.push(moment);
	}
	return { hop: hop, periods: findPath(moments, method.jumpCost || options.trackJumpCost, method.switchCost || options.trackSwitchCost) };
}
