// The folders the user has picked, to look in again when audio is missing. The browser remembers them between visits if it
// can, but it can ask the user again before letting the page read them

import { readFolder } from "./FileFinder.js";

const LIMIT = 10;
const STORE = "folders";

function finish(request) {
	return new Promise(function(resolve, reject) {
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}

export class Folders {
	constructor(name) {
		this.name = name; // Of the database
		this.handles = []; // The last one used is first
		this.lists = []; // For browsers without handles, which only have the files themselves
		this.loaded = this.load();
	}

	// Storage can't hold handles in every browser, and might not be allowed. Then they last until the page closes
	async load() {
		try {
			const request = indexedDB.open(this.name);
			request.onupgradeneeded = () => request.result.createObjectStore(STORE);
			this.database = await finish(request);
			this.handles = await finish(this.database.transaction(STORE).objectStore(STORE).get("all")) || [];
		} catch (error) {
			console.warn("Folders can't be remembered", error);
		}
	}

	async add(handle) {
		await this.loaded;
		const others = [];
		for (const other of this.handles) {
			if (!(await other.isSameEntry(handle))) others.push(other);
		}
		this.handles = [handle, ...others].slice(0, LIMIT);
		try {
			if (this.database) await finish(this.database.transaction(STORE, "readwrite").objectStore(STORE).put(this.handles, "all"));
		} catch (error) {
			console.warn("The folder can't be remembered", error);
		}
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
