// Which pitches the rows of the piano roll are at. Notes store how far they moved as a ratio, so changing the tuning never changes the sound.
// Pitches here are numbers like those of MIDI, where 60 is C4 and 1 is a semitone, and they can be between two notes.
//
// A tuning is { name, steps, repeat, root, a4 }, which is how sessions store it. They have none if it's the standard one.
// steps: cents above the first note, from 0. They don't need to be equal, or to be 12
// repeat: cents until the steps start again, which is 1200 for an octave. It doesn't have to be one
// root: the first note, from 0 for C to 11 for B. Its pitch is the standard one
// a4: the frequency of A4, in hertz. Everything else moves along with it

const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const OCTAVE = 1200;
const SAME_STEP = 0.01; // Cents
const SMALLEST_STEP = 1; // Cents on average, or there would be too many rows to be any use
const NAMED_RANGE = 50; // Cents from the standard notes, for 12 steps to have the same names
export const USUAL_A4 = 440;
export const [LOWEST_A4, HIGHEST_A4] = [300, 600];

const toCents = (ratio) => OCTAVE * Math.log2(ratio);
const modulo = (number, size) => ((number % size) + size) % size;
const divide = (count, repeat = OCTAVE) => Array.from({ length: count }, (_, i) => i * repeat / count);

// Each note is the one before with its fifth on top, brought back into an octave. The chain goes from 5 fifths below the first note to 6 above, or 3 and 8 for meantone
function stackFifths(fifth, below) {
	return Array.from({ length: 12 }, (_, i) => modulo((i - below) * fifth, OCTAVE)).sort((a, b) => a - b);
}

const create = (name, steps, repeat = OCTAVE) => ({ name: name, steps: steps, repeat: repeat, root: 0, a4: USUAL_A4 });

export const STANDARD = create("Standard (12 equal steps)", divide(12));
export const TUNINGS = [
	STANDARD,
	create("Just intonation", [1, 16 / 15, 9 / 8, 6 / 5, 5 / 4, 4 / 3, 45 / 32, 3 / 2, 8 / 5, 5 / 3, 9 / 5, 15 / 8].map(toCents)),
	create("Pythagorean", stackFifths(toCents(3 / 2), 5)),
	create("Quarter-comma meantone", stackFifths(toCents(5) / 4, 3)),
	create("7 equal steps", divide(7)),
	create("19 equal steps", divide(19)),
	create("Quarter tones (24 equal steps)", divide(24)),
	create("31 equal steps", divide(31)),
	create("53 equal steps", divide(53)),
	create("Bohlen-Pierce (13 equal steps of 3:1)", divide(13, toCents(3)), toCents(3))
];

export function isBlackKey(number) {
	return [1, 3, 6, 8, 10].includes(modulo(number, 12));
}

// C4 is the middle one, the same as the spectrogram
export function getNoteName(number) {
	return `${NAMES[modulo(number, 12)]}${Math.floor(number / 12) - 1}`;
}

export function getRoots() {
	return NAMES;
}

export function isSameScale(a, b) {
	return a.name === b.name && a.repeat === b.repeat && a.steps.length === b.steps.length && a.steps.every((step, i) => step === b.steps[i]);
}

// What a session should store, which is nothing for the standard tuning. Equal steps of a semitone are the same from any note
export function simplify(tuning) {
	const root = isSameScale(tuning, STANDARD) ? 0 : tuning.root;
	return isSameScale(tuning, STANDARD) && tuning.a4 === USUAL_A4 ? undefined : { ...tuning, steps: [...tuning.steps], root: root };
}

export function isTuning(tuning) {
	const { name, steps, repeat, root, a4 } = tuning || {};
	return typeof name === "string" && Array.isArray(steps) && steps.length > 0 && steps[0] === 0 && Number.isFinite(repeat) && repeat >= steps.length * SMALLEST_STEP &&
		steps.every((step, i) => Number.isFinite(step) && (i === 0 || step > steps[i - 1]) && step < repeat) &&
		Number.isInteger(root) && root >= 0 && root < 12 && Number.isFinite(a4) && a4 >= LOWEST_A4 && a4 <= HIGHEST_A4;
}

// One line of a Scala file. Anything with a dot is in cents, and the rest are ratios like 3/2 or 2. Text after it is ignored
function parsePitch(line) {
	const text = line.trim().split(/\s+/)[0];
	if (/^[+-]?\d*\.\d*$/.test(text) && /\d/.test(text)) return Number(text);
	const match = text.match(/^(\d+)(?:\/(\d+))?$/);
	const ratio = match ? Number(match[1]) / Number(match[2] ?? 1) : NaN;
	if (!(ratio > 0 && Number.isFinite(ratio))) throw new Error(`"${line.trim()}" isn't a pitch`);
	return toCents(ratio);
}

// Reads a Scala file (.scl), which is a description, how many notes there are, then each of them. The first note isn't listed, and the last is where it repeats.
// Lines starting with ! are comments. They don't say which note to start from
export function parseScala(text, fallback = "Imported tuning") {
	const [name = "", count = "", ...lines] = text.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/).filter((line) => !line.startsWith("!"));
	const total = Number(count.trim().split(/\s+/)[0] || NaN);
	if (!Number.isInteger(total) || total < 0) throw new Error("it isn't a Scala file");
	if (total === 0) throw new Error("it has no notes");
	if (lines.length < total) throw new Error("some of its notes are missing");
	const pitches = lines.slice(0, total).map(parsePitch);
	const repeat = pitches.pop();
	if (!(repeat > 0)) throw new Error("its last note has to be above the first");
	// They can be in any order, or further than where it repeats
	const steps = [0, ...pitches.map((pitch) => modulo(pitch, repeat))].sort((a, b) => a - b).filter((step, i, all) => i === 0 || (step - all[i - 1] > SAME_STEP && repeat - step > SAME_STEP));
	if (repeat < steps.length * SMALLEST_STEP) throw new Error("its notes are too close together");
	return create(name.trim() || fallback, steps, repeat);
}

// The rows of a tuning. Each has an index, which is 0 for the first note in the octave of C4 and goes up forever in both directions.
// A row is everything closer to its note than to the others, so uneven steps have uneven rows
export class Rows {
	constructor(tuning = STANDARD) {
		const { steps, repeat, root, a4 } = tuning;
		Object.assign(this, { steps: steps, repeat: repeat, count: steps.length, root: root });
		this.first = 60 + root + 12 * Math.log2(a4 / USUAL_A4);
		this.average = repeat / steps.length / 100; // Semitones in each row
		this.isOctave = Math.abs(repeat - OCTAVE) < 1;
		this.isNamed = this.isOctave && this.count === 12 && steps.every((step, i) => Math.abs(step - i * 100) <= NAMED_RANGE);
		// Keys which aren't the 12 usual ones are white if they're the closest to a white key, so the keyboard still looks like one
		this.white = null;
		if (!this.isNamed && this.isOctave && this.count > 7) {
			const getDistance = (step, cents) => Math.abs(modulo(step - cents + OCTAVE / 2, OCTAVE) - OCTAVE / 2);
			const findClosest = (cents) => steps.reduce((best, step, i) => getDistance(step, cents) < getDistance(steps[best], cents) ? i : best, 0);
			this.white = new Set([0, ...[0, 2, 4, 5, 7, 9, 11].map((key) => findClosest((key - root) * 100))]);
		}
	}

	// The octave of a row, and its place in the steps
	split(index) {
		return [Math.floor(index / this.count), modulo(index, this.count)];
	}

	getNumber(index) {
		const [octave, step] = this.split(index);
		return this.first + (octave * this.repeat + this.steps[step]) / 100;
	}

	// The pitches where a row meets those below and above it
	getEdges(index) {
		const [below, middle, above] = [index - 1, index, index + 1].map((i) => this.getNumber(i));
		return [(below + middle) / 2, (middle + above) / 2];
	}

	// The row which a pitch is in
	find(number) {
		const cents = (number - this.first) * 100;
		const octave = Math.floor(cents / this.repeat);
		const rest = cents - octave * this.repeat;
		let [low, high] = [0, this.count]; // The last step at or below it
		while (high - low > 1) {
			const middle = (low + high) >> 1;
			if (this.steps[middle] <= rest) low = middle;
			else high = middle;
		}
		const index = octave * this.count + low;
		return number >= this.getEdges(index)[1] ? index + 1 : index;
	}

	// Moves a pitch by some rows. It stays as far from the middle of its row, compared to the size of each, so moving it back always gives the same pitch
	move(number, rows) {
		if (rows === 0) return number;
		const from = this.find(number);
		const offset = number - this.getNumber(from);
		const getReach = (index) => Math.abs(this.getEdges(index)[offset < 0 ? 0 : 1] - this.getNumber(index));
		return this.getNumber(from + rows) + offset * getReach(from + rows) / getReach(from);
	}

	isBlack(index) {
		const step = this.split(index)[1];
		return this.isNamed ? isBlackKey(this.root + step) : this.white !== null && !this.white.has(step);
	}

	// The rows with their name on the keyboard. That's every C, or the first step if the notes aren't the usual 12
	isMarked(index) {
		const step = this.split(index)[1];
		return this.isNamed ? modulo(this.root + step, 12) === 0 : step === 0;
	}

	// The name of the closest standard note
	getName(index) {
		const [octave, step] = this.split(index);
		return getNoteName(60 + this.root + (this.isNamed ? octave * 12 + step : Math.round((octave * this.repeat + this.steps[step]) / 100)));
	}

	// The row a pitch is in, and how many cents it's away from its middle
	describe(number) {
		const index = this.find(number);
		const cents = Math.round((number - this.getNumber(index)) * 100);
		const name = this.isNamed ? this.getName(index) : `Step ${this.split(index)[1] + 1} of ${this.count}`;
		return `${name}${cents === 0 ? "" : ` ${cents > 0 ? "+" : ""}${cents} cents`}`;
	}
}
