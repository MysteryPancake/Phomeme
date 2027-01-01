// The folders the user has picked, to look in again when audio is missing. The browser remembers them between visits if it
// can, but it can ask the user again before letting the page read them

import { readFolder } from "./FileFinder.js";
import { HandleHistory } from "./HandleHistory.js";

export class Folders extends HandleHistory {
	constructor(name) {
		super(name, "folders");
		this.lists = []; // For browsers without handles, which only have the files themselves
	}

	addFiles(files) {
		this.lists.push(files);
	}

	// Calls "search" with the files in each folder which can be read without asking, until it returns true
	async searchAllowed(search) {
		await this.loaded;
		for (const files of this.lists) {
			if (await search(files)) return;
		}
		for (const handle of this.handles) {
			if (await this.isAllowed(handle) && await search(await readFolder(handle))) return;
		}
	}

	async isAllowed(handle) {
		return await handle.queryPermission({ mode: "read" }) === "granted";
	}

	// The folders which need permission first. Those named in the paths of missing files are the most likely, so they come first
	async getLocked(paths) {
		await this.loaded;
		const locked = [];
		for (const handle of this.handles) {
			if (!(await this.isAllowed(handle))) locked.push(handle);
		}
		const isNamed = (handle) => paths.some((path) => path.split("/").slice(0, -1).includes(handle.name));
		return [...locked.filter(isNamed), ...locked.filter((handle) => !isNamed(handle))];
	}
}
