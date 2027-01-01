// What a tab is. It has a session, or shows a recording or file by itself. See Tabs.js for what can be done with them

import { addTrack, placeSources } from "./Clips.js";
import { createSession, createState } from "./Project.js";
import { createViewState } from "./TimelineView.js";

export const DEFAULT_NAME = "Untitled Session";

let lastListed = 0;

// New things go at the end of the Files panel
export function getNextOrder() {
	return ++lastListed;
}

// New projects have a track ready to use
export function createNewProject() {
	const state = createState();
	addTrack(state);
	return state;
}

// One session. All of them are in the Files panel, and any number can be open in tabs. The page shows one at a time,
// and the others wait here
export function createTab(state, name, handle = null) {
	const order = getNextOrder();
	return {
		id: `session${order}`,
		order: order,
		session: createSession(state),
		name: name,
		handle: handle, // Lets the browser save to the same file again, if it can
		view: createViewState(),
		cursor: 0, // Where playback starts
		isNew: false // If it has never been in a file
	};
}

// A recording or one of its files, open by itself. The files are the { kind: ID } it shows, and it knows nothing about any
// others they're grouped with. It's edited as a session with a single clip which can't be changed, so playing, selecting and
// undo all work the same. The state also has the transcript's tiers and the audio's pitch detection from the library, and changing
// them there changes them everywhere. They're never changed in place and nor is anything else, so copying the state doesn't have to copy what's inside it
export function createFileTab({ name, files, duration }, transcript, audio) {
	const state = createState();
	placeSources(state, [{ name: name, files: files, duration: duration }], 0, 0);
	const { tiers, importedTiers } = transcript || { tiers: [], importedTiers: [] };
	Object.assign(state, { tiers: tiers, importedTiers: importedTiers, detection: audio ? audio.detection : [] });
	return { ...createTab(state, name), session: createSession(state, (state) => ({ ...state })), files: files, markedTiers: tiers };
}

// Every version of a session which undo or redo could bring back, and the one it has now
export function getHistory({ state, undoStack, redoStack }) {
	return [state, ...undoStack, ...redoStack];
}

export function getSessionFileIds({ groups }) {
	return groups.flatMap((group) => Object.values(group.files));
}
