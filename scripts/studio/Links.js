// Linking audio, transcripts and videos. Every way of making a link ends up here, see Library.js for what they are

import { followLinks, KINDS } from "./Layers.js";
import { count, pickFiles } from "./Page.js";
import { getHistory } from "./Tab.js";
import { findRecording, readTranscript } from "./Transcripts.js";

export class Links {
	constructor(studio) {
		this.studio = studio;
		const { library, view } = studio;
		Object.assign(this, { library, view });
	}

	getLinkedAudio(id) {
		return this.library.get(this.library.getLinked(id).audio) || null;
	}

	// Links new files to the only other one of each kind with the same name, if there is one. Files which arrived together belong together,
	// even if others have the same name
	linkSameNames(added) {
		const links = [];
		for (const file of added) {
			for (const kind of KINDS) {
				const canLink = (other) => other.kind === kind && other !== file && this.library.getLinkProblem([file, other]) === null;
				const match = findRecording(file.name, added.filter(canLink)) || findRecording(file.name, this.library.listed.filter(canLink));
				if (match) links.push(this.library.link([file, match]));
			}
		}
		if (links.length > 0) this.apply();
	}

	// Makes everything which uses files follow their links. Sessions can't undo this, so it also changes what they could undo to
	apply() {
		// Tabs for all of a recording don't show anything which was added to it, so they have to be opened again
		this.studio.tabs.forget(this.studio.tabs.fileTabs.filter(({ files }) => {
			const ids = Object.values(files);
			const linked = Object.values(this.library.getLinked(ids[0]));
			return ids.length > 1 && !(linked.length === ids.length && ids.every((id) => linked.includes(id)));
		}));
		const getLinked = (id) => this.library.getLinked(id);
		followLinks(this.studio.editing.copied, getLinked);
		for (const { session } of this.studio.tabs.sessions) {
			const [isChanged] = getHistory(session).map((state) => followLinks(state, getLinked));
			if (isChanged) session.saved = null;
		}
		this.view.overviewChanged = true;
		this.studio.update();
	}

	// For the user, so it says what went wrong
	link(files) {
		const problem = this.library.getLinkProblem(files);
		if (problem) {
			this.studio.setStatus(problem, true);
			return;
		}
		this.studio.tabs.finishEditing();
		const link = this.library.link(files);
		link.isOpen = true;
		this.apply();
		this.studio.files.list.select([link.id]);
		this.studio.setStatus(`Linked ${files.map((file) => file.name).join(" and ")}`);
	}

	// Takes these files out of the recordings they're in. If that leaves several files in one, they stay linked
	unlink(files) {
		const links = [...new Set(files.map((file) => this.library.getLink(file.id)).filter(Boolean))];
		if (links.length === 0) {
			this.studio.setStatus("None of the selected files are linked", true);
			return;
		}
		this.studio.tabs.finishEditing();
		this.remove(links, files);
		this.studio.files.list.select(files.map((file) => file.id));
		this.studio.setStatus(`Unlinked ${links.length === 1 ? links[0].name : count(links.length, "recording")}`);
	}

	// Only these files leave the links, so any others stay together. The tab for all of a recording closes, but its files keep their own
	remove(links, files) {
		if (links.length === 0) return;
		this.studio.tabs.forget(this.studio.tabs.fileTabs.filter((tab) => Object.keys(tab.files).length > 1 && links.some((link) => Object.values(link.files).includes(Object.values(tab.files)[0]))));
		for (const link of links) {
			this.library.unlink(link);
			const kept = Object.values(link.files).map((id) => this.library.get(id)).filter((file) => !files.includes(file));
			if (kept.length > 1) this.library.link(kept, link.name).isOpen = link.isOpen;
		}
		this.apply();
	}

	// How long a file from a preset is isn't known until it's used, so its transcript might not have been for it after all
	checkLength(file) {
		const link = this.library.getLink(file.id);
		const transcript = link && this.library.get(link.files.transcript);
		if (!transcript || this.library.getLead(file.id) !== file || !this.library.isTooLong(transcript, file)) return;
		this.remove([link], [transcript]);
		this.studio.setStatus(`The transcript for ${link.name} is longer than its ${file.kind}, so it was unlinked`, true);
	}

	/* Choosing a transcript for some audio */

	// Imports a transcript and links it to some audio, whatever they're called. If it had another, that becomes separate
	async useTranscript(audio, blob) {
		try {
			const tiers = await readTranscript(blob.name, blob);
			if (!audio.isListed) throw new Error("its audio was deleted");
			const old = this.library.getLink(audio.id);
			const same = this.studio.files.addTranscript(blob.name, tiers);
			if (old && old.files.transcript === same.id) {
				this.studio.setStatus(`${blob.name} is already linked to ${audio.name}`);
				return;
			}
			// The same transcript can be used for other audio, but as its own file
			const file = this.library.getLink(same.id) ? this.studio.files.add(this.library.addTranscript(blob.name, tiers)) : same;
			if (this.library.isTooLong(file, audio)) throw new Error(`it's longer than ${audio.name}, so it was only added to the list`);
			this.studio.tabs.finishEditing();
			if (old) this.library.unlink(old);
			const others = old ? Object.values(old.files).filter((id) => id !== old.files.transcript).map((id) => this.library.get(id)) : [audio];
			this.library.link([...others, file], old && old.name);
			this.apply();
			this.studio.setStatus(`Linked ${blob.name} to ${audio.name}`);
		} catch (error) {
			this.studio.update();
			this.studio.setStatus(`Couldn't link ${blob.name}: ${error.message}`, true);
		}
	}

	async chooseTranscript(audio) {
		const [blob] = await pickFiles("transcriptFile");
		await this.useTranscript(audio, blob);
	}

	getTranscriptItems(audio) {
		if (!audio) return [];
		return [{ label: this.library.getLinked(audio.id).transcript ? "Replace transcript..." : "Import transcript...", action: () => this.chooseTranscript(audio) }];
	}
}
