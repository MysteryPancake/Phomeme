// Decides which grains to use and where they go. No audio is touched here

import { Kind } from "./PitchMarks.js";

const TINY = 1e-6;
export const SHORTEST_PERIOD = 2; // Samples. Any shorter would be above half the sample rate, which is the highest pitch there can be
const GLIDE_STEPS = 16; // How finely to follow the pitch between two marks when blending

function snap(value) {
	const rounded = Math.round(value);
	return Math.abs(value - rounded) < TINY ? rounded : value;
}

// Splits the clip at every mark. A few extra marks are kept on both sides, as their grains reach into the clip
function createSections(marks, start, end, stretches = []) {
	const positions = marks.positions;
	let first = 0;
	while (first < marks.kinds.length - 1 && positions[first + 1] <= start) first++;
	let last = first;
	while (last < marks.kinds.length - 1 && positions[last + 1] < end) last++;
	first = Math.max(0, first - 2);
	last = Math.min(marks.kinds.length - 1, last + 2);
	const sections = [];
	let change = 0;
	for (let i = first; i <= last; i++) {
		const edges = [positions[i], positions[i + 1]];
		if (start > edges[0] && start < edges[1]) edges.push(start);
		if (end > edges[0] && end < edges[1]) edges.push(end);
		while (change < stretches.length - 1 && start + stretches[change].end < edges[1]) {
			const cut = start + stretches[change++].end;
			if (cut > edges[0]) edges.push(cut);
		}
		edges.sort(function(a, b) {
			return a - b;
		});
		for (let j = 1; j < edges.length; j++) {
			sections.push({
				mark: i,
				kind: marks.kinds[i],
				from: edges[j - 1],
				to: edges[j],
				period: positions[i + 1] - positions[i],
				inside: edges[j - 1] >= start && edges[j] <= end,
				stretch: 1
			});
		}
	}
	return sections;
}

// Each span gets its own rate. A change can fall inside a period without restarting the grain phase.
// The exception is bursts, which keep their length while the noise and silence around them make up the difference
function shareStretch(sections, stretch, stretches) {
	const inside = sections.filter(function(section) {
		return section.inside;
	});
	let start = 0;
	let span = 0;
	for (let i = 1; i <= inside.length; i++) {
		const changing = stretches && span + 1 < stretches.length && inside[i - 1].to >= inside[0].from + stretches[span].end;
		if (!changing && i < inside.length && (inside[i].kind === Kind.VOICED) === (inside[start].kind === Kind.VOICED)) continue;
		const group = inside.slice(start, i);
		let total = 0;
		let bursts = 0;
		for (const section of group) {
			const length = section.to - section.from;
			total += length;
			if (section.kind === Kind.BURST) bursts += length;
		}
		if (stretches) {
			const before = stretches[span - 1] || { end: 0, output: 0 };
			stretch = (stretches[span].output - before.output) / (stretches[span].end - before.end);
		}
		if (changing) span++;
		const amount = (total * stretch - bursts) / (total - bursts);
		// Give up on protecting bursts if there isn't enough around them
		const possible = amount > stretch / 2 && amount < stretch * 2;
		for (const section of group) {
			section.stretch = possible ? (section.kind === Kind.BURST ? 1 : amount) : stretch;
		}
		start = i;
	}
}

// Repeatable random numbers, so the same settings always sound the same. Each piece of noise has its own, so changing a note never
// changes the noise after it. Seeds close together would start almost the same, so they're spread out
function createRandom(mark) {
	let seed = 1 + (mark * 2654435761 >>> 0) % 2147483646;
	return function() {
		seed = seed * 16807 % 2147483647;
		return seed / 2147483647;
	};
}

function findRunEdges(sections) {
	let start = 0;
	for (let i = 1; i <= sections.length; i++) {
		if (i < sections.length && sections[i].kind === sections[start].kind) continue;
		for (let j = start; j < i; j++) {
			sections[j].runStart = sections[start].from;
			sections[j].runEnd = sections[i - 1].to;
		}
		start = i;
	}
}

// The audio around one mark
function createPeak(marks, section, mark, amount) {
	const positions = marks.positions;
	return {
		source: positions[mark],
		before: mark > 0 ? positions[mark] - positions[mark - 1] : section.period,
		after: mark < positions.length - 1 ? positions[mark + 1] - positions[mark] : section.period,
		amount: amount
	};
}

// A grain is made of one or more parts of the source, each with a volume
function createParts(marks, section, source, blend) {
	const start = marks.positions[section.mark];
	if (section.kind === Kind.VOICED) {
		// Copy whole pitch periods, from the nearest peak or a mix of the peaks on both sides
		const progress = (source - start) / section.period;
		if (!blend || progress < TINY) {
			return [createPeak(marks, section, progress <= 0.5 ? section.mark : section.mark + 1, 1)];
		}
		return [createPeak(marks, section, section.mark, 1 - progress), createPeak(marks, section, section.mark + 1, progress)];
	}
	const before = section.mark > 0 && source === start ? source - marks.positions[section.mark - 1] : section.period;
	return [{ source: source, before: before, after: section.period, amount: 1 }];
}

// Exact repeats of noise turn into a buzz, so move grains around and flip every second one
function disguiseRepeat(grain, section, random, count) {
	const part = grain.parts[0];
	const room = section.period / 2;
	if (section.runEnd - section.runStart > section.period) {
		const moved = part.source + (random() * 2 - 1) * section.period;
		part.source = Math.max(section.runStart + room, Math.min(section.runEnd - room, moved));
	}
	part.before = section.period;
	part.after = section.period;
	grain.reversed = count % 2 === 1;
}

// Without blending, each section has one pitch, which makes long stretches move in steps.
// This makes the pitch glide, by drawing a smooth curve through the marks. It takes how far we are between two marks,
// and returns how much of the period has passed. Both go from 0 to 1, so the marks themselves never move
function createGlide(marks, section) {
	function slopeBeside(mark) {
		if (marks.kinds[mark] !== Kind.VOICED) return 1;
		// At a mark, the period is the average of the periods on both sides
		const neighbour = marks.positions[mark + 1] - marks.positions[mark];
		return 2 * section.period / (section.period + neighbour);
	}
	const first = slopeBeside(section.mark - 1);
	const last = slopeBeside(section.mark + 1);
	return function(x) {
		return x * (first + x * (3 - 2 * first - last + x * (first + last - 2)));
	};
}

// Splits a section into steps of { from, to, advance }, where "advance" is how many grains fit in that step
function createSteps(marks, section, settings) {
	const pitch = settings.pitch;
	const voiced = section.kind === Kind.VOICED;
	const glide = voiced && settings.blend ? createGlide(marks, section) : null;
	const count = glide ? GLIDE_STEPS : 1;
	const start = marks.positions[section.mark];
	const steps = [];
	let from = section.from;
	for (let i = 1; i <= count; i++) {
		const to = i < count ? section.from + (section.to - section.from) * i / count : section.to;
		const before = (from - start) / section.period;
		const after = (to - start) / section.period;
		const periods = glide ? glide(after) - glide(before) : after - before;
		const ratio = !voiced ? 1 : typeof pitch === "function" ? pitch((from + to) / 2, periods / (to - from)) : pitch;
		steps.push({ from: from, to: to, advance: periods * section.stretch * Math.min(ratio, Math.max(1, section.period / SHORTEST_PERIOD)) });
		from = to;
	}
	return steps;
}

// The settings are described in Psola.js
export function planGrains(marks, start, end, settings) {
	const sections = createSections(marks, start, end, settings.stretches);
	shareStretch(sections, settings.stretch, settings.stretches);
	findRunEdges(sections);
	let random = null;
	let firstGrain = 0; // Of this kind of sound in a row
	const grains = [];
	let output = sections[0].from < start ? sections[0].from - start : 0;
	let phase = 0; // A grain is placed each time this reaches a whole number
	let next = 0;
	for (let i = 0; i < sections.length; i++) {
		const section = sections[i];
		// Start each new kind of sound on its first mark, replacing the last grain if it's too close
		if (i > 0 && section.kind !== sections[i - 1].kind && phase < next - TINY) {
			if (next - phase > 0.5 && grains.length > 1) grains.pop();
			phase = next;
		}
		if (i === 0 || section.kind !== sections[i - 1].kind) {
			random = createRandom(section.mark);
			firstGrain = grains.length;
		}
		for (const step of createSteps(marks, section, settings)) {
			const length = (step.to - step.from) * section.stretch;
			while (next < phase + step.advance - TINY) {
				const amount = Math.max(0, (next - phase) / step.advance);
				const source = snap(step.from + amount * (step.to - step.from));
				const grain = {
					kind: section.kind,
					output: snap(output + amount * length),
					reversed: false,
					parts: createParts(marks, section, source, settings.blend)
				};
				if ((section.kind === Kind.NOISE || section.kind === Kind.SILENCE) && section.stretch > 1 + TINY) {
					disguiseRepeat(grain, section, random, grains.length - firstGrain);
				}
				grains.push(grain);
				next++;
			}
			phase = snap(phase + step.advance); // Rounding errors would add up otherwise
			output += length;
		}
	}
	// The end of the last section needs a grain to fade into
	const lastSection = sections[sections.length - 1];
	grains.push({
		kind: lastSection.kind,
		output: snap(output),
		reversed: false,
		parts: [{ source: lastSection.to, before: lastSection.period, after: lastSection.period, amount: 1 }]
	});
	return grains;
}
