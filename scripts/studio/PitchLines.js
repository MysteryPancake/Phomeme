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

// The first of some sorted times which is at or after another
function findFirst(times, time) {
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

	// What's known so far between two times in a recording, as a list of { times, pitches }. The rest will be searched
	find(file, start, end) {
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
			// One more on each side, so the line reaches the edges
			const [from, to] = [Math.max(0, findFirst(piece.times, start) - 1), findFirst(piece.times, end) + 1];
			found.push({ times: piece.times.slice(from, to), pitches: piece.pitches.slice(from, to) });
		}
		want(last);
		return found;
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
			} else {
				pieces.push({ ...next });
			}
		}
		line.pieces = pieces;
	}
}
