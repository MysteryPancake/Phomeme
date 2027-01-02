// Folders in the Files panel. Users can make their own, and presets come in one, which is the same except that it has the link it came from.
// Either can be chosen as a voice for sentences, see getPacks in Mixing.js. Library.js says what they have.
// Dragging files between them is in Files.js. Folders.js is for folders on the user's computer instead

import { getFileUses } from "./Recordings.js";
import { getNextOrder } from "./Tab.js";

const DEFAULT_NAME = "New folder";

export class FileFolders {
	constructor(studio) {
		this.studio = studio;
		this.library = studio.library;
	}

	// In the order the Files panel has them. Those which were deleted stay in the library for undo
	getShown() {
		const { folders } = this.library;
		const full = new Set(this.library.listed.map((file) => file.folder));
		return folders.filter((folder) => folder.isListed || full.has(folder.id)).sort((a, b) => a.order - b.order);
	}

	// The recordings in a folder, in the user's order
	getRecordings(id) {
		return this.library.getRecordings().filter(({ files }) => files[0].folder === id).sort((a, b) => a.files[0].order - b.files[0].order);
	}

	add(details) {
		const folder = { id: this.library.createId("folder"), order: getNextOrder(), isOpen: true, ...details };
		this.library.folders.push(folder);
		return folder;
	}

	/* For the user */

	// Makes a folder with some rows of the Files panel in it, and lets the user name it
	create(ids = []) {
		const { files, fileHistory } = this.studio;
		const names = this.getShown().map(({ name }) => name);
		let name = DEFAULT_NAME;
		for (let number = 2; names.includes(name); number++) name = `${DEFAULT_NAME} ${number}`;
		const moved = files.getMovable(ids).flatMap((entry) => entry.files).map((id) => this.library.get(id));
		let folder = null;
		fileHistory.record("adding a folder", () => {
			folder = this.add({ name: name, isListed: true });
			for (const file of moved) file.folder = folder.id;
			files.markUnsaved(moved);
		});
		this.studio.update();
		files.list.update();
		files.list.select([folder.id]);
		files.list.rename(folder.id);
	}

	// For right clicking files. This also works while they're sorted, when dragging can't take them out
	getMoveItem(ids) {
		const { files } = this.studio;
		const movable = files.getMovable(ids);
		const create = (name, folder) => ({ label: name, checked: movable.every((entry) => (entry.folder ?? null) === folder), action: () => files.moveEntries(ids, null, folder) });
		return {
			label: "Move to folder", disabled: movable.length === 0,
			submenu: [{ label: "New folder", action: () => this.create(ids) }, null, create("None", null), ...this.getShown().map(({ name, id }) => create(name, id))]
		};
	}

	/* Sessions */

	// The folders which are saved with a session, for createProjectFile. That's those it uses anything from, along with everything else in
	// them. Those no session uses are included too, or they would be lost
	getSaved({ session }) {
		const getUsed = (sessions) => new Set(sessions.flatMap(({ state }) => [...getFileUses(state).keys()]));
		const used = getUsed([session]);
		const others = getUsed(this.studio.tabs.sessions.map((tab) => tab.session).filter((other) => other !== session));
		return this.getShown().map((folder) => ({ folder: folder, recordings: this.getRecordings(folder.id) })).filter(({ recordings }) => {
			const ids = recordings.flatMap(({ files }) => files.map((file) => file.id));
			return ids.some((id) => used.has(id)) || !ids.some((id) => others.has(id));
		}).map(({ folder: { name, originalName, url, author, description, order, isOpen }, recordings }) => ({
			name: name, originalName: originalName, url: url, author: author, description: description, order: order, isOpen: isOpen,
			recordings: recordings.map(({ group, files }) => ({ name: group ? group.name : files[0].title || undefined, files: files.map((file) => file.id) }))
		}));
	}

	// Finds the folder a session means, or adds it. Like with files, what's already here stays how it is. "taken" is those which the session's
	// other folders are, as two can have the same name
	open({ recordings, ...saved }, taken) {
		const folder = this.library.folders.find((folder) => saved.url ? folder.url === saved.url : !folder.url && folder.name === saved.name && !taken.includes(folder) && this.getShown().includes(folder));
		if (!folder) return this.add({ ...saved, ...(saved.url ? {} : { isListed: true }) });
		// A preset which was deleted is the same as a new one
		if (!this.getShown().includes(folder)) Object.assign(folder, { originalName: undefined, ...saved, order: getNextOrder() });
		return folder;
	}

	// Groups and names the recordings in a session's folder, which could have been in the preset. "files" is the library's files by the IDs they
	// have in the session, and "added" is those which weren't here before
	openRecordings({ recordings }, files, added) {
		for (const { name, files: ids } of recordings) {
			const members = ids.map((id) => files.get(id));
			if (members.length === 1) {
				if (name && added.has(members[0])) members[0].title = name;
			} else if (members.every((file) => !this.library.getGroup(file.id)) || this.library.getGroupProblem(members) === null) {
				this.library.group(members, name);
			}
		}
	}
}
