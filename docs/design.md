# Phomeme design

What Phomeme is meant to become, summarised from the author's description (December 2026). Most of it isn't built yet: `AGENTS.md` covers what the code does today. Points marked **Suggestion** came from an AI and haven't been agreed.

## Goal
Phomeme is for sentence mixing and vocal parodies: cutting up recorded speech, rearranging it and tuning it so it says or sings something new. Everything tedious should be automatic, from transcription to alignment to choosing clips, so the user can focus on playing with the words.

It started as a helper for Gentle, Adobe Audition and After Effects. It should become a self-contained multitrack editor that runs in the browser and doesn't need them, while still working with all three and as much other software as possible.

`index.html` was the first prototype. `editor.html` is the second, and will eventually become the new `index.html`. Everything useful in the old page needs to exist in the editor before that happens.

## Two ways to mix
**Text to speech:** the user types a sentence, and Phomeme builds it from words and phonemes in the source recordings.

**Speech to speech:** the timing of one aligned recording is applied to clips from another, transferring the performance. The target doesn't have to be speech. It can be any timed sequence with labels, such as MIDI notes.

## Core concepts
### Labels
A label is anything that can form a sequence: words, phonemes, notes, numbers. Matching, scoring, merging and editing should work on labels in general and not assume speech.

The current code treats phonemes as children of words, which was only designed for that case and should be generalised.

**Suggestion:** use tiers, like Praat. A tier is a named sequence of `{ start, end, label }`, and a recording can have any number of them. Which phonemes belong to a word comes from their times overlapping, not from nesting. Mixing takes an ordered list of tiers to try, such as words then phonemes.

### Groups
A group is one recording and everything attached to it: the audio, its timed labels and optionally a video. It acts as a single unit. Clips in a mix are pieces of a group.

### Choosing clips
Every candidate gets a score, and the best overall score wins. The aim is for the sequence to sound as consistent and natural as possible.

`scripts/index/Triphone.js` already does this. The intended direction:
- Context is a tally: the more labels in a row that match, the better. Diphones and triphones are just runs of two and three, not special cases
- Pitch, duration and context each have a weight, so the user decides what matters most. Pitch consistency may matter more in some mixes than others
- It works the same way for any kind of label

### Changing the result
Clicking a label opens a list of the other candidates. Hovering over one plays it, clicking one swaps it in.

### Merging at a boundary
Mixes are never merged automatically. Scoring may happen to pick neighbours from the same recording, but merging is always the user's choice, one boundary at a time.

Each boundary between clips has icons to merge forward or backward. Merging extends one clip over its neighbour, using what comes next (or before) in its own recording. For example, the mix has two clips:

    HELLO MY NAME IS | JEFF

If the first recording also continues with "JEFF", merging forward replaces the second clip:

    HELLO MY NAME IS JEFF

This is only possible when the recording's next label matches the one being replaced. It applies to any kind of label.

## The editor
A multitrack audio editor with tools specific to phonetics.
- Loads audio with any supported alignment, or creates the alignment itself
- Dragging a clip's edge trims it, Ctrl+dragging the edge stretches it
- All editing is nondestructive: clips store settings, and the source audio is never changed
- Settings have "reset to defaults" buttons

### Views
- **Multitrack view:** arranges clips from any number of groups
- **Single view:** opens when a group is clicked, and shows the whole recording. It is mainly for fixing alignment mistakes by moving label boundaries. It draws the waveform, a dot on each detected pitch peak when using PSOLA, and a box around each label

### Pitch correction and stretching
By default everything keeps its original pitch. With the grains left in their original positions, PSOLA should reproduce the source exactly, which is also the first thing to test.

Tuning works like Melodyne or Auto-Tune: a piano roll shows the notes, and the user drags them to where they should land, which changes the grain spacing. Automatically smoothing the contour could be an extra option, but never the default.

PSOLA comes first. It places a mark at each pitch period, cuts a windowed grain around each mark, then overlaps the grains again at new positions.
- **Pitch:** change the spacing between grains
- **Stretch:** repeat grains to lengthen a clip, skip them to shorten it
- **Formants:** resample each grain, independently of the pitch
- **Clip joins:** when neighbouring clips crossfade, the pitch mark phase rolls from one into the next so the peaks line up, which reduces phase artifacts

The user can choose:
- **Pitch detection method**, such as YIN. This changes where the marks are placed, and can be chosen for different parts of a clip
- **Window function**, such as triangle, Hann or Hamming. This changes how grains blend

Later, add an STFT or other frequency based method. It needs good formant control: shifted voices must not sound like chipmunks.

This processing should be a standalone web library that the editor uses, not code buried in the editor.

**Suggestions:**
- Unvoiced sounds such as "s" have no pitch period. Give them evenly spaced marks and don't pitch shift them. Repeating them exactly when stretching causes a buzz, so vary or reverse alternate grains
- Divide by the summed windows when overlapping grains, so the volume stays even for any window and spacing
- Keep pitch detection separate from mark placement. Detectors like YIN give a frequency over time, and a second step then finds the actual peaks

### Alignment
Alignment can come from anywhere, including offline aligners such as Gentle or Kaldi. All that matters is getting labels with timing, in any format Phomeme can read. Gentle is the most tested, as it was the best one available when the project began.

Transcribing and aligning in the browser, perhaps with ONNX or WebAssembly, would make the process more automatic, but it is optional.

### Video
Not planned yet. A source could eventually have a video which plays in time with the sliced audio. Until then, the After Effects script rebuilds the video from an Audition session.

## Compatibility
Keep these working as options, not requirements:
- Importing Gentle alignments
- Exporting Adobe Audition sessions
- Rebuilding the video in After Effects

### Exporting to other software
The author would like to support common timeline formats where it makes sense. The order below is a **suggestion**.

Video formats place cuts on whole frames, but phonemes are short. Across both presets the median phoneme is 80 ms, and 36% last less than two frames at 30 fps. Rounding those cuts would noticeably change the mix.

So export in two parts: the finished mix as a WAV, which keeps the exact timing, and the timeline for the video, which can only cut on frames anyway.

| Format | Suggestion | Why |
|---|---|---|
| Final Cut Pro 7 XML (`xmeml`) | First | One text format for Premiere, Resolve and Audition, and After Effects on Windows through its Pro Import plug-in. |
| REAPER project (`.rpp`) | Second | Plain text with times in seconds, so every audio clip stays editable at its exact position |
| OpenTimelineIO (`.otio`) | Later | JSON. Resolve reads it, Premiere support is newer |
| EDL (CMX 3600) | Later | Simple to write, but one video track and no file paths. A fallback for software that reads nothing else |
| DAWproject | Later | Open format for audio software: zipped XML, supports seconds, fades and transposing |
| AAF | Skip | Complex binary format, hard to write in the browser |

- "XML" can mean two different formats. FCPXML, from Final Cut Pro X and later, is not the same as the older `xmeml`, which is the one Adobe software expects
- `xmeml` has a `subframeoffset`, but it only slips a clip's contents. The cuts stay on frames
- Keep one exporter per format, all reading the same clip list, so adding one doesn't affect the others
- Test every export in the real software before listing it as supported

More formats are welcome in both directions. The existing format converters were written by the author and aren't thoroughly tested, so check them against real files before relying on them.

## Current state of the editor
The author considers `editor.html` a messy prototype: too many globals, poor code quality, an ugly interface and probably plenty of glitches. Treat it as a guide to the intended features, not as code or design to imitate. The "Shake" preference can probably be removed.

## Decisions
- After Effects, Premiere and Resolve all matter for video export
- Keep `adobe/convert-audition.jsx`, the author finds it useful. It reads Audition sessions, so the `.sesx` export has to stay too. XML export is an addition, not a replacement
- No build step unless something truly needs one. Use plain JavaScript that runs as it is
- The original pitch is the default for tuning
- Merging is manual
- Alignment doesn't have to run in the browser

## Open questions
- Is the editor rebuilt from scratch, or cleaned up gradually?
- When a label boundary is corrected in the single view, do clips already placed in a mix update to match, or stay as they were?
