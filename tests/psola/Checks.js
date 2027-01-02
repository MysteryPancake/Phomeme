// Automatic checks using made up voices, where the right answer is known

import { Psola, windowNames, windows } from "../../scripts/psola/Psola.js";
import { changeParts, detectionDefaults, getSharedSettings, methods } from "../../scripts/psola/Detection.js";
import { lagMethods } from "../../scripts/psola/LagMethods.js";
import { findLoudest, praatMethods, trackPraat } from "../../scripts/psola/Praat.js";
import { VoiceAudio } from "../../scripts/psola/VoiceAudio.js";
import { findLikelyPath } from "../../scripts/psola/Pyin.js";
import { createInterpolator, interpolations } from "../../scripts/audio/Resample.js";
import { alignVoices, findChains } from "../../scripts/psola/Joins.js";
import { GrainLoop } from "../../scripts/psola/GrainLoop.js";
import { Kind } from "../../scripts/psola/PitchMarks.js";
import { planGrains } from "../../scripts/psola/Grains.js";
import { getNeeded, VoiceRegions } from "../../scripts/psola/VoiceRegions.js";

const sampleRate = 44100;

function createNoise() {
	let seed = 12345;
	return function() {
		seed = seed * 16807 % 2147483647;
		return seed / 2147483647 * 2 - 1;
	};
}

function resonate(samples, frequency, bandwidth) {
	const radius = Math.exp(-Math.PI * bandwidth / sampleRate);
	const a = 2 * radius * Math.cos(2 * Math.PI * frequency / sampleRate);
	const b = -radius * radius;
	let last = 0;
	let older = 0;
	return samples.map(function(value) {
		const result = value + a * last + b * older;
		older = last;
		last = result;
		return result;
	});
}

function setVolume(samples, volume) {
	const peak = samples.reduce(function(max, value) {
		return Math.max(max, Math.abs(value));
	}, 0);
	return samples.map(function(value) {
		return value / peak * volume;
	});
}

// A pulse for every pitch period, passed through the resonances of an "ah"
export function createVowel(seconds, pitchAt, volume = 0.5) {
	let samples = new Float64Array(Math.round(seconds * sampleRate));
	let phase = 0;
	for (let i = 0; i < samples.length; i++) {
		phase += pitchAt(i / samples.length) / sampleRate;
		if (phase >= 1) {
			phase -= 1;
			// Share the pulse between two samples, so the pitch isn't rounded
			const late = phase / (pitchAt(i / samples.length) / sampleRate);
			samples[i] += 1 - late;
			if (i > 0) samples[i - 1] += late;
		}
	}
	for (const formant of [[700, 90], [1200, 110], [2600, 160]]) {
		samples = resonate(samples, formant[0], formant[1]);
	}
	return setVolume(samples, volume);
}

export function createHiss(seconds, volume = 0.1) {
	const noise = createNoise();
	const samples = new Float64Array(Math.round(seconds * sampleRate)).map(noise);
	return setVolume(resonate(samples, 6000, 2500), volume);
}

export function join(...parts) {
	const length = parts.reduce(function(total, part) {
		return total + part.length;
	}, 0);
	const result = new Float32Array(length);
	let offset = 0;
	for (const part of parts) {
		result.set(part, offset);
		offset += part.length;
	}
	return result;
}

function steady(frequency) {
	return function() {
		return frequency;
	};
}

function silence(seconds) {
	return new Float32Array(Math.round(seconds * sampleRate));
}

export function largestDifference(a, b, offset = 0) {
	let largest = 0;
	for (let i = 0; i < a.length; i++) {
		largest = Math.max(largest, Math.abs(a[i] - b[i + offset]));
	}
	return largest;
}

function cents(a, b) {
	return Math.abs(1200 * Math.log2(a / b));
}

// Compares the distance between the library's marks to the real pitch. "getPitch" gives the pitch at a time in seconds.
// Some periods at both ends can be skipped, as those can be wrong where a voice stops suddenly, see docs/todo.md
function measureMarks(samples, getPitch, detection, skipped = 0) {
	const marks = new Psola([samples], sampleRate, detection).marks;
	const errors = [];
	let covered = 0;
	for (let i = 0; i < marks.kinds.length; i++) {
		if (marks.kinds[i] !== Kind.VOICED) continue;
		const period = marks.positions[i + 1] - marks.positions[i];
		covered += period;
		errors.push(cents(sampleRate / period, getPitch((marks.positions[i] + period / 2) / sampleRate)));
	}
	return { covered: covered / samples.length, furthest: errors.length > skipped * 2 ? Math.max(...errors.slice(skipped, errors.length - skipped)) : Infinity };
}

// Measures the pitch without using the library, as a second opinion. Finds the first distance where the middle of the
// audio nearly repeats, which is enough for these clean voices
function middlePitch(samples) {
	const size = 2000;
	const longest = Math.round(sampleRate / 50);
	const start = Math.round((samples.length - size - longest) / 2);
	const differences = [];
	for (let gap = 0; gap <= longest; gap++) {
		let total = 0;
		for (let i = start; i < start + size; i++) {
			total += Math.pow(samples[i] - samples[i + gap], 2);
		}
		differences.push(total);
	}
	const limit = Math.max(...differences) * 0.15;
	for (let gap = Math.round(sampleRate / 800); gap < longest; gap++) {
		const left = differences[gap - 1] - differences[gap];
		const right = differences[gap + 1] - differences[gap];
		if (differences[gap] > limit || left <= 0 || right < 0) continue;
		return sampleRate / (gap + (left - right) / (2 * (left + right)));
	}
	return NaN;
}

function rms(samples, start = 0, end = samples.length) {
	let sum = 0;
	for (let i = start; i < end; i++) {
		sum += samples[i] * samples[i];
	}
	return Math.sqrt(sum / (end - start));
}

// The loudest frequency between two limits, ignoring the harmonics by using a short window
function findFormant(samples, low, high) {
	const size = 256;
	let best = 0;
	let bestPower = 0;
	for (let frequency = low; frequency <= high; frequency += 10) {
		let power = 0;
		for (let start = samples.length / 4; start < samples.length * 3 / 4; start += 97) {
			let real = 0;
			let imaginary = 0;
			for (let i = 0; i < size; i++) {
				const value = samples[Math.floor(start) + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / size));
				real += value * Math.cos(2 * Math.PI * frequency * i / sampleRate);
				imaginary += value * Math.sin(2 * Math.PI * frequency * i / sampleRate);
			}
			power += real * real + imaginary * imaginary;
		}
		if (power > bestPower) {
			bestPower = power;
			best = frequency;
		}
	}
	return best;
}

// Repeating one peak of a voice, for hearing notes while they're held
function checkLoops(check) {
	const vowel = Float32Array.from(createVowel(1, (x) => 120 + 40 * x));
	const [peaks] = new Psola([vowel], sampleRate).detection.findChains();
	const marks = peaks.slice(1, -1).map((peak, i) => ({ source: peak, before: peak - peaks[i], after: peaks[i + 2] - peak }));
	const play = function(targets, settings = {}, size = 128) {
		const loop = new GrainLoop(sampleRate, { channels: [vowel], first: 0, marks: marks, formants: 1, window: "hann", interpolation: "sinc16", blend: true, ...settings });
		const outputs = [0, 1].map(() => new Float32Array(Math.floor(sampleRate * 0.5 / size) * size));
		for (let start = 0; start < outputs[0].length; start += size) {
			const { position, pitch } = targets(start / outputs[0].length);
			loop.moveTo(position, pitch);
			loop.read(outputs.map((samples) => samples.subarray(start, start + size)));
		}
		return outputs;
	};
	const pitches = [60, 140, 300].map((pitch) => [pitch, middlePitch(play(() => ({ position: 20000, pitch: pitch }))[0])]);
	check("A held peak repeats at any pitch", pitches.every(([wanted, found]) => Math.abs(cents(found, wanted)) < 5), pitches.map(([, found]) => `${found.toFixed(1)} Hz`).join());
	const moved = play((progress) => ({ position: 20000, pitch: progress < 0.5 ? 140 : 210 }))[0];
	const soon = middlePitch(moved.slice(moved.length / 2 + sampleRate * 0.03).slice(0, 3000));
	check("A new pitch is reached within 0.03 seconds", Math.abs(cents(soon, 210)) < 10, `${soon.toFixed(1)} Hz`);
	const formants = [1, 1.3].map((formants) => findFormant(play(() => ({ position: 20000, pitch: 140 }), { formants: formants })[0], 400, 1100));
	check("Held peaks have their formants shifted", Math.abs(formants[1] / formants[0] - 1.3) < 0.08, formants.join(" and "));
	const shapes = windowNames.map((window) => play(() => ({ position: 20000, pitch: 200 }), { window: window })[0]);
	check("Held peaks use the chosen window", shapes.slice(1).every((samples) => largestDifference(samples, shapes[0]) > 1e-3), windowNames.join());
	const scrub = (progress) => ({ position: 5000 + Math.floor(progress * 8) * 4000, pitch: progress < 0.5 ? 120 : 240 });
	const getJump = (samples) => samples.reduce((most, value, i) => i === 0 ? 0 : Math.max(most, Math.abs(value - samples[i - 1])), 0);
	const [left, right] = play(scrub);
	check("Moving through a voice has no clicks", getJump(left) < getJump(vowel) * 1.5 && largestDifference(left, right) === 0, `${getJump(left).toFixed(3)}, was ${getJump(vowel).toFixed(3)}`);
	const [short, long] = [128, 441].map((size) => play(() => ({ position: 20000, pitch: 200 }), {}, size)[0].slice(0, 20000));
	const difference = largestDifference(short, long);
	check("The size of the blocks doesn't matter", difference < 1e-6, `Largest difference: ${difference.toExponential(1)}`);
}

// Returns a list of { name, passed, detail }
// Only searching the parts of a recording which are used
function checkRegions(check) {
	const glide = createVowel(4, (x) => 110 + 60 * x);
	const whole = new Psola([glide], sampleRate);
	const renderPart = function(regions, samples, start, end, settings = {}) {
		const { first, last } = getNeeded(start, end, samples.length, sampleRate);
		return regions.render([samples.slice(first, last)], first, { ...settings, start: start, end: end }).channels[0];
	};
	const regions = new VoiceRegions([glide], sampleRate);
	const { loudness, smallLoudness, polarity } = whole.detection.audio;
	const same = regions.measurements;
	check("Measuring a recording gives the same answers without searching it", same.loudness === loudness && same.polarity === polarity && Math.abs(same.smallLoudness - smallLoudness) < 1e-6, `${same.smallLoudness} and ${smallLoudness}`);
	const [partStart, partEnd] = [50000, 70000];
	const untouched = largestDifference(renderPart(regions, glide, partStart, partEnd), glide.slice(partStart, partEnd));
	check("Part of a recording matches the original if nothing is shifted", untouched < 1e-5, `Largest difference: ${untouched.toExponential(1)}`);
	const searched = regions.getSearched(detectionDefaults).reduce((total, part) => total + part.end - part.start, 0);
	check("Only the part which is used is searched, with some padding", searched < partEnd - partStart + 0.21 * sampleRate, `${(searched / sampleRate).toFixed(2)} of ${glide.length / sampleRate} seconds`);
	const findNearest = (peak) => whole.detection.findChains().flat().reduce((best, other) => Math.min(best, Math.abs(other - peak)), Infinity);
	const furthest = Math.max(...regions.getSearched(detectionDefaults)[0].chains.flat().map(findNearest));
	check("Searching part of a recording finds the same peaks", furthest < 2, `Furthest: ${furthest.toFixed(2)} samples`);
	renderPart(regions, glide, 100000, 110000);
	const before = regions.getSearched(detectionDefaults).length;
	renderPart(regions, glide, 60000, 105000);
	const chains = regions.getSearched(detectionDefaults)[0].chains;
	const gaps = chains.flatMap((chain) => chain.slice(1).map((peak, j) => peak - chain[j]));
	const steps = gaps.slice(1).map((gap, j) => Math.abs(gap / gaps[j] - 1));
	check("Parts which were searched separately join without a jump", before === 2 && regions.getSearched(detectionDefaults).length === 1 && chains.length === 1 && Math.max(...steps) < 0.03, `${chains.length} chains, largest change ${(Math.max(...steps) * 100).toFixed(1)}%`);
	const settled = JSON.stringify(regions.getSearched(detectionDefaults));
	renderPart(regions, glide, 52000, 90000);
	check("Nothing is searched twice", JSON.stringify(regions.getSearched(detectionDefaults)) === settled);
	const higher = renderPart(regions, glide, partStart, partEnd, { pitch: 1.5, stretch: 2 });
	const expected = 1.5 * (110 + 60 * (partStart + partEnd) / 2 / glide.length);
	const wrong = cents(middlePitch(higher), expected);
	check("Part of a recording can be shifted and stretched", higher.length === (partEnd - partStart) * 2 && wrong < 15, `Off by ${wrong.toFixed(1)} cents`);

	// Making a clip slightly longer, again and again
	const steady = new VoiceRegions([glide], sampleRate);
	for (let i = 0; i < 20; i++) renderPart(steady, glide, 50000, 60000 + i * 130);
	check("Tiny pieces join without losing peaks", steady.getSearched(detectionDefaults).length === 1 && steady.getSearched(detectionDefaults)[0].chains.length === 1);

	// Dragging both edges of a clip outwards
	const dragged = new VoiceRegions([glide], sampleRate);
	for (let i = 0; i <= 20; i++) renderPart(dragged, glide, 70000 - i * 400, 80000 + i * 400);
	const isUsed = (peak) => peak >= 62000 && peak < 88000;
	const wanted = whole.detection.findChains().flat().filter(isUsed);
	const kept = dragged.getSearched(detectionDefaults).flatMap(({ chains }) => chains.flat()).filter(isUsed);
	check("Making a clip longer a little at a time keeps its peaks in place", kept.length === wanted.length && kept.every((peak, i) => Math.abs(peak - wanted[i]) < 2), `${kept.length} of ${wanted.length}`);

	// "stronger" in the DK Rap repeats at half its pitch for a moment, and used to be read an octave too low there
	const voice = Array.from({ length: 80 }, (_, i) => [{ lag: i >= 40 && i < 50 ? 80 : 40, probability: 0.9 }]);
	const followed = [...findLikelyPath(voice, 18, 185)];
	check("pYIN can't jump an octave for a moment", followed.every((lag, i) => lag === (i >= 40 && i < 50 ? 0 : 40)), [...new Set(followed)].join());

	const costs = Float64Array.from({ length: 100 }, (_, lag) => lag > 25 && lag < 60 ? 1.2 : 0.5);
	const chosen = lagMethods.mpm.choose([{ lag: 18, cost: 0.05 }, { lag: 80, cost: 0.04 }], costs).map(({ lag }) => lag);
	check("MPM ignores repeats from before the sound has moved", chosen.join() === "80", chosen.join());

	const song = new Float32Array(60000).fill(0.1);
	song[30500] = 1;
	check("One loud moment doesn't make a long recording count as silence", Math.abs(findLoudest(song, 1000) - 0.1) < 1e-6 && findLoudest(song.subarray(20000, 40000), 1000) === 1);

	// A vowel whose second harmonic is much louder than its first, in noise, and then only the noise
	const hiss = createNoise();
	const noisy = new VoiceAudio(Float32Array.from({ length: sampleRate }, (_, i) => {
		const phase = 2 * Math.PI * 120 * i / sampleRate;
		return 0.02 * hiss() + (i < sampleRate / 2 ? 0.1 * Math.sin(phase) + 0.3 * Math.sin(2 * phase) + 0.1 * Math.sin(3 * phase) : 0);
	}), sampleRate);
	for (const id in praatMethods) {
		const { hop, periods } = trackPraat(noisy, praatMethods[id], detectionDefaults);
		const pitches = [...periods].map((period) => period > 0 ? noisy.smallRate / period : 0);
		const between = (start, end) => pitches.filter((_, i) => i * hop / noisy.smallRate > start && i * hop / noisy.smallRate < end);
		const furthest = Math.max(...between(0.05, 0.45).map((pitch) => Math.abs(pitch - 120)));
		check(`Praat ${id} reads the pitch and not a harmonic, and ignores noise`, furthest < 1 && between(0.55, 0.95).every((pitch) => pitch === 0), `Furthest: ${furthest.toFixed(2)} Hz`);
	}

	const yin = { ...detectionDefaults, method: "yin" };
	const parts = changeParts(changeParts([{ start: 0, end: glide.length, settings: detectionDefaults }], yin, 60000, 80000), { maxPitch: 400 }, 70000, glide.length);
	check("Settings can be changed for part of a recording", parts.map(({ start, settings }) => `${start} ${settings.method} ${settings.maxPitch}`).join() === "0 pyin 600,60000 yin 600,70000 yin 400,80000 pyin 400");
	check("Settings are shared if they're the same everywhere", getSharedSettings(parts, 60000, 80000).method === "yin" && getSharedSettings(parts, 60000, 80000).maxPitch === undefined && getSharedSettings([], 0, 1).method === "pyin");
	const mixed = new VoiceRegions([glide], sampleRate);
	const { first, last } = getNeeded(50000, 75000, glide.length, sampleRate);
	// Methods can put their peaks on different parts of a period, which moves the one on each side of where they meet
	const found = mixed.findPitch([glide.slice(first, last)], first, { start: 50000, end: 75000, detection: parts });
	const errors = found.times.map((time, i) => Math.abs(cents(found.pitches[i], 110 + 60 * time * sampleRate / glide.length)));
	const jumps = found.times.slice(1).map((time, i) => (time - found.times[i]) * found.pitches[i]);
	check("The pitch of each part is found with its own settings", mixed.searches.size === 3 && errors.filter((error) => error > 30).length <= 2 * (parts.length - 1) && Math.max(...jumps) < 1.3, `${errors.filter((error) => error > 30).length} of ${errors.length} wrong, longest gap ${Math.max(...jumps).toFixed(2)} periods`);
	const findPitch = (start, end) => {
		const { first, last } = getNeeded(start, end, glide.length, sampleRate);
		return regions.findPitch([glide.slice(first, last)], first, { start: start, end: end });
	};
	const paused = join(createVowel(0.2, () => 150), silence(0.25), createVowel(0.2, () => 160));
	const measured = new VoiceRegions([paused], sampleRate).findPitch([paused], 0, { start: 0, end: paused.length });
	check("Pitch analysis returns recorded silence separately from the peaks", measured.silence.some((part) => part.start < 0.23 && part.end > 0.42));
	const inOneGo = findPitch(55000, 65000);
	const slivers = Array.from({ length: 50 }, (_, i) => findPitch(55000 + i * 200, 55200 + i * 200));
	const isSame = ["times", "pitches"].every((name) => slivers.flatMap((sliver) => sliver[name]).join() === inOneGo[name].join());
	check("Pieces with a single peak still have it, and its pitch", inOneGo.times.length > 20 && isSame, `${slivers.flatMap(({ times }) => times).length} of ${inOneGo.times.length}`);
}

// Only making what changed since the last result
function checkChanges(check) {
	const speech = join(createVowel(0.6, (x) => 120 + 40 * x), createHiss(0.2), createVowel(0.5, steady(150)), silence(0.1), createHiss(0.1), createVowel(0.7, (x) => 180 - 50 * x));
	const regions = new VoiceRegions([speech], sampleRate);
	const scratch = { channels: [new Float32Array(0)], grains: [] }; // It has nothing to copy, so this makes everything
	// Inside a vowel, touching its end, back to normal, across several, and one which starts from the clip's edge
	const edits = [[[0.1, 0.3, 1.5]], [[0.1, 0.3, 1.5], [0.4, 0.6, 0.7]], [[0.4, 0.6, 0.7]], [[0.85, 1.9, 1.2]], [[0, 0.2, 2], [0.9, 1.1, 1.01]], []];
	const [start, end] = [2000, speech.length - 3000];
	let worst = { difference: 0, where: "" };
	for (const window of windowNames) {
		for (const [stretch, formants] of [[1, 1], [1.6, 1], [0.7, 1.3], [1, 0.8]]) {
			let last = null;
			edits.forEach((notes, i) => {
				const pitch = (position) => (notes.find(([from, to]) => position >= from * sampleRate && position < to * sampleRate) || [0, 0, 1])[2];
				const settings = { start, end, window, stretch, formants, pitch };
				last = regions.render([speech], 0, settings, last);
				const difference = largestDifference(last.channels[0], regions.render([speech], 0, settings, scratch).channels[0]);
				if (difference >= worst.difference) worst = { difference: difference, where: `${window}, stretch ${stretch}, formants ${formants}, edit ${i}` };
			});
		}
	}
	check("Only making what changed sounds the same as making everything", worst.difference < 1e-5, `Largest difference: ${worst.difference.toExponential(1)}, ${worst.where}`);
	// Anything which was copied keeps a mark left in the last result
	const settings = { start, end, stretch: 1.6, pitch: () => 1 };
	const marked = regions.render([speech], 0, settings);
	marked.channels[0] = marked.channels[0].map((value) => value + 10);
	const note = [0.9, 1.0].map((time) => time * sampleRate);
	const made = regions.render([speech], 0, { ...settings, pitch: (position) => position >= note[0] && position < note[1] ? 1.3 : 1 }, marked).channels[0];
	const copied = made.reduce((total, value) => total + (value > 5 ? 1 : 0), 0) / made.length;
	check("Changing one note only makes that part of the voice again", copied > 0.7 && copied < 0.99, `${(copied * 100).toFixed(0)}% was copied`);
}

function checkJoins(check) {
	const listen = (samples) => {
		const voice = new Psola([Float32Array.from(samples)], sampleRate);
		return { channels: voice.channels, marks: voice.marks.positions.filter((_, i) => voice.marks.kinds[i] === Kind.VOICED || voice.marks.kinds[i - 1] === Kind.VOICED) };
	};
	// Between 0 and 1. Opposite sounds are 0
	const getLikeness = ([first, second], from, to) => {
		let [both, a, b] = [0, 0, 0];
		for (let i = from; i < to; i++) {
			both += first.channels[0][i] * second.channels[0][i];
			a += first.channels[0][i] ** 2;
			b += second.channels[0][i] ** 2;
		}
		return Math.max(0, both / Math.sqrt(a * b));
	};
	const [from, to] = [0.4 * sampleRate, 0.6 * sampleRate];
	const voice = listen(createVowel(1, () => 120));
	const same = alignVoices(voice, voice, from, to);
	check("Joining a voice to itself changes nothing", same && same.every(({ channels }) => largestDifference(channels[0], voice.channels[0]) < 1e-5), same && largestDifference(same[0].channels[0], voice.channels[0]).toExponential(1));
	const half = Math.round(sampleRate / 120 / 2);
	const late = { channels: [join(new Float32Array(half), voice.channels[0].subarray(0, sampleRate - half))], marks: voice.marks.map((mark) => mark + half) };
	const before = getLikeness([voice, late], from, to);
	const lined = alignVoices(voice, late, from, to);
	const after = getLikeness(lined, from, to);
	check("Peaks which don't line up are moved until they do", before < 0.6 && after > 0.95, `${before.toFixed(2)} became ${after.toFixed(2)}`);
	const high = listen(createVowel(1, () => 170));
	const glide = alignVoices(voice, high, from, to);
	const peaks = glide[0].marks.filter((mark) => mark >= from && mark <= to);
	const pitches = peaks.slice(1).map((peak, i) => sampleRate / (peak - peaks[i]));
	const isRising = pitches.every((pitch, i) => i === 0 || pitch > pitches[i - 1] - 1);
	check("The pitch glides from one voice to the other", isRising && Math.abs(pitches[0] - 120) < 6 && Math.abs(pitches[pitches.length - 1] - 170) < 6, `${pitches[0].toFixed(0)} to ${pitches[pitches.length - 1].toFixed(0)} Hz`);
	check("Both voices share their peaks during it", peaks.every((peak) => glide[1].marks.includes(peak)) && getLikeness(glide, from, to) > 0.85 && getLikeness([voice, high], from, to) < 0.5, getLikeness(glide, from, to).toFixed(2));
	// Squeezing peaks together narrows their windows, which mostly cover the peaks
	const getLevel = ({ channels }) => channels[0].subarray(from, to).reduce((total, value) => total + value, 0) / (to - from);
	const offsets = ["linear", "sinc16"].map((interpolation) => Math.abs(getLevel(alignVoices(voice, high, from, to, { interpolation })[0]) - getLevel(voice)));
	check("Joining doesn't add a constant offset, even when it's drawn roughly", Math.max(...offsets) < 2e-3, offsets.map((offset) => offset.toExponential(1)).join(", "));
	const margin = 0.02 * sampleRate;
	// Windows beside the first peak can get slightly narrower, which corrects their level by a tiny amount
	const isSame = (made, original, start, end) => largestDifference(made.channels[0].subarray(start, end), original.channels[0].subarray(start, end)) < 3e-5;
	check("The sound outside a join stays the same", isSame(glide[0], voice, 0, from) && isSame(glide[1], high, to, sampleRate) && isSame(glide[1], high, 0, from - margin) && isSame(glide[0], voice, to + margin, sampleRate));
	const hiss = { channels: [Float32Array.from(createHiss(1))], marks: [] };
	check("There's nothing to line up without two voices", alignVoices(voice, hiss, from, to) === null && alignVoices(hiss, hiss, from, to) === null && alignVoices(voice, high, from, from + 100) === null);
	// The second voice stops and starts again, while the first carries on
	const words = { channels: [high.channels[0].slice()], marks: high.marks.filter((mark) => mark < 0.42 * sampleRate || mark > 0.5 * sampleRate) };
	words.channels[0].fill(0, 0.425 * sampleRate, 0.495 * sampleRate);
	const several = alignVoices(voice, words, 0.2 * sampleRate, 0.8 * sampleRate);
	const countShared = (start, end) => {
		const inside = several[1].marks.filter((mark) => mark > start * sampleRate && mark < end * sampleRate);
		return [inside.filter((mark) => several[0].marks.includes(mark)).length, inside.length];
	};
	const counts = [countShared(0.21, 0.41), countShared(0.51, 0.79)];
	check("Every time both have a voice is lined up, not only the longest", counts.every(([shared, all]) => all > 20 && shared === all), counts.map((list) => list.join(" of ")).join(", "));
	const steps = several[0].marks.filter((mark) => mark > 0.15 * sampleRate && mark < 0.6 * sampleRate);
	const jumps = steps.slice(2).map((mark, i) => Math.abs(12 * Math.log2((mark - steps[i + 1]) / (steps[i + 1] - steps[i]))));
	check("The voice which carries on stays in step between them", Math.max(...jumps) < 2, `Largest change ${Math.max(...jumps).toFixed(2)} semitones`);
	check("Peaks are split where the voice stops", findChains([10, 20, 30, 200, 210, 220, 230, 500]).map((chain) => chain.length).join() === "3,4");
}

export function runChecks() {
	const results = [];
	function check(name, passed, detail) {
		results.push({ name: name, passed: passed, detail: detail });
	}

	// Change speed between peaks, with a nonzero start and a burst after the vowel.
	const regular = { positions: Array.from({ length: 12 }, (_, i) => i * 100), kinds: [...Array(8).fill(Kind.VOICED), Kind.BURST, Kind.NOISE, Kind.NOISE] };
	const varied = planGrains(regular, 100, 1100, { pitch: 1, blend: true, stretches: [
		{ end: 250, output: 375 }, { end: 700, output: 800 }, { end: 1000, output: 1200 }
	] });
	const peaks = varied.filter((grain) => grain.kind === Kind.VOICED);
	check("A rate change inside a period keeps the grain phase", peaks.length === 9 && peaks.every((grain, i) => Math.abs(grain.output - (i - 1) * 100) < 1e-6), peaks.map((grain) => grain.output).join());
	const attackAt = varied.filter((grain) => grain.kind === Kind.BURST);
	check("The burst lands at the requested time and plays once", attackAt.length === 1 && attackAt[0].output === 800 && varied.at(-1).output === 1200);

	let worst = 0;
	let least = 1;
	for (let frequency = 80; frequency <= 550; frequency *= 1.1) {
		for (const volume of [0.5, 0.01]) {
			const found = measureMarks(Float32Array.from(createVowel(0.4, steady(frequency), volume)), steady(frequency), {}, 2);
			worst = Math.max(worst, found.furthest);
			least = Math.min(least, found.covered);
		}
	}
	check("Marks every period of vowels from 80 to 550 Hz, loud and quiet", worst < 100 && least > 0.9, `Furthest: ${worst.toFixed(1)} cents, at least ${(least * 100).toFixed(0)}% marked`);

	const sweep = function(progress) {
		return 200 * Math.pow(2, Math.sin(progress * 12));
	};
	const swept = measureMarks(Float32Array.from(createVowel(1.5, sweep)), function(time) {
		return sweep(time / 1.5);
	});
	check("Follows a voice sweeping between 100 and 400 Hz", swept.furthest < 100 && swept.covered > 0.9, `Furthest: ${swept.furthest.toFixed(1)} cents, ${(swept.covered * 100).toFixed(0)}% marked`);

	// Zero crossings are only expected to work on simple sounds, so use a sine wave for every method.
	// The first period of a vowel can be a semitone off, as the sound is still building up
	const sine = new Float32Array(sampleRate * 0.4).map(function(value, i) {
		return 0.3 * Math.sin(2 * Math.PI * 220 * i / sampleRate);
	});
	for (const method of methods) {
		const found = measureMarks(sine, steady(220), { method: method.id });
		const vowelFound = method.id === "zcr" ? found : measureMarks(Float32Array.from(createVowel(0.4, steady(150))), steady(150), { method: method.id });
		const furthest = Math.max(found.furthest, vowelFound.furthest);
		const covered = Math.min(found.covered, vowelFound.covered);
		check(`${method.name} finds a simple pitch`, furthest < 150 && covered > 0.85, `Furthest: ${furthest.toFixed(1)} cents, at least ${(covered * 100).toFixed(0)}% marked`);
	}

	const slide = createVowel(0.5, function(time) {
		return 110 + 70 * time;
	});
	const speech = join(silence(0.1), createHiss(0.15), slide, silence(0.08), createHiss(0.1), createVowel(0.3, steady(140)), silence(0.1));
	const voice = new Psola([speech], sampleRate);

	for (const name of windowNames) {
		const difference = largestDifference(voice.render({ window: name }).channels[0], speech);
		check(`Nothing shifted matches the original (${name})`, difference < 1e-5, `Largest difference: ${difference.toExponential(1)}`);
	}
	const shapes = Object.values(windows).map((shape) => Array.from({ length: 101 }, (_, i) => [shape(i / 100), shape(1 - i / 100)]));
	check("Windows go from 0 to 1, and add up to 1 with their mirror image", shapes.every((pairs) => Math.abs(pairs[0][0]) < 1e-9 && pairs.every(([value, mirrored]) => Math.abs(value + mirrored - 1) < 1e-9)), windowNames.join(", "));
	// Read a high tone between its samples, where each interpolation should be closer than the last
	const toneSpeed = 2 * Math.PI * 6000 / sampleRate;
	const tone = new Float32Array(2000).map(function(value, i) {
		return Math.sin(toneSpeed * i);
	});
	const errors = interpolations.map(function(interpolation) {
		const reader = createInterpolator(interpolation.id);
		let error = 0;
		for (let position = 500; position < 1500; position += 1.37) {
			error = Math.max(error, Math.abs(reader.read(tone, position) - Math.sin(toneSpeed * position)));
		}
		return error;
	});
	const improves = errors.every((error, i) => i === 0 || error < errors[i - 1] || error < 1e-4);
	check("Each interpolation is cleaner than the last", improves, errors.map((error, i) => `${interpolations[i].id} ${error.toExponential(1)}`).join(", "));
	const unchanged = interpolations.map(function(interpolation) {
		return largestDifference(voice.render({ interpolation: interpolation.id }).channels[0], speech);
	});
	check("Nothing shifted matches the original with every interpolation", Math.max(...unchanged) < 1e-5, `Largest difference: ${Math.max(...unchanged).toExponential(1)}`);

	const part = voice.render({ start: 12345, end: 34567 }).channels[0];
	const partDifference = largestDifference(part, speech, 12345);
	check("Part of the audio matches the original", part.length === 22222 && partDifference < 1e-5, `Largest difference: ${partDifference.toExponential(1)}`);

	// Swapping the method partway through a vowel
	const mixed = new Psola([speech], sampleRate);
	const before = JSON.stringify(mixed.marks);
	const from = Math.round(0.4 * sampleRate);
	const to = Math.round(0.6 * sampleRate);
	mixed.setDetection({ method: "yin" }, from, to);
	const outside = mixed.marks.positions.filter((position) => position < from - 1000 || position > to + 1000);
	const untouched = outside.every((position) => voice.marks.positions.includes(position));
	const holes = mixed.marks.kinds.filter(function(kind, i) {
		return kind !== Kind.VOICED && mixed.marks.positions[i] > from - 1000 && mixed.marks.positions[i] < to + 1000;
	});
	const mixedDifference = largestDifference(mixed.render({}).channels[0], speech);
	check("Another method in the middle leaves the rest alone, with no gap", mixed.detection.parts.length === 3 && untouched && holes.length === 0 && mixedDifference < 1e-5, `${mixed.detection.parts.length} parts, ${holes.length} gaps, largest difference ${mixedDifference.toExponential(1)}`);
	mixed.setDetection({ method: detectionDefaults.method }, from, to);
	check("Changing it back undoes it exactly", JSON.stringify(mixed.marks) === before && mixed.detection.parts.length === 1, `${mixed.detection.parts.length} part`);

	const vowel = Float32Array.from(createVowel(0.6, steady(130)));
	const vowelVoice = new Psola([vowel], sampleRate);
	for (const semitones of [-12, -5, 5, 12]) {
		const ratio = Math.pow(2, semitones / 12);
		const shifted = vowelVoice.render({ pitch: ratio }).channels[0];
		const error = cents(middlePitch(shifted), 130 * ratio);
		check(`Pitch by ${semitones} semitones`, error < 10 && shifted.length === vowel.length, `Off by ${error.toFixed(2)} cents`);
	}
	// Narrow windows mostly cover the peaks, which all lean to one side
	const level = (samples) => samples.slice(4000, -4000).reduce((total, value) => total + value, 0) / (samples.length - 8000);
	for (const name of windowNames) {
		const drifts = [{ pitch: 1.5 }, { pitch: 2 }, { formants: 0.8 }, { pitch: 1.5, stretch: 2 }].map(function(settings) {
			return Math.abs(level(vowelVoice.render({ ...settings, window: name }).channels[0]) - level(vowel));
		});
		check(`Shifting doesn't add a constant offset (${name})`, Math.max(...drifts) < 5e-4, `Largest: ${Math.max(...drifts).toExponential(1)}`);
	}
	// Much further than the studio goes, and past what the sample rate can hold
	const extremes = [{ pitch: 4096 }, { pitch: 1 / 4096 }, { formants: 4096 }, { formants: 1 / 4096 }, { pitch: 4096, formants: 4096 }, { pitch: 1 / 4096, formants: 1 / 4096 }].map(function(settings) {
		const begun = performance.now();
		const result = vowelVoice.render(settings);
		const [samples] = result.channels;
		const loudest = samples.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
		return { isFine: samples.length === vowel.length && samples.every(Number.isFinite) && loudest < 1 && result.grains.length < samples.length, detail: `${loudest.toFixed(2)} in ${(performance.now() - begun).toFixed(0)} ms` };
	});
	check("Extreme pitches and formants still work", extremes.every(({ isFine }) => isFine), extremes.map(({ detail }) => detail).join(", "));
	const high = vowelVoice.render({ pitch: 16 }).channels[0];
	const highError = cents(findFormant(high, 1700, 2500), 130 * 16);
	check("Pitch by 4 octaves", highError < 100, `Off by ${highError.toFixed(0)} cents`);
	for (const stretch of [0.5, 1.5, 3]) {
		const stretched = vowelVoice.render({ stretch: stretch }).channels[0];
		const error = cents(middlePitch(stretched), 130);
		check(`Stretch to ${stretch * 100}% keeps the pitch`, error < 5 && stretched.length === Math.round(vowel.length * stretch), `Off by ${error.toFixed(2)} cents`);
	}
	for (const ratio of [0.8, 1.25]) {
		const shifted = vowelVoice.render({ formants: ratio }).channels[0];
		const before = findFormant(vowel, 1900, 3500);
		const after = findFormant(shifted, before * ratio * 0.8, before * ratio * 1.2);
		const error = cents(middlePitch(shifted), 130);
		check(`Formants to ${ratio * 100}% keep the pitch`, error < 5 && Math.abs(after / before / ratio - 1) < 0.05, `Third formant ${before} to ${after} Hz, pitch off by ${error.toFixed(2)} cents`);
	}

	const see = join(createHiss(0.2), createVowel(0.2, steady(150)), silence(0.2));
	const seeVoice = new Psola([see], sampleRate);
	for (const stretch of [0.5, 2, 4]) {
		// The "s", the vowel and the silence should each end where the ratio says
		const grains = seeVoice.render({ stretch: stretch }).grains;
		const sourceKinds = seeVoice.marks.kinds;
		const sourceStart = seeVoice.marks.positions[sourceKinds.indexOf(Kind.VOICED)];
		const sourceEnd = seeVoice.marks.positions[sourceKinds.lastIndexOf(Kind.VOICED) + 1];
		const first = grains.findIndex(function(grain) {
			return grain.kind === Kind.VOICED;
		});
		const last = grains.findLastIndex(function(grain) {
			return grain.kind === Kind.VOICED;
		});
		const error = Math.max(Math.abs(grains[first].output - sourceStart * stretch), Math.abs(grains[last + 1].output - sourceEnd * stretch));
		check(`Every part of "see" stretches to ${stretch * 100}%`, error <= 1, `Off by up to ${error.toFixed(1)} samples`);
	}

	// A vowel which gets louder should do so smoothly. Repeated peaks move in steps
	const rising = Float32Array.from(createVowel(0.4, steady(120))).map(function(value, i, all) {
		return value * (0.1 + 0.9 * i / all.length);
	});
	const risingVoice = new Psola([rising], sampleRate);
	const [stepped, blended] = [false, true].map(function(blend) {
		const result = risingVoice.render({ stretch: 4, blend: blend });
		const heights = result.grains.filter(function(grain) {
			return grain.kind === Kind.VOICED;
		}).slice(12, -48).map(function(grain) { // Leaves out the ends, as one wrong period there moves about ten beside it slightly
			return Math.abs(result.channels[0][Math.round(grain.output)]);
		});
		let largest = 0;
		for (let i = 1; i < heights.length; i++) {
			largest = Math.max(largest, Math.abs(heights[i] - heights[i - 1]));
		}
		return largest;
	});
	check("Blending removes the steps from a long stretch", blended < stepped / 2, `Largest step: ${stepped.toFixed(4)} without, ${blended.toFixed(4)} with`);
	const gliding = new Psola([Float32Array.from(createVowel(0.5, (progress) => 120 * Math.pow(2, progress)))], sampleRate);
	const [jumpy, smooth] = [false, true].map(function(blend) {
		const periods = [];
		gliding.render({ stretch: 4, blend: blend }).grains.forEach(function(grain, i, grains) {
			if (i > 0 && grain.kind === Kind.VOICED && grains[i - 1].kind === Kind.VOICED) periods.push(grain.output - grains[i - 1].output);
		});
		let largest = 0;
		for (let i = 9; i < periods.length - 8; i++) {
			largest = Math.max(largest, cents(periods[i], periods[i - 1]));
		}
		return largest;
	});
	check("Blending makes the pitch glide in a long stretch", smooth < jumpy / 2, `Largest jump: ${jumpy.toFixed(1)} cents without, ${smooth.toFixed(1)} with`);
	const unblended = largestDifference(voice.render({ blend: false }).channels[0], speech);
	check("Nothing shifted matches the original without blending", unblended < 1e-5, `Largest difference: ${unblended.toExponential(1)}`);
	const blendPitch = cents(middlePitch(vowelVoice.render({ stretch: 3, blend: true }).channels[0]), 130);
	const blendDifference = largestDifference(voice.render({ blend: true }).channels[0], speech);
	check("Blending keeps the pitch, and changes nothing by itself", blendPitch < 5 && blendDifference < 1e-5, `Off by ${blendPitch.toFixed(2)} cents, largest difference ${blendDifference.toExponential(1)}`);

	const hiss = Float32Array.from(createHiss(0.2));
	const longHiss = new Psola([hiss], sampleRate).render({ stretch: 2 }).channels[0];
	const change = 20 * Math.log10(rms(longHiss, 2000, longHiss.length - 2000) / rms(hiss, 1000, hiss.length - 1000));
	check("A lone \"s\" stretches without changing volume", longHiss.length === hiss.length * 2 && Math.abs(change) < 1, `Volume changed by ${change.toFixed(2)} dB`);

	const burst = createHiss(0.05, 0.4).map(function(value, i) {
		return value * Math.exp(-i / 300);
	});
	const tap = join(createVowel(0.2, steady(120)), silence(0.06), burst, createVowel(0.2, steady(120)));
	const attack = new VoiceRegions([tap], sampleRate).findPitch([tap], 0, { start: 0, end: tap.length });
	check("Pitch analysis locates the release of a T", attack.bursts.some((time) => Math.abs(time - 0.26) < 0.006), attack.bursts.join());
	const tapResult = new Psola([tap], sampleRate).render({ stretch: 1.6 });
	const bursts = tapResult.grains.filter(function(grain) {
		return grain.kind === Kind.BURST;
	});
	const repeats = bursts.filter(function(grain, i) {
		return i > 0 && grain.parts[0].source <= bursts[i - 1].parts[0].source;
	});
	const burstStart = 0.26 * sampleRate;
	const caught = bursts.some(function(grain) {
		return Math.abs(grain.parts[0].source - burstStart) < 0.006 * sampleRate;
	});
	check("Stretching never repeats the start of a \"t\"", caught && repeats.length === 0, `${caught ? "Found" : "Missed"} the burst, ${repeats.length} repeat(s)`);
	checkRegions(check);
	checkChanges(check);
	checkLoops(check);
	checkJoins(check);
	return results;
}
