# Phomeme: notes for AI agents

Phomeme is a sentence mixing tool. It takes a voice recording with a phoneme-timed transcript, and rearranges its words and phonemes to say something else.

This file describes what the code does today. Read `docs/design.md` for where the project is heading before adding features or making design decisions. `docs/todo.md` lists everything still to do: put unfinished work there instead of in the other docs.

These notes are for AI tools. `README.md` is for people: don't edit it unless asked. The exception is its credits: whenever you use something from elsewhere, such as a library, data or a method, add it there. Keep this file up to date when the structure or behaviour described here changes.

## Three pages
`index.html` is the new editor, called the studio in the code, and is the main page. It is replacing the other two, which were renamed from `index.html` and `editor.html`. `index.html` can make sentences from typed text. `old-mixer.html` is still the only one which can mix from a timed transcript, so keep it working.

| | `old-mixer.html` (was `index.html`) | `old-editor.html` (was `editor.html`) | `index.html` (was `studio.html`) |
|---|---|---|---|
| What | First prototype, a form which exports an Adobe Audition session | Second prototype, a multitrack editor, unfinished | The new multitrack editor, in progress. Build new features here |
| Scripts | `scripts/index/` | `scripts/editor/` | `scripts/studio/`, as modules |
| Style | `styles/index.css` | `styles/editor.css` | `styles/theme.css` and `styles/studio.css` |

`old-mixer.html` and `old-editor.html` share no scripts, only `presets.json` and `icons/`. `index.html` only shares `presets.json` with them, and has its own icons in `icons/studio/`. Read `docs/studio.md` before changing it.

## Layout
- `index.html`, `old-mixer.html`, `old-editor.html`: must stay in the root. GitHub Pages serves `index.html` at `https://mysterypancake.github.io/Phomeme`, and the others by name under it
- FileFolders.js handles folders in Files, which sessions save. A preset is a folder with a link. Folders.js is for folders on the user's computer instead, see "Folders" in `docs/studio.md`
- FileGroups.js handles Group and Ungroup in Files. FileHistory.js is the undo for the Files panel (importing, presets, grouping, renaming, reordering and deleting), which is separate from each session's. Recordings.js resolves source files for clips. Link and Unlink in multitrack coordinate edits across separate clips using clip.link. Ungroup in multitrack (`ClipParts.js`) splits a clip into one for each of its files with clip.kind, and leaves the Files panel's group alone. Volume and pan belong to each clip. Clips have no expandable children.
- Transcript timing and text are shared across all uses of the file. Edit it in single view. Any clip with a transcript is a sentence: it's titled with its words, and double clicking the title edits them. Double clicking the title of any other clip opens its recording. Double clicking a label selects its time range. In single view, click a label to select it, F2 renames it, Delete removes it, the split tool divides it and J merges labels. `Timing.js` creates a transcript for bare audio on the first confirmed label. `Labels.js` tracks original indices for resets after structural edits. Timing.js updates open file tabs, stretches clips to fit in every session with ClipTiming.js, and marks affected sessions unsaved. Version 0 needs no compatibility code for earlier session formats
- `scripts/studio/Flac.js`: the FLAC encoder for exporting audio, run by `FlacWorker.js`. See "Exporting audio" in `docs/studio.md`
- `scripts/studio/BrowserEncoder.js`: exports Opus and M4A with the browser's encoders and `mediabunny.js`. What works depends on the browser and computer
- `scripts/studio/SessionExport.js`: exports sessions for other software, with its window in `SessionExportWindow.js`. `Audition.js` and `Reaper.js` only write the formats. Their numbers were measured in Audition and REAPER, so read "Exporting sessions" and the sections after it in `docs/studio.md` before changing them
- `scripts/studio/WavReader.js`: reads WAV chunks and Microsoft ADPCM. WAVs from Source engine games have a FacePoser transcript inside (`VDAT`), which importing lists beside the audio. See "FacePoser" in `docs/studio.md`
- `scripts/mixing/` and `data/mixing/`: chooses recordings for typed sentences, for `index.html`. `scripts/studio/Sentences.js`, `Mixing.js`, `SentenceWindow.js`, `SentencePanel.js`, `SentenceMaker.js`, `SentenceSettings.js`, `PhonemePanel.js`, `PackMenu.js` and `AlternativeList.js` use it. Everything shares the pack for new sentences, `mixing.picked`. `ClipStrip.js` draws alternatives as clips, from `Snippets.js`. `Previews.js` makes them small sessions, so they play and look the same as on the timeline, with crossfades. It and `TimelineView.js` share `ClipDrawing.js`, which draws every clip. The settings controls in `SentenceSettings.js` and the typing in `SentenceMaker.js` are shared by everything which makes a sentence. Sentences stay editable forever, see "Sentences" in `docs/studio.md`. Cutting a sentence splits it into several with `splitAt`, and joining them combines them. Edits which only split clips to change part of one should use `splitClips`
- `scripts/studio/VideoPanel.js`: the optional Video panel follows the playhead. It shows the pictures of several tracks in a grid, each in a `VideoCell.js`. `FrameCache.js` and `VideoReader.js` decode them before they're needed, and a video element plays anything they can't read. Video stays muted because the audio engine plays sound separately. Images are clips too, which can be any length, and `Image.js` reads them. Their clips show them, and `SinglePicture.js` shows videos and images without sound in single view. See "Images" in `docs/studio.md`
- `scripts/studio/Spinners.js`: wheels over the timeline and piano roll while something loads. Anything new which makes the user wait for an unknown time needs one, see "Spinners" in `docs/studio.md`
- `scripts/studio/Remembered.js`: keeps the fades and runs of a finished session state until its next change. Anything which changes one in place has to call `stopRemembering`. See "Changing it" in `docs/studio.md`
- `scripts/studio/MemoryUse.js`: the memory use in the bottom right, which adds up everything big the editor keeps. Add any new cache to it, see "Memory" in `docs/studio.md`
- `scripts/lib/`: vendored libraries, don't edit. `midi.js` and `tonal.js` aren't loaded by any page. The studio's MP3 export worker loads `lamejs.js`, and `VideoReader.js` and `BrowserEncoder.js` load `mediabunny.js`. Keep its licence beside it
- `styles/theme.css`: the look of the new pages, shared by `index.html` and the test pages
- `scripts/studio/UiScale.js`: View > UI scale sizes the whole editor. Use `uiX`, `uiY` and `uiBounds` for mouse and element positions in layout pixels, and `pixelRatio()` for canvas resolution
- `scripts/audio/Resample.js`: interpolation and sample rate conversion shared by the studio audio exporter and PSOLA
- `scripts/audio/Spectrum.js`: draws spectrograms, for `scripts/studio/Spectrogram.js`. Single view has one below the waveform
- `LICENSE`: GPL v3. It was MIT until January 2027, and the author changed it to use code from Praat, which is GPL v3 or later. `scripts/psola/Praat.js` is translated from Praat, so keep the notice at the top of it. Code under licences which don't allow GPL v3 can't be added
- `scripts/psola/`: pitch, stretch and formant shifting library. `scripts/studio/VoiceWorker.js` runs it in a worker, for `Shifter.js`, which makes the sound of clips whose pitch, length or formants were changed, and `PitchLines.js`, which finds the peaks and pitch to draw. `Shifter.js` renders consecutive parts of a recording with matching sound settings together even when the stretch changes. Pitch detection settings belong to recordings, see "Peaks, pitch lines and detection" in `docs/studio.md`. Read `docs/psola.md` before changing it
- `scripts/studio/PianoRoll.js`: the dockable Piano panel below Timeline with its header hidden by default (Window > Show piano header), which shows the notes of the selected clips, with the others as ghosts. A selected range of time is used instead if there is one, and with neither it's every note of the track. `Notes.js` divides the pitch into notes and uses burst times from `VoiceRegions.js` to keep sounds like a T with the following vowel. `noteSpan` includes their striped unpitched ends for timing, selection, copying and deletion. The pitch uses only the original note bounds, or the part of them its clip plays, see `getInsidePitch` in `PianoRoll.js`. `NoteEdges.family` follows attached sections across joined clips and `clip.soundEdges` stores timing corrections made with the slip tool. `NoteEditing.js` selects them, moves, splits, joins and deletes them, and has the pitch drift tool. `Glides.js` has the pitch glide tool, which changes how long the pitch takes between notes, and how long crossfades are. `Tunings.js` has the pitches of its rows, which don't have to be semitones, and reads Scala files. See "Piano roll" in `docs/studio.md`
- `scripts/studio/NoteEdges.js`: dragging the start and end of notes, which changes their clips. `NoteTiming.js` does the edits. See "Timing of notes" in `docs/studio.md`. `NoteSlides.js` is for the slip tool, which gives what crosses the edge the pitch of the note it joins. `NoteEdges.js` follows joined cuts through unpitched clips from the same recording during a slip
- `scripts/studio/SplitTool.js`: the split tool, which splits clips and notes inside them and toggles timing joins at their edges. See "Split tool" in `docs/studio.md`
- `scripts/studio/NotePreview.js`: plays the note being held on the piano roll, with `GrainWorklet.js` and `scripts/psola/GrainLoop.js`. See "Hearing notes" in `docs/studio.md`
- `scripts/studio/PianoKeys.js`: plays a sine wave while a key beside the piano roll is held. See "Hearing notes" in `docs/studio.md`
- `scripts/studio/Neighbours.js`: any clips which touch on a track can be joined. Those which overlap can too, which trims them to touch and keeps the crossfade. Shift+drag stretches both sides only at dotted lines. `ClipJoins.js` keeps manual joins and separations paired on clip ends. `carriesOn` still decides whether a dotted line can merge into one clip. See "Neighbouring clips" in `docs/studio.md`
- `scripts/studio/Sections.js`: dragging an end of the selected time trims everything in it, or stretches it with Shift, as if it was one big clip. `NoteEdges.js` uses it too, for the outer edges of several selected notes. See "Sections" in `docs/studio.md`
- `scripts/studio/Together.js`: dragging the outer edges of several selected clips trims or stretches them as one big clip, and other edges only change their own clip. With Edit every edge on, any edge changes the same end of every selected clip. The piano roll follows the same rule, in `NoteEdges.js`. See "Edges of several clips" in `docs/studio.md`
- `overwriteClips` in `scripts/studio/Clips.js`: with Overwrite on, clips cut away what they land on instead of overlapping it. Any new edit which can put clips on top of others should call `editing.overwrite`. See "Overwriting" in `docs/studio.md`
- `scripts/studio/Crossfades.js`: clips which overlap on a track fade into each other, with `scripts/psola/Joins.js` lining up their peaks. So do clips which touch in a sentence, and single clips can fade in and out. The ends of every clip also get a tiny hidden fade, so they don't pop. See "Crossfades" and "Softened ends" in `docs/studio.md`
- `presets.json`: list of hosted voices, see below
- `tools/lookup/lookup.json`: maps aligner-specific phoneme symbols to general ones. Loaded by `old-mixer.html`. Generated from the text files beside it by `tools/generate-lookup.js`
- `tools/lookup/phone-dictionary.txt`: loaded by `old-mixer.html`. 3.4 MB, one `word PHONE PHONE...` per line. Search it, don't read it whole
- `tools/adobe/`: ExtendScript (ES3) run inside After Effects. `convert-audition.jsx` is also a download on `old-mixer.html`
- `tests/psola/`: test page for the PSOLA library, with automatic checks
- `tests/studio/`: automatic checks for the new editor, with a file for each area. `PageChecks.js` uses the real page with the mouse and keyboard, so add anything fundamental there. See "Checks" in `docs/studio.md`
- `tests/video/`: measures how often the Video panel shows the right picture during fast cuts, with and without decoding ahead
- `tests/guesser/`: measures how often words missing from the dictionary are guessed correctly. Run `python tools/train-guesser.py --hide 20 tests/tmpref` first
- `tools/train-guesser.py`: makes `data/mixing/spelling.txt`, which is 2 MB. Don't read it whole
- `tests/formats/`: example alignment files. Read `docs/test-files.md` before relying on them
- The rest of `tools/`: standalone development scripts, not used by the apps. `detect-pitch.js` needs `npm install --no-save wav-decoder`, and expects `inputmusic.wav` and `outputmusic.wav` in the current folder

## Running
- Serve the root over HTTP. `run.bat` on Windows and `sh run.sh` on Mac and Linux do this with Python, at `http://localhost:8000`, and open the browser. Opening the files directly stops them loading JSON and text files
- There is no build step or linter. Check changes by using the page in a browser. Only the PSOLA library and the new editor have automatic checks, at `tests/psola/` and `tests/studio/`

There is no `package.json`. The pages use plain script tags, not npm packages. There used to be an Electron desktop app which only opened `old-editor.html`, but the author removed it.

## How old-mixer.html works
Scripts are plain globals loaded in order by `<script>` tags, with no modules.

1. `Main.js` reads the form and fills `inputData` (source) and `outputData` (destination). Each is `{ data, type, file }`
2. `Convert.js` turns either one into `{ words, phones }`. For timed transcripts these are **Maps** of label to an array of entries, so use `.get(label)`, not `[label]`. For typed text they are arrays
3. `TextToSpeech.js` is used if the destination is typed text, `SpeechToSpeech.js` if it is a timed transcript. Both try whole words first, then fall back to phonemes
4. `Triphone.js` ranks the candidates for one label, see below
5. `AuditionSession.js` collects the clips. Both mixers return the session object: `.compile()` gives the `.sesx` XML, `.files` lists the audio used

Entries have `start`, `end`, `dur`, `label`, `prev`, `next` and `file`. Times are in seconds. `file` is the audio filename written to the session.

Audio without a transcript is sent to the public Gentle demo server (`gentle-demo.lowerquality.com`) for alignment.

### Scoring
`Triphone.js` is called once per target label, with every source entry that has the same label. The mixers use the first result.

1. It counts how many labels in a row match before and after the candidate (`prevTotal`, `nextTotal`), up to `contextDepth`. Both sequences ending together also counts as a match
2. Candidates which match on both sides beat those which match on one, which beat the rest. The "Match at least one forward/backward" options control this. It comes before any weights
3. Within the best of those groups, it sorts by `method * methodWeight + context * contextWeight`. `method` is the chosen sort (duration or start time), and `context` is the total run length. Both are normalized

Words and phonemes use the same code but are scored separately. Phoneme runs stop at word boundaries unless "Ignore word gaps" is on. Each label is chosen independently, so nothing scores how well two chosen clips join.

### Formats
`Convert.js` contains the format converters. None have automated tests, and only Gentle has been used much.

| Format | Can be uploaded on `old-mixer.html` |
|---|---|
| Gentle JSON | Yes |
| Praat TextGrid (WebMAUS) | Yes |
| Typed text or `.txt` | Yes, as the destination |
| FacePoser VDAT, WAV cue markers, MIDI | No. The converters work, but nothing on the page passes them the parsed data they need. See `docs/old-experiments.md`. `index.html` has its own VDAT reader |

The pitch and volume weights and "Match punctuation" are on the page but have no effect yet.

## Presets
Voices live in separate repos because the audio is large (Rosen is about 680 MB). Don't copy them here or add them as submodules.
- https://github.com/MysteryPancake/Phomeme-Rosen
- https://github.com/MysteryPancake/Phomeme-Kong

`presets.json` links to each repo's `index.json`, an array of `{ name, audio, transcript, video }` URLs (`video` is optional). `index.html` also accepts more, and lets users add their own presets, see `docs/studio.md`. Transcripts are Gentle JSON. To add a voice, export it with "Export preset..." in `index.html`, host that folder and add an entry to `presets.json`. Exported indexes are `{ name, author, description, recordings }` with relative links, which all three pages can read.

`old-mixer.html` loads every transcript of a preset as one source of type `multiple`, and lists the audio files the mix used.

## Old editor status
`docs/editor-notes.md` covers how the editor works, its shortcuts, known bugs and performance.

Parts of `scripts/editor/Editor.js` are placeholders:
- Presets download and appear in the sidebar, but their audio and transcripts are discarded
- Clips can't be stretched: `Clip.scale` exists but nothing sets it
- Submitting a transcript only moves to the next step, nothing is aligned
- Opening a `.phome` session only logs the file. Save, Undo, Redo and WebMAUS have no handler
- No sentence mixing: the matching code only exists in `scripts/index/`

## Enter and Escape
In `index.html`, Enter should confirm and Escape should cancel or close, in every window, menu and text box where that makes sense. Check both when adding one. See "Enter and Escape" in `docs/studio.md`.

## Closing windows
In `index.html`, every window with a dark background behind it must be dismissed by clicking that background, the same as its X and Escape. `addCloseButton` in `scripts/studio/Page.js` does this, so call it for every new `dialog`. See "Closing windows" in `docs/studio.md`.

## Greying things out
In `index.html`, grey out controls while they can't do anything, such as the sentence settings without any recordings. Leave on whatever could fix that. See "Greying things out" in `docs/studio.md`.

## Changing several things at once
In `index.html`, when several selected things have different values, dragging, scrolling or the arrow keys must change them all by the same amount. Typing, resetting or choosing makes them the same. Follow this for anything new which changes what's selected. See "Changing several things at once" in `docs/design.md` and `docs/studio.md`.

## Style
The existing code uses tabs, double quotes, semicolons, `function` callbacks, no frameworks. Prefer no build step. Browser scripts are named in PascalCase, everything else in kebab-case.
