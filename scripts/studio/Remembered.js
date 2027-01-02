// Remembers what was worked out from a session's state, such as its fades, as everything which shows or plays it needs the same things.
// States being edited are always worked out again, as they change in between. Project.js says when one is finished

const finished = new WeakMap(); // What's known about each finished state, as Maps of functions to what they returned

// Call this once nothing will change a state any more. Anything known from before is forgotten
export function startRemembering(state) {
	finished.set(state, new Map());
}

// Call this before changing a finished state in place, or to save memory
export function stopRemembering(state) {
	finished.delete(state);
}

// Returns find(state), which is only called again if the state could have changed. Don't edit what it returns, as it's shared
export function recall(state, find) {
	const known = finished.get(state);
	if (!known) return find(state);
	if (!known.has(find)) known.set(find, find(state));
	return known.get(find);
}
