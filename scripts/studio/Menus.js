import { getUiScaleItem, uiBounds, uiX, uiY } from "./UiScale.js";
import { mouseMatches } from "./MouseBindings.js";
// What's in every menu. Most items are commands, see Commands.js

import { getRangeClips, getSourceEnd, moveTrack } from "./Clips.js";
import { addMenuBar, showMenu } from "./Menu.js";
import { findControl } from "./MixControls.js";
import { getContinuedPart } from "./Neighbours.js";
import { getElement, isTyping } from "./Page.js";

// Optional groups shouldn't leave extra separators when there's nothing to show.
function groups(...lists) {
	return lists.filter((list) => list.length).flatMap((list, i) => i ? [null, ...list] : list);
}

export class Menus {
	constructor(studio) {
		this.studio = studio;
		const { project, library, view, engine, input } = studio;
		Object.assign(this, { project, library, view, engine, input });
		addMenuBar(new Map([
			[getElement("fileMenu"), () => this.getFileMenu()],
			[getElement("editMenu"), () => this.getEditMenu()],
			[getElement("timelineMenu"), () => this.getTimelineMenu()],
			[getElement("viewMenu"), () => this.getViewMenu()],
			[getElement("windowMenu"), () => this.getWindowMenu()]
		]));

		const menus = {
			lanes: (e) => this.getLanesMenu(e),
			ruler: (e) => this.getRulerMenu(e),
			overview: () => [this.studio.getItem("fit")],
			pianoRoll: (e) => this.studio.pianoRoll.getMenu(e),
			videoPanel: () => this.studio.videoPanel.getModeItems(),
			headers: (e) => this.getTrackMenu(e),
			corner: () => [this.getTrackListItem()],
			filesPanel: (e) => this.getFilesMenu(e),
			sentencePanel: (e) => this.studio.mixing.panel.getMenuItems(e.target),
			sentenceWindow: (e) => this.studio.mixing.window.getMenuItems(e.target),
			addPreset: (e) => this.studio.presets.window.getMenuItems(e.target),
			projects: (e) => this.getProjectMenu(e)
		};
		window.addEventListener("contextmenu", (e) => {
			// Unless it's being typed in
			const isTempo = e.target === getElement("tempo");
			if ((isTempo || getElement("signature").contains(e.target)) && !(isTyping(e.target) && document.activeElement === e.target)) {
				e.preventDefault();
				const { grid } = this.studio;
				const isDisabled = getElement(isTempo ? "tempo" : "beats").disabled;
				if (!isDisabled && !this.input.isDragging && !this.project.isChanging) showMenu(uiX(e), uiY(e), isTempo ? grid.getTempoMenu() : grid.getSignatureMenu());
				return;
			}
			// Text boxes keep the browser's menu, for its copy, paste and spelling
			const isSetting = [this.studio.mixing.panel, this.studio.mixing.window].some(({ settings }) => settings.find(e.target) !== null) && document.activeElement !== e.target;
			if (e.target.closest("input[type=text]:not([readonly])") && !isSetting) return;
			e.preventDefault();
			if (this.input.isDragging || this.project.isChanging) return;
			const control = findControl(e.target);
			if (control) {
				const items = control.getMenuItems();
				if (items.length > 0) showMenu(uiX(e), uiY(e), items);
				return;
			}
			if (getElement("record").contains(e.target)) {
				this.studio.recording.showMenu(uiX(e), uiY(e));
				return;
			}
			if (getElement("rippleTool").contains(e.target)) {
				showMenu(uiX(e), uiY(e), [this.studio.getItem("rippleAll")]);
				return;
			}
			if (getElement("metronome").contains(e.target)) {
				showMenu(uiX(e), uiY(e), this.studio.playback.getMetronomeMenu());
				return;
			}
			const id = Object.keys(menus).find((id) => getElement(id).contains(e.target));
			const items = id ? menus[id](e) : [];
			if (items.length > 0) showMenu(uiX(e), uiY(e), items);
		});
	}

	/* Along the top */

	getFileMenu() {
		const { saving } = this.studio;
		const recent = saving.recent.handles.map((handle) => ({
			label: handle.name,
			action: () => saving.openRecent(handle)
		}));
		return [
			this.studio.getItem("new"),
			this.studio.getItem("open"),
			{
				label: "Open recent", disabled: recent.length === 0,
				submenu: [...recent, null, { label: "Clear list", action: () => saving.recent.clear() }]
			},
			null,
			this.studio.getItem("import"),
			{ label: "Add preset...", action: () => this.studio.presets.window.show() },
			{ label: "Missing files...", disabled: this.studio.missing.getFiles().length === 0, action: () => this.studio.missing.show() },
			null,
			this.studio.getItem("save"),
			null,
			this.studio.getItem("exportAudio"),
			this.studio.getItem("exportSession"),
			this.studio.getItem("exportPreset"),
			null,
			this.studio.getItem("close")
		];
	}

	getUndoItems() {
		return [
			this.studio.getItem("undo"),
			this.studio.getItem("redo")
		];
	}

	getEditMenu() {
		if (this.studio.tabs.isFile) return this.getFileEditMenu();
		const ripple = ["rippleCut", "ripplePaste", "rippleDuplicate", "rippleDelete"].map((id) => this.studio.getItem(id));
		return [
			...this.getUndoItems(),
			null,
			this.studio.getItem("cut"),
			this.studio.getItem("copy"),
			this.studio.getItem("paste"),
			this.studio.getItem("duplicate"),
			this.studio.getItem("delete"),
			this.studio.getItem("deleteWhole"),
			null,
			this.studio.getItem("selectAll"),
			null,
			this.studio.getItem("split"),
			this.studio.getItem("splitRange"),
			this.studio.getItem("join"),
			this.studio.getItem("reverse"),
			null,
			...this.getGroupingOrLinkingItems(),
			null,
			{ label: "Ripple editing", submenu: ripple, disabled: ripple.every((item) => item.disabled) },
			null,
			this.studio.getItem("preferences")
		];
	}

	// For a recording
	getFileEditMenu() {
		const isList = this.studio.area === "files";
		return [
			...this.getUndoItems(),
			null,
			this.studio.getItem("copy"),
			this.studio.getItem("delete"),
			this.studio.getItem("selectAll"),
			null,
			...(!isList ? [...this.studio.timing.getAddItems(), this.studio.getItem("renameLabel"), this.studio.getItem("join")] : []),
			this.studio.timing.getResetItem(),
			null,
			this.studio.getItem("preferences")
		];
	}

	getTimelineMenu() {
		return [
			this.studio.getItem("addTrack"),
			this.studio.getItem("addSentence"),
			null,
			this.studio.getItem("overwrite"),
			this.studio.getItem("everyEdge"),
			this.studio.getItem("rippleAll"),
			null,
			this.studio.getItem("snap"),
			...this.studio.grid.getSnapsToItems().map((item) => ({ ...item, disabled: !this.studio.tabs.hasSession })),
			null,
			this.studio.getItem("beats"),
			null,
			this.studio.getItem("followPlayhead", { label: "Follow playhead" }),
			this.studio.playback.getBehaviorItem()
		];
	}

	getViewMenu() {
		const detail = this.studio.tabs.isFile ? [
			this.studio.getItem("spectrogram"),
			{ ...this.studio.spectrogramSplit.getScaleItem(), indent: true }
		] : [
			this.studio.getItem("ghostNotes"),
			this.studio.getItem("autoFit"),
			this.studio.getItem("tuning")
		];
		return [
			this.studio.getItem("zoomIn"),
			this.studio.getItem("zoomOut"),
			this.studio.getItem("fit"),
			null,
			this.studio.getItem("pitch"),
			this.studio.getItem("windows"),
			null,
			...detail,
			null,
			this.studio.videoPanel.getModeItem(),
			null,
			getUiScaleItem()
		];
	}

	// The track list isn't a panel, but it's hidden and shown like one
	getWindowMenu() {
		const items = this.studio.docking.getMenuItems();
		items.find((item) => item?.id === "piano").shortcut = this.studio.shortcuts.getFirst("pianoRoll");
		items.splice(items.indexOf(null), 0, this.studio.getItem("trackList"));
		return items;
	}

	/* The timeline */

	getLanesMenu(e) {
		if (this.studio.tabs.isFile) return this.getLabelsMenu(e);
		const box = uiBounds(getElement("lanes"));
		const [x, y] = [uiX(e) - box.left, uiY(e) - box.top];
		const hit = this.view.findClip(x, y);
		const row = this.view.toRow(y);
		const track = this.project.state.tracks[row];
		this.studio.activateRow(row);
		const paste = this.studio.getItem("paste");
		const ripplePaste = this.studio.getItem("ripplePaste");
		if (this.view.isInRange(x, y)) {
			this.studio.selectRange(this.view.range);
			this.studio.setArea("clips");
			return groups(
				hit ? this.getLocateItems(this.view.getFiles(hit.clip)) : [],
				this.getSentenceItems(),
				[this.studio.getItem("cut"), this.studio.getItem("copy"), paste, ripplePaste],
				[this.studio.getItem("splitRange"), ...(hit ? [this.getSingleViewItem(x, y)] : [])],
				[this.studio.getItem("loop"), { label: "Clear range", action: () => this.studio.clearRange() }],
				[
					this.studio.getItem("delete", { label: "Delete range", action: () => this.studio.editing.deleteRange() }),
					this.studio.getItem("deleteWhole"),
					this.studio.getItem("rippleDelete", { label: "Ripple delete range" })
				]
			);
		}
		if (!hit) {
			const place = this.studio.dropping.getPlace(e);
			this.studio.select(new Set());
			if (track) this.studio.selectGap(track.id, this.view.toTime(x));
			return [
				...(this.view.gap ? [this.studio.getItem("delete", { label: "Delete gap", action: () => this.studio.editing.deleteGap() }), null] : []),
				this.studio.getItem("addSentence"),
				this.studio.getItem("addTrack"),
				this.studio.getItem("import", { action: () => this.studio.files.choose(place) }),
				null,
				paste,
				ripplePaste,
				null,
				this.studio.getItem("selectAll", { action: () => {
					this.studio.setArea("clips");
					this.studio.selectAll();
				} }),
				null,
				this.studio.getItem("fit"),
				...(this.studio.trackList.isHidden ? [this.getTrackListItem()] : [])
			];
		}
		// Right clicking part of the selection affects all of it
		const { sentence } = hit.clip;
		if (sentence && this.view.isInBar(y)) this.studio.select(this.input.getHitIds(hit));
		else if (!this.view.selection.has(hit.clip.id)) this.studio.select(new Set([hit.clip.id]));
		const audio = this.studio.files.getClipAudio(hit.clip);
		const cut = this.studio.editing.findCut(this.input.getPoint(e));
		const continued = this.studio.editing.findMeeting({ x, y }); // The mouse won't be there once the menu is used
		const [edit, options] = this.getSentenceItems();
		const trim = [this.studio.getItem("trimStart"), this.studio.getItem("trimEnd")];
		return groups(
			this.getLocateItems(this.view.getFiles(hit.clip)),
			[...(edit ? [edit] : []), this.getSingleViewItem(x, y)],
			[this.studio.getItem("cut"), this.studio.getItem("copy"), paste, ripplePaste, this.studio.getItem("duplicate")],
			[
				this.studio.getItem("split", { label: cut.separate?.length ? "Separate clips" : "Split here", disabled: !cut.clips.length && !cut.separate?.length, action: () => this.studio.editing.split(cut) }),
				this.studio.getItem("join", continued ? { disabled: !continued.size, action: () => this.studio.editing.join(continued) } : {}),
				{ label: "Trim", submenu: trim, disabled: trim.every((item) => item.disabled) },
				this.studio.getItem("reverse")
			],
			this.getGroupingOrLinkingItems(),
			[
				...(options ? [options] : []),
				...this.studio.fileGroups.getTranscriptItems(audio),
				{ label: "Show clip settings", disabled: this.studio.docking.isVisible("clip"), action: () => this.studio.docking.open("clip") }
			],
			[this.studio.getItem("delete", { action: () => this.studio.editing.deleteClips() }), this.studio.getItem("rippleDelete")]
		);
	}

	// Opens a clip's recording with the same part selected
	getSingleViewItem(x, y) {
		const hit = this.view.findClip(x, y);
		const part = hit && this.getRecordingPart(hit.clip, x, y);
		return { label: "Open in single view", disabled: !part, action: () => this.studio.tabs.openClip(hit.clip, this.view.toTime(x), part) };
	}

	// Which part of its recording a point on a clip is for, as { start, end, tier }. It's the selected time if the point is inside it,
	// even on the clip's title. Otherwise it's the word or phoneme there, or all of the clip. It's null if none of the clip is selected
	getRecordingPart(clip, x, y) {
		const { range } = this.view;
		const row = this.view.toRow(y);
		const time = this.view.toTime(x);
		const label = this.view.findLabel(x, y);
		const tier = label ? label.tier : 0;
		if (range && row >= range.top && row <= range.bottom && time >= range.start && time <= range.end) {
			const part = getContinuedPart(getRangeClips(this.project.state, { ...range, top: row, bottom: row }), clip.id);
			return part && { ...part, tier: tier };
		}
		// A clip can cut off its first and last labels, but all of them can be edited
		if (label) {
			const { start, end } = this.view.getTiers(clip)[tier].labels[label.index];
			return { start: start, end: end, tier: tier };
		}
		return { start: clip.offset, end: getSourceEnd(clip), tier: tier };
	}

	// For whatever words are selected
	getSentenceItems() {
		const { mixing, docking } = this.studio;
		const selected = mixing.getSelected();
		if (!selected) return [];
		const { id } = selected.sentence;
		const clips = this.project.state.clips.filter((clip) => clip.sentence === id);
		const submenu = [
			{ label: "Reset alternatives", disabled: !mixing.data || !mixing.canReset(selected), action: () => mixing.reset(selected) },
			...(clips.length > 1 ? [{ label: "Separate sentence into clips", action: () => mixing.separate(id) }] : []),
			{ label: "Show sentence settings", disabled: docking.isVisible("sentence"), action: () => docking.open("sentence") }
		];
		return [
			{ label: "Edit sentence...", action: () => mixing.editText(selected) },
			{ label: "Sentence", submenu, disabled: submenu.every((item) => item.disabled) }
		];
	}

	// For the first missing file of a recording
	getLocateItems(files) {
		const missing = Object.values(files).find((id) => this.library.isMissing(id));
		return missing ? [{ label: "Locate file...", action: () => this.studio.missing.locate(this.library.get(missing)) }] : [];
	}

	// For a recording
	getLabelsMenu(e) {
		const box = uiBounds(getElement("lanes"));
		const [x, y] = [uiX(e) - box.left, uiY(e) - box.top];
		const audio = this.library.get(this.studio.tabs.current.files.audio);
		const { tiers } = this.project.state;
		const isOnSpectrogram = y > this.view.scroller.clientHeight - this.view.spectrogramHeight;
		const rename = this.studio.timing.getRenameItem(x, y);
		const reset = this.studio.timing.getLabelResetItem(x, y);
		const { edits, deletions } = this.studio.timing.getEditItems(x, y);
		return groups(
			this.getLocateItems(this.studio.tabs.current.files),
			isOnSpectrogram ? [this.studio.spectrogramSplit.getScaleItem()] : [],
			[...(rename ? [rename] : []), ...edits],
			this.studio.timing.getAddItems(x, y),
			[
				...(this.view.isInRange(x, y) ? [
					this.studio.getItem("copy"),
					this.studio.getItem("loop"),
					{ label: "Clear range", action: () => this.studio.clearRange() }
				] : []),
				this.studio.getItem("selectAll", { action: () => {
					this.studio.setArea("clips");
					this.studio.selectAll();
				} })
			],
			[this.studio.getItem("fit")],
			[
				...(reset ? [reset] : []),
				...(tiers.length ? [this.studio.timing.getResetItem()] : []),
				...(this.studio.tabs.current.files.transcript ? this.studio.fileGroups.getTranscriptItems(audio) : [])
			],
			deletions
		);
	}

	getGroupingOrLinkingItems() {
		return (this.studio.area === "files" ? ["group", "ungroup"] : ["link", "unlink", "ungroup"]).map((id) => this.studio.getItem(id));
	}

	getRulerMenu(e) {
		const time = this.input.snapTime(Math.max(0, this.view.toTime(uiX(e) - uiBounds(getElement("ruler")).left)), mouseMatches("ignoreSnap", e));
		return [
			{ label: "Play from here", action: () => {
				this.studio.playback.seek(time);
				if (!this.engine.playing) this.studio.playback.play();
			} },
			{ label: "Move playhead here", action: () => this.studio.playback.seek(time) },
			null,
			this.studio.getItem("loop"),
			{ label: "Clear range", disabled: !this.view.range, action: () => this.studio.clearRange() },
			null,
			this.studio.getItem("snap"),
			this.studio.getItem("beats"),
			this.studio.getItem("followPlayhead", { label: "Follow playhead" }),
			null,
			this.studio.getItem("fit")
		];
	}

	// For menus beside it, where a tick would be unclear
	getTrackListItem() {
		return this.studio.getItem("trackList", { label: this.studio.trackList.isHidden ? "Show track list" : "Hide track list", checked: undefined });
	}

	getTrackMenu(e) {
		const add = this.studio.getItem("addTrack");
		const hide = this.getTrackListItem();
		const found = this.studio.headers.find(e.target);
		if (!found) return [add, hide];
		const id = found.id;
		const tracks = this.project.state.tracks;
		const row = tracks.findIndex((track) => track.id === id);
		const clips = this.project.state.clips.filter((clip) => clip.track === id);
		return [
			{ label: "Rename", action: () => this.studio.headers.rename(id) },
			{ label: "Select its clips", disabled: clips.length === 0, action: () => this.studio.select(new Set(clips.map((clip) => clip.id))) },
			null,
			add,
			{ label: "Move up", disabled: row === 0, action: () => this.project.change((state) => moveTrack(state, id, row - 1)) },
			{ label: "Move down", disabled: row === tracks.length - 1, action: () => this.project.change((state) => moveTrack(state, id, row + 1)) },
			null,
			{ label: "Reset volume", disabled: tracks[row].volume === 0, action: () => this.studio.editing.changeTrack(id, (track) => { track.volume = 0; }) },
			{ label: "Reset panning", disabled: tracks[row].pan === 0, action: () => this.studio.editing.changeTrack(id, (track) => { track.pan = 0; }) },
			{ label: "Reset height", disabled: tracks[row].height === undefined, action: () => this.studio.headers.resetHeight(id) },
			null,
			hide,
			null,
			{ label: "Delete track", action: () => this.studio.editing.deleteTrack(id) }
		];
	}

	getProjectMenu(e) {
		const create = this.studio.getItem("new");
		const tab = this.studio.tabs.row.find(e.target);
		if (!tab) return [create];
		const close = [
			{ label: "Close", action: () => this.studio.tabs.close(tab) },
			{ label: "Close others", disabled: this.studio.tabs.open.length === 1, action: () => this.studio.tabs.closeOthers(tab) }
		];
		const rename = { label: "Rename", action: () => this.studio.tabs.row.rename(tab) };
		if (tab.files) return [create, rename, this.studio.files.getResetFilesItem(Object.values(tab.files).map((id) => this.library.get(id))), null, ...close];
		return [
			create,
			rename,
			{ label: "Save", action: () => this.studio.saving.save(tab) },
			null,
			...close
		];
	}

	/* The Files panel */

	getFilesMenu(e) {
		if (getElement("fileColumns").contains(e.target)) return this.studio.files.columns.getMenuItems();
		const id = this.studio.files.list.getId(e.target);
		if (id === null) return [
			this.studio.getItem("import"),
			{ label: "Add preset...", action: () => this.studio.presets.window.show() },
			{ label: "New folder", action: () => this.studio.fileFolders.create() },
			null,
			this.studio.getItem("selectAll")
		];
		if (!this.studio.files.list.selection.has(id)) this.studio.files.list.select([id]);
		const ids = this.studio.files.list.selection;
		const end = [null, this.studio.getItem("delete")];
		const rename = { label: "Rename", action: () => this.studio.files.list.rename(id) };
		const tab = this.studio.tabs.sessions.find((tab) => tab.id === id);
		if (tab) {
			return [
				{ label: "Open", shortcut: "Enter", action: () => this.studio.tabs.openSession(tab) },
				rename,
				{ label: "Save", action: () => this.studio.saving.save(tab) },
				...end
			];
		}
		const entry = this.studio.files.list.entries.find((entry) => entry.id === id);
		const files = this.studio.files.getSelected();
		const failed = files.filter((file) => this.studio.presets.canRetry(file));
		const retry = failed.length > 0 ? [{ label: failed.length === 1 ? "Retry download" : "Retry failed downloads", action: () => this.studio.presets.retry(failed) }] : [];
		const exporting = { label: "Export preset...", action: () => this.studio.presets.showExport(files) };
		if (entry.type === "folder") {
			return [
				...(retry.length ? [...retry, null] : []),
				{ label: entry.isOpen ? "Close" : "Open", shortcut: "Enter", action: () => this.studio.files.toggleEntry(id) },
				rename,
				this.studio.files.getResetNameItem(id),
				null,
				exporting,
				...end
			];
		}
		const clips = this.studio.files.getClipsUsing(this.project.state, files.map((file) => file.id));
		const recordings = files.filter((file) => file.isUnsaved);
		const missing = files.find((file) => this.library.isMissing(file.id) && (file.duration !== null || file.kind === "video"));
		const canUse = files.some((file) => file.status === "ready" || file.duration !== null);
		const audio = files.filter((file) => file.kind === "audio");
		return [
			...(missing ? [{ label: "Locate file...", action: () => this.studio.missing.locate(missing) }, null] : []),
			...(recordings.length > 0 ? [{ label: "Save recording...", action: () => this.studio.saving.saveRecordings(recordings) }, null] : []),
			...(retry.length > 0 ? [...retry, null] : []),
			{ label: "Open", shortcut: "Enter", disabled: !canUse, action: () => this.studio.files.openRecording([id]) },
			{ label: "Add at playhead", disabled: !this.studio.tabs.hasSession || this.studio.tabs.isFile || !canUse, action: () => this.studio.files.placeEntries([...ids]) },
			{ label: "Select its clips", disabled: clips.length === 0 || this.studio.tabs.isFile, action: () => this.studio.select(new Set(clips.map((clip) => clip.id))) },
			null,
			rename,
			this.studio.files.getResetNameItem(id),
			this.studio.fileFolders.getMoveItem([...ids]),
			null,
			...this.getGroupingOrLinkingItems(),
			...(entry.type === "fileGroup" ? [{ label: "Show files", checked: entry.isOpen, action: () => this.studio.files.toggleEntry(id) }] : []),
			null,
			...(audio.length === 1 ? this.studio.fileGroups.getTranscriptItems(audio[0]) : []),
			exporting,
			...end
		];
	}
}
