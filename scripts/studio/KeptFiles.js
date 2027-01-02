// The files the user has located, imported or dropped, so sessions which use them can find them again after the page was closed. Sessions only have
// a file's path, which browsers can't open. The browser remembers them between visits if it can, like the folders in Folders.js

import { rankMatches } from "./FileFinder.js";
import { HandleHistory } from "./HandleHistory.js";

const MOST_KEPT = 1000;

// What rankMatches and find in MissingSearch.js need
export function toCandidate(handle) {
	return { path: handle.name, getFile: () => handle.getFile() };
}

export class KeptFiles extends HandleHistory {
	constructor(name) {
		super(name, "files", MOST_KEPT);
	}

	// Those which could be at any of these paths, with the last ones used first
	async getMatching(paths) {
		await this.loaded;
		return this.handles.filter((handle) => paths.some((path) => rankMatches(path, [toCandidate(handle)]).length > 0));
	}
}
