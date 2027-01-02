// Making and changing sentences, which are any clips with a transcript. The edits are in Sentences.js, and this gives them the recordings in
// the Files panel. SentenceWindow.js and SentencePanel.js are what the user sees

import { Corpus, PAUSE } from "../mixing/Corpus.js";
import { Dictionary } from "../mixing/Dictionary.js";
import { Guesser } from "../mixing/Guesser.js";
import { Symbols } from "../mixing/Symbols.js";
import { getSoundKey } from "./AlternativeList.js";
import { addTrack, findById, removeExtension } from "./Clips.js";
import { getTranscriptKey } from "./Library.js";
import { Previews } from "./Previews.js";
import { addAlternative, addSentence, applyAlternative, canResetWords, describeGuesses, getAlternatives, getPartSpans, getSelection, getSentenceClips, getSettings, getTextAlternatives, getWordStatus, isGuessed, isSpoken, joinClips, resetWords, separateClips, setSentenceText, USUAL_SETTINGS } from "./Sentences.js";
import { getTiersEnd } from "./Transcripts.js";
import { PhonemePanel } from "./PhonemePanel.js";
import { SentencePanel } from "./SentencePanel.js";
import { DraftSettings } from "./SentenceSettings.js";
import { SentenceWindow } from "./SentenceWindow.js";

const DATA = new URL("../../data/mixing/", import.meta.url);
const LIMIT = 20; // How many alternatives to list
const TYPED_LIMIT = 8; // The same for something which isn't a sentence yet
const LONGEST_SLICE = 10; // Milliseconds of searching before the page can do something else
const LONGEST_SEARCH = 1000; // Milliseconds of searching before a few alternatives are enough

async function load(name) {
	const response = await fetch(new URL(name, DATA));
	if (!response.ok) throw new Error(`${name} couldn't be loaded`);
	return response;
}

export class Mixing {
	constructor(studio) {
		this.studio = studio;
		const { project, library, view, engine } = studio;
		Object.assign(this, { project, library, view, engine });
		this.data = null; // { dictionary, guesser, symbols } once they're loaded
		this.readings = new WeakMap(); // Corpora with one recording each, by its tiers
		this.selected = null; // The last answer from getSelected, as it's asked for often
		this.corpora = new Map(); // The last few sets of recordings, as indexing them takes a moment
		this.heard = null; // What's being listened to, as { key, schedule, start, length }. The last three are null until it plays
		this.previews = new Previews(library); // Alternatives which can be drawn and listened to
		this.held = null; // What stays selected while its clips are being replaced, as { id, spoken, places }
		// What new sentences are made with, in both the window and the panel. They stay for the next one
		this.newSettings = new DraftSettings(() => {
			this.window.changeSettings();
			this.panel.update();
		});
		this.picked = null; // The pack chosen for them, from getNewChoices, or null to guess it. The window and both panels share this too
		this.window = new SentenceWindow(this);
		this.panel = new SentencePanel(this);
		this.phonemes = new PhonemePanel(this);
	}

	// The dictionary and spellings are a few megabytes, so they're only loaded once it's needed. Returns whether it could be. It's quiet if nobody's waiting
	async prepare(isQuiet = false) {
		if (this.data) return true;
		if (!this.loading) {
			if (!isQuiet) this.studio.setStatus("Loading the dictionary...", "busy");
			this.loading = this.load();
		}
		try {
			const data = await this.loading;
			if (!this.data) {
				this.data = data;
				if (!isQuiet) this.studio.setStatus("Ready");
				this.panel.update();
			}
			return true;
		} catch (error) {
			this.loading = null; // So it can be tried again
			if (!isQuiet) this.studio.setStatus(`Sentences can't be made: ${error.message}`, "error");
			return false;
		}
	}

	async load() {
		const [text, spelling, tables] = await Promise.all([load("cmudict.dict").then((response) => response.text()), load("spelling.txt").then((response) => response.text()), load("symbols.json").then((response) => response.json())]);
		const dictionary = new Dictionary(text);
		await new Promise((resolve) => setTimeout(resolve)); // Both take a moment to read, so the page can draw in between
		return { dictionary: dictionary, guesser: new Guesser(spelling, dictionary), symbols: new Symbols(tables) };
	}

	/* The recordings */

	// For when any might have finished downloading, or been deleted
	checkRecordings() {
		this.panel.checkRecordings();
		this.window.checkRecordings();
	}

	// Everything which has both a transcript and audio, as { audio, transcript }. Audio can be used before it's decoded, but not before
	// it's downloaded
	getRecordings(sources = null) {
		return this.library.groups.map(({ files }) => ({ audio: this.library.get(files.audio), transcript: this.library.get(files.transcript) }))
			.filter(({ audio, transcript }) => audio && transcript && audio.isListed && transcript.isListed && transcript.tiers.length > 0 && (audio.status === "ready" || audio.buffer) && (sources === null || sources.includes(getTranscriptKey(transcript))));
	}

	// The transcripts of some files, or of whatever they're grouped with. They need audio too. Ones which are still downloading count
	getTranscriptKeys(files) {
		const transcripts = files.map((file) => this.library.getGroupFiles(file.id)).filter((kinds) => kinds.audio).map((kinds) => this.library.get(kinds.transcript)).filter((file) => file && file.isListed);
		return [...new Set(transcripts.map((file) => getTranscriptKey(file)))];
	}

	// What can be chosen as a source, as { name, keys }. Each pack is one, and so is each group outside of them, in the same order as Files
	getPacks() {
		const groups = this.library.getRecordings().filter(({ group }) => group);
		const { folders } = this.library;
		const create = ({ name, order }, recordings) => ({ name: name, order: order, keys: this.getTranscriptKeys(recordings.map(({ files }) => files[0])) });
		return [
			...folders.map((folder) => create(folder, groups.filter(({ files }) => files[0].folder === folder.id))),
			...groups.filter(({ files }) => !files[0].folder).map((recording) => create({ name: recording.group.name, order: recording.files[0].order }, [recording]))
		].filter(({ keys }) => keys.length > 0).sort((a, b) => a.order - b.order);
	}

	// What a sentence can use, as { name, keys }, and the position of the best guess. Whatever was selected last comes first. For an existing
	// sentence, it's what it uses now
	getSourceChoices(current) {
		const packs = this.getPacks();
		const choices = [{ name: "All recordings", keys: null }, ...packs];
		const isSame = (a, b) => a.length === b.length && a.every((key) => b.includes(key));
		const files = this.getTranscriptKeys(this.studio.files.getSelected());
		if (files.length > 0 && !packs.some(({ keys }) => isSame(keys, files))) choices.push({ name: `Selected in Files (${files.length})`, keys: files, isLoose: true });
		if (current !== undefined) {
			let index = choices.findIndex(({ keys }) => current === null || keys === null ? current === keys : isSame(keys, current));
			if (index < 0) {
				const names = this.library.groups.map(({ files }) => this.library.get(files.transcript)).filter((file) => file && current.includes(getTranscriptKey(file))).map((file) => removeExtension(this.library.getLead(file.id).name));
				index = choices.push({ name: names.length === 1 ? names[0] : `Now used (${current.length})`, keys: current }) - 1;
			}
			return { choices: choices, index: index };
		}
		// Each selected clip counts for the pack it's from
		const { groups } = this.project.state;
		const clips = this.studio.selected.map((clip) => this.library.get(findById(groups, clip.group).files.transcript)).filter(Boolean);
		const counts = packs.map(({ keys }) => clips.filter((file) => keys.includes(getTranscriptKey(file))).length);
		const most = Math.max(0, ...counts);
		const fromClips = most > 0 ? 1 + counts.indexOf(most) : 0;
		const fromFiles = files.length > 0 ? choices.findIndex(({ keys }) => keys !== null && isSame(keys, files)) : 0;
		return { choices: choices, index: this.studio.area === "files" ? fromFiles || fromClips : fromClips || fromFiles };
	}

	// The same for new sentences. It's whatever was picked until the user goes back to automatic, which is the guess. What was picked can have more
	// recordings since. If it's gone it's guessed again, but it isn't forgotten, as deleting files can be undone
	getNewChoices() {
		const { choices, index: guess } = this.getSourceChoices();
		const { picked } = this;
		let index = picked ? choices.findIndex(({ keys }) => JSON.stringify(keys) === JSON.stringify(picked.keys)) : -1;
		if (picked && index < 0) {
			// Files which were picked stay, even once others are selected
			if (!picked.isLoose) index = choices.findIndex(({ name, isLoose }) => name === picked.name && !isLoose);
			else if (this.library.listed.some((file) => file.kind === "transcript" && picked.keys.includes(getTranscriptKey(file)))) index = choices.push({ ...picked, name: `Picked from Files (${picked.keys.length})` }) - 1;
		}
		return { choices: choices, index: index >= 0 ? index : guess, guess: guess, isAutomatic: index < 0 };
	}

	// For new sentences everywhere, or null to guess it
	pick(choice) {
		this.picked = choice;
		this.window.followPack();
		this.panel.update();
	}

	// The guess depends on what's selected in Files, which changes constantly while dragging a box
	followFiles() {
		if (this.picked) return;
		clearTimeout(this.followTimer);
		this.followTimer = setTimeout(() => this.panel.update(), 80);
	}

	// What the edits in Sentences.js need to choose from some sources, which are keys of transcripts or null for everything
	getVoices(sources) {
		const recordings = this.getRecordings(sources);
		const key = JSON.stringify(sources);
		let saved = this.corpora.get(key);
		if (!saved || saved.tiers.length !== recordings.length || recordings.some(({ transcript }, i) => saved.tiers[i] !== transcript.tiers || saved.ids[i] !== transcript.id)) {
			saved = {
				tiers: recordings.map(({ transcript }) => transcript.tiers), ids: recordings.map(({ transcript }) => transcript.id),
				corpus: new Corpus(recordings.map(({ transcript }) => ({ id: transcript.id, tiers: transcript.tiers })), this.data.symbols)
			};
		}
		this.corpora.delete(key);
		this.corpora.set(key, saved);
		if (this.corpora.size > 3) this.corpora.delete(this.corpora.keys().next().value);
		return { corpus: saved.corpus, dictionary: this.data.dictionary, guesser: this.data.guesser, getSource: (id) => this.getSource(id) };
	}

	// For joinClips: the transcript of a group, or null if it can't be used
	read(groupId) {
		const { files } = findById(this.project.state.groups, groupId) || { files: {} };
		const file = files.audio && files.transcript && this.library.get(files.transcript);
		if (!this.data || !file || !file.tiers || file.tiers.length === 0) return null;
		let corpus = this.readings.get(file.tiers);
		if (!corpus || !corpus.recordings.has(file.id)) {
			corpus = new Corpus([{ id: file.id, tiers: file.tiers }], this.data.symbols);
			this.readings.set(file.tiers, corpus);
		}
		return { recording: corpus.recordings.get(file.id), key: getTranscriptKey(file), symbols: this.data.symbols };
	}

	join(state, ids) {
		return joinClips(state, ids, (groupId) => this.read(groupId));
	}

	// The length isn't known until the audio is decoded, but it has to reach the end of the transcript
	getSource(transcriptId) {
		const file = this.library.get(transcriptId);
		const source = this.library.getSource(file);
		return { ...source, duration: source.duration ?? getTiersEnd(file.tiers) };
	}

	/* Editing */

	// Tries an edit from Sentences.js, which returns whether there's anything left to hear. If not, nothing changes
	try(edit) {
		this.project.begin();
		const isPossible = this.step(edit);
		if (isPossible) this.project.commit();
		else this.project.cancel();
		return isPossible;
	}

	// The same for each movement of a drag, between begin and commit
	step(edit) {
		let isPossible = false;
		this.project.update((state) => {
			const before = structuredClone(state);
			isPossible = Boolean(edit(state));
			if (!isPossible) Object.assign(state, before);
		});
		return isPossible;
	}

	// Edits what getSelected gave, and says what happened. The edit gets the state, the sentence's ID and what it can choose from. Without
	// sources, that's whatever the sentence uses
	async change({ sentence, ids }, edit, sources = sentence.sources) {
		const tab = this.studio.tabs.current;
		if (!(await this.prepare()) || tab !== this.studio.tabs.current) return false;
		if (![...ids].every((id) => findById(this.project.state.clips, id))) return false;
		const isPossible = this.try((state) => this.join(state, ids) && edit(state, sentence.id, this.getVoices(sources)));
		if (isPossible) this.describe(sentence.id);
		else this.studio.setStatus(this.explain(sources), "warning");
		return isPossible;
	}

	// Why nothing could be used
	explain(sources) {
		if (this.getRecordings(sources).length > 0) return "Nothing in the recordings can say that";
		if (sources === null) return "No recordings with transcripts are ready";
		return "Those recordings are missing or still downloading";
	}

	describe(id) {
		const { words, sources } = findById(this.project.state.sentences, id);
		const voices = this.getVoices(sources);
		const list = (words) => [...new Set(words.map((word) => word.key))].join(", ");
		const unknown = words.filter((word) => word.key && word.parts.length === 0);
		const missing = words.filter((word) => word.parts.length > 0 && getWordStatus(word) === "missing");
		const messages = [];
		if (unknown.length > 0) messages.push(`Can't guess ${list(unknown)}. Try phonemes, such as JH EH F`);
		if (missing.length > 0) messages.push(`Couldn't say all of ${list(missing)}`);
		const isProblem = messages.length > 0;
		const guessed = words.filter((word) => word.parts.length > 0 && isGuessed(word, voices)).map(({ key, parts }) => ({ key: key, pronunciations: [parts.map((part) => part.key)] }));
		if (guessed.length > 0) messages.push(describeGuesses(guessed));
		this.studio.setStatus(messages.join(". ") || "Ready", isProblem ? "warning" : "");
	}

	// Puts a new sentence at the playhead, or somewhere else, and selects it. The options are for addSentence. Returns whether it could
	add(text, options, row = this.studio.activeRow, start = this.view.playhead) {
		const voices = this.getVoices(options.sources);
		return this.insert(row, options.sources, (state, trackId) => addSentence(state, text, trackId, start, voices, options));
	}

	// Adds an alternative as a sentence of its own, for dropping it on the timeline. The target is what it's for, from getSelected. Without a
	// sentence, it's for what was typed in the panel
	placeAlternative(target, option, row, start) {
		const { sentence } = target;
		if (!sentence) {
			this.panel.placeTyped({ target, option }, row, start);
			return;
		}
		const voices = this.getVoices(sentence.sources);
		this.insert(row, sentence.sources, (state, trackId) => addAlternative(state, sentence, option, trackId, start, voices));
	}

	// The row can be below the last track. The edit gets the state and the track's ID, and returns the new sentence or null
	insert(row, sources, edit) {
		const isFirst = this.project.state.clips.length === 0 && this.view.showsAll;
		let id = null;
		const isPossible = this.try((state) => {
			while (state.tracks.length <= row) addTrack(state);
			const sentence = edit(state, state.tracks[row].id);
			id = sentence && sentence.id;
			if (sentence) this.studio.editing.overwrite(state);
			return sentence;
		});
		if (!isPossible) {
			this.studio.setStatus(this.explain(sources), "warning");
			return false;
		}
		this.studio.activateRow(row);
		this.select(id);
		if (isFirst) this.view.keepShowingAll();
		this.describe(id);
		return true;
	}

	// What changeText would replace: everything from the first selected word to the last
	getSelectedText({ sentence, words }) {
		if (!words) return sentence.text;
		const [first, last] = [Math.min(...words), Math.max(...words)];
		return sentence.words.slice(first, last + 1).filter(isSpoken).map(({ text }) => text).join(" ");
	}

	// The settings of each selected word
	getSelectedSettings({ sentence, words }) {
		return sentence.words.filter((word, i) => isSpoken(word) && (!words || words.has(i))).map((word) => getSettings(sentence, word));
	}

	// What they go back to. Words go back to what the rest of the sentence has
	getUsualSettings({ sentence, words }) {
		return words ? getSettings(sentence) : USUAL_SETTINGS;
	}

	// Only the selected words are replaced. Sources are undefined to keep the same ones, and the settings are only those to change. The same
	// part of it stays selected
	async changeText(selected, text, sources, settings) {
		const { sentence, words } = selected;
		if (await this.change(selected, (state, id, voices) => setSentenceText(state, id, text, voices, { indexes: words, sources: sources, settings: settings }), sources)) {
			if (words) {
				// What's outside of them is the same as before
				const after = findById(this.project.state.sentences, sentence.id);
				const before = sentence.words.slice(0, Math.min(...words)).filter(isSpoken).length;
				const behind = sentence.words.slice(Math.max(...words) + 1).filter(isSpoken).length;
				const spoken = [...after.words.keys()].filter((i) => isSpoken(after.words[i]));
				this.hold({ sentence: after, words: new Set(spoken.slice(before, spoken.length - behind)) });
				this.release();
			} else {
				this.select(sentence.id);
			}
		}
	}

	// Opens the window with the text of what's selected, or of some clips
	editText(selected) {
		this.window.show(selected);
	}

	// If there are only pieces of words, the time in its recording is shown instead
	async editClip(clip, time) {
		if (!(await this.prepare())) return;
		const ids = new Set(clip.sentence ? getSentenceClips(this.project.state, clip.sentence).map(({ id }) => id) : [clip.id]);
		const target = this.getTarget(ids, null);
		if (target) this.editText(target);
		else this.studio.tabs.openClip(clip, time);
	}

	// If a clip has anything to say
	canSay(clip) {
		const { files } = findById(this.project.state.groups, clip.group);
		return Boolean(clip.sentence || (!clip.kind && !clip.reversed && files.audio && files.transcript));
	}

	select(id) {
		this.studio.clearRange();
		this.studio.select(new Set(this.project.state.clips.filter((clip) => clip.sentence === id).map((clip) => clip.id)));
	}

	separate(id) {
		this.project.change((state) => separateClips(state, id));
	}

	canReset({ state, sentence, words }) {
		return canResetWords(state, sentence, words || new Set(sentence.words.keys()));
	}

	reset(selected) {
		const words = selected.words || new Set(selected.sentence.words.keys());
		this.changeSelected(selected, (state, id, old, voices) => resetWords(state, id, words, voices));
	}

	/* What's selected */

	// What's selected on the timeline, as { state, sentence, words, selection, ids }. The words are null if all of it is, or a Set of positions.
	// The selection is which parts of them, see getSelection. Selected time is for every word it touches. Clips which were never changed have no
	// sentence in the project, so this is from a copy of the state which does. The IDs are of the clips, to do the same in the project
	getSelected() {
		const { state } = this.project;
		if (this.held) {
			const sentence = findById(state.sentences, this.held.id);
			if (!sentence) return null;
			const words = this.getHeldWords(sentence);
			const ids = new Set(getSentenceClips(state, sentence.id).map(({ id }) => id));
			const selection = new Map([...getSelection(state, sentence, null, ids)].filter(([i]) => !words || words.has(i)));
			return { state: state, sentence: sentence, words: words, selection: selection, ids: ids };
		}
		const range = this.view.isRangeActive ? this.view.range : null;
		const ids = new Set(this.studio.selected.map(({ id }) => id));
		const key = JSON.stringify([range, [...ids], Boolean(this.data)]);
		if (!this.selected || this.selected.from !== state || this.selected.key !== key) this.selected = { from: state, key: key, target: this.getTarget(ids, range) };
		return this.selected.target;
	}

	getTarget(ids, range) {
		const state = { ...this.project.state };
		state.clips = state.clips.map((clip) => ({ ...clip }));
		const sentence = this.join(state, ids);
		if (!sentence) return null;
		const selection = getSelection(state, sentence, range, ids);
		if (selection.size === 0) return null;
		// Words with no sound can't be selected, so they don't count
		const spans = getPartSpans(state, sentence);
		const isWhole = sentence.words.every((word, i) => !isSpoken(word) || selection.has(i) || !word.parts.some((part) => spans.has(part.id)));
		return { state: state, sentence: sentence, words: isWhole ? null : new Set(selection.keys()), selection: selection, ids: ids };
	}

	// Edits can replace the selected clips. Between these, the same words stay selected. Edits can also remove the sounds between words,
	// so this remembers which of the spoken words they are
	hold({ sentence, words }, places = null) {
		const spoken = sentence.words.map((word, i) => ({ word, i })).filter(({ word }) => isSpoken(word));
		this.held = { id: sentence.id, spoken: words && new Set([...spoken.keys()].filter((i) => words.has(spoken[i].i))), places: places };
	}

	// The positions of the held words now, or null for all of them
	getHeldWords(sentence) {
		if (!this.held.spoken) return null;
		const spoken = [...sentence.words.keys()].filter((i) => isSpoken(sentence.words[i]));
		return new Set(spoken.filter((word, i) => this.held.spoken.has(i)));
	}

	release() {
		this.showHeld();
		this.held = null;
		this.panel.update();
	}

	// Selects the time the held words take up now. The places are for only some parts of a word, as a Set
	showHeld() {
		const { id, places } = this.held;
		const { state } = this.project;
		const sentence = findById(state.sentences, id);
		if (!sentence || !state.clips.some((clip) => clip.sentence === id)) return;
		const words = this.getHeldWords(sentence);
		if (!words && !places) {
			this.studio.select(new Set(state.clips.filter((clip) => clip.sentence === id).map((clip) => clip.id)));
			return;
		}
		const all = getPartSpans(state, sentence);
		const chosen = sentence.words.filter((word, i) => !words || words.has(i)).flatMap((word) => word.parts.filter((part, i) => !places || places.has(i)));
		const spans = chosen.map((part) => all.get(part.id)).filter(Boolean);
		if (spans.length === 0) return;
		const rows = spans.map((span) => state.tracks.findIndex((track) => track.id === span.track));
		this.studio.selectRange({ top: Math.min(...rows), bottom: Math.max(...rows), start: Math.max(0, Math.min(...spans.map((span) => span.start))), end: Math.max(...spans.map((span) => span.end)) });
	}

	// Edits some words, which getSelected gave, and keeps them selected. The edit gets the state, the sentence's ID, the words and the voices
	async changeSelected(selected, edit, places = null) {
		this.hold(selected, places);
		try {
			return await this.change(selected, (state, id, voices) => edit(state, id, selected.words, voices));
		} finally {
			this.release();
		}
	}

	// Undo can bring back different clips too
	followUndo(undo) {
		const selected = this.getSelected();
		const ids = [...this.view.selection];
		const before = new Set(this.project.state.clips.map(({ id }) => id));
		undo();
		const { clips, sentences } = this.project.state;
		if (!selected || !ids.some((id) => !findById(clips, id))) return;
		if (!findById(sentences, selected.sentence.id)) {
			// This was the first change to an imported clip, which is back to how it was
			if (!selected.words) this.studio.select(new Set(clips.filter(({ id }) => !before.has(id)).map(({ id }) => id)));
			return;
		}
		this.hold(selected);
		this.release();
	}

	/* Alternatives */

	// For something which was typed but isn't a sentence yet, as { options, message, tone }. The message is any problem, or which words were guessed
	getTextAlternatives(text, sources, settings) {
		if (this.getRecordings(sources).length === 0) return { options: [], message: this.explain(sources), tone: "warning" };
		const { options, unknown, guessed } = getTextAlternatives(text, this.getVoices(sources), TYPED_LIMIT, settings);
		let message = "";
		if (unknown.length > 0) message = `Can't guess ${unknown.join(", ")}. Try phonemes, such as JH EH F`;
		else if (options.length === 0) message = "Nothing in the recordings can say that";
		else if (guessed.length > 0) message = describeGuesses(guessed);
		return { options: options, message: message, tone: unknown.length > 0 || options.length === 0 ? "warning" : "" };
	}

	// For everything that's selected, together. Null if "isOld" says they aren't needed any more
	async findAlternatives({ state, sentence, selection }, isOld) {
		let spent = 0;
		const steps = getAlternatives(state, sentence, selection, this.getVoices(sentence.sources), LIMIT, () => spent > LONGEST_SEARCH);
		while (!isOld()) {
			const start = performance.now();
			while (performance.now() - start < LONGEST_SLICE) {
				const { done, value } = steps.next();
				if (done) return value;
			}
			spent += performance.now() - start;
			await new Promise((resolve) => setTimeout(resolve));
		}
		return null;
	}

	useAlternative(selected, option) {
		this.stopListening();
		// Only some phonemes of a word can be selected, and the rest stay as they were
		const [index] = option.selection.keys();
		const pieces = option.chosen[index];
		const isPartial = option.selection.size === 1 && pieces.some((piece) => piece.isHeld);
		const places = isPartial ? new Set([...pieces.keys()].filter((i) => !pieces[i].isHeld)) : null;
		const words = isPartial ? new Set([index]) : selected.words;
		return this.changeSelected({ ...selected, words: words }, (state, id, old, voices) => applyAlternative(state, id, option, voices), places);
	}

	// What an alternative says, for its tooltip and screen readers: { before, pieces, after, names, length }. If it's all from one place, it's shown with the words around
	// it there. Otherwise phonemes have the word they're from
	describeOption({ runs }) {
		const names = [...new Set(runs.map(([{ recording }]) => removeExtension(this.library.getLead(recording.id).name)))];
		const seconds = runs.flat().reduce((total, { start, end }) => total + end - start, 0);
		const described = runs.map((run) => {
			const [first, last] = [run[0], run[run.length - 1]];
			const { word, sequence } = first.recording;
			const inside = word.filter((other) => other.last >= first.first && other.first <= last.last);
			const isWhole = run.every((unit) => unit.type === "word");
			const text = (inside.length > 0 ? inside : run).map(({ label }) => label).join(" ");
			const getBeside = (other, place) => inside.length > 0 && sequence[place] !== PAUSE && other ? other.label : "";
			return {
				text: text, piece: isWhole ? text : `${run.map(({ key }) => key).join(" ")} (${text})`,
				before: getBeside(word[word.indexOf(inside[0]) - 1], inside.length > 0 ? inside[0].first - 1 : 0),
				after: getBeside(word[word.indexOf(inside[inside.length - 1]) + 1], inside.length > 0 ? inside[inside.length - 1].last + 1 : 0)
			};
		});
		const isOne = described.length === 1;
		return {
			before: isOne ? described[0].before : "", pieces: isOne ? [described[0].text] : described.map(({ piece }) => piece), after: isOne ? described[0].after : "",
			names: names, length: seconds < 1 ? `${Math.round(seconds * 1000)} ms` : `${seconds.toFixed(2)} s`
		};
	}

	// Listening to a sentence would play over the timeline, or be recorded
	get canListen() {
		return !this.engine.playing && !this.studio.recording.isOn;
	}

	// Plays an alternative by itself before it's used, or anything else with { runs, fades }. It fades like it would on the timeline
	async listen(sound) {
		this.stopListening();
		if (!sound || !this.canListen) return;
		const heard = { key: getSoundKey(sound), schedule: null, start: null, length: null };
		this.heard = heard;
		const preview = this.previews.create(sound);
		if (!preview.isComplete) return;
		const problem = await preview.load();
		if (this.heard !== heard) return; // Something else was asked for while it loaded
		if (problem) {
			this.studio.files.prepare(problem); // This says why
			return;
		}
		const { context } = this.studio;
		context.resume();
		const schedule = preview.play(context, this.engine.output);
		Object.assign(heard, { schedule: schedule, start: schedule.startTime, length: preview.length });
		this.lists.forEach((list) => list.followSound());
	}

	// What can be heard from "listen" now, as { key, progress }, or null. The key is from getSoundKey, and the progress is from 0 to 1
	get playing() {
		if (!this.heard || this.heard.start === null) return null;
		const { key, start, length } = this.heard;
		const progress = (this.studio.context.currentTime - start) / length;
		return progress < 1 ? { key: key, progress: Math.max(0, progress) } : null;
	}

	stopListening() {
		if (this.heard && this.heard.schedule) this.heard.schedule.stop();
		this.heard = null;
	}

	/* Drawing alternatives */

	get lists() {
		return [this.window.list, this.panel.list];
	}

	// For when something about how clips are drawn changes, which isn't an edit
	drawAlternatives() {
		this.lists.forEach((list) => list.draw());
	}

	// The colour of the track a new sentence would go on, which might not exist yet
	getNewColor() {
		const row = this.studio.activeRow;
		const state = { nextId: 0, tracks: [...this.project.state.tracks] };
		while (state.tracks.length <= row) addTrack(state);
		return state.tracks[row].color;
	}

	// The same for what's selected
	getSelectedColor() {
		const selected = this.getSelected();
		const { clips, tracks } = this.project.state;
		const clip = selected && clips.find(({ id }) => selected.ids.has(id));
		return clip ? findById(tracks, clip.track).color : this.getNewColor();
	}
}
