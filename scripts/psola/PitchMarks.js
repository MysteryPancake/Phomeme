// Places a mark on the peak of every pitch period, and evenly spaced marks everywhere else

export const Kind = {
	VOICED: 0, // Has a pitch
	NOISE: 1, // Sounds like "s"
	SILENCE: 2,
	BURST: 3 // The start of sounds like "t", which must never be heard twice
};

const NOISE_SPACING = 0.005; // Seconds
const MIN_MARKS = 3; // Pitched sections shorter than this are treated as noise
const SILENCE_VOLUME = 0.02; // Relative to the loud parts
const BURST_JUMP = 10; // How many times more energy a burst has than what came before it

function averageEnergy(samples, start, end) {
	let sum = 0;
	for (let i = Math.round(start); i < Math.round(end); i++) {
		sum += samples[i] * samples[i];
	}
	return end > start ? sum / (end - start) : 0;
}

// A short closure can fit inside the final pitch period. Look either side of that peak
// for a quiet 3 ms followed by a sharp attack. Only used for note boundaries.
export function findRelease(samples, sampleRate, peak, loudness) {
	const step = Math.max(1, Math.round(sampleRate * 0.001));
	const quiet = Math.pow(loudness * SILENCE_VOLUME, 2);
	for (let i = -9; i <= 4; i++) {
		const at = Math.round(peak) + i * step;
		if (at < 3 * step || at + 2 * step > samples.length) continue;
		if (averageEnergy(samples, at - 3 * step, at) < quiet && averageEnergy(samples, at, at + 2 * step) > BURST_JUMP * quiet) return at;
	}
	return null;
}

function classifyUnvoiced(samples, positions, kinds, loudness) {
	const silence = Math.pow(loudness * SILENCE_VOLUME, 2);
	const energies = kinds.map(function(kind, i) {
		return averageEnergy(samples, positions[i], positions[i + 1]);
	});
	for (let i = 0; i < kinds.length; i++) {
		if (kinds[i] !== Kind.NOISE || energies[i] >= silence) continue;
		kinds[i] = Kind.SILENCE;
	}
	for (let i = 1; i < kinds.length; i++) {
		if (kinds[i] !== Kind.NOISE || kinds[i - 1] === Kind.VOICED || kinds[i - 1] === Kind.BURST) continue;
		if (energies[i] > BURST_JUMP * Math.max(energies[i - 1], silence / BURST_JUMP)) {
			kinds[i] = Kind.BURST;
			if (kinds[i + 1] === Kind.NOISE) kinds[i + 1] = Kind.BURST;
		}
	}
}

// Returns the mark positions in samples (peaks can be between samples), and the kind of sound between each mark and the next.
// The first and last marks are always the start and end of the audio. "chains" are from Detection.js
export function createMarks(samples, sampleRate, chains, loudness) {
	const positions = [0];
	const kinds = [];
	const spacing = NOISE_SPACING * sampleRate;

	function fillUntil(end) {
		const start = positions[positions.length - 1];
		if (end <= start) return;
		const count = Math.max(1, Math.round((end - start) / spacing));
		for (let i = 1; i <= count; i++) {
			positions.push(i < count ? Math.round(start + (end - start) * i / count) : end);
			kinds.push(Kind.NOISE);
		}
	}

	for (const chain of chains) {
		const last = positions[positions.length - 1];
		const peaks = chain.filter(function(peak) {
			return peak >= last && peak < samples.length;
		});
		if (peaks.length < MIN_MARKS) continue;
		fillUntil(peaks[0]);
		for (let i = 1; i < peaks.length; i++) {
			positions.push(peaks[i]);
			kinds.push(Kind.VOICED);
		}
	}
	fillUntil(samples.length);
	classifyUnvoiced(samples, positions, kinds, loudness);
	return { positions: positions, kinds: kinds };
}
