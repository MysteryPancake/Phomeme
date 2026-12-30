// Automatic checks using made up voices, where the right answer is known

import { Psola, windowNames } from "../../scripts/psola/Psola.js";
import { detectionDefaults, methods } from "../../scripts/psola/Detection.js";
import { createInterpolator, interpolations } from "../../scripts/psola/Resample.js";
import { Kind } from "../../scripts/psola/PitchMarks.js";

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

// Compares the distance between the library's marks to the real pitch. "getPitch" gives the pitch at a time in seconds
function measureMarks(samples, getPitch, detection) {
	const marks = new Psola([samples], sampleRate, detection).marks;
	const errors = [];
	let covered = 0;
	for (let i = 0; i < marks.kinds.length; i++) {
		if (marks.kinds[i] !== Kind.VOICED) continue;
		const period = marks.positions[i + 1] - marks.positions[i];
		covered += period;
		errors.push(cents(sampleRate / period, getPitch((marks.positions[i] + period / 2) / sampleRate)));
	}
	return { covered: covered / samples.length, furthest: errors.length ? Math.max(...errors) : Infinity };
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

// Returns a list of { name, passed, detail }
export function runChecks() {
	const results = [];
	function check(name, passed, detail) {
		results.push({ name: name, passed: passed, detail: detail });
	}

	let worst = 0;
	let least = 1;
	for (let frequency = 80; frequency <= 550; frequency *= 1.1) {
		for (const volume of [0.5, 0.01]) {
			const found = measureMarks(Float32Array.from(createVowel(0.4, steady(frequency), volume)), steady(frequency));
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
		}).slice(4, -4).map(function(grain) {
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
	return results;
}
