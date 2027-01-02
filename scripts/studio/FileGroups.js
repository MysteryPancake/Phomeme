// Grouping audio, transcripts and videos. Every way of making a group ends up here, see Library.js for what they are

import { followGroups, KINDS } from "./Recordings.js";
import { count, pickFiles } from "./Page.js";
import { getHistory } from "./Tab.js";
import { findRecording, readTranscript } from "./Transcripts.js";

export class FileGroups {
	constructor(studio) {
		this.studio = studio;
		const { library, view } = studio;
		Object.assign(this, { library, view });
	}

	getGroupedAudio(id) {
		return this.library.get(this.library.getGroupFiles(id).audio) || null;
	}

	// Groups new files with the only file of each other kind with the same name, if there is one. Files which arrived together belong together,
	// even if others have the same name. Images are usually for something else, so those are only grouped by the user
	groupSameNames(added) {
		const groups = [];
		for (const file of added.filter(({ kind }) => kind !== "image")) {
			for (const kind of KINDS.filter((kind) => kind !== "image")) {
				const canGroup = (other) => other.kind === kind && other !== file && this.library.getGroupProblem([file, other]) === null;
				const match = findRecording(file.name, added.filter(canGroup)) || findRecording(file.name, this.library.listed.filter(canGroup));
				if (match) groups.push(this.library.group([file, match]));
			}
		}
		if (groups.length > 0) this.apply();
	}

	// Makes everything which uses files follow their groups. This isn't part of their undo, so it also changes what they could undo to
	apply() {
		// Tabs for all of a recording don't show anything which was added to it, so they have to be opened again
		this.studio.tabs.forget(this.studio.tabs.fileTabs.filter(({ files }) => {
			const ids = Object.values(files);
			const grouped = Object.values(this.library.getGroupFiles(ids[0]));
			return ids.length > 1 && !(grouped.length === ids.length && ids.every((id) => grouped.includes(id)));
		}));
		const getGroupFiles = (id) => this.library.getGroupFiles(id);
		followGroups(this.studio.editing.copied, getGroupFiles);
		for (const { session } of this.studio.tabs.sessions) {
			const [isChanged] = getHistory(session).map((state) => followGroups(state, getGroupFiles));
			if (isChanged) session.saved = null;
		}
		this.view.overviewChanged = true;
		this.studio.update();
	}

	// For the user, so it says what went wrong
	group(files) {
		const problem = this.library.getGroupProblem(files);
		if (problem) {
			this.studio.setStatus(problem, true);
			return;
		}
		this.studio.tabs.finishEditing();
		this.studio.fileHistory.record("grouping", () => {
			this.library.group(files).isOpen = true;
			this.apply();
		});
		this.studio.files.list.select([this.library.getGroup(files[0].id).id]);
		this.studio.setStatus(`Grouped ${files.map((file) => file.name).join(" and ")}`);
	}

	// Takes these files out of the recordings they're in. If that leaves several files in one, they stay grouped
	ungroup(files) {
		const groups = [...new Set(files.map((file) => this.library.getGroup(file.id)).filter(Boolean))];
		if (groups.length === 0) {
			this.studio.setStatus("None of the selected files are grouped", true);
			return;
		}
		this.studio.tabs.finishEditing();
		this.studio.fileHistory.record("ungrouping", () => this.remove(groups, files));
		this.studio.files.list.select(files.map((file) => file.id));
		this.studio.setStatus(`Ungrouped ${groups.length === 1 ? groups[0].name : count(groups.length, "recording")}`);
	}

	// Only these files leave the groups, so any others stay together. The tab for all of a recording closes, but its files keep their own
	remove(groups, files) {
		if (groups.length === 0) return;
		this.studio.tabs.forget(this.studio.tabs.fileTabs.filter((tab) => Object.keys(tab.files).length > 1 && groups.some((group) => Object.values(group.files).includes(Object.values(tab.files)[0]))));
		for (const group of groups) {
			this.library.ungroup(group);
			const kept = Object.values(group.files).map((id) => this.library.get(id)).filter((file) => !files.includes(file));
			if (kept.length > 1) this.library.group(kept, group.name).isOpen = group.isOpen;
		}
		this.apply();
	}

	// How long a file from a preset is isn't known until it's used, so its transcript might not have been for it after all
	checkLength(file) {
		const group = this.library.getGroup(file.id);
		const transcript = group && this.library.get(group.files.transcript);
		if (!transcript || this.library.getLead(file.id) !== file || !this.library.isTooLong(transcript, file)) return;
		this.remove([group], [transcript]);
		this.studio.setStatus(`The transcript for ${group.name} is longer than its ${file.kind}, so it was ungrouped`, true);
	}

	/* Choosing a transcript for some audio */

	// Imports a transcript and groups it with audio, whatever they're called. If it had another, that becomes separate
	async useTranscript(audio, blob) {
		const known = new Set(this.library.listed);
		const added = [];
		let isRecorded = false;
		const record = (label, change) => {
			isRecorded = true;
			this.studio.fileHistory.record(label, change, added);
		};
		try {
			const tiers = await readTranscript(blob.name, blob);
			if (!audio.isListed) throw new Error("its audio was deleted");
			const old = this.library.getGroup(audio.id);
			const same = this.studio.files.addTranscript(blob.name, tiers);
			if (old && old.files.transcript === same.id) {
				this.studio.setStatus(`${blob.name} is already grouped with ${audio.name}`);
				return;
			}
			// The same transcript can be used for other audio, but as its own file
			const file = this.library.getGroup(same.id) ? this.studio.files.add(this.library.addTranscript(blob.name, tiers)) : same;
			if (!known.has(file)) added.push(file);
			if (this.library.isTooLong(file, audio)) throw new Error(`it's longer than ${audio.name}, so it was only added to the list`);
			this.studio.tabs.finishEditing();
			const others = old ? Object.values(old.files).filter((id) => id !== old.files.transcript).map((id) => this.library.get(id)) : [audio];
			record(added.length > 0 ? "importing" : "grouping", () => {
				if (old) this.library.ungroup(old);
				this.library.group([...others, file], old && old.name);
				this.apply();
			});
			this.studio.setStatus(`Grouped ${blob.name} with ${audio.name}`);
		} catch (error) {
			if (added.length > 0 && !isRecorded) record("importing", () => {});
			this.studio.update();
			this.studio.setStatus(`Couldn't group ${blob.name}: ${error.message}`, true);
		}
	}

	async chooseTranscript(audio) {
		const [blob] = await pickFiles("transcriptFile");
		await this.useTranscript(audio, blob);
	}

	getTranscriptItems(audio) {
		if (!audio) return [];
		return [{ label: this.library.getGroupFiles(audio.id).transcript ? "Replace transcript..." : "Import transcript...", action: () => this.chooseTranscript(audio) }];
	}
}
