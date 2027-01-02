// Undo for the Files panel: importing, grouping, renaming, reordering and deleting, and for reordering tabs. Files are shared by every session, so this is kept apart from
// the undo each session has. Ctrl+Z undoes whichever was last, see ClipEditing.js

import { getLastOrder, push, UNDO_LIMIT } from "./Project.js";
import { getClipFiles, getLeadKind } from "./Recordings.js";
import { getHistory, getSessionFileIds } from "./Tab.js";

// What changed between two lists of groups. Groups never change which files they have, they're replaced
function findGroupChanges(before, after) {
	const isIn = (groups) => (group) => groups.some((other) => other.id === group.id);
	return { before: before.filter((group) => !isIn(after)(group)), after: after.filter((group) => !isIn(before)(group)) };
}

// Puts tabs in the order they were in. Those which weren't open then stay where they are
function sortTabs(open, order) {
	const known = order.filter((tab) => open.includes(tab));
	return open.map((tab) => order.includes(tab) ? known.shift() : tab);
}

export class FileHistory {
	constructor(studio) {
		this.studio = studio;
		this.library = studio.library;
		// Each is what one change did: { label, names, places, groups, listed, sessions, deleted, tabs }, from compare
		this.undoStack = [];
		this.redoStack = [];
		this.isBusy = false; // While making, undoing or redoing a change, which can edit sessions
	}

	/* Recording changes */

	describe() {
		const { files, folders, groups } = this.library;
		const { sessions, open, current } = this.studio.tabs;
		const names = new Map();
		for (const { name, title, originalTitle, id } of files.values()) names.set(id, { name, title, originalTitle });
		for (const { name, originalName, id } of [...folders, ...groups]) names.set(id, { name, originalName });
		for (const { name, handle, id } of sessions) names.set(id, { name, handle });
		return {
			names: names,
			places: new Map([...files.values(), ...folders, ...sessions].map(({ id, order, folder }) => [id, { order, folder }])),
			tabs: { sessions: [...sessions], open: [...open], current: current },
			groups: groups.map((group) => ({ ...group })),
			listed: new Map([...files.values(), ...folders].map(({ id, isListed = false }) => [id, isListed])),
			sessions: new Map(sessions.map(({ session }) => [session, { state: session.state, saved: session.saved }]))
		};
	}

	// Only what's different is kept, so undoing leaves alone anything which was added since
	compare(before, after) {
		const names = [...after.names].filter(([id, { name, title }]) => before.names.has(id) && (before.names.get(id).name !== name || before.names.get(id).title !== title));
		const places = [...after.places].filter(([id, { order, folder }]) => before.places.has(id) && (before.places.get(id).order !== order || before.places.get(id).folder !== folder));
		const listed = [...after.listed].filter(([id, isListed]) => (before.listed.get(id) || false) !== isListed);
		const deleted = before.tabs.sessions.filter((tab) => !after.tabs.sessions.includes(tab));
		const isMoved = after.tabs.open.some((tab, i) => tab !== sortTabs(after.tabs.open, before.tabs.open)[i]);
		return {
			names: names.map(([id, now]) => ({ id: id, before: before.names.get(id), after: now })),
			places: places.map(([id, now]) => ({ id: id, before: before.places.get(id), after: now })),
			deleted: deleted.map((tab) => ({ tab: tab, index: before.tabs.open.indexOf(tab), isShown: before.tabs.current === tab })),
			tabs: isMoved ? { before: before.tabs.open, after: after.tabs.open } : null,
			groups: findGroupChanges(before.groups, after.groups),
			listed: listed.map(([id, isListed]) => ({ id: id, before: !isListed, after: isListed })),
			sessions: new Map([...after.sessions].filter(([session]) => before.sessions.has(session)).map(([session, now]) => [session, { before: before.sessions.get(session), after: now }]))
		};
	}

	// Makes one change which can be undone. It can edit each session once. Finish any dragging first, and don't wait for anything inside it.
	// "added" is files which were already listed for this, such as while importing took a while
	record(label, change, added = []) {
		const before = this.describe();
		for (const { id } of added) before.listed.set(id, false);
		this.run(change);
		const entry = { label: label, ...this.compare(before, this.describe()) };
		if (!entry.tabs && [entry.names, entry.places, entry.groups.before, entry.groups.after, entry.listed, entry.deleted].every(({ length }) => length === 0)) {
			if ([...entry.sessions.values()].some((change) => change.before.state !== change.after.state)) this.clearRedo();
			return;
		}
		push(this.undoStack, entry);
		this.clearRedo(); // Afterwards, as it forgets files which nothing needs
		if (this.undoStack.length > UNDO_LIMIT) this.release([this.undoStack.shift()]);
	}

	run(change) {
		this.isBusy = true;
		try {
			change();
		} finally {
			this.isBusy = false;
		}
	}

	// Editing a session also does this, as what would be redone might not make sense any more
	clearRedo() {
		if (this.isBusy || this.redoStack.length === 0) return;
		const entries = this.redoStack;
		this.redoStack = [];
		this.release(entries);
	}

	getEntryFiles({ groups, listed, deleted }) {
		return [...listed.map(({ id }) => id), ...deleted.flatMap(({ tab }) => getHistory(tab.session)).flatMap(getSessionFileIds), ...[...groups.before, ...groups.after].flatMap(({ files }) => Object.values(files))];
	}

	// Everything which has to stay in the library, as undo or redo could need it
	getFileIds() {
		return new Set([...this.undoStack, ...this.redoStack].flatMap((entry) => this.getEntryFiles(entry)));
	}

	// Sessions which undo could bring back
	getDeletedSessions() {
		return [...this.undoStack, ...this.redoStack].flatMap(({ deleted }) => deleted.map(({ tab }) => tab)).filter((tab) => !this.studio.tabs.sessions.includes(tab));
	}

	release(entries) {
		this.studio.files.release(new Set(entries.flatMap((entry) => this.getEntryFiles(entry))));
	}

	/* Undoing them */

	// If this was changed after a session's undo or redo
	isLast(type, project) {
		return getLastOrder(this[type]) > getLastOrder(project[type]);
	}

	undo() {
		this.step(this.undoStack, this.redoStack, "before", "after");
	}

	redo() {
		this.step(this.redoStack, this.undoStack, "after", "before");
	}

	// "to" and "from" are which side of the change to go to, and which it's on now
	step(stack, other, to, from) {
		if (stack.length === 0) return;
		const entry = stack.pop();
		this.run(() => {
			if (to === "before") this.addSessions(entry);
			else entry.deleted.forEach(({ tab }) => this.studio.tabs.remove(tab));
			this.restore(entry, to, from);
			const shown = to === "before" && entry.deleted.find(({ isShown }) => isShown);
			if (shown) this.studio.tabs.show(shown.tab); // Last, as showing it lists any files it's missing
		});
		push(other, entry); // After any sessions, so this is the next to be redone
		this.release([entry]);
		this.studio.view.overviewChanged = true;
		this.studio.update();
	}

	restore(entry, to, from) {
		const { fileGroups, tabs } = this.studio;
		const saved = new Map(tabs.sessions.map(({ session }) => [session, session.saved]));
		this.restoreNames(entry.names, to, from);
		this.restorePlaces(entry, to);
		const kept = to === "before" ? this.findKept(entry) : new Set();
		const canRestore = (group) => !Object.values(group.files).some((id) => kept.has(id));
		if (entry.groups.before.length + entry.groups.after.length > 0) {
			this.restoreGroups(entry.groups[to].filter(canRestore), entry.groups[from].filter(canRestore));
			fileGroups.apply();
		}
		const find = (id) => this.library.get(id) || this.library.folders.find((folder) => folder.id === id);
		const changed = entry.listed.filter(({ id }) => find(id) && !kept.has(id)).map((change) => [find(change.id), change[to]]);
		const removed = changed.filter(([, isListed]) => !isListed).map(([{ id }]) => id);
		tabs.forget(removed.flatMap((id) => tabs.getFileTabs(id)));
		for (const [file, isListed] of changed) file.isListed = isListed;
		for (const tab of tabs.sessions) this.restoreSession(entry, tab, to, from, removed);
		this.studio.presets.resume(changed.filter(([, isListed]) => isListed).map(([file]) => file));
		// A session which hasn't been saved since is as saved as it was
		for (const [session, change] of entry.sessions) {
			if (saved.has(session) && saved.get(session) === change[from].saved) session.saved = change[to].saved;
		}
	}

	// Undoing an import leaves the files which another session has started using, and everything grouped with them
	// A clip only counts for the file which leads it, as the others are just grouped with that
	findKept({ listed, groups, sessions }) {
		const used = new Set(this.studio.tabs.sessions.flatMap(({ session }) => {
			const change = sessions.get(session);
			const state = this.findStep(change, session, "before", "after") ? change.before.state : session.state;
			return state.clips.map((clip) => {
				const files = getClipFiles(state, clip);
				return files[getLeadKind(files)];
			});
		}));
		const kept = new Set(listed.filter((change) => !change.before && used.has(change.id)).map(({ id }) => id));
		for (const group of groups.after) {
			const ids = Object.values(group.files);
			if (ids.some((id) => kept.has(id))) ids.forEach((id) => kept.add(id));
		}
		return kept;
	}

	// Brings back sessions which were deleted. Files could have been renamed or grouped since, without them
	addSessions({ deleted, groups }) {
		const { tabs } = this.studio;
		for (const { tab, index } of [...deleted].sort((a, b) => a.index - b.index)) {
			tabs.sessions.push(tab);
			if (index !== -1) tabs.open.splice(index, 0, tab);
			for (const group of getHistory(tab.session).flatMap((state) => state.groups)) {
				const { name } = this.library.get(group.files[getLeadKind(group.files)]);
				if (group.name === name) continue;
				group.name = name;
				tab.session.saved = null;
			}
		}
		// Otherwise this happens once those groups are back
		if (deleted.length > 0 && groups.before.length + groups.after.length === 0) this.studio.fileGroups.apply();
	}

	restorePlaces({ places, tabs }, to) {
		const items = new Map([...this.library.files.values(), ...this.library.folders, ...this.studio.tabs.sessions].map((item) => [item.id, item]));
		const moved = [];
		for (const change of places) {
			const item = items.get(change.id);
			if (!item) continue;
			item.order = change[to].order;
			if (change[to].folder === undefined || item.folder === change[to].folder) continue;
			item.folder = change[to].folder;
			moved.push(item);
		}
		this.studio.files.markUnsaved(moved);
		if (tabs) this.studio.tabs.open = sortTabs(this.studio.tabs.open, tabs[to]);
	}

	restoreNames(names, to, from) {
		const { files, tabs, view } = this.studio;
		const groups = this.library.groups.map((group) => [group, group.name]);
		const items = new Map([...this.library.files.values(), ...this.library.folders, ...this.library.groups, ...tabs.sessions].map((item) => [item.id, item]));
		// Saving can also change names, and those stay
		const changes = names.map((change) => ({ item: items.get(change.id), old: change[from], now: change[to] })).filter(({ item, old }) => item && item.name === old.name);
		for (const { item, now } of changes.filter(({ item }) => this.library.get(item.id))) {
			files.rename(item, now.name);
			Object.assign(item, { title: now.title, originalTitle: now.originalTitle });
			files.markUnsaved(item);
		}
		// Renaming files can rename their groups, but this already knows what those were called
		for (const [group, name] of groups) group.name = name;
		for (const { item, old, now } of changes.filter(({ item }) => !this.library.get(item.id))) {
			item.name = now.name;
			if (!tabs.sessions.includes(item)) {
				item.originalName = now.originalName;
				files.markFolderUnsaved(item); // Does nothing for groups
			} else if (item.handle === old.handle) {
				item.handle = now.handle;
			} else {
				// It was saved since, and that file has the other name
				item.handle = null;
				item.session.saved = null;
			}
		}
		view.queueDraw();
	}

	// Files could have been grouped with something else since, such as by importing. Whatever is left of those groups stays together
	restoreGroups(to, from) {
		const library = this.library;
		const ids = new Set([...to, ...from].flatMap((group) => Object.values(group.files)));
		const replaced = library.groups.filter((group) => Object.values(group.files).some((id) => ids.has(id)));
		replaced.forEach((group) => library.ungroup(group));
		for (const group of replaced) {
			const rest = Object.values(group.files).filter((id) => !ids.has(id)).map((id) => library.get(id));
			if (rest.length > 1) library.group(rest, group.name);
		}
		for (const group of to) {
			if (Object.values(group.files).every((id) => library.get(id))) library.addGroup({ ...group });
		}
	}

	// How a session can go to the other side of its change, or null if it was edited since or never changed
	findStep(change, { state, undoStack, redoStack }, to, from) {
		if (!change || change.before.state === change.after.state || state !== change[from].state) return null;
		if (undoStack[undoStack.length - 1] === change[to].state) return "undo";
		return redoStack[redoStack.length - 1] === change[to].state ? "redo" : null;
	}

	// Importing and deleting files also edit the sessions which use them. Those which were edited since can't go back yet, so their own undo does it later
	restoreSession(entry, tab, to, from, removed) {
		const { files, tabs } = this.studio;
		const { session } = tab;
		const step = this.findStep(entry.sessions.get(session), session, to, from);
		if (step) {
			tabs.getProject(tab)[step]();
			return;
		}
		// Deleting them again, when the session isn't how it was the first time
		const state = session.state;
		if (removed.length === 0 || !files.deleteUses(tab, removed)) return;
		entry.sessions.set(session, { before: { state: state, saved: session.saved }, after: { state: session.state, saved: session.saved } });
	}
}
