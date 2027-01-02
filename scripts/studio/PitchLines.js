// The pitch of recordings, for the line on the spectrogram and the dots on waveforms. Only what's on screen is searched, a piece at a time, and all of it is remembered

const LONGEST = 5; // Seconds to search at once, so the sounds of clips never wait long behind it
const GROWTH = 0.5; // Seconds to add at once to what was already searched. Dragging shows slightly more each time, and tiny pieces have too little sound to agree on where the peaks are
export const LOWEST_PITCH = 30; // Hz. Peaks further apart than this have no voice between them
const LONGEST_PERIOD = 1.7; // How much further one peak can be than the one on the other side, before there's a gap in the voice
const SHORTEST = 0.001; // Seconds. Anything smaller is a rounding error

// How far the PSOLA window around a peak goes, as [left, right]. That's to the peaks beside it, when nothing was shifted. Beside noise or silence
// it's the same on both sides. Null if it's by itself. The longest is the most samples there can be between two peaks
export function findReach(marks, i, longest) {
	const [left, right] = [marks[i] - marks[i - 1], marks[i + 1] - marks[i]].map((size) => size > 0 && size <= longest ? size : Infinity);
	const closest = Math.min(left, right);
	if (closest === Infinity) return null;
	return [left, right].map((size) => size > closest * LONGEST_PERIOD ? closest : size);
}

// The pitch at each of some peaks, as a list of { pitch, isStart }. It's worked out like findPitch in VoiceRegions.js, from the peaks on both sides. A start has silence
// or noise before it, or another voice which isn't in step. The pitch is null for a peak by itself. The times are in order
export function measurePitch(times) {
	const gaps = times.map((time, i) => i === 0 ? Infinity : time - times[i - 1]); // Before each
	const isStart = gaps.map((gap, i) => {
		if (gap > 1 / LOWEST_PITCH) return true;
		const beside = [gaps[i - 1], gaps[i + 1]].filter((other) => other <= 1 / LOWEST_PITCH);
		return beside.length > 0 && (gap > Math.max(...beside) * LONGEST_PERIOD || gap * LONGEST_PERIOD < Math.min(...beside));
	});
	return times.map((_, i) => {
		const before = isStart[i] ? i : i - 1;
		const after = i === times.length - 1 || isStart[i + 1] ? i : i + 1;
		return { pitch: after > before ? (after - before) / (times[after] - times[before]) : null, isStart: isStart[i] };
	});
}

// The first of some sorted times which is at or after another
export function findFirst(times, time) {
	let [low, high] = [0, times.length];
	while (low < high) {
		const middle = (low + high) >> 1;
		if (times[middle] < time) low = middle + 1;
		else high = middle;
	}
	return low;
}

export class PitchLines {
	constructor(voices) {
		this.voices = voices;
		this.onReady = () => {}; // Called after each piece
		this.onProblem = () => {}; // Gets the audio file and why its pitch couldn't be found
		this.lines = new WeakMap(); // { detection, pieces } by audio file. The pieces are { start, end, times, pitches }, and never touch
		this.wanted = []; // { file, line, start, end }
		this.isBusy = false;
	}

	getLine(file) {
		const line = this.lines.get(file);
		// The worker remembers what it searched, so going back to earlier settings is quick
		if (line && line.detection === file.detection) return line;
		this.lines.set(file, { detection: file.detection, pieces: [] });
		return this.lines.get(file);
	}

	// Call this before finding everything on screen, and "search" afterwards
	begin() {
		this.wanted = [];
	}

	// Searches some of a recording once everything else which was wanted has been
	prepare(file, start, end) {
		this.find(file, start, end, true);
	}

	// What's known so far between two times in a recording, as a list of { times, pitches }. The rest will be searched
	find(file, start, end, isPreparing = false) {
		const line = this.getLine(file);
		const found = [];
		let position = Math.max(0, start);
		const last = Math.min(end, file.duration ?? end);
		// Everything up to a time, which is between two pieces or beside one
		const want = (until) => {
			if (until - position <= SHORTEST || !file.buffer) return;
			const before = line.pieces.findLast((piece) => piece.end <= position);
			const after = line.pieces.find((piece) => piece.start >= until);
			const from = after && after.start === until ? Math.min(position, Math.max(before ? before.end : 0, until - GROWTH)) : position;
			const to = before && before.end === position ? Math.max(until, Math.min(after ? after.start : file.duration ?? until, position + GROWTH)) : until;
			this.wanted.push({ file: file, line: line, start: from, end: Math.min(to, from + LONGEST) });
		};
		for (const piece of line.pieces) {
			if (piece.end <= position) continue;
			if (piece.start >= last) break;
			want(piece.start);
			position = piece.end;
			if (isPreparing) continue;
			// One more on each side, so the line reaches the edges
			const [from, to] = [Math.max(0, findFirst(piece.times, start) - 1), findFirst(piece.times, end) + 1];
			found.push({ times: piece.times.slice(from, to), pitches: piece.pitches.slice(from, to) });
		}
		want(last);
		return found;
	}

	// The parts between two times in a recording whose pitch isn't known yet, as a list of { start, end }
	getGaps(file, start, end) {
		const gaps = [];
		const last = Math.min(end, file.duration ?? end);
		let position = Math.max(0, start);
		for (const piece of [...this.getLine(file).pieces, { start: last, end: last }]) {
			const until = Math.min(piece.start, last);
			if (until - position > SHORTEST) gaps.push({ start: position, end: until });
			position = Math.max(position, piece.end);
		}
		return gaps;
	}

	async search() {
		if (this.isBusy || this.wanted.length === 0) return;
		const { file, line, start, end } = this.wanted.shift();
		this.isBusy = true;
		let result = { times: [], pitches: [] }; // If it fails, it isn't tried again
		try {
			result = await this.voices.run("pitch", file, start, end);
		} catch (error) {
			this.onProblem(file, error.message);
		}
		this.isBusy = false;
		this.add(line, { start: start, end: end, ...result });
		this.onReady();
	}

	add(line, piece) {
		const pieces = [];
		for (const next of [...line.pieces, piece].sort((a, b) => a.start - b.start)) {
			const last = pieces[pieces.length - 1];
			if (last && next.start - last.end <= SHORTEST) {
				last.end = Math.max(last.end, next.end);
				last.times = last.times.concat(next.times);
				last.pitches = last.pitches.concat(next.pitches);
				const silence = [...(last.silence || [])];
				for (const part of next.silence || []) {
					const previous = silence.at(-1);
					if (previous && previous.end >= part.start - 1e-6) silence[silence.length - 1] = { start: previous.start, end: part.end };
					else silence.push(part);
				}
				last.silence = silence;
				last.bursts = (last.bursts || []).concat(next.bursts || []);
			} else {
				pieces.push({ ...next });
			}
		}
		line.pieces = pieces;
	}
}
