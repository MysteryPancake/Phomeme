# Phomeme: notes for AI agents

Phomeme is a sentence mixing tool. It takes a voice recording with a phoneme-timed transcript, and rearranges its words and phonemes to say something else.

This file describes what the code does today. Read `docs/design.md` for where the project is heading before adding features or making design decisions.

These notes are for AI tools. `README.md` is for people: don't edit it unless asked. Keep this file up to date when the structure or behaviour described here changes.

## Two prototypes
`editor.html` is intended to replace `index.html` eventually. Until then `index.html` is the only one which can mix, so keep it working.

| | `index.html` | `editor.html` |
|---|---|---|
| What | First prototype, a form which exports an Adobe Audition session | Second prototype, a multitrack editor, unfinished |
| Scripts | `scripts/index/` | `scripts/editor/` |
| Style | `styles/index.css` | `styles/editor.css` |
| Desktop app | Not used | Loaded by `electron/main.js` |

They share no scripts, only `data/presets.json` and `icons/`.

## Layout
- `index.html`, `editor.html`: must stay in the root, GitHub Pages serves them at `https://mysterypancake.github.io/Phomeme`
- `electron/main.js`: desktop entry point. `loadFile` paths are relative to the root, not to `electron/`
- `scripts/lib/`: vendored libraries, don't edit. `midi.js` and `tonal.js` aren't loaded by any page
- `scripts/psola/`: pitch, stretch and formant shifting library, not used by either page yet. Read `docs/psola.md` before changing it
- `data/lookup.json`: maps aligner-specific phoneme symbols to general ones. Generated from `tools/lookup/*.txt`
- `data/phone-dictionary.txt`: 3.4 MB, one `word PHONE PHONE...` per line. Search it, don't read it whole
- `data/presets.json`: list of hosted voices, see below
- `adobe/`: ExtendScript (ES3) run inside After Effects. `convert-audition.jsx` is also a download on `index.html`
- `tests/psola/`: test page for the PSOLA library, with automatic checks
- `tests/formats/`: example alignment files. Read `docs/test-files.md` before relying on them
- `tools/`: standalone development scripts, not used by the apps

## Running
- Web: serve the root over HTTP, for example `python -m http.server`. Opening the files directly breaks loading from `data/`
- Desktop: `npm install`, then `npm start`
- There is no build step or linter. Check changes by using the page in a browser. Only the PSOLA library has automatic checks

`package.json` in the root is the only one. Don't add others in subfolders. The pages use plain script tags, not npm packages.

## How index.html works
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

| Format | Can be uploaded on `index.html` |
|---|---|
| Gentle JSON | Yes |
| Praat TextGrid (WebMAUS) | Yes |
| Typed text or `.txt` | Yes, as the destination |
| FacePoser VDAT, WAV cue markers, MIDI | No. The converters work, but nothing on the page passes them the parsed data they need. See `docs/old-experiments.md` |

The pitch and volume weights and "Match punctuation" are on the page but have no effect yet.

## Presets
Voices live in separate repos because the audio is large (Rosen is about 680 MB). Don't copy them here or add them as submodules.
- https://github.com/MysteryPancake/Phomeme-Rosen
- https://github.com/MysteryPancake/Phomeme-Kong

`data/presets.json` links to each repo's `index.json`, an array of `{ name, audio, transcript, video }` URLs (`video` is optional). Transcripts are Gentle JSON. To add a voice, host a repo with an `index.json` and add an entry to `data/presets.json`.

`index.html` loads every transcript of a preset as one source of type `multiple`, and lists the audio files the mix used.

## Editor status
`docs/editor-notes.md` covers how the editor works, its shortcuts, known bugs and performance.

Parts of `scripts/editor/Editor.js` are placeholders:
- Presets download and appear in the sidebar, but their audio and transcripts are discarded
- Clips can't be stretched: `Clip.scale` exists but nothing sets it
- Submitting a transcript only moves to the next step, nothing is aligned
- Opening a `.phomeme` session only logs the file. Save, Undo, Redo and WebMAUS have no handler
- No sentence mixing: the matching code only exists in `scripts/index/`

## Known problems
- `tools/server.command` and `tools/tts.command` point to an old `Desktop/PHOMEME` folder
- `tools/create-index.js` expects a `PRESETS` folder which isn't in this repo
- `tools/detect-pitch.js` expects `inputmusic.wav` and `outputmusic.wav` in the current folder

## Style
The existing code uses tabs, double quotes, semicolons, `function` callbacks, no frameworks. Prefer no build step. Browser scripts are named in PascalCase, everything else in kebab-case.
