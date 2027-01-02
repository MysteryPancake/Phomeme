# Phomeme design

What Phomeme is meant to become, summarised from the author's description (December 2026). Most of it isn't built yet: `AGENTS.md` covers what the code does today. Points marked **Suggestion** came from an AI and haven't been agreed.

## Goal
Phomeme is for sentence mixing and vocal parodies: cutting up recorded speech, rearranging it and tuning it so it says or sings something new. Everything tedious should be automatic, from transcription to alignment to choosing clips, so the user can focus on playing with the words.

It started as a helper for Gentle, Adobe Audition and After Effects. It should become a self-contained multitrack editor that runs in the browser and doesn't need them, while still working with all three and as much other software as possible.

`old-mixer.html` was the first prototype. `old-editor.html` is the second, and showed what the editor could be. `index.html` is the rewrite of it, and is now the main page. The old pages stay until everything useful in them exists there.

## Two ways to mix
**Text to speech:** the user types a sentence, and Phomeme builds it from words and phonemes in the source recordings.

**Speech to speech:** the timing of one aligned recording is applied to clips from another, transferring the performance. The target doesn't have to be speech. It can be any timed sequence with labels, such as MIDI notes.

## Core concepts
### Labels
A label is anything that can form a sequence: words, phonemes, notes, numbers. Matching, scoring, merging and editing should work on labels in general and not assume speech.

The current code treats phonemes as children of words, which was only designed for that case and should be generalised.

**Suggestion**, which `index.html` now uses: tiers, like Praat. A tier is a named sequence of `{ start, end, label }`, and a recording can have any number of them. Which phonemes belong to a word comes from their times overlapping, not from nesting. Mixing takes an ordered list of tiers to try, such as words then phonemes.

### Clips
A clip uses a time range from one recording. Its audio, transcript, video and image share a single start, offset and duration. A track can hold clips of different kinds. See "Groups and links".

### Groups and links

Group and Ungroup in the Files panel organise audio, transcripts and video into recordings. A group can contain one file of each kind. Its arrow in Files shows the individual files. Dragging the group to the timeline creates one clip with the waveform and transcript together. Video appears in the Video panel. Dragging just the video file lets you choose a different moment for a picture.

Ungroup on a timeline clip separates it into one clip for each of its files, so they can be moved and trimmed independently. The group in Files doesn't change.

Link and Unlink in multitrack coordinate edits between timeline clips. Linking preserves the clips' tracks, positions, appearance and individual volume and panning. Moving, trimming, splitting and deleting act on linked clips together. Splitting creates independent links on either side of the cut. Timeline links are saved in the session and can be undone.

Double clicking the title bar opens the source in single view. Double clicking a word or phoneme selects its time range. Clips have no expandable children.

### Transcript timing
Editing a recording's labels is nondestructive. The imported timing stays available for resets. Timing corrections in single view apply to every use of that transcript. Drag a label to slide it, or select several to slide them together. Drag a boundary to retime it or Shift-drag a word boundary to stretch its phonemes. Phonemes always stay inside their word and joined to their neighbours. Only separate words can be split apart.

**Suggestions:**
- Allow resetting one label or the whole transcript
- Resetting can be undone
- Sessions save the original and corrected timing so resets still work after reopening

### Choosing clips
Every candidate gets a score, and the best overall score wins. The aim is for the sequence to sound as consistent and natural as possible.

`index.html` does this for typed sentences, see "Sentences" in `studio.md`. Pitch isn't scored yet. What it follows:
- Matches before and after have separate weights
- Context is a tally: the more labels in a row that match, the better. Diphones and triphones are just runs of two and three, not special cases
- Pitch, duration and context each have a weight, so the user decides what matters most. Pitch consistency may matter more in some mixes than others
- It works the same way for any kind of label
- Phonemes are converted to shared symbols before matching, so transcripts from different aligners can be mixed
- If a phoneme is missing, one which sounds similar is used

### Sentences
The author wants sentences to always be dynamic, and never set in stone. A sentence is made from its text, with settings which can be changed before or after it's added. Then any part of it can be selected to change the weights or turn off whole words for just that part, which updates straight away. This has to keep working after saving and reopening.

Tab opens a window to type one, with the text focused and a list of packs. Enter adds it. The pack is guessed from what's selected until one is picked, which is then used for every new sentence. It can be changed when editing the sentence. There shouldn't be a button for each word: part of a sentence is chosen by selecting it on the timeline.

Sentences aren't a special kind of clip. The author thinks of a clip itself as a sentence, so everything here also works on imported clips with a transcript. Those use their own recording, as it's already grouped with its transcript, until another pack is chosen. Clips are titled with what they say, cut off if it's too long.

If a swap is longer or shorter, what comes after it moves along.

### Changing the result
The Sentence panel works by itself too: with nothing selected, choose a voice and type to make a sentence, like the window. With something selected, it changes that.

It lists alternatives for what's selected below its settings. Selected time is for every word it touches, or if it's inside one word, the phonemes it touches. The list follows the settings as they change. Alternatives are for all of it together, not for each word or phoneme in it. Hovering over one plays it, clicking one swaps it in, and dragging one to the timeline adds it as another sentence.

### Merging at a boundary
Mixes are never merged automatically. Scoring may happen to pick neighbours from the same recording, but merging is always the user's choice, one boundary at a time.

The exception is a run in a sentence which carries on in the recording too. The author wants those to be one clip: if the recording says "hello my name is michael rosen" and that's what was typed, it can all be one clip.

Each boundary between clips has icons to merge forward or backward. Merging extends one clip over its neighbour, using what comes next (or before) in its own recording. For example, the mix has two clips:

    HELLO MY NAME IS | JEFF

If the first recording also continues with "JEFF", merging forward replaces the second clip:

    HELLO MY NAME IS JEFF

This is only possible when the recording's next label matches the one being replaced. It applies to any kind of label.

## The editor
A multitrack audio editor with tools specific to phonetics.
- Loads audio with any supported alignment, or creates the alignment itself
- Dragging a clip's edge trims it, Shift+dragging the edge stretches it. Trimming only changes the clip which is dragged, even if another touches it. A dotted line means the clips are joined, so Shift stretches both sides and keeps the outer ends still. Ctrl+Shift stretches one side. At a solid line Shift stretches only the side pressed. Notes on the piano roll work the same way. J joins touching clips, then merges them if the recording continues. K splits a clip, then separates the pieces, which also removes the crossfade between them. Where clips overlap, J joins them and keeps the crossfade, and K cuts it. On edges and boundaries, the author wants Shift to always mean stretching. Inside a clip it splits instead
- All editing is nondestructive: clips store settings, and the source audio is never changed
- Settings have "reset to defaults" buttons
- Processing is optional. pitch correction, stretching, alignment to labels and so on are each switched on separately. Most are off unless they make sense for the task. A clip with nothing switched on plays the original audio untouched
- It opens with no session or files. Use File > New or the + button to create a session.

### Look
It should feel similar to Adobe Audition and FL Studio: a dark interface which emphasises what's important. The author's preferences:
- Flat, closer to FL Studio than Ableton, whose interface the author dislikes. Avoid borders where possible
- Text around 13 pixels, as in `tests/psola/`. Larger text was tried, and the author preferred this
- Don't copy the style of the old pages, which the author finds ugly, especially the fonts

`styles/theme.css` is a first attempt at this, made by an AI. The author thinks it looks okay, but hasn't settled on it:
- Areas are separated by tone and space instead of lines
- The interface is grey, so colour always means something. Each track has its own colour, used for its header, waveform and pitch
- Sky blue means active or changed from the default, such as a moved slider, the playhead or a selection that limits the settings
- Files are on the left, clip settings on the right, menus along the top, messages along the bottom, and the tracks fill the rest
- Uses the system font, so nothing has to be downloaded

Preferences from later feedback, mostly comparing it to Audition and the old editor:
- The menus along the top are plain words such as File and Edit, not buttons
- Windows close with an X in the corner instead of a "Close" or "Cancel" button. The only exception is File > Close
- Playback and zoom are icons, not buttons with text. Each has a box behind it like Ableton's, so it's clear where it ends, and record is red. The author asked for both. The box fills with red while recording. They're at the top beside the menus: playback, then the tools, zoom, the time, the tempo and snapping. Fit to window is in View and Follow playhead is in Timeline. The author finds them too niche for buttons. "Add track" is a + in the empty row below the last track, as the author suggested
- Actions in panels are icons above the content, not buttons with text
- Panel tabs are the same shade as the panel. Only an underline and brighter text show which is open
- Items in a list need to look like distinct things: a divider, an icon and some information in columns

### Panels and controls
- Separate things belong in separate panels, such as files and clip settings. Panels can be dragged, docked and reorganised, with a Window menu to open and close them. A panel which isn't ticked there isn't shown anywhere, and one behind another tab is still ticked. Ticking one puts it where it is in the default layout
- Files are on the left and clip settings on the right
- Every edge which resizes something has the same hover effect as the bottom of a track: a soft light strip, never blue. The author asked for this
- Warnings are yellow and errors are red, with a small icon, the same everywhere. An error is when something failed, and a warning is when something can't be done yet or only partly worked. Keep them to one short line: say what happened, or what to do, but not both unless it's needed
- Blank panels have one short, dim line saying what to do, such as "Select a clip to change its settings". The author asked for these, but only where there's literally nothing in the panel. Don't put them over anything else, such as empty tracks
- Don't explain what people already expect, such as "Undo brings everything back". Tooltips only name the thing, and messages only say what happened
- Shortcuts should work while things are being dragged, such as splitting repeatedly while moving a clip or the playhead, unless that would break something
- Keyboard shortcuts are configurable, in a preferences window instead of a panel of text. The author asked for Z, X, C, V, B and N for the select, split, slip, ripple edit, pitch drift and pitch glide tools, in the same order as their buttons. They were Q, W, E and D before. They asked for Premiere Pro's keys for snapping, ripple delete and fit to window, but wants splitting to stay on K instead of Ctrl+K.
- Enter confirms and Escape cancels or closes, everywhere that makes sense, so the editor can be used more from the keyboard. For example, in the Add preset window Enter adds what's ticked and Escape closes it. New windows, menus and text boxes should do the same
- Right clicking matters. Everything which can be selected should have its own menu, and the browser's menu shouldn't appear
- Anything the user changes should have a way to reset it, which puts back everything about it. The author asked for this after Reset only put back the timing of a word, and not its text
- Resetting a control, such as a knob or a track's height, always goes at the top of its right click menu. Resets for anything which isn't a control, such as shortcuts, the layout, names or labels, go wherever they fit
- Don't put delete buttons beside things, they're too easy to click by accident. Deleting is right click or select, then Delete
- Lists should allow box selection. The timeline selects ranges instead
- The list of files is shared by every session, like the old editor and Audition. Sessions are listed in it beside the audio, and only use files from it. Several can be open, as tabs inside the timeline and not across the whole window
- Session files are plain JSON which refers to audio, not a container for it. Opening one warns about missing files. Locating one of them should find as many of the others as possible, by looking in the same folder and similar ones
- The Files panel has folders for organising files. The author wanted a preset's folder to be permanent, so it's saved with the session, and is a folder like any other which can also be used to generate speech
- Recordings in the Files panel have an arrow which opens them like folders, showing their transcript and audio. The arrow replaces their icon and is the same size, as the author wanted every row to line up with the heading. Double clicking a recording opens it in the single view instead. Each can be dragged in by itself, and dragging the recording brings both in as one clip
- No import button in the Files panel, the author finds it ugly. The menus and dropping files are enough
- The Files panel shows names and formats by default. Names don't have an extension like `.wav` or `.phomeme`, there or in the tabs, as the format already says it. The author asked for other columns, such as contents, clips and duration, to be shown by right clicking the header like Audition, and for clicking one to sort by it
- Tracks are reordered by dragging their left side
- The lines between tracks are as bright as the grid lines on the timeline, so they're easy to see, and carry on across the track list. There's always a dark line between the track list and the tracks, even while scrolling. The author asked for all of these
- Volume and panning look like Adobe Audition's: a knob for each with its number beside it, which is always shown, and volume says dB. Both stay together on the left, however wide the track list is. They're labelled V and P instead of having icons. Dragging, scrolling or clicking the number changes it too, and the knob can also be scrolled. Volume has no upper limit, so its knob keeps turning. On tracks, mute and solo are above them beside the name, and the meter is below, with enough room that nothing looks cramped. Tracks and clips share the same controls
- Every knob and number goes up as the mouse is dragged up, and down as it's dragged down. Knobs turn right as they go up. Scrolling matches, so up turns them right and down turns them left. Moving the mouse sideways does nothing. The author asked for this to be a rule, so new ones should do the same
- Holding Ctrl while dragging makes fine changes, for every slider, dial and number. New ones should do the same. The mouse wheel changes every number too
- The track list can be made narrower or hidden, so it doesn't take up so much space. The author asked for both
- Each track has a level meter with a scale and its peak, to see how much headroom is left. The one in the top bar is for everything together, and is only the coloured bars
- Don't add buttons to panels for things which already have shortcuts, such as splitting and deleting clips

### Changing several things at once
When several things are selected and they have different values, a control can't show one value. The author asked for changing it to be a relative offset for all of them at once, so their differences are kept. Turning the pitch up by 2 semitones moves every selected clip up by 2, whatever each was at. This applies everywhere, not only to knobs, so anything new which can change several things should do the same:
- **Moving is relative:** dragging, scrolling and the arrow keys add the same amount to each thing
- **Choosing is absolute:** typing a value, resetting, ticking a box or picking from a menu makes them all the same, as there's nothing to offset
- If they're already the same, the control shows their value as usual
- Dragging the outer edge of several selected clips or notes trims or stretches them as if they were one, and any other edge only changes its own. The author wanted the timeline and piano roll to match. With Edit every edge on, any edge changes the same end of everything selected: trimming moves them by the same distance, and stretching uses the same ratio

**Suggestions**, which `index.html` now uses:
- The control is blank or dimmed while nothing is happening, and shows the offset while it's being changed, such as "+2 st"
- The offset is in whatever unit the control shows. Stretching by +10% turns 100% and 150% into 110% and 160%
- If one reaches its limit, the rest carry on. Turning back before letting go brings the difference back. Moving clips and notes is the exception: the furthest one limits them all, as their arrangement matters more
- It's one undo, like any other drag

### Tools
A toolbar like FL Studio's, in the top bar. It used to be above the track names, but moved when the track list was hidden, and the author didn't like the spacing changing. The author asked for a select tool, and a slip tool, which slides the recording inside a clip as if the clip were a window into it. They also asked for a way to stretch what's inside that window while its ends stay still, which is Shift with the slip tool. It shows a handle at each end, and dragging one stretches away from the other. Without Shift, dragging an end moves it and the sound together, and the other end is locked. They described that as the inverse of the ripple edit tool. They later asked for Premiere Pro's ripple edit tool, where trimming or extending a clip pushes everything after it. Apart from that, it should work the same as the select tool everywhere. Its icon is a bracket and an arrow, `]->`, as Premiere's looked too much like the slip tool's. They then asked for a split tool beside the select tool, as K and J are hard to reach. Clicking splits a clip or note, and clicking there again merges it into one piece, on both the tracks and the piano roll. Its icon is scissors on a dotted line, and the select tool's is a dotted rectangle like a box selection, which was a text cursor before. More may follow.

### Grid and snapping
Changing the tempo keeps clips on the same bar and beat, as the author asked. They also stretch to match. The author asked for a tempo and time signature next to the time, which affect the grid and snapping, and for a menu of snap sizes like FL Studio's and Audacity's. They're in the top bar, like FL Studio: clicking the magnet turns snapping on or off, and the dropdown beside it picks the size. It's off by default. The background alternates every 4 bars in 4/4 and every 3 in 3/4, at any zoom, which the author confirmed is what FL Studio does. Snapping should work like FL Studio's, so moving clips and the playhead both follow the grid. Clips, words and phonemes have their own switches in the same menu. The author wants them on by default, wherever they make sense, and to work even when the grid's snapping is off.

### Playback
The playhead can be moved, and playback starts from it. It plays even when there are no clips. The time display can be edited by typing.

- Dragging a clip's name moves it, and only clicking the name selects it. A range highlights the clips it goes over, as box selection did. Double clicking the name opens single view. Double clicking anywhere within a word selects its time, or a phoneme's if it's on the phoneme's label. Holding Shift while dragging the selected time cuts it out of its clip and moves it, and so does holding it while dragging anywhere in a word. Without Shift, dragging a label moves the whole clip, like its name. The author tried splitting by labels with no key and decided against it, but users can choose it in Preferences. Shift used to be Ctrl, which the author found uncomfortable to hold. They wanted words and the selected time to be separate shortcuts. Dragging empty space selects a range of time, across as many tracks as it's dragged over, including the blank space below them. Double clicking between a clip's words selects its whole length. Pasting goes on the selected track, or adds tracks if blank space below them was clicked, and so does recording. When pasting, clips from several tracks keep their arrangement downwards from there. This replaced box selection. Delete removes that part of the clips without losing any audio, and Cut and Copy work on it too. Nothing else moves: the author decided against shifting later clips back. The ripple versions of delete, cut, paste, duplicate and trim do that instead, with Ctrl or Shift added to the usual keys. By default they only affect the edited tracks, as the author asked. With Ripple all tracks on, they act like cutting or adding to a tape of the whole project: every track is cut straight through, whatever is there. The author asked for that too, and it used to be the default. This replaced Ctrl+drag on the ruler. Over the tracks, Shift+drag on a clip's edges is for stretching. Playing starts at the beginning of the range and stops at its end. The loop button repeats the range, or everything if there isn't one
- Double clicking the space between clips selects it as a box (the author didn't want a single click to), and deleting it closes the gap, like Premiere Pro. The box should be more subtle than Premiere's, but the author found 20% white too dim, so it's 40%

### Navigating the timeline
- Keeping the playhead centred while playing is an option. The names are Ableton's, as the author asked: Follow, and a follow behavior of Page or Scroll. Scroll used to be called continuous scrolling, like in FL Studio. Follow is off by default, and Page is the default behavior. The author also asked for an option to stop the view following the playhead. It used to stop the view scrolling while dragging the playhead too, but they only wanted it to stop jumping while playing
- Zooming out stops once the whole timeline fits, so it never shows empty space past the end. Scrolling can carry on past it, like in other editors
- New projects start with one track
- Dragging a file, clip or track into the blank space below the tracks adds as many as it takes to reach the mouse. A dragged track goes below the new ones
- Anything with edges, such as clips, the selected time, words and phonemes, should work the same: drag an edge to move it, and click it to move the playhead there
- The selected time acts like one big clip, as the author asked. Shift+dragging an end stretches everything in it on every track, and dragging an end which is on the edge of a clip trims every track. With the ripple edit tool, everything after it moves too. The selected time follows
- Edits to one side of a clip should show which side, with a bracket like Premiere Pro's on the edge of the clip. The author asked for this, as it was hard to tell which clip would change when two touch. They found a thick red one with a dark outline ugly, and wanted a flat design. It should be thin and see-through, as 4 pixels at 80% was too much
- The mouse's shape should show what it can do: an open hand over anything which can be moved, a closed one while moving it, arrows over edges, the normal pointer over the ruler, which moves the playhead, and the text cursor where a range can be selected or the split tool would split (the author finds the crosshair ugly, so never use it)
- Importing from the timeline's right click menu puts the file where the click was
- Clips can be dragged to begin before 0:00. That part is hidden and silent, but not lost
- The grid is always visible, even with no tracks or clips, like FL Studio
- In the multitrack view, the timeline gets longer to fit the clips, but never shorter by itself, even after a drag ends. Dragging a clip before 0:00 used to shrink the view each time, which the author disliked. "Fit to window" zooms to the clips without changing the timeline's length, as the author thinks of it as only changing the view
- A bar along the top shows a small picture of every track's clips, like the old editor and FL Studio, with a box around what's visible. Drag the box to scroll, or its ends to zoom. The box is only a see-through white rectangle, like a scrollbar, as the author didn't like bars at its ends. It fills the width of the panel, including above the track names. `scripts/studio/Overview.js` does this

### Tracks
**Generated clips** go on one track, so neighbours can crossfade and merge.

**Speech to speech** makes a folder with two tracks, so the user can see whether the sources line up with the target and adjust either one:

    folder:   [combined view of everything inside]
      track 1:  source clips
      track 2:  target clip

It works like a regular track folder, but also as a unit. The author chose this over putting both in one clip. The user needs a quick way to toggle between hearing the source and the target, which is what mute and solo were for.

**Suggestions:**
- A folder has its own row with a combined view. Editing on that row affects every track inside, and editing on a track inside only affects that track. Timeline links can also join individual clips across tracks
- An arrow in the track list closes the folder to just its row
- The folder has its own mute, solo, volume and panning, which apply on top of the ones inside
- Any tracks can be put in a folder, not only those from speech to speech. Folders can't go inside folders, at least at first
- A switch on the folder chooses what's heard: source, target or both. A key flips between source and target while playing, without stopping or losing the place, so they can be compared like an A/B test. This is one press, where mute or solo would take two
- The switch works with the mute and solo on each track instead of changing them. It starts on the source, as the target is mainly a guide
- Build it in two steps: first folders which only organise, then editing on the folder's row

**Metronome:** a button in the top bar, like FL Studio's. Right clicking it chooses between a beep, a tick and a wooden sound.

**Tempo menu:** the author asked for right clicking the tempo to have a tempo tapper at the top, like FL Studio's, which plays a sound on each tap, then a reset and presets from 80 to 160 in steps of 10. Right clicking the time signature is similar, with a reset and common time signatures.

**Recording** has a switch for playing the other tracks at the same time, and a choice of input device.

### Crossfades
Overlapping clips fade by default, see "Crossfades" in `studio.md`. They display like Ableton: each clip has one S-shaped curve drawn over it, from silent at the bottom to its full volume at the top. Where two clips overlap, one curve closes as the other opens, making an X. The waveform is drawn with the fade applied, so it visibly shrinks when a clip fades by itself. The author asked for two clips which fade into each other to look like a single clip instead, with one waveform carrying on between them.

As the author asked, a triangle below the title at each end of a clip moves that end of the fade, and a dot in the middle moves the curve up and down. Single clips fade in and out the same way. Where two clips fade into each other, the author asked for the total volume to stay the same, so raising one curve lowers the other.

How the sound is joined is covered under "Clip joins" below.

The author also wanted to paste or move clips over others and have what's underneath removed, as overlapping always made a crossfade. Overwrite is a switch for this, which is off by default, see "Overwriting" in `studio.md`.

**Suggestions:**
- Both curves change together to keep the total even. Allow separating them
- The matching shape depends on the sound. Where the peaks line up, the two volumes should add up to 100%. Noise such as "s" doesn't line up, so that would dip in the middle, and it needs a fade which keeps the power even instead

### Correcting a boundary
When a label's boundary is fixed in either view, every clip using the transcript updates. The clip keeps its start, end and duration in the multitrack. The corrected piece of source audio is always resized to fill the same space, which switches stretching on for that clip. This is built for single view, see "Transcripts" in `studio.md`.

Phonemes generally sit inside words, so where a word and phoneme share a boundary they move together.

### Views
- **Multitrack view:** arranges clips from any number of groups. This is for sequencing, so both the timing and pitch of clips are edited here
- **Single view:** shows one whole recording with its transcript, like Adobe Audition's waveform editor. It opens as a tab beside the session tabs, by double clicking the recording in the Files panel, or the title bar of a timeline clip. Right clicking a clip can open it too, with the same time, word or phoneme selected. The audio, the transcript and both together each open in their own tab. A transcript's tab shows nothing from its audio, and doesn't need any. It is mainly for editing labels, such as fixing alignment mistakes by moving their boundaries. These edits apply everywhere the transcript is used, see "Transcript timing". It draws the waveform, a dot on each detected pitch peak when using PSOLA, and a box around each label. Dragging a file still adds it to the session. A first version of this is built, without pitch, see `studio.md`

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
- **Interpolation**, from nearest sample to large windowed sincs, grouped the same way. This is one global setting for everything, like in FL Studio, never one for each clip. Playback and exports have separate qualities, so exports can use a better one
- **Window function**, such as triangle, Hann or Tukey. This changes how grains blend

This processing should be a standalone web library that the editor uses, not code buried in the editor.

**Suggestions:**
- Unvoiced sounds such as "s" have no pitch period, so never pitch shift them. To stretch them, use evenly spaced marks and vary or reverse alternate grains, as exact repeats cause a buzz
- Never repeat the burst of a "t", "p" or "k", or it is heard twice
- Size each side of a grain's window as the smaller of the original and new peak spacing. Raising the pitch then narrows the windows so they still sum to 100% (the author's approach). Lowering it keeps the original size: wider windows would include neighbouring pulses, which was a flaw in the author's old PSOLA test
- If two clips have different pitches, lining up one peak isn't enough, as the rest drift apart. The spacing has to glide from one to the other during the fade. Where either side has no pitch, use an ordinary crossfade
- Find the peaks directly from the waveform, and take the pitch from the distance between them. Detectors like YIN work the other way around, and their pitch can disagree with the peaks. Avoid FFT methods, as they are too low resolution to find exact peaks (the author's preference). This was the default at first, but it missed peaks, so the author asked for pYIN instead. Its pitch only guides the search for peaks, so the final pitch still comes from the distance between them

### Pitch boxes
Eventually, pitch is edited with boxes on a piano roll, like Melodyne and most Vocaloid software. Phomeme generates a box for each segment of a note, and the user moves them around. The author's two reference pictures showed:
- **Vocaloid style:** a box per note with its label inside, and the pitch curve drawn over the top as a line
- **Melodyne:** a blob per note shaped by its loudness, with the pitch curve running through it

Piano opens below Timeline by default in multitrack view. It shares the visible time range with Timeline and has keys on the left. Use Window > Show piano header to reveal its draggable tab. Window > Piano toggles the whole panel. See the piano roll section in `studio.md`.

The author agreed to this plan for changing them:
- Notes are separate from clips. Each belongs to one clip, which can have many. Changes are stored in the clip, at times in the recording, so they survive trimming, splitting and stretching. Nothing is stored until something is changed
- Click or box select notes, and drag them up or down. Ghost notes can't be changed, but those of every selected clip can. They move by whole rows and keep their offset from them, unless that's turned off. Double clicking snaps them to rows, like Melodyne. The Pitch knob moves the whole clip on top of this
- A drift tool, beside the others, changes how far the pitch strays from the middle of a note. 100% is the original, 0% is flat, more exaggerates it, and negative turns it upside down. It goes up to 1000% either way. Shift+B or Alt+double click flattens notes without choosing it, and Q snaps them to keys
- A pitch glide tool, like Melodyne's, changes how long the pitch takes between notes. It works on one glide or those of every selected note. Between clips it changes how long the crossfade is. The author renamed it from pitch transition
- Splitting a note leaves two joined notes in one clip. Separating them splits the clip too. Neither changes the transcript
- Deleting notes should feel like deleting clips, including ripple delete. It cuts them out of the clip. Cut and copy work on them too, and pasting makes clips
- Dragging the edges of notes changes their timing with the same keys and tools as clips, and splits the clip to do it. Unpitched sounds and recorded silence attach to notes and appear as stripes. Stretching the outer edge scales the entire note proportionally. The inner edges change the balance between sections. Copying or deleting the note includes its attachments. The split tool can detach them and J attaches them again. Notes can't be moved sideways for now

**Suggestions:**
- Moving a box up or down shifts the whole curve inside it, so the natural movement of the voice is kept. Flattening it towards the note would be a separate control, off by default
- Keep boxes separate from labels. One word can glide over several notes, and one note can cover several phonemes. Starting from the label boundaries and splitting where the pitch settles somewhere new is one way to generate them
- Moving a box sideways or resizing it should be the same edit as moving or stretching the clip, not a second kind of timing

### Tuning systems
The piano roll shouldn't be limited to western tuning. Like Melodyne, its rows should be customizable, and work with any tuning system. This is built, see "Tunings" in `studio.md`.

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
The Video panel previews the sliced video in time with the audio. Images and videos which have nothing to do with the audio can go on the timeline too. It shows every track's picture at once, like a contact sheet. Images also show on their clips, and opening a video or image without any sound in single view shows it instead of a waveform. The After Effects script rebuilds the video from an Audition session.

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
The author considers `old-editor.html` a messy prototype: too many globals, poor code quality, an ugly interface and probably plenty of glitches. Treat it as a guide to the intended features, not as code or design to imitate. The "Shake" preference can probably be removed.

## Decisions
- Files are grouped into recordings. Timeline clips can be linked across tracks and retain their own volume and pan.
- Corrections to timing and text can be reset to what was imported
- Recordings open in tabs beside the sessions
- After Effects, Premiere and Resolve all matter for video export
- Keep `tools/adobe/convert-audition.jsx`, the author finds it useful. It reads Audition sessions, so the `.sesx` export has to stay too. XML export is an addition, not a replacement
- No build step unless something truly needs one. Use plain JavaScript that runs as it is
- The original pitch is the default for tuning
- Clip timing and pitch are edited in the multitrack view, labels in single view
- The piano roll must work with any tuning system, not only western tuning
- Merging is manual
- Alignment doesn't have to run in the browser
- Rebuild the editor's code from scratch, with proper data structures and without the globals. This has started in `index.html`, see `studio.md`
- Overlapping clips crossfade by default, with their peaks aligned
- Generated clips go on one track
- Correcting a boundary updates placed clips, unless they were edited. They always resize to fit, using stretching
- Stretching adds or removes PSOLA grains, by the same ratio throughout the clip
- MIDI notes with no exact match use the nearest note. Shifting it to the right pitch is part of pitch correction, so it is optional

## Open questions
- Is editing on a folder's own row the right way for its tracks to act as a unit?
- Fixes to timing apply everywhere, but each session saves its own copy of the transcript. If two sessions have different fixes for one recording, which is used? At the moment, whichever was loaded first. **Suggestion:** ask
