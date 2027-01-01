// Recent file or folder handles. Each list has its own IndexedDB database.
const LIMIT = 10;

function finish(request) {
	return new Promise(function(resolve, reject) {
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}

export class HandleHistory {
	constructor(name, store) {
		this.name = name;
		this.store = store;
		this.handles = [];
		this.loaded = this.load();
		this.pending = this.loaded;
	}

	async load() {
		try {
			const request = indexedDB.open(this.name);
			request.onupgradeneeded = () => request.result.createObjectStore(this.store);
			this.database = await finish(request);
			this.handles = await finish(this.database.transaction(this.store).objectStore(this.store).get("all")) || [];
		} catch (error) {
			console.warn("Couldn't load " + this.store, error);
		}
	}

	// Serialize changes so quick successive opens can't overwrite each other.
	change(update) {
		this.pending = this.pending.then(async () => {
			this.handles = await update(this.handles);
			if (!this.database) return;
			const store = this.database.transaction(this.store, "readwrite").objectStore(this.store);
			await finish(store.put(this.handles, "all"));
		}).catch((error) => {
			// Keep the in-memory list if the browser doesn't allow persistent storage.
			console.warn("Couldn't remember " + this.store, error);
		});
		return this.pending;
	}

	add(handle) {
		return this.change(async (handles) => {
			const others = [];
			for (const other of handles) {
				if (!(await other.isSameEntry(handle))) others.push(other);
			}
			return [handle, ...others].slice(0, LIMIT);
		});
	}

	remove(handle) {
		return this.change((handles) => handles.filter((other) => other !== handle));
	}

	clear() {
		return this.change(() => []);
	}
}
