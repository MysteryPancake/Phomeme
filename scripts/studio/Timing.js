// Edits to the timing and text of labels change the shared transcript.

import { getEnd } from "./Clips.js";
import { followTiming } from "./ClipTiming.js";
import { areSameTiers, renameLabel, resetLabel } from "./Labels.js";
import { createNameBox, getElement } from "./Page.js";
import { getLeadKind } from "./Recordings.js";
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
			const [isChanged] = getHistory(session).map((state) => followTiming(state, file.id, before, after));
			if (isChanged) session.saved = null;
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

	/* Changing what labels say, which only single view can do */

	getRenameItem(x, y) {
		const found = this.view.findLabel(x, y);
		return found && { label: `Rename "${this.project.state.tiers[found.tier].labels[found.index].label}"`, action: () => this.startRenaming(found) };
	}

	// Puts a text box over a label, from findLabel
	startRenaming({ clip, tier, index }) {
		const input = createNameBox(this.project.state.tiers[tier].labels[index].label, "Label", (text) => {
			input.remove();
			if (text) this.project.change((state) => { state.tiers = renameLabel(state.tiers, tier, index, text); });
		});
		// The view can scroll and zoom while it's open
		const follow = () => {
			if (!input.isConnected) return;
			const { x, y, width, height } = this.view.getLabelBox(clip, tier, index);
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
