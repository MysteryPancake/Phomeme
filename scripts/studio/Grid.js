// The lines on the timeline, and what things snap to. The grid can count time, or bars and beats.
// The tempo is in quarter notes per minute, whatever the time signature, like most music software. So in 6/8 each beat is half as long

const LABEL_ROOM = 80; // Pixels
const LINE_ROOM = 14;
// Seconds, and how many parts the grid divides them into
const LONG_STEPS = [[30, 6], [60, 6], [120, 4], [300, 5], [600, 5], [1200, 4], [1800, 6], [3600, 6]];

export const SLOWEST = 10;
export const FASTEST = 999;
export const MOST_BEATS = 32;
export const BEAT_UNITS = [1, 2, 4, 8, 16, 32];

export function getBeat(state) {
	return 60 / state.bpm * 4 / state.beatUnit;
}

export function getBar(state) {
	return getBeat(state) * state.beats;
}

// What the snap menu lists. "Grid lines" has no fixed size, as it's whichever lines are visible.
// The names are remembered by the browser, so don't change them
export const SNAPS = [
	{ id: "lines", label: "Grid lines" },
	null,
	{ id: "bar", label: "Bar", inBeats: true, getSize: getBar },
	...[["beat", "Beat", 1], ["beat2", "1/2 beat", 2], ["beat3", "1/3 beat", 3], ["beat4", "1/4 beat", 4], ["beat6", "1/6 beat", 6], ["beat8", "1/8 beat", 8]]
		.map(([id, label, parts]) => ({ id: id, label: label, inBeats: true, getSize: (state) => getBeat(state) / parts })),
	null,
	...[["second", "Second", 1], ["second10", "1/10 second", 10], ["second100", "1/100 second", 100], ["second1000", "Millisecond", 1000]]
		.map(([id, label, parts]) => ({ id: id, label: label, inBeats: false, getSize: () => 1 / parts })),
	null,
	...[["frame24", "24 fps frame", 24], ["frame25", "25 fps frame", 25], ["frame2997", "29.97 fps frame", 30000 / 1001], ["frame30", "30 fps frame", 30], ["frame75", "CD frame", 75]]
		.map(([id, label, rate]) => ({ id: id, label: label, inBeats: false, getSize: () => 1 / rate }))
];

export function findSnapSize(id) {
	return SNAPS.find((snap) => snap && snap.id === id);
}

function getTimeStep(smallest) {
	const power = Math.pow(10, Math.floor(Math.log10(smallest)));
	const short = [[1, 5], [2, 4], [5, 5], [10, 5]].map(([size, parts]) => [size * power, parts]);
	return (smallest <= 20 ? short : LONG_STEPS).find(([size]) => size >= smallest) || [Math.ceil(smallest / 3600) * 3600, 4];
}

// Bars double as they get smaller, and beats are divided into 4 again and again as they get larger
function getBeatStep(state, smallest) {
	const beat = getBeat(state);
	const bar = getBar(state);
	if (bar < smallest) {
		const power = Math.ceil(Math.log2(smallest / bar) - 1e-9);
		return [bar * Math.pow(2, power), power === 1 ? 2 : 4];
	}
	if (beat < smallest) {
		// Every beat if they fit, or the most which divide the bar evenly
		const room = smallest * LINE_ROOM / LABEL_ROOM;
		let parts = state.beats;
		while (parts > 1 && (state.beats % parts !== 0 || bar / parts < room)) parts--;
		return [bar, parts];
	}
	return [beat / Math.pow(4, Math.floor(Math.log(beat / smallest) / Math.log(4) + 1e-9)), 4];
}

// Finds round times which leave enough room for their labels, as { step, parts }: the seconds between labels, and how
// many parts the lines divide them into. If there's room, the lines match the snap size
export function getTicks(state, zoom, inBeats, snapSize = null) {
	const [step, parts] = inBeats ? getBeatStep(state, LABEL_ROOM * zoom) : getTimeStep(LABEL_ROOM * zoom);
	const ratio = snapSize === null ? 0 : Math.round(step / snapSize);
	const isEven = ratio > 1 && Math.abs(step / snapSize - ratio) < 1e-6;
	return { step: step, parts: isEven && snapSize >= LINE_ROOM * zoom ? ratio : parts };
}

// How many seconds to shade before swapping: as many bars as there are beats in one, so 4 bars in 4/4 and 3 in 3/4.
// It's the same at every zoom, so it always marks the same bars
export function getBand(state) {
	return getBar(state) * state.beats;
}

// Counts from 1, as the bar, the beat, then which quarter of that, and so on: 3.2.4 is the last quarter of the second
// beat of the third bar. Ones at the end are left out
export function formatBeats(state, time, step) {
	const beat = getBeat(state);
	const levels = Math.max(0, Math.round(Math.log(beat / step) / Math.log(4)));
	let units = Math.round(time / beat * Math.pow(4, levels));
	const parts = [];
	for (let i = 0; i < levels; i++) {
		parts.unshift(units % 4 + 1);
		units = Math.floor(units / 4);
	}
	parts.unshift(Math.floor(units / state.beats) + 1, units % state.beats + 1);
	while (parts.length > 1 && parts[parts.length - 1] === 1) parts.pop();
	return parts.join(".");
}

// The closest line which is after "low" and before "high"
export function snapToGrid(time, size, low = -Infinity, high = Infinity) {
	let line = Math.round(time / size);
	if (line * size <= low + 1e-9) line = Math.floor(low / size + 1e-6) + 1;
	if (line * size >= high - 1e-9) line = Math.ceil(high / size - 1e-6) - 1;
	return line * size;
}

export function formatTempo(bpm) {
	return `${parseFloat(bpm.toFixed(3))} BPM`;
}

// These return null if it doesn't make sense
export function parseTempo(text) {
	const match = text.trim().match(/^(\d+\.?\d*|\.\d+)\s*(bpm)?$/i);
	const bpm = match ? parseFloat(match[1]) : NaN;
	return bpm >= SLOWEST && bpm <= FASTEST ? bpm : null;
}

// Either number can be typed by itself, or both together as 3/4. The one which wasn't typed stays the same
export function parseSignature(text, { beats: oldBeats, beatUnit: oldUnit }, isUnit) {
	const match = text.trim().match(/^(\d+)(?:\s*\/\s*(\d+))?$/);
	if (!match) return null;
	const [first, second] = [Number(match[1]), Number(match[2])];
	const [beats, beatUnit] = match[2] ? [first, second] : isUnit ? [oldBeats, first] : [first, oldUnit];
	return beats >= 1 && beats <= MOST_BEATS && BEAT_UNITS.includes(beatUnit) ? { beats: beats, beatUnit: beatUnit } : null;
}
