# Todo

Everything still to do, in one place. It combines the author's own list from December 2026 with unfinished work which was scattered around the other docs. It isn't in order of priority, and being listed here doesn't mean it should be started without being asked.

Items marked **(author)** are from the author's list, lightly tidied. The rest came from the other docs, and the indented notes from an AI. `design.md` explains how the bigger features should work, so read what it says before starting one.

Unless it says otherwise, everything is for `index.html`. Remove items when they're done there. Put new unfinished work here instead of in the other docs.

## Mixing
- [ ] Speech to speech from a timed transcript
	- `index.html` can change typed and imported sentences, but it can't copy the timing of another recording yet. `scripts/mixing/` could be reused, as it already compares different aligners
- [ ] Volume and pitch matching, and humanizing **(author)**
	- The pitch and volume weights on `old-mixer.html` have no effect. In `index.html`, pitch would be another cost in `scripts/mixing/Search.js`
- [ ] A weight for punctuation **(author)**
	- Sentences already prefer words which come before a pause where there's punctuation, but it can't be adjusted, and doesn't leave a gap
- [ ] Add reverse phonemes at some point **(author)**
	- Clips can be reversed, but mixing doesn't use it
- [ ] A way to use emphasis (the CMU dictionary uses 0 = none, 1 = most, 2 = a little) **(author)**
	- `scripts/mixing/Dictionary.js` ignores it, as transcripts don't say which vowels are stressed
- [ ] Remember corrected pronunciations
	- "Say as" only changes one word in one sentence, so a wrong guess has to be fixed every time
- [ ] Auto-completion which says whether or not a word will work **(author)**
- [ ] Try sentences with the real presets, and adjust the default costs by ear
	- They were only tested with a short transcript and made up sound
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
- [ ] Making clips which carry on from each other in one piece, with the stretch changing partway
	- Each is made separately and they fade where they meet, which nobody has listened to with a real voice
- [ ] Hearing alternatives for a sentence with the pitch, stretch and formants they'll have
- [ ] Listen to shifted clips from real recordings
	- Nobody has listened yet. Searching 9 seconds of Rosen in word-sized pieces found the same pitch as searching it whole, apart from 1 period in 432. Rougher voices could be worse
- [ ] Listen to the Tukey window, and adjust how steep it is
	- `TUKEY_FADE` in `Psola.js` was chosen without hearing it. Steeper keeps more of each period at full volume, but could buzz
- [ ] Saving pitch detection settings in presets
- [ ] Settings for how easily the detected pitch can jump or switch off
	- Only some detection methods use them, see `trackJumpCost` in `Detection.js`
- [ ] A piano roll with pitch boxes, for any tuning system
	- See "Pitch boxes" and "Tuning systems" in `design.md`. How it opens isn't decided
- [ ] An STFT or other frequency based method, after PSOLA
	- It needs good formant control: shifted voices must not sound like chipmunks
- [ ] Maybe mirroring a note around another one, as a small piano roll feature
	- From the author's `noteinversion` experiment

## Audio
- [ ] Crossfades when listening to alternatives for a sentence
	- The finished sentence fades its joins, but the previews are still cuts
- [ ] Listen to crossfades in real sentences, and adjust how long they are
	- The default is 0.03 seconds, as `fade` in `USUAL_SETTINGS` in `Sentences.js`, which was chosen without hearing it. The Sentence panel can change it
- [ ] Changing the two curves of a crossfade separately
	- See "Crossfades" in `design.md`
- [ ] Move marks towards the deepest dips, so they land on the same part of each period
	- Crossfades can't line up the peaks properly where they don't, which is about 9% of the voice. See "Where marks land in each period" in `psola.md`
- [ ] Fix the first and last two periods where a voice starts or stops suddenly
	- They can be up to 4 semitones off with any detection method, and smoothing spreads a little of that over about ten periods. See the things tried under "Finding the peaks" in `psola.md`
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
- [ ] Verify the full preset workflow with a real folder in Chrome or Edge
	- Export, upload and add the hosted preset by URL. Verify playback in the studio, a full mix in `old-mixer.html` and loading in `old-editor.html`
- [ ] Re-export and replace the hosted Rosen and Donkey Kong presets after verifying the workflow

## Tools and tests
- [ ] Make `tools/adobe/convert-audition.jsx` add markers
	- `addMarkers` is unfinished

## After it works properly
- [ ] Remove the old pages, once everything useful in them exists in `index.html`
- [ ] Maybe a Twitch or YouTube livestream where you type something and it says it in another voice, and the voices rotate every now and then **(author)**
