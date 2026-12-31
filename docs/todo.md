# Todo

Everything still to do, in one place. It combines the author's own list from December 2026 with unfinished work which was scattered around the other docs. It isn't in order of priority, and being listed here doesn't mean it should be started without being asked.

Items marked **(author)** are from the author's list, lightly tidied. The rest came from the other docs, and the indented notes from an AI. `design.md` explains how the bigger features should work, so read what it says before starting one.

Unless it says otherwise, everything is for `index.html`. Tick items off when they're done there. Put new unfinished work here instead of in the other docs.

## Mixing
- [ ] Text to speech and speech to speech
	- Only `old-mixer.html` can mix. See "Two ways to mix" and "Choosing clips" in `design.md`. Comparing different aligners needs `tools/lookup/lookup.json`
- [ ] Volume and pitch matching, and humanizing **(author)**
	- The pitch and volume weights on `old-mixer.html` have no effect
- [ ] Fix punctuation matching so it actually works again **(author)**
	- "Match punctuation" on `old-mixer.html` has no effect, as its code in `scripts/index/Convert.js` is commented out
- [ ] Add reverse phonemes at some point **(author)**
	- Clips can be reversed, but mixing doesn't use it
- [ ] Combine multiple inputs, for combined transcripts **(author)**
	- `old-mixer.html` already does this for presets, with the `multiple` source type
- [ ] A way to use emphasis (the CMU dictionary uses 0 = none, 1 = most, 2 = a little) **(author)**
- [ ] Convert numbers to words **(author)**
- [ ] Phone alternatives, to avoid words which are out of vocabulary (OOV) **(author)**
- [ ] Auto-completion which says whether or not a word will work **(author)**
- [ ] An editor for the resulting speech, with options to disable diphones and triphones, change similar settings, and add and delete things **(author)**
	- `index.html` is meant to become this. `design.md` treats diphones and triphones as runs of matching labels, not special cases
- [ ] Clicking a label in the result to hear and choose other candidates
	- See "Changing the result" in `design.md`
- [ ] Merging a clip over its neighbour
	- See "Merging at a boundary" in `design.md`

## Editing
- [ ] Renaming, adding and deleting labels
	- Only their timing can be changed so far
- [ ] Track folders, which speech to speech needs
	- See "Tracks" in `design.md`
- [ ] Panels which float outside the window

## Pitch and stretching
- [ ] Pitch modification **(author)**
	- The library in `scripts/psola/` does this, but no page uses it yet. See `psola.md`
- [ ] Stretching clips by Ctrl+dragging their edges
	- The library does this too. Clips should also stretch to fit when a label's timing is corrected, see "Correcting a boundary" in `design.md`
- [ ] Formant shifting, and settings for pitch detection, window function and interpolation
	- See "Pitch correction and stretching" in `design.md`
- [ ] A piano roll with pitch boxes, for any tuning system
	- See "Pitch boxes" and "Tuning systems" in `design.md`. How it opens isn't decided
- [ ] An STFT or other frequency based method, after PSOLA
	- It needs good formant control: shifted voices must not sound like chipmunks
- [ ] Run the PSOLA library in a worker
	- Analysing 40 seconds takes about 1.5 seconds, so long recordings will briefly freeze the page
- [ ] Maybe mirroring a note around another one, as a small piano roll feature
	- From the author's `noteinversion` experiment

## Audio
- [ ] Crossfading **(author)**
	- See "Crossfades" and "Clip joins" in `design.md`. The PSOLA library also can't line up the peaks of two clips yet
- [ ] Automatic click and pop removal **(author)**
- [ ] Audio effects such as normalization or silence removal **(author)**

## Microphone and alignment
- [x] Microphone input and output, with automatic transcription using the speech API, and grey text for bits of speech which are still processing **(author)**
	- Done on the old pages. `index.html` can record, but doesn't transcribe
- [x] A way to set the recording microphone **(author)**
- [ ] A way to set the audio transcription microphone **(author)**
- [ ] Creating an alignment for audio which has no transcript
	- `old-mixer.html` sends it to the Gentle demo server. Doing it in the browser is optional, see "Alignment" in `design.md`

## Importing and exporting
- [ ] WAV and MP3 export, and playing the results **(author)**
	- The timeline plays, but can't be exported. `Engine.scheduleClips` and `Wav.js` were written with this in mind
- [ ] Adobe Audition export
	- `old-mixer.html` has this, and it has to stay available
- [ ] Maybe a Final Cut type XML export option **(author)**
	- See "Exporting to other software" in `design.md`, which also suggests REAPER and other formats
- [ ] MIDI parsing **(author)**
	- `scripts/index/Convert.js` has a converter, but no page passes it anything. See `old-experiments.md` for what it gets wrong, such as drums
- [x] Loading videos, and linking them like audio and transcripts
	- See "Videos" in `studio.md`
- [ ] Video playing, in its own panel **(author)**
	- See "Video" in `design.md`
	- **Suggestion:** begin with a muted video which follows the playhead, and only later make fast cuts exact, as seeking a video may be too slow for phonemes. Where videos overlap, show the highest track's
- [x] Making presets in the main window, by exporting recordings from the Files panel **(author)**
	- It asks for the preset's details, then writes the audio, transcripts and an `index.json` to a folder. Opening a preset and exporting it again is how the author wants to replace Rosen and Donkey Kong
	- It mustn't lose the links to videos. `old-mixer.html` only reads plain lists with full links, and Gentle transcripts
	- The library doesn't keep the original transcript files, so they have to be written again, including any corrected timing

## Tools and tests
- [ ] Remove `tools/create-index.js`, once presets can be made in the main window
	- It's broken: it expects a `PRESETS` folder which isn't in this repo, and only makes links for Rosen
- [ ] Make `tools/adobe/convert-audition.jsx` add markers
	- `addMarkers` is unfinished
- [ ] Test TextGrids in unusual layouts which contain a few real labels
	- The `empty-*` files in `tests/formats/` have none, so they can't prove a parser works

## After it works properly
- [ ] Remove the old pages, once everything useful in them exists in `index.html`
- [ ] Maybe a Twitch or YouTube livestream where you type something and it says it in another voice, and the voices rotate every now and then **(author)**
