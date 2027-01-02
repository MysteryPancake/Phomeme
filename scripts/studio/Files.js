// The Files panel, and everything which can be done to the files in it. Every session shares them, and Library.js has the files
// themselves

import { clipEnd, getExtension, placeSources, removeExtension, removeGroup } from "./Clips.js";
import { FileColumns, sortGroups } from "./FileColumns.js";
import { getFileName, isSameLength, isSameName } from "./FileFinder.js";
import { FileList } from "./FileList.js";
import { getFileRows } from "./FileRows.js";
import { isImage, readImage } from "./Image.js";
import { areSameTiers } from "./Labels.js";
import { getFileUses, getLeadKind } from "./Recordings.js";
import { count, getElement } from "./Page.js";
import { isUnsaved } from "./Project.js";
import { getSessionFileIds, getHistory, getNextOrder } from "./Tab.js";
import { findRecording, isTranscript, readEmbedded, readTranscript } from "./Transcripts.js";
import { isVideo, readVideo } from "./Video.js";

// For the browser's file picker. The first is what it shows, and people can still choose to see everything
const FILE_TYPES = [{
	description: "Audio, videos, images and transcripts",
	accept: {
		"audio/*": [".wav", ".mp3", ".ogg", ".oga", ".opus", ".flac", ".m4a", ".aac", ".aif", ".aiff", ".weba", ".wma"],
		"video/*": [".mp4", ".m4v", ".mov", ".webm", ".mkv", ".ogv", ".avi"],
		"image/*": [".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".bmp", ".svg", ".ico"],
		"text/plain": [".json", ".TextGrid", ".vdat"]
	}
}];

const PROBLEMS = { audio: "the browser doesn't recognise it as audio", video: "the browser can't play it", image: "the browser can't open it as an image" };

function areSameBytes(first, second) {
	return first.length === second.length && first.every((value, i) => value === second[i]);
}

async function readBytes(blob) {
	return new Uint8Array(await blob.arrayBuffer());
}

export class Files {
	constructor(studio) {
		this.studio = studio;
		const { project, library, view, engine } = studio;
		Object.assign(this, { project, library, view, engine });
		this.importPlace = null; // Where the files being chosen will go on the timeline
		this.isQueued = false;
		this.dragged = []; // As { file, kind }, from findChosen
		this.columns = new FileColumns(window.localStorage, "phomeme-columns");
		this.list = new FileList(getElement("files"), getElement("fileColumns"), this.columns, () => this.getEntries(), {
			open: (ids) => this.openEntries(ids),
			toggle: (id) => this.toggleEntry(id),
			rename: (id, name) => this.renameEntry(id, name),
			startDrag: (ids) => {
				this.dragged = this.findChosen(ids);
			},
			endDrag: () => {
				this.dragged = [];
				this.studio.dropping.setPreview([]);
			},
			move: (ids, index, folder) => this.moveEntries(ids, index, folder)
		});
		getElement("audioFiles").addEventListener("change", async (e) => {
			const files = [...e.target.files];
			e.target.value = ""; // So the same file can be chosen again
			await this.import(files, this.importPlace);
		});
	}

	/* The rows in the panel */

	// New things are at the end, until the user reorders them or sorts by a column. The number of clips in each file is for the session on screen,
	// or the last one if it's a recording
	getEntries() {
		const tabs = this.studio.tabs;
		const { state } = tabs.sessions.includes(tabs.lastSession) ? tabs.lastSession.session : tabs.nothing.session;
		const describe = ({ clips }) => ({ clips: clips.length, duration: clips.length > 0 ? Math.max(...clips.map(clipEnd)) : null });
		const sessions = tabs.sessions.map((tab) => ({ order: tab.order, rows: [{ ...describe(tab.session.state), id: tab.id, type: "session", name: tab.name, fileName: `${tab.name}.phomeme`, format: "PHOMEME", isMissing: false, isUnsaved: isUnsaved(tab.session), isShown: tab === tabs.current }] }));
		const files = getFileRows(this.library, getFileUses(state), tabs.isFile ? Object.values(tabs.current.files) : [], this.columns.sort);
		return sortGroups([...sessions, ...files], this.columns.sort).flatMap(({ rows }) => rows);
	}

	// Downloads report their progress constantly
	queueUpdate() {
		if (this.isQueued) return;
		this.isQueued = true;
		setTimeout(() => {
			this.isQueued = false;
			this.list.update();
			this.studio.mixing.panel.checkRecordings();
		}, 60);
	}

	// The rows which can go in folders. Files stay with their recording, and sessions and other folders can't go in them
	getMovable(ids) {
		const wanted = new Set(ids);
		return this.getEntries().filter((entry) => wanted.has(entry.id) && ["file", "fileGroup"].includes(entry.type));
	}

	// Puts them together before whatever is at this row, in the order they were already in, and in this folder or outside of them all.
	// Without an index they go at the end, which is all that can happen while they're sorted by a column
	moveEntries(ids, index, folder = null) {
		const wanted = new Set(ids);
		const entries = this.getEntries();
		const getFolder = (entry) => entry.folder ?? null;
		const canMove = folder === null ? entries.filter((entry) => entry.type !== "groupFile") : this.getMovable(ids);
		// Anything which is inside a folder that's moving goes with it
		const moving = entries.filter((entry) => wanted.has(entry.id) && !wanted.has(entry.folder) && canMove.some(({ id }) => id === entry.id));
		const moved = moving.filter((entry) => getFolder(entry) !== folder);
		const before = entries.filter((entry) => entry.type !== "groupFile" && getFolder(entry) === folder);
		const rest = before.filter((entry) => !moving.includes(entry));
		const next = index === null ? undefined : entries.slice(index).find((entry) => rest.includes(entry));
		const row = next ? rest.indexOf(next) : rest.length;
		const order = [...rest.slice(0, row), ...moving, ...rest.slice(row)];
		if (moving.length === 0 || (moved.length === 0 && (index === null || order.every((entry, i) => entry === before[i])))) return;
		const movedFiles = moved.flatMap((entry) => entry.files).map((id) => this.library.get(id));
		this.studio.fileHistory.record(moved.length > 0 ? "moving" : "reordering", () => {
			for (const [i, { id, type, files }] of (index === null ? moved : order).entries()) {
				// Grouped files move together, so they're still beside each other if they're ungrouped
				const items = ["file", "fileGroup"].includes(type) ? files.map((id) => this.library.get(id)) : [...this.studio.tabs.sessions, ...this.library.folders].filter((item) => item.id === id);
				const place = index === null ? getNextOrder() : i + 1;
				for (const item of items) item.order = place;
			}
			for (const file of movedFiles) file.folder = folder;
			this.markUnsaved(movedFiles);
		});
		this.list.update();
		if (moved.length > 0) this.studio.update();
	}

	// Folders show or hide what's inside them. Sessions, recordings and their files open in a tab.
	// Only one tab opens at a time, as decoding everything in a large preset would use too much memory
	openEntries(ids) {
		const entries = this.getEntries().filter((entry) => ids.includes(entry.id));
		for (const { id, type } of entries) {
			if (type === "folder") this.toggleEntry(id);
		}
		const others = entries.filter((entry) => entry.type !== "folder").map((entry) => entry.id);
		const tab = this.studio.tabs.sessions.find((tab) => others.includes(tab.id));
		if (tab) {
			this.studio.tabs.openSession(tab);
		} else {
			this.openRecording(others);
		}
	}

	toggleEntry(id) {
		const row = [...this.library.folders, ...this.library.groups].find((item) => item.id === id);
		row.isOpen = !row.isOpen;
		this.list.update();
	}

	async openRecording(ids) {
		const tab = this.studio.tabs.current;
		const [chosen] = this.findChosen(ids);
		if (chosen && await this.prepare(chosen.file) && tab === this.studio.tabs.current) this.studio.tabs.openFile(chosen.file, chosen.kind !== null);
	}

	// Every file which belongs to some rows, including everything in recordings and folders
	getRowFiles(ids) {
		const wanted = new Set(ids);
		const files = new Set(this.getEntries().filter((entry) => wanted.has(entry.id)).flatMap((entry) => entry.files || []));
		return [...files].map((id) => this.library.get(id));
	}

	getSelected() {
		return this.getRowFiles(this.list.selection);
	}

	// The recordings some rows are for, as { file, kind }. It has a kind if only one of the recording's files was chosen.
	// Choosing them all is the same as choosing the recording. Folders are left out, as they could add hundreds of tracks
	findChosen(ids) {
		const chosen = new Set(ids);
		const entries = this.getEntries();
		return entries.filter((entry) => chosen.has(entry.id)).flatMap(({ id, type, kind, files, parent }) => {
			const file = files && this.library.get(files[0]);
			if (["file", "fileGroup"].includes(type)) return [{ file: file, kind: null }];
			if (type !== "groupFile" || chosen.has(parent)) return [];
			const siblings = entries.filter((entry) => entry.parent === parent);
			if (!siblings.every((entry) => chosen.has(entry.id))) return [{ file: file, kind: kind }];
			return id === siblings[0].id ? [{ file: file, kind: null }] : [];
		});
	}

	/* Adding files */

	// The place is where to put the files on the timeline, or null to only import them
	async choose(place = null) {
		if (!window.showOpenFilePicker) {
			this.importPlace = place;
			getElement("audioFiles").click();
			return;
		}
		try {
			const handles = await window.showOpenFilePicker({ multiple: true, types: FILE_TYPES });
			const blobs = await Promise.all(handles.map((handle) => handle.getFile()));
			this.keep(handles);
			await this.import(blobs, place);
		} catch (error) {
			if (error.name !== "AbortError") this.studio.setStatus(`Couldn't import: ${error.message}`, true);
		}
	}

	// Remembers where files came from, as sessions can't open them by themselves. Transcripts are saved inside sessions, so they're never missing.
	// Some can be null, if the browser didn't say
	keep(handles) {
		const kept = handles.filter((handle) => handle && !isTranscript(handle.name) && !handle.name.endsWith(".phomeme"));
		if (kept.length > 0) this.studio.missing.kept.add(...kept);
	}

	// Everything is added to the Files panel, and new files are grouped with those with the same name. The place is where to put
	// them on the timeline, or null to only list them
	async import(blobs, place = null) {
		const tab = this.studio.tabs.current;
		const known = new Set(this.library.listed);
		const added = new Map(blobs.map((blob) => [blob, []]));
		const problems = [];
		const pairs = []; // Audio with the transcript which was inside it
		// Videos are last, as their sound might be one of the other files
		for (const blob of [...blobs].sort((a, b) => isVideo(a) - isVideo(b))) {
			this.studio.setStatus(`Importing ${blob.name}...`, false, true);
			try {
				if (isTranscript(blob.name)) added.set(blob, [this.addTranscript(blob.name, await readTranscript(blob.name, blob))]);
				else if (isImage(blob)) added.set(blob, [await this.addImage(blob.name, blob)]);
				else added.set(blob, isVideo(blob) ? await this.addVideo(blob.name, blob) : [await this.addAudio(blob.name, blob)]);
				this.list.update();
			} catch (error) {
				problems.push(`Couldn't read ${blob.name}: ${isTranscript(blob.name) ? error.message : PROBLEMS[isImage(blob) ? "image" : "audio"]}`);
				continue;
			}
			if (isTranscript(blob.name) || isVideo(blob) || isImage(blob)) continue;
			// One which was chosen along with it is used instead of the one inside
			if (findRecording(blob.name, blobs.filter((other) => isTranscript(other.name)))) continue;
			const [audio] = added.get(blob);
			try {
				const transcript = await this.addEmbedded(audio, blob, pairs);
				if (transcript) added.get(blob).push(transcript);
			} catch (error) {
				problems.push(`Couldn't read the transcript inside ${blob.name}: ${error.message}`);
			}
		}
		const files = [...new Set([...added.values()].flat())];
		const isNew = (file) => file.isListed && !known.has(file);
		this.studio.fileHistory.record("importing", () => this.finishImport(files, files.filter(isNew), tab, place, pairs), files.filter(isNew));
		this.studio.update();
		this.studio.setStatus(problems.length > 0 ? problems.join(". ") : `Imported ${[...new Set(files.map((file) => file.name))].join(", ")}`, problems.length > 0);
	}

	// Groups what was imported and puts it on the timeline
	finishImport(files, added, tab, place, pairs = []) {
		for (const pair of pairs) {
			if (this.library.getGroupProblem(pair) === null) this.library.group(pair);
		}
		if (pairs.length > 0) this.studio.fileGroups.apply();
		this.studio.fileGroups.groupSameNames(added);
		// A transcript which was grouped with something already listed doesn't need a clip of its own
		const leads = new Set(files.filter((file) => file.kind !== "transcript" || files.includes(this.library.getLead(file.id))).map((file) => this.library.getLead(file.id)));
		const sources = [...leads].map((file) => this.library.getSource(file));
		if (place && sources.length > 0) {
			// It might have taken long enough for the user to switch to another session, or delete this one
			if (tab === this.studio.tabs.current) {
				this.studio.editing.place(sources, place.row, place.start);
			} else if (this.studio.tabs.sessions.includes(tab)) {
				if (tab.session.state.clips.length === 0 && tab.view.showsAll) tab.view.lastWidth = null; // Keeps showing all of it, see createViewState
				const project = this.studio.tabs.getProject(tab);
				project.change((state) => {
					placeSources(state, sources, place.row, place.start);
					this.studio.editing.overwrite(state, project);
				});
			}
		}
	}

	// Lists a transcript, unless the same one is already there
	addTranscript(name, tiers) {
		const existing = this.library.listed.find((file) => file.kind === "transcript" && file.name === name && areSameTiers(file.importedTiers, tiers));
		return existing || this.add(this.library.addTranscript(name, tiers));
	}

	// Lists the transcript inside some audio as its own file, and adds both to the pairs. Returns null if there isn't one, or if the
	// audio already has a transcript
	async addEmbedded(audio, blob, pairs) {
		if (this.library.getGroupFiles(audio.id).transcript || pairs.some((pair) => pair[0] === audio)) return null;
		const tiers = await readEmbedded(blob);
		if (!tiers) return null;
		const name = `${removeExtension(blob.name)}.vdat`;
		const same = this.addTranscript(name, tiers);
		// The same one can be inside different audio, but each needs its own
		const isUsed = this.library.getGroup(same.id) || pairs.some((pair) => pair[1] === same);
		const transcript = isUsed ? this.add(this.library.addTranscript(name, tiers)) : same;
		pairs.push([audio, transcript]);
		return transcript;
	}

	// Lists some audio, unless exactly the same file is already there. Throws if it isn't audio.
	// If it's a file which was missing, this finds it
	async addAudio(name, blob) {
		for (const file of this.library.listed.filter((file) => file.kind === "audio" && file.name === name && file.blob)) {
			if (file.blob.size === blob.size && areSameBytes(await readBytes(file.blob), await readBytes(blob)) && file.isListed) return file;
		}
		const buffer = await this.library.decode(blob);
		const missing = this.studio.missing.getFiles().find((file) => file.kind === "audio" && isSameName(file.path, name) && isSameLength(file.duration, buffer.duration));
		if (!missing) return this.add(this.library.addAudio(name, blob, buffer));
		this.fill(missing, name, blob, buffer);
		return missing;
	}

	// Lists a video, and its sound as separate audio. If there's already audio with the same name and length, such as the
	// better quality recording it came from, the video goes with that instead. Returns everything it listed.
	// If there's only sound inside, it's the same as any other audio
	async addVideo(name, blob) {
		const contents = await readVideo(blob);
		if (!contents) return [await this.addAudio(name, blob)];
		const { duration } = contents;
		const existing = this.library.listed.find((file) => file.kind === "video" && file.name === name && file.blob && file.blob.size === blob.size && isSameLength(file.duration, duration));
		const missing = this.studio.missing.getFiles().find((file) => file.kind === "video" && isSameName(file.path, name) && (file.duration === null || isSameLength(file.duration, duration)));
		if (missing && !existing) this.fill(missing, name, blob, contents);
		const video = existing || missing || this.add(this.library.addVideo(name, blob, duration));
		const grouped = this.studio.fileGroups.getGroupedAudio(video.id);
		const isWaiting = grouped && this.library.isMissing(grouped.id) && isSameName(grouped.path, name);
		const canUse = (file) => file.kind === "audio" && file.duration !== null && Math.abs(file.duration - duration) < 1 && !this.library.getGroupFiles(file.id).video;
		if (grouped ? !isWaiting : findRecording(name, this.library.listed.filter(canUse))) return [video];
		const audio = await this.addAudio(name, blob).catch(() => null); // Not every video has sound
		return audio ? [audio, video] : [video];
	}

	// Lists an image, unless the same one is already there. Throws if it isn't one. They have no length to recognise a missing one by, only a name
	async addImage(name, blob) {
		const contents = await this.read("image", blob);
		for (const file of this.library.listed.filter((file) => file.kind === "image" && file.name === name && file.blob && file.blob.size === blob.size)) {
			if (areSameBytes(await readBytes(file.blob), await readBytes(blob)) && file.isListed) return file;
		}
		const missing = this.studio.missing.getFiles().find((file) => file.kind === "image" && isSameName(file.path, name));
		if (!missing) return this.add(this.library.addImage(name, blob, contents.duration));
		this.fill(missing, name, blob, contents);
		return missing;
	}

	// Reads what a file of some kind would need from a blob, for library.fill
	async read(kind, blob) {
		const contents = await (kind === "video" ? readVideo(blob) : kind === "image" ? readImage(blob) : this.library.decode(blob)).catch(() => null);
		if (!contents) throw new Error(PROBLEMS[kind]);
		return contents;
	}

	// Shows a file in the Files panel. New ones go at the end
	add(file) {
		if (!file.isListed) Object.assign(file, { isListed: true, order: getNextOrder() });
		return file;
	}

	// Undo and pasting can bring back clips whose files were deleted
	addUsed() {
		const unlisted = [...getFileUses(this.project.state).keys()].filter((id) => !this.library.get(id).isListed);
		if (unlisted.length === 0) return;
		const files = this.library.addGrouped(unlisted.map((id) => this.library.get(id)));
		files.forEach((file) => this.add(file));
		this.studio.presets.resume(files);
	}

	/* Using files */

	// Gets a file ready to use, decoding its audio if this is the first time. Returns whether it can be used.
	// Missing audio and videos can be, as clips only need their length
	async prepare(file) {
		if (["waiting", "downloading"].includes(file.status)) {
			this.studio.setStatus(`${file.name} is still downloading`, true);
			return false;
		}
		if (file.status !== "ready") {
			if (file.kind !== "transcript" && file.duration !== null) return true;
			this.studio.setStatus(file.problem ? `${file.name} can't be used: ${file.problem}` : `${file.name} is missing`, true);
			return false;
		}
		if (file.kind === "video") return this.prepareVideo(file);
		if (file.kind !== "audio") return true;
		this.studio.decoded.touch(file);
		if (file.buffer) return true;
		this.studio.setStatus(`Loading ${file.name}...`, false, true);
		const { blob } = file;
		// Several things can ask for it at once
		if (!file.decoding) file.decoding = this.library.decode(blob);
		this.queueUpdate(); // The list shows it's being decoded
		const buffer = await file.decoding.catch(() => null);
		file.decoding = null;
		this.queueUpdate();
		if (file.buffer) return true;
		if (!buffer) {
			Object.assign(file, { status: "failed", problem: PROBLEMS.audio });
			this.studio.update();
			this.studio.setStatus(`Couldn't load ${file.name}: ${file.problem}`, true);
			return false;
		}
		// Sessions remember how long it was, which is how a different file with the same name is noticed
		if (file.duration !== null && !isSameLength(file.duration, buffer.duration)) {
			Object.assign(file, { blob: null, status: "missing" });
			this.studio.update();
			this.studio.setStatus(`${file.name} isn't the same length as before, so it counts as missing`, true);
			return true;
		}
		this.fill(file, file.path, blob, buffer);
		this.library.shifter.update(this.studio.project.state);
		this.library.crossfades.update(this.studio.project.state);
		this.studio.setStatus(`Loaded ${file.name}`);
		this.studio.fileGroups.checkLength(file);
		return true;
	}

	// Those from presets aren't downloaded, so this is when their length is found out
	async prepareVideo(file) {
		if (file.duration !== null) return true;
		this.studio.setStatus(`Loading ${file.name}...`, false, true);
		const contents = await readVideo(file.blob || file.path);
		if (contents) file.duration = contents.duration;
		else Object.assign(file, { status: "failed", problem: PROBLEMS.video });
		this.studio.update();
		this.studio.setStatus(contents ? `Loaded ${file.name}` : `Couldn't load ${file.name}: ${file.problem}`, !contents);
		this.studio.fileGroups.checkLength(file);
		return Boolean(contents);
	}

	// Decodes what was chosen if it hasn't been used yet. Returns sources for placeSources, leaving out any which can't be used
	async loadSources(chosen) {
		const sources = [];
		for (const { file, kind } of chosen) {
			const lead = this.library.getLead(file.id);
			if (await this.prepare(lead) && (file === lead || await this.prepare(file))) sources.push(this.library.getSource(file, kind));
		}
		return sources;
	}

	async placeEntries(ids) {
		const tab = this.studio.tabs.current;
		const sources = await this.loadSources(this.findChosen(ids));
		if (this.studio.tabs.hasSession && tab === this.studio.tabs.current) this.studio.editing.place(sources, this.studio.activeRow, this.view.playhead);
	}

	getClipsUsing(state, ids) {
		const uses = getFileUses(state);
		return state.clips.filter((clip) => ids.some((id) => uses.has(id) && uses.get(id).has(clip)));
	}

	// In every session
	countClips(ids) {
		return this.studio.tabs.sessions.reduce((total, tab) => total + this.getClipsUsing(tab.session.state, ids).length, 0);
	}

	// The audio of the recording which part of a clip uses, or null
	getClipAudio(clip) {
		return this.library.get(this.view.getFiles(clip).audio) || null;
	}

	// Which audio the mouse is over, in the Files panel or on the timeline, or null
	findAudio(e) {
		if (getElement("filesPanel").contains(e.target)) {
			const [chosen] = this.findChosen([this.list.getId(e.target)]);
			return chosen ? this.studio.fileGroups.getGroupedAudio(chosen.file.id) : null;
		}
		if (!getElement("lanesWindow").contains(e.target)) return null;
		const box = getElement("lanes").getBoundingClientRect();
		const [x, y] = [e.clientX - box.left, e.clientY - box.top];
		const hit = this.view.findClip(x, y);
		return hit ? this.getClipAudio(hit.clip) : null;
	}

	/* Changing and deleting files */

	// Gives a file its audio, video or image, once it has been decoded or found
	fill(file, path, blob, contents) {
		if (file.kind === "audio" && this.engine.playing && !this.studio.recording.isOn && this.countClips([file.id]) > 0) this.studio.playback.pause(); // Its clips weren't playing
		const isRenamed = file.name !== getFileName(file.path); // The user's own name for it stays
		const isDifferent = !isSameName(file.path, path) || (file.duration !== null && !isSameLength(file.duration, contents.duration));
		this.library.fill(file, path, blob, contents);
		for (const tab of this.studio.tabs.getFileTabs(file.id)) {
			if (tab.files[getLeadKind(tab.files)] === file.id) this.studio.tabs.resizeFileTab(tab, contents.duration);
		}
		if (isDifferent) {
			if (!isRenamed) this.rename(file, getFileName(path));
			this.markUnsaved(file);
		}
		this.view.overviewChanged = true;
		this.view.queueDraw();
		this.studio.update();
	}

	// For the user. Nothing on their computer is renamed, as its path stays the same
	renameEntry(id, name) {
		const tab = this.studio.tabs.sessions.find((tab) => tab.id === id);
		const folder = this.library.folders.find((folder) => folder.id === id);
		if (tab) {
			this.studio.tabs.rename(tab, name);
		} else if (folder) {
			this.studio.fileHistory.record("renaming", () => {
				folder.originalName ??= folder.name;
				folder.name = name;
				this.markFolderUnsaved(folder);
			});
		} else {
			this.renameFiles(this.getEntryFiles(id), name);
		}
	}

	// One file, or everything in a recording
	getEntryFiles(id) {
		const group = this.library.groups.find((group) => group.id === id);
		return (group ? Object.values(group.files) : [id]).map((id) => this.library.get(id));
	}

	// For right clicking a folder, file or recording
	getResetNameItem(id) {
		const folder = this.library.folders.find((folder) => folder.id === id);
		if (!folder) return this.getResetFilesItem(this.getEntryFiles(id));
		const { originalName = folder.name } = folder;
		return { label: "Reset name", disabled: folder.name === originalName, action: () => {
			this.studio.fileHistory.record("resetting", () => {
				folder.name = originalName;
				this.markFolderUnsaved(folder);
			});
			this.studio.update();
		} };
	}

	getResetFilesItem(files) {
		const isRenamed = files.some((file) => file.name !== getFileName(file.path)) || this.getOriginalGroupName(files) !== null;
		return { label: "Reset name", disabled: !isRenamed, action: () => this.resetNames(files) };
	}

	// Null unless these are a recording which was renamed. Sessions don't save what it was called, so then it's from its file
	getOriginalGroupName(files) {
		if (files.length === 1) return null;
		const [lead] = this.library.sort(files);
		const group = this.library.getGroup(lead.id);
		const path = getFileName(lead.path);
		const name = group.originalName || (lead.name === path ? group.name : removeExtension(path));
		return name === group.name ? null : name;
	}

	// Every name goes back to what it was before the user changed it
	resetNames(files) {
		const groupName = this.getOriginalGroupName(files);
		this.studio.fileHistory.record("resetting", () => {
			for (const file of files) {
				const name = getFileName(file.path);
				if (file.name === name) continue;
				this.rename(file, name);
				file.title = file.originalTitle || null;
				this.markUnsaved(file);
			}
			if (groupName !== null) this.library.getGroup(files[0].id).name = groupName;
		});
		this.view.queueDraw();
		this.studio.update();
	}

	// Takes one file, or everything in a recording. That includes its files which had the same name as the one which leads it.
	// The name has no extension, as they keep theirs
	renameFiles(files, name) {
		const [lead] = this.library.sort(files);
		const old = removeExtension(lead.name);
		const group = this.library.getGroup(lead.id);
		this.studio.fileHistory.record("renaming", () => {
			if (group) group.originalName ??= group.name;
			for (const file of files.filter((file) => removeExtension(file.name) === old)) {
				const extension = getExtension(file.name);
				this.rename(file, extension ? `${name}.${extension}` : name);
				if (file.title) file.originalTitle = file.title;
				file.title = null;
				this.markUnsaved(file);
			}
			if (files.length > 1) group.name = name;
		});
		this.view.queueDraw();
		this.studio.update();
	}

	// Every session calls the file by its new name, including in its undo
	rename(file, name) {
		const group = this.library.getGroup(file.id);
		if (group && this.library.getLead(file.id) === file && group.name === removeExtension(file.name)) group.name = removeExtension(name);
		file.name = name;
		const tabs = [...this.studio.tabs.sessions, ...this.studio.tabs.getFileTabs(file.id)];
		for (const group of [this.studio.editing.copied, ...tabs.flatMap((tab) => getHistory(tab.session))].flatMap((state) => state.groups)) {
			if (group.files[getLeadKind(group.files)] === file.id) group.name = name;
		}
	}

	// For when something about a file changes, as the files of sessions which use it still describe the old one
	markUnsaved(...files) {
		const ids = files.flat().map((file) => file.id);
		for (const tab of this.studio.tabs.sessions) {
			if (this.getClipsUsing(tab.session.state, ids).length > 0) tab.session.saved = null;
		}
	}

	markFolderUnsaved(folder) {
		this.markUnsaved(this.library.listed.filter((file) => file.folder === folder.id));
	}

	// Deletes whatever is selected in the Files panel. Files take their clips with them, in every session, and folders take their files
	async deleteEntries() {
		const ids = this.list.selection;
		const tabs = this.studio.tabs.sessions.filter((tab) => ids.has(tab.id));
		const files = this.getRowFiles(ids);
		const folders = this.library.folders.filter((folder) => folder.isListed && ids.has(folder.id));
		for (const tab of tabs) {
			if (!(await this.studio.tabs.confirmDelete(tab))) return;
		}
		if (tabs.length + files.length + folders.length > 0) await this.delete(files, tabs, folders);
	}

	// Deleting one file of a recording ungroups it first, so the others stay. Sessions and folders are deleted along with them, as one undo
	async delete(files, tabs = [], folders = []) {
		const ids = files.map((file) => file.id);
		const users = this.studio.tabs.sessions.filter((tab) => !tabs.includes(tab) && this.getClipsUsing(tab.session.state, ids).length > 0);
		if (users.length > 0) {
			const answer = await this.studio.ask(`Delete ${files.length === 1 ? files[0].name : count(files.length, "file")}? This also deletes ${files.length === 1 ? "it" : "them"} from the clips in ${users.map((tab) => tab.name).join(", ")}.`, [["Delete", "delete"]]);
			if (answer !== "delete") return;
		}
		this.studio.tabs.finishEditing();
		let clips = 0;
		this.studio.fileHistory.record("deleting", () => {
			tabs.forEach((tab) => this.studio.tabs.remove(tab));
			clips = this.countClips(ids);
			// Recordings which are deleted whole stay grouped, so undo in a session brings all of them back
			this.studio.fileGroups.remove(this.library.groups.filter((group) => {
				const kept = Object.values(group.files).filter((id) => !ids.includes(id)).length;
				return kept > 0 && kept < Object.keys(group.files).length;
			}), files);
			this.studio.tabs.forget(ids.flatMap((id) => this.studio.tabs.getFileTabs(id)));
			for (const item of [...files, ...folders]) item.isListed = false;
			for (const tab of this.studio.tabs.sessions) this.deleteUses(tab, ids);
		});
		this.release(ids);
		this.studio.update();
		const deleted = [...(files.length > 0 ? [files.length === 1 ? files[0].name : count(files.length, "file")] : []), ...(tabs.length > 0 ? [count(tabs.length, "session")] : []), ...(folders.length > 0 ? [folders.length === 1 ? folders[0].name : count(folders.length, "folder")] : [])];
		this.studio.setStatus(`Deleted ${deleted.join(", ").replace(/, ([^,]*)$/, " and $1")}${clips > 0 ? `, which ${count(clips, "clip")} used` : ""}`);
	}

	// Deletes files from the clips of a session, as an edit. Returns whether it had any
	deleteUses(tab, ids) {
		const groups = tab.session.state.groups.filter((group) => Object.values(group.files).some((id) => ids.includes(id)));
		if (groups.length > 0) this.studio.tabs.getProject(tab).change((state) => groups.forEach((group) => removeGroup(state, group.id)));
		return groups.length > 0;
	}

	// Forgets files which nothing needs any more, including to undo or paste. Those which only undo in the Files panel needs are unloaded
	release(ids) {
		const undoable = this.studio.fileHistory.getFileIds();
		const sessions = [...this.studio.tabs.sessions, ...this.studio.fileHistory.getDeletedSessions()];
		const used = new Set([this.studio.editing.copied, ...sessions.flatMap((tab) => getHistory(tab.session))].flatMap(getSessionFileIds));
		for (const id of ids) {
			const file = this.library.get(id);
			if (!file || file.isListed || used.has(id)) continue;
			if (undoable.has(id)) this.library.unload(file);
			else this.library.remove(id);
		}
	}
}
