// When words and phonemes start and end. Every session shares a transcript, so changing the timing of one can only be undone in
// the tabs which show it

import { getEnd } from "./Clips.js";
import { areSameTiers } from "./Labels.js";
import { getLeadKind } from "./Layers.js";
import { getTiersEnd, getTranscriptLength } from "./Transcripts.js";

export class Timing {
	constructor(studio) {
		this.studio = studio;
		const { project, library, view } = studio;
		Object.assign(this, { project, library, view });
	}

	// Changes the timing of a transcript everywhere. The tab is where it was changed, if it was in one
	set(file, tiers, from = null) {
		file.tiers = tiers;
		if (getTiersEnd(tiers) > file.duration) file.duration = getTranscriptLength(tiers);
		this.studio.files.markUnsaved(file);
		for (const tab of this.studio.tabs.getFileTabs(file.id)) {
			if (tab === from) continue;
			// Each tab has its own undo
			tab.markedTiers = tiers;
			this.studio.tabs.getProject(tab).change((state) => Object.assign(state, { tiers: tiers, importedTiers: file.importedTiers }));
			if (getLeadKind(tab.files) === "transcript") this.studio.tabs.resizeFileTab(tab, Math.max(file.duration, getEnd(tab.session.state)));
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
		tab.markedTiers = tiers;
		this.set(file, tiers, tab);
	}

	reset() {
		this.project.change((state) => {
			state.tiers = state.importedTiers;
		});
	}

	getResetItem() {
		const { tiers, importedTiers } = this.project.state;
		return { label: "Reset all timing", disabled: areSameTiers(tiers, importedTiers), action: () => this.reset() };
	}

	// Which label is at a point in a recording, as { tier, index }, or null. It's the same one that double clicking selects
	findLabel(x, y) {
		const found = this.view.findLabel(x, y);
		if (!found) return null;
		const { tiers } = this.project.state;
		const isExact = this.view.findLabel(x, y, true) !== null;
		const time = this.view.toTime(x);
		const row = isExact ? this.view.findTranscript(x, y).tier.labels : tiers[0].labels;
		return { tier: tiers.findIndex((tier) => tier.labels === row), index: row.findIndex((label) => time >= label.start && time <= label.end) };
	}
}
