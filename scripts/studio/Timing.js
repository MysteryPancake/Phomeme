// Edits to the timing and text of labels change the shared transcript.

import { getEnd, removeExtension } from "./Clips.js";
import { followTiming } from "./ClipTiming.js";
import { addLabel, areSameTiers, deleteLabels, emptyTranscript, renameLabel, resetLabel, SHORTEST_LABEL } from "./Labels.js";
import { createNameBox, getElement } from "./Page.js";
import { getLeadKind } from "./Recordings.js";
import { editHistory } from "./Project.js";
import { getHistory } from "./Tab.js";
import { getTiersEnd, getTranscriptLength } from "./Transcripts.js";

export class Timing {
	constructor(studio) {
		this.studio = studio;
		const { project, library, view } = studio;
		Object.assign(this, { project, library, view });
	}

	// Changes the labels of a transcript everywhere. The tab is where it was changed, if it was in one. "before" is what clips were using
	set(file, tiers, from = null, before = file.tiers) {
		file.tiers = tiers;
		if (getTiersEnd(tiers) > file.duration) file.duration = getTranscriptLength(tiers);
		this.studio.files.markUnsaved(file);
		this.updateClips(file, before, tiers);
		for (const tab of this.studio.tabs.getFileTabs(file.id)) {
			if (tab === from) continue;
			// Each tab has its own undo
			tab.markedTiers = tiers;
			this.studio.tabs.getProject(tab).change((state) => Object.assign(state, { tiers: tiers, importedTiers: file.importedTiers }));
			if (getLeadKind(tab.files) === "transcript") this.studio.tabs.resizeFileTab(tab, Math.max(file.duration, getEnd(tab.session.state)));
		}
	}

	// Stretches clips to fit in every session. The transcript has its own undo, so this isn't part of theirs, and also changes what they
	// could undo to
	updateClips(file, before, after) {
		const { tabs, editing, fileHistory } = this.studio;
		followTiming(editing.copied, file.id, before, after);
		for (const { session } of [...tabs.sessions, ...fileHistory.getDeletedSessions()]) {
			if (!getHistory(session).some(({ groups }) => groups.some(({ files }) => files.transcript === file.id))) continue;
			if (editHistory(session, (state) => followTiming(state, file.id, before, after))) session.saved = null;
		}
	}

	// Edits and undo in a transcript's tab change its state, and this applies them everywhere else
	share() {
		const tab = this.studio.tabs.current;
		if (!tab.files.transcript) return;
		const file = this.library.get(tab.files.transcript);
		const { tiers } = this.project.state;
		file.tiers = tiers;
		if (this.project.isChanging || tab.markedTiers === tiers) return;
		const before = tab.markedTiers; // The file already has each step of a drag
		tab.markedTiers = tiers;
		this.set(file, tiers, tab, before);
	}

	// Resetting undoes every change to the timing and text
	getResetItem() {
		const source = this.project.state;
		return this.makeResetItem("Reset transcript", source, source.importedTiers);
	}

	// Single view also targets words through the waveform.
	getLabelResetItem(x, y) {
		const found = this.view.findLabel(x, y);
		if (!found) return null;
		const { tier, index } = found;
		const source = this.project.state;
		const { tiers, importedTiers } = source;
		const reset = resetLabel(tiers, importedTiers, tier, index);
		return this.makeResetItem(`Reset "${tiers[tier].labels[index].label}"`, source, reset);
	}

	// The label selection is separate from the playback range. Never use an old index after undo.
	get selected() {
		const selected = this.view.labelSelection;
		return this.view.isSingle && selected?.tiers === this.project.state.tiers ? selected : null;
	}

	select(found, extend = false) {
		const old = this.selected;
		const { tiers } = this.project.state;
		this.view.labelSelection = found ? { ...found, tiers, last: found.index } : null;
		if (found && extend && old && old.tier === found.tier) {
			this.view.labelSelection.index = Math.min(old.index, found.index);
			this.view.labelSelection.last = Math.max(old.last, found.index);
		}
		this.view.queueDraw();
	}

	// Wait for a nonempty name before creating a file or changing the selection.
	ensureTranscript() {
		const { tabs, files, fileHistory, fileGroups } = this.studio;
		const tab = tabs.current;
		if (tab.files.transcript) return;
		const audio = this.library.get(tab.files.audio);
		const grouped = this.library.getGroupFiles(audio.id);
		if (grouped.transcript) {
			tabs.openFile(audio);
			return;
		}
		const tiers = emptyTranscript();
		const base = removeExtension(audio.name);
		const paths = new Set(this.library.listed.map((file) => file.path));
		let name = base + ".json";
		for (let n = 2; paths.has(name); n++) name = base + " " + n + ".json";
		const file = files.add(this.library.addTranscript(name, tiers));
		fileHistory.record("creating a transcript", () => {
			const group = this.library.group([audio, file]);
			tab.files = group.files;
			tab.markedTiers = tiers;
			for (const state of getHistory(tab.session)) {
				state.groups[0].files = tab.files;
				Object.assign(state, { tiers, importedTiers: tiers });
			}
			fileGroups.apply();
		}, [file]);
	}

	apply(tiers, tier, index) {
		if (tiers === this.project.state.tiers) return;
		this.select(null);
		this.project.change((state) => { state.tiers = tiers; });
		if (index !== undefined) this.select({ clip: this.project.state.clips[0], tier, index });
	}

	get range() {
		const clip = this.project.state.clips[0];
		const range = clip && this.view.getLabelRange(clip);
		if (!range) return null;
		const start = Math.max(0, range.start);
		const end = Math.min(clip.duration, range.end);
		return end - start >= SHORTEST_LABEL - 1e-9 ? { start, end } : null;
	}

	getAddItems(x, y) {
		const { files } = this.studio.tabs.current;
		if (!files.transcript && !files.audio) return [];
		const range = this.range;
		const found = x === undefined ? null : this.view.findTranscript(x, y);
		const items = ["word", "phoneme"].map((name, i) => ({
			label: "Add " + name, disabled: !range,
			action: () => this.startAdding(i, range)
		}));
		return found?.tier && found.tier.labels !== found.tiers[0].labels ? items.reverse() : items;
	}

	startAdding(kind, range) {
		if (!range) return;
		const { start, end } = range;
		const clip = this.project.state.clips[0];
		const tier = kind ? Math.max(1, this.project.state.tiers.length - 1) : 0;
		this.editBox("", () => this.view.getLabelBox(clip, tier, null, range), (text) => {
			this.ensureTranscript();
			const { tiers } = this.project.state;
			const row = kind ? Math.max(1, tiers.length - 1) : 0;
			const result = addLabel(tiers, row, start, end, text);
			if (result === tiers) return this.studio.setStatus("Select a phoneme within one word", "warning");
			this.apply(result, row, result[row].labels.findIndex((item) => item.start === start));
		});
	}

	remove(found = this.selected, keepPhones = false) {
		if (!found) return;
		const { tier, index, last = index } = found;
		this.apply(deleteLabels(this.project.state.tiers, tier, index, last, keepPhones));
	}

	split(found, time) {
		if (!found) return;
		const { tier, index, clip } = found;
		const { tiers } = this.project.state;
		const label = tiers[tier].labels[index];
		if (time - label.start < SHORTEST_LABEL || label.end - time < SHORTEST_LABEL) return;
		const result = addLabel(tiers, tier, time, label.end, label.label);
		if (result === tiers) return;
		this.apply(result, tier, index + 1);
		this.startRenaming({ clip, tier, index: index + 1 });
	}

	join(found = this.selected) {
		if (!found) return;
		const { tier, index, last = index } = found;
		const { tiers } = this.project.state;
		const labels = tiers[tier].labels;
		const end = labels[Math.max(index + 1, last)]?.end;
		if (end === undefined) return;
		const text = labels.slice(index, Math.max(index + 1, last) + 1).map((label) => label.label).join(tier ? "" : " ");
		const result = addLabel(tiers, tier, labels[index].start, end, text);
		if (result === tiers) return this.studio.setStatus("Select phonemes within one word to merge them", "warning");
		this.apply(result, tier, index);
	}

	getEditItems(x, y) {
		const hit = this.view.findLabel(x, y, true);
		if (!hit) return { edits: [], deletions: [] };
		const selected = this.selected;
		const { tier, index } = hit;
		const found = selected && tier === selected.tier && index >= selected.index && index <= selected.last ? selected : hit;
		const multiple = found.last > found.index;
		const noun = (tier ? "phoneme" : "word") + (multiple ? "s" : "");
		const time = this.view.toTime(x);
		const edits = [
			{ label: "Split " + (tier ? "phoneme" : "word"), disabled: Math.min(time - hit.start, hit.end - time) < SHORTEST_LABEL, action: () => this.split(hit, time) },
			{ label: multiple ? "Merge " + noun : "Merge with next", action: () => this.join(found), disabled: !multiple && !this.project.state.tiers[tier].labels[index + 1] }
		];
		const deletions = [
			{ label: "Delete " + noun, action: () => this.remove(found) },
			...(!tier ? [{ label: "Delete " + noun + " only (keep phonemes)", action: () => this.remove(found, true) }] : [])
		];
		return { edits, deletions };
	}

	/* Changing what labels say, which only single view can do */

	getRenameItem(x, y) {
		const found = this.view.findLabel(x, y);
		return found && { shortcut: this.studio.shortcuts.getFirst("renameLabel"), label: `Rename "${this.project.state.tiers[found.tier].labels[found.index].label}"`, action: () => this.startRenaming(found) };
	}

	// Puts a text box over a label, from findLabel
	startRenaming(found = this.selected) {
		if (!found || found.last > found.index) return;
		const { clip, tier, index } = found;
		this.editBox(this.project.state.tiers[tier].labels[index].label, () => this.view.getLabelBox(clip, tier, index), (text) => {
			this.apply(renameLabel(this.project.state.tiers, tier, index, text), tier, index);
		});
	}

	editBox(name, getBox, commit) {
		const tab = this.studio.tabs.current;
		const input = createNameBox(name, "Label", (text) => {
			input.remove();
			if (text && this.studio.tabs.current === tab) commit(text);
		});
		// The view can scroll and zoom while it's open
		const follow = () => {
			if (!input.isConnected) return;
			const { x, y, width, height } = getBox();
			Object.assign(input.style, { left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px` });
			requestAnimationFrame(follow);
		};
		getElement("lanesWindow").append(input);
		follow();
		input.focus({ preventScroll: true });
		input.select();
	}

	makeResetItem(label, source, reset) {
		return {
			label: label,
			disabled: areSameTiers(source.tiers, reset),
			action: () => this.project.change((state) => { state.tiers = reset; })
		};
	}
}
