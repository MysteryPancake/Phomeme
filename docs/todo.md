# Todo

Everything still to do, in one place. It combines the author's own list from December 2026 with unfinished work which was scattered around the other docs. It isn't in order of priority, and being listed here doesn't mean it should be started without being asked.

Items marked **(author)** are from the author's list, lightly tidied. The rest came from the other docs, and the indented notes from an AI. `design.md` explains how the bigger features should work, so read what it says before starting one.

Unless it says otherwise, everything is for `index.html`. Remove items when they're done there. Put new unfinished work here instead of in the other docs.

## Mixing
- [ ] Text to speech from a typed sentence
	- Build a sequence of editable timeline clips from the source recordings. Try whole words first, then phonemes. See "Two ways to mix" and "Choosing clips" in `design.md`
- [ ] Speech to speech from a timed transcript
	- Only `old-mixer.html` can mix so far. Comparing different aligners needs `tools/lookup/lookup.json`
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
- [ ] Adding and deleting labels
	- Only their timing and text can be changed so far
- [ ] Changing the text of labels in the multitrack
	- Only single view can, as the author asked to leave the multitrack for later. It has to be part of the session's undo, but transcripts aren't in its state
- [ ] Track folders, which speech to speech needs
	- See "Tracks" in `design.md`
- [ ] Panels which float outside the window
- [ ] Shortcuts with Alt and a letter on a Mac
	- Option types a symbol there, so `readKeys` doesn't recognise Alt+N or Alt+W

## Pitch and stretching
- [ ] Pitch modification **(author)**
	- The library in `scripts/psola/` does this, but the studio does not use it yet. See `psola.md`
- [ ] Stretching clips by Shift+dragging their edges
	- Shift-dragging a word boundary changes transcript timing only. Audio clips should also stretch to fit when a label's timing is corrected, see "Correcting a boundary" in `design.md`
- [ ] Stretching clips to match when the tempo changes **(author)**
	- `setTempo` in `Clips.js` keeps them on their beat, but their lengths stay the same. Speeding up can make them overlap, and slowing down leaves gaps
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
	- See "Crossfades" in `design.md`. The PSOLA library also can't line up the peaks of two clips yet
- [ ] Automatic click and pop removal **(author)**
- [ ] Audio effects such as normalization or silence removal **(author)**

## Microphone and alignment
- [ ] Automatically transcribe speech using the speech API and show interim results in grey **(author)**
	- The old pages use speech recognition. The studio currently records audio only
- [ ] A way to set the audio transcription microphone **(author)**
- [ ] Creating an alignment for audio which has no transcript
	- `old-mixer.html` sends it to the Gentle demo server. Doing it in the browser is optional. See "Alignment" in `design.md`

## Importing and exporting
- [ ] Adobe Audition export
	- `old-mixer.html` has this, and it has to stay available
- [ ] Maybe a Final Cut type XML export option **(author)**
	- See "Exporting to other software" in `design.md`, which also suggests REAPER and other formats
- [ ] MIDI parsing **(author)**
	- `scripts/index/Convert.js` has a converter, but no page passes it anything. See `old-experiments.md` for what it gets wrong, such as drums
- [ ] Make fast video cuts exact. Browser seeking can be too slow for individual phonemes, particularly with online videos and reversed clips
- [ ] Verify the full preset workflow with a real folder in Chrome or Edge
	- Export, upload and add the hosted preset by URL. Verify playback in the studio, a full mix in `old-mixer.html` and loading in `old-editor.html`
- [ ] Re-export and replace the hosted Rosen and Donkey Kong presets after verifying the workflow

## Tools and tests
- [ ] Make `tools/adobe/convert-audition.jsx` add markers
	- `addMarkers` is unfinished

## After it works properly
- [ ] Remove the old pages, once everything useful in them exists in `index.html`
- [ ] Maybe a Twitch or YouTube livestream where you type something and it says it in another voice, and the voices rotate every now and then **(author)**
