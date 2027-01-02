// Only the keys can change. The same keys can mean different things over different controls. An empty key means the mouse alone,
// and "alone" is what Preferences calls that, for those which can
export const MOUSE = [
	{ group: "Scrolling the timeline", id: "wheelZoom", label: "Zoom timeline", gesture: "Scroll", scope: "timelineWheel", alone: "Use scroll alone", keys: [""] },
	{ group: "Scrolling the timeline", id: "scrollTracks", label: "Move timeline up or down", gesture: "Scroll", scope: "timelineWheel", alone: "Use scroll alone", keys: ["Ctrl"] },
	{ group: "Scrolling the timeline", id: "scrollAcross", label: "Move timeline sideways", gesture: "Scroll", scope: "timelineWheel", alone: "Use scroll alone", keys: ["Shift"] },
	{ group: "Clips and words", id: "splitWord", label: "Split out a word or phoneme", gesture: "Drag", alone: "Use no keys", keys: ["Shift"] },
	{ group: "Clips and words", id: "splitPiece", label: "Split out the selected time", gesture: "Drag", keys: ["Shift"] },
	{ group: "Clips and words", id: "stretchClip", label: "Stretch clips, words or the selected time at their edge", gesture: "Drag", keys: ["Shift"] },
	{ group: "Clips and words", id: "stretchInside", label: "Stretch inside clips at their edge with the slip tool", gesture: "Drag", keys: ["Shift"] },
	{ group: "Clips and words", id: "moveAlone", label: "Stretch only one of two joined clips", gesture: "Drag", keys: ["Ctrl"] },
	{ group: "Clips and words", id: "switchOverwrite", label: "Overwrite other clips while moving or trimming, or don't if Overwrite is on", gesture: "Drag", keys: ["Ctrl"] },
	{ group: "Clips and words", id: "stretchWord", label: "Stretch a word at its boundary", gesture: "Drag", scope: "boundary", keys: ["Shift"] },
	{ group: "Clips and words", id: "separateLabels", label: "Separate touching words", gesture: "Drag", scope: "boundary", keys: ["Ctrl"] },
	{ group: "Clips and words", id: "ignoreSnap", label: "Ignore snapping", gesture: "Click or drag", keys: ["Alt"] },
	{ group: "Clips and words", id: "splitAll", label: "Split or join every track with the split tool", gesture: "Click or drag", keys: ["Shift"] },
	{ group: "Clips and words", id: "addClips", label: "Add or remove clips from selection", gesture: "Click", keys: ["Ctrl", "Shift"] },
	{ group: "Clips and words", id: "keepRange", label: "Move the playhead and keep the time selection", gesture: "Click", keys: ["Ctrl", "Shift"] },
	{ group: "Clips and words", id: "extendRange", label: "Extend the time selection", gesture: "Double click", keys: ["Shift", "Ctrl"] },
	{ group: "Piano roll", id: "flattenClick", label: "Flatten the pitch of notes, or put it back", gesture: "Double click", keys: ["Alt"] },
	{ group: "Values", id: "fineDrag", label: "Fine changes to values and track heights", gesture: "Drag", keys: ["Ctrl"] },
	{ group: "Values", id: "fineWheel", label: "Fine changes to values", gesture: "Scroll", keys: ["Ctrl"] },
	{ group: "Files", id: "toggleFile", label: "Add or remove files from selection", gesture: "Click", scope: "files", keys: ["Ctrl"] },
	{ group: "Files", id: "extendFiles", label: "Select a range of files", gesture: "Click", scope: "files", keys: ["Shift"] }
];

const bindings = new Map(MOUSE.map((item) => [item.id, item.keys]));
const held = new Map();
const extraKeys = new Set();

function modifiers(e) {
	return [(e.ctrlKey || e.metaKey) && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift"].filter(Boolean).join("+");
}

export function watchMouseKeys(shortcuts, readKeys) {
	const update = () => {
		held.clear();
		extraKeys.clear();
		for (const { id } of MOUSE) {
			const keys = shortcuts.get(id);
			bindings.set(id, keys);
			for (const chord of keys) {
				if (chord && !/^(Ctrl|Alt|Shift)(\+(Ctrl|Alt|Shift))*$/.test(chord)) extraKeys.add(chord);
			}
		}
	};
	update();
	shortcuts.onChange(update);
	window.addEventListener("keydown", (e) => {
		if (e.repeat || e.target.closest("dialog, .menu, input[type=text]")) return;
		const keys = readKeys(e);
		if (extraKeys.has(keys)) held.set(e.code || e.key, { keys, modifiers: modifiers(e) });
	}, true);
	window.addEventListener("keyup", (e) => held.delete(e.code || e.key), true);
	window.addEventListener("blur", () => held.clear());
}

export function isMouseKey(keys) {
	return extraKeys.has(keys);
}

// Keep combinations such as stretching and separating at the same time. A more specific
// shortcut takes priority over the individual modifiers in its own group. "needsKey" ignores the mouse alone.
export function mouseMatches(id, e, needsKey = false) {
	const keys = bindings.get(id).filter((key) => key || !needsKey);
	const mods = modifiers(e);
	const { scope } = MOUSE.find((entry) => entry.id === id);
	const taken = (key) => scope && MOUSE.some((other) => other.scope === scope && bindings.get(other.id).includes(key));
	for (const chord of held.values()) {
		if (chord.modifiers !== mods) continue;
		if (keys.includes(chord.keys)) return true;
		if (taken(chord.keys)) return false;
	}
	if (keys.includes(mods)) return true;
	if (mods && taken(mods)) return false;
	return keys.some((key) => !key || mods.split("+").includes(key));
}
