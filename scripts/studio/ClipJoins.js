// A choice belongs to two touching ends. Matching positive IDs join them, negative ones keep them apart.
// Without a choice, Neighbours.js decides from the sentence and recording.
export const TOUCHING = 0.001; // Seconds. Clips this close together touch, for everything which asks

export function touches(first, second) {
	return first !== second && first.track === second.track && Math.abs(first.start + first.duration - second.start) < TOUCHING;
}

export function hasBoundary(first, second) {
	return Boolean(first.joinOut && first.joinOut === second.joinIn);
}

// Sessions must have exactly one matching start and end for each saved choice.
export function validBoundaries(clips, nextId) {
	const ends = new Map();
	for (const clip of clips) {
		const id = clip.joinOut;
		if (id === undefined) continue;
		if (!Number.isInteger(id) || !id || Math.abs(id) >= nextId || ends.has(id)) return false;
		ends.set(id, clip);
	}
	for (const clip of clips) {
		if (clip.joinIn === undefined) continue;
		const first = ends.get(clip.joinIn);
		if (!first || !touches(first, clip)) return false;
		ends.delete(clip.joinIn);
	}
	return ends.size === 0;
}

// Moving either end away breaks the pair. Pasted pairs get new IDs, even across projects.
export function keepBoundaries(clips, pasteInto = null) {
	const ends = new Map();
	for (const clip of clips) if (clip.joinOut) ends.set(clip.joinOut, clip);
	for (const clip of clips) {
		if (!clip.joinIn) continue;
		const first = ends.get(clip.joinIn);
		if (!first || !touches(first, clip)) delete clip.joinIn;
		else {
			ends.delete(clip.joinIn);
			if (pasteInto) first.joinOut = clip.joinIn = Math.sign(clip.joinIn) * pasteInto.nextId++;
		}
	}
	for (const clip of ends.values()) delete clip.joinOut;
}
