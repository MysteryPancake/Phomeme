# Phomeme design

What Phomeme is meant to become, summarised from the author's description (December 2026). Most of it isn't built yet: `AGENTS.md` covers what the code does today. Points marked **Suggestion** came from an AI and haven't been agreed.

## Goal
Phomeme is for sentence mixing and vocal parodies: cutting up recorded speech, rearranging it and tuning it so it says or sings something new. Everything tedious should be automatic, from transcription to alignment to choosing clips, so the user can focus on playing with the words.

It started as a helper for Gentle, Adobe Audition and After Effects. It should become a self-contained multitrack editor that runs in the browser and doesn't need them, while still working with all three and as much other software as possible.

`index.html` was the first prototype. `editor.html` is the second, and showed what the editor could be. `studio.html` is the rewrite of it, and will eventually become the new `index.html`. Everything useful in the old pages needs to exist there before that happens.

## Two ways to mix
**Text to speech:** the user types a sentence, and Phomeme builds it from words and phonemes in the source recordings.

**Speech to speech:** the timing of one aligned recording is applied to clips from another, transferring the performance. The target doesn't have to be speech. It can be any timed sequence with labels, such as MIDI notes.

## Core concepts
### Labels
A label is anything that can form a sequence: words, phonemes, notes, numbers. Matching, scoring, merging and editing should work on labels in general and not assume speech.

The current code treats phonemes as children of words, which was only designed for that case and should be generalised.

**Suggestion**, which `studio.html` now uses: tiers, like Praat. A tier is a named sequence of `{ start, end, label }`, and a recording can have any number of them. Which phonemes belong to a word comes from their times overlapping, not from nesting. Mixing takes an ordered list of tiers to try, such as words then phonemes.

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
- Processing is optional and layered: pitch correction, stretching, alignment to labels and so on are each switched on separately. Most are off unless they make sense for the task. A clip with nothing switched on plays the original audio untouched
- It opens into an empty session for now. The old "Step 1, Step 2" screens may be reconsidered later

### Look
It should feel similar to Adobe Audition and FL Studio: a dark interface which emphasises what's important. The author's preferences:
- Flat, closer to FL Studio than Ableton, whose interface the author dislikes. Avoid borders where possible
- Text around 13 pixels, as in `tests/psola/`. Larger text was tried, and the author preferred this
- Don't copy the style of the old pages, which the author finds ugly, especially the fonts

`styles/theme.css` is a first attempt at this, made by an AI. The author thinks it looks okay, but hasn't settled on it:
- Areas are separated by tone and space instead of lines
- The interface is grey, so colour always means something. Each track has its own colour, used for its header, waveform and pitch
- Orange means active or changed from the default, such as a moved slider, the playhead or a selection that limits the settings
- Files are on the left, clip settings on the right, menus along the top, messages along the bottom, and the tracks fill the rest
- Uses the system font, so nothing has to be downloaded

Preferences from later feedback, mostly comparing it to Audition and the old editor:
- The menus along the top are plain words such as File and Edit, not buttons
- Playback and zoom are icons, not buttons with text. They're at the top beside the menus: playback, then zoom, then the time. "Add track" and "Snap" are above the track names
- Actions in panels are icons above the content, not buttons with text
- Panel tabs are the same shade as the panel. Only an underline and brighter text show which is open
- Items in a list need to look like distinct things: a divider, an icon and some information in columns

### Panels and controls
- Separate things belong in separate panels, such as files and clip settings. Panels can be dragged, docked and reorganised, with a Window menu to open and close them
- Files are on the left and clip settings on the right
- Don't fill empty panels with instructions such as "Import some audio to begin"
- Don't explain what people already expect, such as "Undo brings everything back". Tooltips only name the thing, and messages only say what happened
- Shortcuts should work while things are being dragged, such as splitting repeatedly while moving a clip or the playhead, unless that would break something
- Keyboard shortcuts are configurable, in a preferences window instead of a panel of text
- Right clicking matters. Everything which can be selected should have its own menu, and the browser's menu shouldn't appear
- Don't put delete buttons beside things, they're too easy to click by accident. Deleting is right click or select, then Delete
- Lists should allow box selection. The timeline selects ranges instead
- The list of files is shared by every session, like the old editor and Audition. Sessions are listed in it beside the audio, and only use files from it. Several can be open, as tabs inside the timeline and not across the whole window
- Session files are plain JSON which refers to audio, not a container for it. Opening one warns about missing files. Locating one of them should find as many of the others as possible, by looking in the same folder and similar ones
- No import button in the Files panel, the author finds it ugly. The menus and dropping files are enough
- The author asked for file durations not to be listed, even though Audition does
- Tracks are reordered by dragging their left side
- Volume and panning look like Audacity 4's: a pan dial, then a volume slider. On tracks, mute and solo are above them beside the name, and the meter is below, with enough room that nothing looks cramped. Tracks and clips share the same controls. The values only appear while changing them
- Holding Ctrl while dragging makes fine changes, for every slider, dial and number. New ones should do the same
- Each track has a level meter with a scale and its peak, to see how much headroom is left. The one in the top bar is for everything together, and is only the coloured bars
- Don't add buttons to panels for things which already have shortcuts, such as splitting and deleting clips

### Playback
The playhead can be moved, and playback starts from it. It plays even when there are no clips. The time display can be edited by typing.

- Dragging a clip's name moves it, and only clicking the name selects it. A range highlights the clips it goes over, as box selection did. Dragging a word or phoneme cuts it out of its clip and moves it in the same way. Dragging anywhere else on the tracks selects a range of time, across as many tracks as it's dragged over, including the blank space below them. Double clicking below a clip's name selects its whole length. Pasting goes on the selected track, or adds tracks if blank space below them was clicked, and so does recording. When pasting, clips from several tracks keep their arrangement downwards from there. This replaced box selection. Delete removes that part of the clips without losing any audio, and Cut and Copy work on it too. Nothing else moves: the author decided against shifting later clips back. The ripple versions of delete, cut, paste, duplicate and trim do that instead, with Ctrl added to the usual keys. This replaced Ctrl+drag on the ruler. Over the tracks, Ctrl+drag on a clip's edges is for stretching. Playing starts at the beginning of the range and stops at its end. The loop button repeats the range, or everything if there isn't one
- Clicking the space between clips selects it as a box, and deleting it closes the gap, like Premiere Pro. The box should be more subtle than Premiere's

### Navigating the timeline
- Keeping the playhead centred while playing is an option. Without it, the view turns a page at a time
- Zooming out stops once the whole timeline fits. It should never show empty space past the end
- New projects start with one track
- Dragging a file, clip or track into the blank space below the tracks adds as many as it takes to reach the mouse. A dragged track goes below the new ones
- The mouse's shape should show what it can do: an open hand over anything which can be moved, a closed one while moving it, arrows over edges, and the text cursor over the ruler and where a range can be selected (the author finds the crosshair ugly)
- Importing from the timeline's right click menu puts the file where the click was
- Clips can be dragged to begin before 0:00. That part is hidden and silent, but not lost
- The grid is always visible, even with no tracks or clips, like FL Studio
- In the multitrack view, the timeline gets longer to fit the clips, but never shorter by itself, even after a drag ends. Dragging a clip before 0:00 used to shrink the view each time, which the author disliked. "Fit to window" removes the extra space
- A bar along the top shows a small picture of every track's clips, like the old editor and FL Studio, with a box around what's visible. Drag the box to scroll, or its ends to zoom. It fills the width of the panel, including above the track names. `scripts/studio/Overview.js` does this

### Tracks
**Generated clips** go on one track, so neighbours can crossfade and merge.

**Speech to speech** shows a track split in two, so the user can see whether the sources line up with the target and adjust either one:

    -----------------
    source clips
    target clips
    -----------------

The target half is a visual guide, not a regular track. Trimming would probably edit both halves together. The details still need working out.

**Recording** has a switch for playing the other tracks at the same time, and a choice of input device.

### Crossfades
Not being built yet. They should display like FL Studio and Ableton: the fade curves are drawn over the clips, mirrored above and below the middle, so they form an outline around the waveform. Where two clips overlap, one curve closes as the other opens, making an X. The waveform is drawn with the fade applied, so it visibly shrinks.

The user could adjust a crossfade by editing the shape of its curve. How that works isn't decided.

How the sound is joined is covered under "Clip joins" below.

**Suggestions:**
- Drag the ends of a curve to change the fade's length, and its middle to change its shape. Double click to reset it
- Editing one side changes the other to match by default, so the volume stays even. Allow separating them
- The matching shape depends on the sound. Where the peaks line up, the two volumes should add up to 100%. Noise such as "s" doesn't line up, so that would dip in the middle, and it needs a fade which keeps the power even instead
- Use the same curves for a single clip's fade in and fade out

### Correcting a boundary
When a label's boundary is fixed in the single view, clips already placed from it update, unless the user has edited that clip. The clip keeps its start, end and duration in the multitrack. The corrected piece of source audio is always resized to fill the same space, which switches stretching on for that clip.

Phonemes generally sit inside words, so where a word and phoneme share a boundary they move together.

### Views
- **Multitrack view:** arranges clips from any number of groups. This is for sequencing, so both the timing and pitch of clips are edited here
- **Single view:** opens when a group is clicked, and shows the whole recording. It is mainly for editing labels, such as fixing alignment mistakes by moving their boundaries. It draws the waveform, a dot on each detected pitch peak when using PSOLA, and a box around each label

### Pitch correction and stretching
By default everything keeps its original pitch. With the grains left in their original positions, PSOLA should reproduce the source exactly, which is also the first thing to test.

Tuning works like Melodyne or Auto-Tune: a piano roll shows the notes, and the user drags them to where they should land, which changes the grain spacing. See "Pitch boxes" below. Automatically smoothing the contour could be an extra option, but never the default.

PSOLA comes first. It places a mark at each pitch period, cuts a windowed grain around each mark, then overlaps the grains again at new positions.
- **Pitch:** change the spacing between grains
- **Stretch:** repeat grains to lengthen a clip, skip them to shorten it. This is what stretching always means in Phomeme, never a change of playback speed. Noise such as "s" stretches by the same ratio, so every part of a clip lands in the right place. By default it fades the sound and pitch between neighbouring peaks, which is smoother for long stretches. Repeating the nearest peak instead is an option
- **Formants:** resample each grain, independently of the pitch
- **Clip joins:** overlapping clips crossfade by default. The fade must respect the peaks: never crossfade misaligned ones. The pitch mark phase rolls from one clip into the next so the peaks line up, which reduces phase artifacts

The user can choose:
- **Pitch detection method.** This changes where the marks are placed, and can be chosen for different parts of a recording, to correct sections where one method doesn't work well. Methods are grouped into low, medium and high quality, in that order
- **Interpolation**, from nearest sample to large windowed sincs, grouped the same way. This is one setting shared by the whole project like in FL Studio, with a separate quality for previews and exports
- **Window function**, such as triangle, Hann or Hamming. This changes how grains blend

Later, add an STFT or other frequency based method. It needs good formant control: shifted voices must not sound like chipmunks.

This processing should be a standalone web library that the editor uses, not code buried in the editor.

**Suggestions:**
- Unvoiced sounds such as "s" have no pitch period, so never pitch shift them. To stretch them, use evenly spaced marks and vary or reverse alternate grains, as exact repeats cause a buzz
- Never repeat the burst of a "t", "p" or "k", or it is heard twice
- Size each side of a grain's window as the smaller of the original and new peak spacing. Raising the pitch then narrows the windows so they still sum to 100% (the author's approach). Lowering it keeps the original size: wider windows would include neighbouring pulses, which was a flaw in the author's old PSOLA test
- If two clips have different pitches, lining up one peak isn't enough, as the rest drift apart. The spacing has to glide from one to the other during the fade. Where either side has no pitch, use an ordinary crossfade
- Find the peaks directly from the waveform, and take the pitch from the distance between them. Detectors like YIN work the other way around, and their pitch can disagree with the peaks. Avoid FFT methods, as they are too low resolution to find exact peaks (the author's preference)

### Pitch boxes
Eventually, pitch is edited with boxes on a piano roll, like Melodyne and most Vocaloid software. Phomeme generates a box for each segment of a note, and the user moves them around. The author's two reference pictures showed:
- **Vocaloid style:** a box per note with its label inside, and the pitch curve drawn over the top as a line
- **Melodyne:** a blob per note shaped by its loudness, with the pitch curve running through it

This mainly belongs in the multitrack view, since it is for sequencing. It is optional, and hidden until it's needed. How it opens and where it appears aren't decided.

**Suggestions:**
- Moving a box up or down shifts the whole curve inside it, so the natural movement of the voice is kept. Flattening it towards the note would be a separate control, off by default
- Keep boxes separate from labels. One word can glide over several notes, and one note can cover several phonemes. Starting from the label boundaries and splitting where the pitch settles somewhere new is one way to generate them
- Sounds without a pitch, such as "s", have no height. They could be drawn faintly beside the note they belong to
- Moving a box sideways or resizing it should be the same edit as moving or stretching the clip, not a second kind of timing

### Tuning systems
The piano roll shouldn't be limited to western tuning. Like Melodyne, its rows should be customizable, and work with any tuning system.

**Suggestions:**
- Store pitch as a frequency everywhere, never as a note number. A tuning is then only a guide for drawing rows, naming them and snapping to them, so changing it never changes the sound
- A tuning is a reference frequency, a list of steps and the interval it repeats at. Don't assume 12 steps, equal steps, or repeating at the octave. Bohlen-Pierce repeats at 3:1, for example
- Steps can be given in cents or as ratios such as 3/2, and each can have a name and colour, instead of assuming black and white keys
- Space the rows by their real pitch, so uneven steps look uneven
- Allow snapping to be turned off, for free pitch
- Import Scala files (`.scl`), a simple text format that many tunings are already shared in. They don't include a reference frequency or note names
- MIDI notes are numbers, so they need a tuning to turn them into frequencies. Use standard tuning unless the user picks another

### Alignment
Alignment can come from anywhere, including offline aligners such as Gentle or Kaldi. All that matters is getting labels with timing, in any format Phomeme can read. Gentle is the most tested, as it was the best one available when the project began.

Transcribing and aligning in the browser, perhaps with ONNX or WebAssembly, would make the process more automatic, but it is optional.

### Video
Not planned yet. A source could eventually have a video which plays in time with the sliced audio. Until then, the After Effects script rebuilds the video from an Audition session.

### Presets
Anyone should be able to host their own voice, and other people should be able to add it and download from it. So presets can't be trusted, and have to be checked. `studio.md` describes the format and the checks. Rosen is about 680 MB with its videos, or 54 MB of audio, so recordings only download when they're asked for.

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
- Keep `tools/adobe/convert-audition.jsx`, the author finds it useful. It reads Audition sessions, so the `.sesx` export has to stay too. XML export is an addition, not a replacement
- No build step unless something truly needs one. Use plain JavaScript that runs as it is
- The original pitch is the default for tuning
- Clip timing and pitch are edited in the multitrack view, labels mainly in the single view
- The piano roll must work with any tuning system, not only western tuning
- Merging is manual
- Alignment doesn't have to run in the browser
- Rebuild the editor's code from scratch, with proper data structures and without the globals. This has started in `studio.html`, see `studio.md`
- Overlapping clips crossfade by default, with their peaks aligned
- Generated clips go on one track
- Correcting a boundary updates placed clips, unless they were edited. They always resize to fit, using stretching
- Stretching adds or removes PSOLA grains, by the same ratio throughout the clip
- MIDI notes with no exact match use the nearest note. Shifting it to the right pitch is part of pitch correction, so it is optional

## Open questions
- How do the pitch boxes open, and where do they appear in the multitrack view?
- In the split speech to speech track, which edits move both halves and which move one?
