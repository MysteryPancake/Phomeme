# The new editor

Notes on `index.html` and `scripts/studio/`. It was written from scratch to replace `old-editor.html`, see `design.md` for the plan.

## What works
- Importing audio, videos and images, from the File menu, by right clicking or by dropping files. Anything the browser can decode works. Watch videos with Window > Video
- Moving, trimming, splitting, copying and deleting clips, on any number of tracks
- Exporting the session or a time selection as stereo or mono WAV, FLAC, MP3, Opus or M4A
- Recording from a chosen microphone, while hearing the other tracks
- Splitting and joining clips and notes by clicking them, with the split tool
- Sliding the recording inside a clip, with the slip tool
- Trimming or stretching a clip and moving the ones after it, with the ripple edit tool
- Trimming or stretching everything in the selected time at once, by dragging either end of it
- Moving the edge between two clips which touch, stretching words against each other, and joining clips, see "Neighbouring clips"
- Reversing clips, from the Clip panel, the menus or with Shift+R
- Changing the pitch, length and formants of clips separately, from the Clip panel. Shift+dragging the edge of a clip stretches it, see "Pitch and stretching"
- A spectrogram below the waveform in single view, with a line for the pitch of the voice. Waveforms have dots on its peaks. How they're found can be changed for any part of a recording
- A dockable Piano panel below Timeline by default, which shows the notes of every selected track, with the others as ghosts. Dragging notes up or down changes their pitch, the pitch drift tool makes them flatter, wilder or upside down, the pitch glide tool changes how long it takes between them, and they can be split and joined, see "Piano roll"
- Selecting a range of time on one or more tracks, to cut, copy, delete or loop it. The whole project can loop too
- Splitting clips at both ends of the selected time with Shift+K, to change only the part inside
- Selecting the gap between two clips, and closing it
- Replacing what clips land on instead of fading into it, see "Overwriting"
- Ripple versions of delete, cut, paste, duplicate and trim, which move later clips to fill the space or make room
- A level meter on each track, and one for everything together. The main one shows everything being played, including the metronome. While recording, the track being recorded on shows the microphone
- Holding Ctrl for fine changes to any knob or number
- Changing several clips, words or fades which are different by the same amount, see "Changing several things at once"
- Adding, deleting, splitting, merging and renaming words and phonemes in single view, and renaming files, recordings, folders, sessions and tracks
- Reordering, renaming and resizing tracks, one at a time or all together. Dragging one below the last adds more tracks above it. Volume, panning, mute and solo
- Selecting, dragging, reordering and deleting several files at once
- Choosing the columns of the Files panel by right clicking them, sorting by clicking one, and resizing them by dragging their edges
- Right click menus for clips, tracks, files, the ruler, the overview and panel tabs
- A tempo and time signature for each session, beside the time. The grid and ruler can show time, or bars and beats. Right clicking the tempo has presets, a reset and a tempo tapper. Right clicking the time signature has presets and a reset
- A metronome, beside the time signature. Right clicking it chooses the sound. The browser remembers both
- Snapping to visible grid lines, bars, beats, seconds or frames, chosen beside the magnet in the top bar. The magnet turns it on and off. The browser remembers it
- Following the playhead while playing or recording, a page at a time or by scrolling to keep it centred. It's under Timeline. The browser remembers it
- Keyboard shortcuts which can be changed, under Edit > Preferences
- The track list can be resized by dragging its right edge, or hidden with Window > Track list or by right clicking it. The browser remembers both, and Window > Reset layout restores them
- Panels which can be moved, stacked as tabs, resized and closed. The browser remembers the layout
- Undo for everything which changes the project, and for importing, grouping, renaming, reordering and deleting files and sessions
- Saving and opening sessions as `.phome` files, and locating audio which is missing
- Importing Gentle, TextGrid and FacePoser transcripts, including those inside WAVs from Source engine games, and showing their labels on clips
- Double clicking a word or phoneme to select its time, and dragging words, phonemes or any selected time out of their clip with Shift
- Sliding words and phonemes, or several at once, and dragging timing boundaries in single view
- Opening a recording by itself in a tab, to fix when its words and phonemes start and end, and resetting them
- Grouping files into recordings and linking timeline clips across tracks
- Downloading preset voices, including ones people host themselves
- Making sentences out of the recordings in Files, and changing them at any time, see "Sentences"
- Several sessions open at once, in tabs inside the timeline. They share one list of files, and clips can be copied between them

- Fading between clips which overlap, and between the clips of a sentence, with the peaks of their voices lined up, see "Crossfades"

`todo.md` lists what isn't built yet.

## Files
| File | What it does |
|---|---|
| `Studio.js` | Makes every part of the editor, and has what they share: what's selected, messages and running commands |
| `Tabs.js`, `Tab.js` | Which sessions and recordings are open, and switching between them. The second is what a tab is |
| `Playback.js` | Playing, the playhead, and how the view follows it |
| `Recording.js` | Recording onto the timeline |
| `ClipEditing.js` | Decides what each editing command is done to. Timeline edits are in `Clips.js` |
| `ClipPanel.js` | The Clip panel |
| `Mixing.js` | Gives sentences the recordings in Files to choose from, and decides what's done to which sentence |
| `SentenceWindow.js` | The window for typing a sentence, which Tab opens |
| `AlternativeList.js` | The list of ways to say something, which that window and the Sentence panel both have |
| `ClipStrip.js` | Draws one of those ways as its clips |
| `Previews.js` | Makes alternatives into small sessions which can be drawn and played, so they fade like the sentences they'd become |
| `Snippets.js` | Cuts out the pieces of recordings which those are drawn and played from |
| `PhonemePanel.js` | The Phonemes panel, which lists what can be typed and which ones the recordings don't have |
| `SentenceMaker.js` | Searches for ways to say what's typed, lists them and adds one, for that window and the Sentence panel |
| `SentenceSettings.js` | The pack and settings of sentences, which that window and the Sentence panel both have. `DraftSettings` holds them for sentences which aren't in the session yet |
| `PackMenu.js` | The button which shows the pack, and its menu. Both panels and the window have one |
| `SentencePanel.js` | The Sentence panel, which has the selected words, their pack, settings and alternatives. With nothing selected, it makes new sentences |
| `Sentences.js` | Every edit to a sentence, like `Clips.js` is for clips |
| `GridOptions.js` | The tempo, the time signature, their menus and the snapping options |
| `TempoTapper.js` | The panel for tapping a tempo |
| `TrackList.js` | How wide the track list is, and hiding it |
| `Files.js` | Everything which can be done to the files in the Files panel |
| `ClipParts.js` | Ungrouping clips on the timeline into one for each file |
| `FileGroups.js` | Grouping and ungrouping files, and choosing transcripts for audio |
| `FileHistory.js` | Undo for the Files panel, and for reordering tabs |
| `Timing.js` | Sharing changes to a transcript's timing between tabs |
| `ClipTiming.js` | Stretches clips to fit when timing is corrected |
| `FileFolders.js` | Folders in the Files panel, and saving them with sessions |
| `PresetFiles.js` | Adding files from presets, and downloading them again |
| `MissingSearch.js` | Finding missing files |
| `Saving.js` | Opening and saving sessions, and saving recordings |
| `Dropping.js` | Dragging files and alternatives onto the page |
| `Menus.js` | What's in every menu |
| `MouseBindings.js` | Mouse gestures, their default keys and which keys are held |
| `Project.js` | Holds the session being edited, undo and redo |
| `Remembered.js` | Remembers what was worked out from a finished state |
| `ProjectTabs.js` | Draws the row of open sessions and recordings |
| `Clips.js` | Every edit, as plain functions which change the project's state |
| `Recordings.js` | Resolving a recording's files for playback and drawing |
| `Boundaries.js` | Finds where words and phonemes start and end, for snapping |
| `Labels.js` | Changes and resets the timing and text of labels |
| `Library.js` | Every audio file, transcript and video, and the recording groups they belong to |
| `Peaks.js` | Summaries of audio which make waveforms fast to draw |
| `DecodedAudio.js` | Decoding the audio a session needs, and forgetting it when there's too much |
| `MemoryUse.js` | How much memory the editor uses, in the bottom right |
| `Engine.js` | Playback and clip scheduling for offline export |
| `Shifter.js` | Makes the sound of clips whose pitch, length or formants were changed |
| `Crossfades.js` | Finds where clips fade, changes the fades, and makes their sound |
| `PlaybackSettings.js` | The quality of playback, which the browser remembers |
| `Tunings.js`, `TuningWindow.js` | Which pitches the rows of the piano roll are at, reading Scala files, and the window which chooses one |
| `PitchLines.js` | The pitch of recordings, for the line on the spectrogram, and the dots on waveforms |
| `Spectrogram.js`, `SpectrogramWorker.js` | Spectrograms of recordings. The second draws them in a worker, with `scripts/audio/Spectrum.js` |
| `SpectrogramSplit.js` | How much of single view the spectrogram takes up, and whether it's shown |
| `Notes.js` | Divides the pitch of a recording into notes, and describes those which were changed |
| `PianoRoll.js` | The piano roll, with its keys, size and scrolling |
| `NoteEdges.js` | Dragging the start and end of notes |
| `NoteSlides.js` | Slides the edge between two notes, and the pitch with it |
| `NoteTiming.js` | Splits clips around notes to change their timing |
| `NoteEditing.js` | Selecting notes, moving them up or down, splitting, joining, and the pitch drift tool |
| `Glides.js` | The pitch glide tool, which changes how long the pitch takes between notes, and how long crossfades are |
| `PitchDetection.js` | The pitch detection settings of recordings, and their part of the Clip panel |
| `VoiceWorker.js`, `ShiftWorker.js` | Runs the PSOLA library in a worker, for the two above. The second is the worker |
| `Metronome.js` | The metronome and its sounds |
| `Recorder.js`, `RecorderWorklet.js` | Recording from a microphone. The second runs on the browser's audio thread |
| `RecordingSettings.js` | The chosen microphone, which the browser remembers |
| `Wav.js` | Encodes WAV headers and samples |
| `AudioExport.js` | Plans and renders the stereo mix in five-second blocks using `scheduleClips` |
| `AudioExportWindow.js` | Options for each audio format, progress, cancellation and saving |
| `BrowserEncoder.js` | Encodes Opus and M4A with the browser, for exporting audio |
| `SessionExport.js` | Exports sessions for other software: works out where clips, fades and pitch changes go, and writes the sounds |
| `Audition.js` | Writes Adobe Audition sessions |
| `Reaper.js` | Writes REAPER projects |
| `SessionExportWindow.js` | What to include in them, progress and choosing a folder |
| `Flac.js` | The FLAC encoder, which `FlacWorker.js` runs in a worker |
| `Mp3Worker.js` | Encodes the mix with LAME in a worker, keeping one encoder across blocks |
| `Grid.js` | Works out the lines on the timeline, and the snap sizes |
| `TimelineView.js` | Draws the timeline, and converts between pixels, times and tracks |
| `ClipDrawing.js` | Draws clips. `TimelineView.js` and `ClipStrip.js` extend it |
| `TimelineInput.js` | Mouse editing. It works out what the mouse is over, and what pressing it does |
| `TimelineDrags.js` | A class for each kind of drag on the timeline, such as moving or trimming clips, which decides what it lines up with and changes |
| `TrackHeaders.js` | Track names and buttons, and reordering tracks |
| `Meter.js`, `MeterWorklet.js` | The level meters. The second measures on the browser's audio thread |
| `MixControls.js` | The volume and pan knobs, shared by tracks and the Clip panel, and the pitch, formants and stretch knobs. The Clip panel has a label on the left of each, as the author asked. Tracks have none |
| `FileList.js`, `FileRows.js` | Draws the Files panel. The second describes what's in the library as rows for it |
| `FileColumns.js` | The columns of the Files panel, which are shown, and sorting by them |
| `Menu.js` | Draws right click menus, and the menus along the top |
| `UiScale.js` | Remembers the size of the interface and converts mouse positions and canvas sizes |
| `Docking.js` | Movable panels |
| `Commands.js` | Every command: its names, default keys, what it does and when it works |
| `Shortcuts.js` | Which keys each command uses, and reading them |
| `Preferences.js` | The Preferences window |
| `Overview.js` | The bar along the top. `tests/psola/` uses it too |
| `ProjectFile.js` | Reading and writing `.phome` files |
| `Presets.js` | Downloading presets, and checking they're safe |
| `PresetWindow.js` | The window for choosing presets, and adding them by link |
| `Downloads.js` | Downloads the files of presets, a few at a time |
| `Transcripts.js` | Reads transcripts, and matches them to recordings |
| `WavReader.js` | Reads the chunks in a WAV, and decodes Microsoft ADPCM |
| `ExportWindow.js` | The window for exporting a preset |
| `PresetExport.js` | Writes recordings and their index to a folder |
| `VideoPanel.js` | Chooses the pictures at the playhead and arranges them, and asks for the ones coming up |
| `VideoCell.js` | Shows the picture of one track |
| `SinglePicture.js` | Shows the video or image of a recording without any sound, in single view |
| `FrameCache.js` | Decodes pictures before they're needed and keeps them in memory |
| `VideoReader.js` | Finds the pictures in a video with Mediabunny, for `FrameCache.js` |
| `Video.js` | Recognises videos, and reads how long they are |
| `Image.js` | Recognises images, and keeps those on screen in memory |
| `Folders.js` | The folders the user has picked, which the browser remembers |
| `KeptFiles.js` | The files the user has located, imported or dropped, which the browser remembers |
| `HandleHistory.js` | Keeps recent session, folder and file handles in separate IndexedDB databases |
| `FileFinder.js`, `MissingFiles.js` | Working out which files are the missing ones, and the window which lists them |
| `SplitTool.js` | The split tool, on the tracks and the piano roll |
| `Neighbours.js` | Shared edges of clips which touch, and joining clips |
| `Spinners.js` | Wheels over the timeline and piano roll where something is loading |
| `NumberEditing.js` | Text boxes for numbers, which can be dragged and scrolled |
| `Storage.js` | Loads and saves what the browser remembers. Use it for any new setting, instead of `localStorage`, as it copes with damage and browsers which refuse to store anything |
| `Controls.js`, `Page.js`, `Time.js` | Small shared helpers. The first decides how much Ctrl slows dragging |

`Clips.js`, `ClipTiming.js`, `Sentences.js`, `Recordings.js`, `Boundaries.js`, `Labels.js`, `Project.js`, `Remembered.js`, `Peaks.js`, `FileFinder.js`, `Wav.js`, `ProjectFile.js`, `Transcripts.js`, `FileRows.js`, `FileColumns.js`, `Notes.js` and `Time.js` never touch the page, so they can be tested alone.

### How they fit together
`Studio.js` makes one of each part, such as `studio.files` and `studio.fileGroups`. Each part gets the `Studio`, keeps its own state, and reaches the others through it, for example `this.studio.fileGroups.apply()`. `project`, `library`, `view`, `engine` and `input` are used everywhere, so parts keep their own reference to those.

The parts are made in order, so a constructor can only use the ones before it. Nothing else depends on the order. The classes which draw things or hold data, such as `TimelineView`, `FileList` and `Library`, don't know about the `Studio`, and are given functions to call instead.

When adding something, put it in the part which owns the state it changes. `Studio.js` should only have what several parts need.

## The project
`project.state` is plain data which can be saved as JSON:

    {
        nextId, bpm, beats, beatUnit,
        groups: [{ id, name, files: { audio, transcript, video, image }, duration }],
        tracks: [{ id, name, color, volume, pan, muted, solo, height }],
        clips: [{ id, group, track, start, offset, duration, volume, pan, reversed, stretch, pitch, notes, noteEdges, formants, blend, window, kind, link, sentence, parts }],
        sentences: [{ id, text, sources, settings, nextPart, words }]
    }

- Times are in seconds, volumes in decibels (`SILENT` or lower is off, and `LOUDEST` is the highest), and `pan` is from -100 (left) to 100 (right). `offset` is where the clip begins in its recording. A clip's `start` can be negative
- `bpm` is in quarter notes per minute, and `beats` and `beatUnit` are the time signature. The time signature only affects the grid. Clips stay on their bar and beat when the tempo changes, so change it with `setTempo` in `Clips.js`, which updates their `start` and stretches them to match
	- `view.followTempo` does the same to the zoom, scrolling, playhead, range and the timeline's length, so nothing moves on screen or in the overview. The length only changes if speeding up leaves a clip which wouldn't fit. It compares the state's tempo with `view.bpm`, so it also works for undo
	- `engine.position` is converted to the current tempo, as playback only restarts once the tempo has been let go of. The tempo can't be changed while recording
- `reversed` is left out unless it's true. A reversed clip plays the same part of its recording backwards, so `offset` is still the earliest time it uses, which is heard at the clip's end. Use `toRecordingTime` and `fromRecordingTime` in `Clips.js` to convert times instead of adding `offset`
- `stretch` and `pitch` are ratios, and are left out unless they're changed. `duration` is how long the clip is on the timeline, so a stretched clip uses less or more of its recording than that. `getSourceEnd` is where that part ends
- `height` is in pixels, and is left out until a track is resized by dragging its bottom edge. Rows can all be different, so use `getHeight`, `rowToY` and `yToRow` in `Clips.js` instead of multiplying. Ctrl and scrolling over the track list changes all of them by the same ratio with `scaleHeights`, as the author asked for it to be like the piano keys. It keeps what's under the mouse in place and is one undo, like scrolling a number. Short tracks hide their meter, then their volume and panning, and clips on them hide their labels
- `color` is an index into `TRACK_COLORS`. The order of `tracks` is the order on screen
- `sentence` and `parts` are only on clips which belong to a sentence, see "Sentences"
- A group is a recording the session uses. Its `files` are IDs in the library, and it has whichever kinds are grouped. Audio and transcripts aren't part of the state, so undo doesn't copy them

### Changing it
Never change `project.state` directly, or undo and redrawing will miss it.
- `project.change((state) => ...)` makes one edit
- For dragging, call `begin()`, then `update((state) => ...)` for each movement, then `commit()` or `cancel()`. Each update starts again from how things were at `begin()`, so give it the total movement, not the difference. The whole drag is one undo

Undo steps share whatever is the same in them. `commit` does this, so a step only takes memory for what it changed. Never change part of an old step in place, as others could have it too. Changes which aren't part of undo, such as correcting a transcript's timing, have to use `editHistory`, unless doing them twice to the same thing does nothing more, like renaming a group.

`findFades` and `findRuns` are needed many times after each change, so `Remembered.js` keeps what they found until the next one. `notify` in `Project.js` starts this for the new state and stops it for the last one, so undo steps don't keep any. States being edited are never remembered, as they change in between. Anything which changes a finished state in place has to call `stopRemembering`, which `editHistory` and `followGroups` do. Don't edit what they return, as it's shared.

Everything on screen updates through `project.onChange`. The selection, range, gap, view and playhead aren't part of the project, so they aren't saved or undone.

### Changing several things at once
Dragging, scrolling or using the arrow keys on a control changes everything selected by the same amount if they're different. Typing, resetting, ticking and choosing make them the same. `design.md` has the idea, and anything new which changes several things should follow it.
- Edits which can do both take either a value or a function from the old value to the new one: `stretchClips`, `shiftPitch` and `shiftFormants` in `Clips.js`, `setSentenceSettings` and `setSentenceFade`, and `changeDetection`
- Knobs are given a list with the value of each thing, and always call `apply` with a function. `start`, `turnBy` and `finish` in `MixControls.js` are used by every way of turning one
- Number boxes are blank when the values are different. The `move` action of `addNumberEditing` can return text to show meanwhile, from `formatOffset`
- Offsets are worked out from how things were when the drag began, so stopping at a limit doesn't lose the differences until it's let go of
- Changing the whole of a sentence moves its own setting and any words which have their own. Pitch detection does the same for each part of the selected time
- Dragging a fade's corner or dot changes the same end of every selected clip (`FadeDrag` in `TimelineDrags.js`). Pressing one which isn't selected selects it first, so it's only that one. Double clicking resets them all too. Edit every edge doesn't affect fades, as they don't change the timing

### Timeline links

- A clip uses one recording via `clip.group`. A file placed by itself can specify `clip.kind`. The waveform, transcript and video use the same clip window, including trims and reversal.
- Link (Ctrl+L) assigns a shared `clip.link` ID to separate timeline clips. Unlink (Ctrl+Shift+L) removes it. Links are part of session history. Position and track differences are preserved during moves. Splitting gives the right side a new link and pasting makes independent links.
- Ungroup on the timeline (Ctrl+Shift+G, `ClipParts.js`) gives each file of a clip its own clip, using `clip.kind`. It's an edit of the session, and the group in the Files panel stays. The original keeps the leading file, its group ID, mix, fades and link. The others go on the nearest tracks below with room, or new ones, and aren't linked or selected, so each can be dragged away at once. Clips leave their sentence, as it needs the transcript. `keepFades` stores the lengths of their crossfades if that would change them, so it sounds the same
- Volume and pan belong to individual clips. Selecting one linked member targets its mix controls while movement affects all members.

## Sessions and files
This follows the old editor. The Files panel is one list of everything which is loaded: sessions, and the audio and transcripts they can all use. New things go at the end, and dragging reorders them. The tabs have their own order, which is also changed by dragging. When the open tabs no longer fit, use the wheel over the tabs, scroll horizontally on a trackpad or click the arrows at either end. Scrolling leaves the current tab and playback alone. A session isn't a container for files, it only uses them. The code calls a session's state a project, and its place in the list a tab, even when it isn't open.

- `tabs.sessions` is every session in the list, and `tabs.open` is the ones which are open, along with recordings. `library.listed` is the files
- Names and formats are shown by default, as the author asked. Names never have an extension, in the panel or the tabs, as the format says it. A row's tooltip has the whole file name. Right clicking the header shows other columns, and clicking one sorts by it: up, down, then back to the user's own order. The browser remembers both. To add a column, add it to `COLUMNS` in `FileColumns.js`, and give the rows its value in `FileRows.js`, and in `getEntries` for sessions
- Dragging the line between two headings resizes the column before it, and double clicking the line fits that column to its longest text. The name has whatever room is left. While a line is dragged the last column fills the room instead, so the line follows the mouse. If everything fits, neither can push columns off the side. The last column has no line after it, as the author didn't want one. If they can't all fit, the list scrolls sideways. Widths are remembered by the browser, and Reset column widths is in the header's right click menu
- Sorting never changes `order`, so the user's own order comes back afterwards. Dragging can't reorder rows while they're sorted, but can still put them in a folder. Folders sort like anything else, and so do the recordings inside them. Rows with nothing in the column are last
- There's no column for sample rate, as the browser converts audio to its own rate and doesn't say what it was
- `FileList` doesn't update while rows are being dragged, as sorting could rebuild the list, and the browser then never says the drag ended
- Importing only adds to the list, so it isn't an edit of any session. Dragging a file, or "Add at playhead" in its menu, puts it in the current session
- Double clicking a session opens it in a tab. So does double clicking a file or a grouped recording. A recording's arrow shows its files as rows inside it, and double clicking one of those opens only that. Double clicking used to show the rows, but the author didn't like it
- Those rows can be dragged separately, which gives a clip with only that file. `findChosen` turns selected rows into a file with a `kind`, and `library.getSource` makes what `placeSources` needs from it. Choosing every file is the same as choosing the recording
- Every row has `files`, the IDs of everything which belongs to it, so commands don't need to know what kind of row it is. `getRowFiles` collects them
- Deleting one file of a recording ungroups it first, so the others stay
- `state.groups` is only the recordings a session has used. `placeSources` adds a group the first time one is placed. Groups stay if their clips are deleted, but aren't saved
- Loading exactly the same file twice gives the one which is already listed
- Closing a tab only hides the session. It stays in the list with its undo, view and unsaved changes, so closing doesn't ask anything. That's why its close button is safe, when the author otherwise finds those too easy to click by accident
- Deleting a session from the list is what removes it, and asks about unsaved changes. Its files stay in the list
- Deleting a file deletes it from the clips of every session, as an edit each of them can undo. It asks first if any session uses it, open or not. Files are only marked as not listed, and recordings deleted whole stay grouped, so `files.addUsed` can bring them back if undo or pasting needs them
- Only deleting takes something off the list, even a session which was never used
- There can be no sessions open. Then `tabs.current` is `tabs.nothing`, an empty stand-in so other code doesn't need to check, and the timeline is hidden. It must never be edited: commands which work without a session have `where: "anywhere"` in `Commands.js`. Menu items which aren't commands have to check `hasSession`

### Groups in the Files panel

- Group (Ctrl+G) makes a recording from up to one file of each kind. Ungroup (Ctrl+Shift+G) separates the selected files from their group. The library stores these groups in `library.groups`, and which one each file is in, so only change them with its methods. The Files panel uses `fileGroup` for the expandable row and `groupFile` for each member. Presets and sessions can supply groups. Imports group unique matching filenames automatically.
- The leading file is audio, then video, then image, then transcript. It determines the duration. Dropping a transcript onto audio or choosing "Import transcript..." associates it with the recording. `getGroupProblem` checks kinds and lengths.
- `fileGroups.apply` updates the clipboard and every session history using `followGroups`, and closes tabs whose grouping changed. File grouping isn't part of any session's undo, see "Undo for files".

### Pitch and stretching
Clips which change their pitch or length play sound made by the PSOLA library, see `psola.md`. All the others still play their recording untouched.

- Only the part of a recording which is used is searched for its pitch, with a bit extra on each side, as the author asked. The results belong to the recording, so clips share them and nothing is searched twice. Making a clip longer only searches the new part
- Pitch and formants can go up or down by 48 semitones, as `WIDEST_SHIFT`. Having no limit was tried, but the author decided it was pointless, as extreme shifts were slow to make
- Formants work the same way. `blend`, called Smoothing, and `window` belong to clips too, but do nothing until something else is changed. They're left out while they have their usual value. `getSound` in `Clips.js` fills them in
- The playback quality is the interpolation in Preferences > Audio, from `PlaybackSettings.js`. It affects every session, so the browser remembers it instead. Recordings which weren't changed don't need it, as they play at their own samples. Changing it makes the sounds again, and exports have their own
- `library.shifter` makes the sounds one at a time in a worker, and remembers them. `Studio.update` tells it what the session needs. What other sessions and earlier edits used is forgotten past 256 MB
- If something changes while playing, what's playing carries on until the new sound is ready. Clips are silent if playing starts before theirs is, then join in
- Clips which carry straight on from each other with matching pitch, note edits, formants, window and blending are made in one piece by `findRuns`. It sends stretch changes in recording order to `VoiceWorker.js`, including unchanged sections at their original speed. The worker converts these to sample positions and keeps the grain phase through each change. Reversed clips are turned around after rendering. Adding a crossfade at a change of speed makes the two sides render separately
- Exporting waits for everything it needs, and keeps it until it's done
- Shift+dragging an edge uses `moveEdge` in `Neighbours.js`, and Shift can be pressed or let go of halfway. The ripple edit tool uses `rippleEdit`, which moves later clips too. The Clip panel uses `stretchClips`, which keeps clips which touch together
- Waveforms show the sound which was made, from `getWaves` in `ClipDrawing.js`. Sounds are also made while dragging, as the author asked, like on the PSOLA test page. The worker makes one at a time and skips to the latest change, taking turns if there are several clips, so long clips follow the mouse less often. Until a sound is ready, its clip shows the last one which was finished, stretched to fit. Playback waits until the mouse is let go of. The recording is used if there wasn't one, if it was forgotten, and for any part of the clip which the last sound didn't have. `view.lastSounds` only has keys, so it never keeps sounds in memory. The overview always does, as it's too small to see the difference
- Alternatives for a sentence are played and drawn without changes to their pitch, stretch or formants
- Videos play faster or slower to match

### Crossfades
Clips which overlap on the same track fade into each other. `findFades` in `Crossfades.js` works it out from where the clips are, so only what the user changes is saved. Put clips on different tracks to hear both in full.

- Clips in a sentence touch instead of overlapping, so `findJoin` fades them around where they meet, as the author asked. Clips which carry on from each other with different pitches or formants do the same, see `hasJoinedEnds` in `Neighbours.js`. "Fade" in the Sentence panel is how long for, which is 30 ms unless it's changed. Each uses some of the recording it hides, and the clips themselves don't change. It's shorter if a clip is, or if there isn't enough hidden. Clips which carry straight on from each other are left alone, and so are pauses. Manually joining other touching clips also gives them the default fade if there is enough hidden audio. Separating clips removes their crossfade, along with any changes to it, as the author asked. It used to stay, which looked and sounded the same as when they were joined. `clearCrossfade` does it as part of the same undo. Joining them again gives the default fade. Dragging the corners changes it independently, and can also add one back to separated clips
- The fade is saved as `fade` in the settings of a sentence or its words, in seconds, and left out until it's changed. `USUAL_SETTINGS` in `Sentences.js` has the default. Parts of a sentence which was split keep using it where they carry on. A word with its own uses it on both sides, and where two of those meet it's the second's, see `readFades`. `setSentenceFade` changes it without choosing recordings again. Joins whose corners were dragged keep their length, until they're double clicked
- The author asked for fades to be drawn and changed like in other audio software. Each clip has a curve from the bottom to the top, with what's above it darker if it fades by itself. The triangles below the title, at both ends of a clip, move where its fade starts or finishes, and the dot in the middle moves up and down to change how loud it is halfway through. Between two clips, the dot is on the curve of the second. Double clicking either resets it. They're hidden unless the mouse is over the clip, like in FL Studio, and need to be zoomed in far enough. They only work with the select tool. The triangles can be grabbed from slightly outside, so the edge of a clip has to be dragged above or below them to trim it. The curves and triangles are white and start just below the title, and the curves go to the bottom. They used to go over the title, in dark colours there, but the author asked for them to be moved below it. So the corners of a title trim or move the clip like the rest of it. A transcript doesn't move them, as the author asked, so they're drawn over its words and phonemes
- `moveFade` decides what a corner does. Where clips overlap it's the other clip's edge, so it trims that. Where they touch, it changes how much of the other clip's hidden recording is used, so neither clip moves. Anywhere else, the clip fades in or out by itself
- Clips save these as `fadeIn` and `fadeOut` for fading by themselves, and `lead` and `tail` for joins, which are how many seconds the clip is heard before its start and after its end. `fadeInMiddle` and `fadeOutMiddle` are the dots, and one between two clips belongs to the second. They're left out until changed. Splitting a clip keeps them on the outside ends, and changing a sentence keeps them where the same part is still at that end
- Joins reach past the ends of their clips, so anything which needs to know when a clip is heard should use `getReach`. `findRuns` makes shifted clips slightly longer to cover them
- Alternatives have the same fades as the sentence they'd become, as the author asked, see "Alternatives"
- A clip completely inside another one plays on top of it, as there's nothing to fade to. Clips turned all the way down don't fade others
- Only two clips ever fade at once. If three overlap, the time they share is split between the two fades
- Where both clips have a voice, their peaks are lined up with `alignVoices`, see "Joining voices" in `psola.md`. It needs the peaks of both. Shifted clips know theirs from when they were made, and the rest are searched for in the worker. Playing before they're found uses a fade which isn't lined up, then restarts once they are. Exporting waits for them
- The spacing of the peaks follows the curve of the fade, as the author asked, so moving the dot also changes when the pitch does
- `getGains` makes S-shaped curves. Where a clip fades by itself with the dot at the very top, it's at full volume for the half beside the rest of the clip. At the very bottom it's silent for the other half. The author asked for this to match FL Studio. Between two clips, the dot is how loud the second is halfway through, and the first makes up the rest, so moving it makes the change happen earlier or later. Both used to move the same way, which made the total dip or get louder. Unless the user moved the dot, `getNaturalMiddle` chooses its height from how alike the two sounds are, after lining them up. The same sound gets volumes which add up to 1, so overlapping two halves of a split clip sounds the same as not splitting it. Unrelated sounds such as "s" get an equal power fade, and everything else is in between
- Each side of a fade is its own short sound with the volume already applied, made on the page by `crossfades.make` and remembered. `scheduleClips` plays them around the middle of the clip, so clips still keep their own volume and panning. 10 seconds of overlap took 0.09 seconds to make, and most are much shorter
- The author asked for clips which fade into each other to look like one. Below their names, each is only drawn up to `getSeam`, which is halfway through the fade, and the other carries on from there. The waveform on both sides is `getMixedWave`, which is what's heard: both sounds added together, with their peaks. Labels change at the same place, and so does which clip is clicked, see `findShown`. The names still show where each clip really starts. `drawFades` draws both volumes as an X
- The peaks are lined up while dragging too, as the author asked. `lookAhead` searches beside fades which are being dragged, so their peaks are usually known in time, and shifted clips use their last finished sound until the new one is made. What's drawn during a drag is a rough version with linear interpolation and one pass of lining up, as the real one is slower. It still corrects drift, see "Rules" in `psola.md`. Leaving that out made the waveform look like it had a constant offset. Until the peaks are ready, and while dragging fades longer than `LONGEST_DRAGGED`, the recordings are drawn with the fade applied instead, adding up how loud both are. What's heard still only changes once the mouse is let go of

### Softened ends
Starting or stopping in the middle of a sound pops, so the start and end of every clip fade for 0.003 seconds. The author asked for it to be too short to notice, and not shown anywhere. It's on by default, as "Prevent pops where clips start and end" in Preferences > Audio. It's for every session, so `PlaybackSettings.js` remembers it, and it sets `library.softensCuts`. Exports use it too.

- `findPops` in `Crossfades.js` decides which ends to soften, which is all of them except those which already fade. The real start and end of a recording used to be left alone, but the author asked for them to be softened too, as recordings can begin or stop in the middle of a sound. Turn it off to play or export exact samples
- Clips which carry straight on from each other aren't softened where they meet, so splitting a clip changes nothing until a piece is moved or changed. Pieces with different volumes or panning are
- `scheduleClips` plays the softened ends as separate sounds from `softenEnd`, like crossfades. This makes more for the browser to play, which only matters with many scheduled at once. Keyframes on a gain node were measured to be faster, by about a third, but slower for crossfades
- With 150 cuts in loud parts of a Rosen recording, plain cuts added up to 18 dB above 3 kHz. None added any with fades of 0.001 seconds or longer
- Starting, stopping or looping playback in the middle of a clip isn't softened

### Peaks, pitch lines and detection
- Clips have a dot on each detected peak, like the PSOLA test page, and no line. The author asked for this. They only appear once there's room, see `drawPeaks` in `ClipDrawing.js`. Clips whose sound was changed show the peaks of their new sound, which the worker sends back with it
- The piano roll has the line through those dots, see "Piano roll". The author wanted them to be the same thing, so anything which moves the dots has to change the line
- The other line is on the spectrogram in single view, where `drawPitch` uses the same scale. It's the recording's own. It's hidden when zoomed out past 0.05 seconds per pixel, as it would scribble over itself. Hiding it also means a long recording isn't searched just by opening it
- `view.showsPitch` is View > Pitch or P, which shows both. The browser remembers it
- `view.showsWindows` is View > PSOLA windows, which draws the window around each peak as a line like a crossfade's, in both views. The author asked for it to be off by default. It works without Pitch, only appears when zoomed in, and the browser remembers it. See `drawWindows` in `ClipDrawing.js`
- Shifted clips show the windows which made their sound. The worker sends how far each one goes along with the peaks, as `reaches`, so they show what pitch and formants do to them. They're one original period on each side, divided by the formants, but never past the next peak. So raising the formants or the pitch makes them narrower, and lowering the pitch moves them apart, with gaps once the peaks are over twice as far apart as a window reaches. Lowering the formants only widens them if the pitch is lower too. Two blended peaks can have slightly different windows, so it's the louder one's. Other clips show what they would use, which is from the peak before to the peak after. Fades move the peaks again, so each keeps the window of the closest peak it could have come from, see `moveReaches` in `Crossfades.js`. Noise and silence have windows too, but they aren't drawn
- `library.pitchLines` only searches what's on screen, in pieces of up to 5 seconds so the sounds of clips don't wait long. Whatever was already searched grows by at least `GROWTH`, as dragging the edge of a clip or a fade shows a few more milliseconds each time, and searching those by themselves lost most of their peaks. It shares a worker with `library.shifter`, so neither searches what the other already did
- How the pitch is found belongs to the recording, as `file.detection`. Like transcripts, it's only changed in single view, where it's in the tab's state and its undo, and `PitchDetection.js` shares it with everything else. It applies to the selected time, or all of it. "Pitch detection..." in the Clip panel opens the part which a clip uses
- Changing one part only makes the sounds of clips which use that part again
- Sessions save it with their files. Presets don't have it yet

### Spectrogram
- Single view has the waveform on top and a spectrogram below, like Adobe Audition. Drag between them to resize, or double click to reset. View > Spectrogram or Shift+D hides it. The browser remembers both
- `spectrogramHeight` in `TimelineView.js` is its height in pixels, or 0 without one. Transcripts stay around the waveform, but their lines carry on through it
- Every octave has the same room, from 50 Hz to 20 kHz. `view.spectrogramScale` is View > Spectrogram scale, also in the menu from right clicking it. It only changes the labels: cents have a line on every C, where A4 is 440 Hz, and hertz have 100 Hz, 1 kHz and 10 kHz. The author wanted cents by default, and didn't want an evenly spaced hertz display. The browser remembers it
- All channels are mixed into one
- `library.spectrogram` only makes what's on screen, in pieces of 256 columns. Each doubling of zoom has its own, and the nearest others are stretched until they're ready. When zoomed out, each column is the average of up to 4 places instead of everything in it, to keep it fast
- Low notes are measured over 58 ms and high ones down to 7 ms, so low harmonics are smooth and "s" sounds are crisp. `Spectrum.js` blends 4 FFTs to do this, which looks nearly the same as a variable Q transform (1.3 dB apart on average) and is about 10 times faster. The author liked that look best
- Others which were tried on Rosen: one FFT had chunky low notes and blurry high ones up close. Constant Q smeared low notes in time. A reassigned FFT made thin lines, but turned noise into squiggles. Resonators, from the Resonate algorithm, were fast up close but slow when zoomed out, as they go through every sample
- It's only for looking at. Peaks are never found with it, see `docs/design.md`

### Piano roll
Piano opens below Timeline with its header hidden by default. Choose Window > Show piano header and drag its tab to move it or group it with other panels. Drag a divider to resize it. Window > Piano and Shift+P toggle the panel. The browser saves the layout. Single view temporarily hides Piano and shows the spectrogram.

Piano shares the visible time range and grid with Timeline. When the panels have different widths, Piano scales drawing, mouse input and the playhead to its own note area. If Timeline is behind another tab, the note area supplies the width for both.

- It follows what's selected on the tracks, as the author asked. This replaced a button for showing every track:
  - **Nothing selected** shows every note of the track which was used last
  - **Selected clips** shows only their notes, and the notes of every other clip are ghosts, even on the same track. The author asked for this, as it used to show every note of their tracks. Clips without sound don't count, or selecting a video would leave nothing. If they're on several tracks, all of those are shown together in their own colours, with the track used last in front and the others dimmer. Pressing a note brings its track to the front. `editable` lists these tracks, and `findNote` looks at the front one first
  - **A range of time** is used instead of the selected clips while it's active. It shows its tracks the same way, but only the notes it covers. Every other note is a ghost, or hidden if ghosts are off. Each note is shown whole, even if only part is covered. Notes outside it can't be changed or joined to. It has to cover `LEAST_COVERED` of a note, as words end at the closest peak, so selecting one could reach slightly into the next. Clicking the tracks clears it, which shows everything again. Clicking the piano roll doesn't, as the author asked
- Ghost notes are the notes of every other track, and those outside the selected clips or range, which `focus` has, as grey shapes behind the rest, without lines or words. They can't be pressed. `getLayers` lists everything to draw. Notes of silenced tracks are greyed out too, so they're behind those which can be heard, even if their track is selected, as the author asked. Pressing notes uses the same order. One button above the track's name turns them on or off, and it's in the View and right click menus. They're on by default. Without room beside the keys, only the menus have it
- Auto-Fit, which the author asked for, is on by default. It moves up and down and changes the height of the rows, so every note on screen fits, including ghosts if they're on. It never changes the zoom or position sideways. The button is beside Ghost notes, and it's in the View and right click menus. `updateFit` runs on each draw:
  - It fits again when something else is on screen: after moving sideways, zooming, resizing, changing tracks, turning ghosts on or off, or finding more of the pitch. Scrolling up or down by hand stops it until then
  - Edits only move it if a note no longer fits, or everything would move after each one. It waits for drags to finish
  - It shows at least `FIT_SPAN` semitones, and glides there instead of jumping
- With Auto-Fit off, it scrolls to the notes of the selected track when that changes, unless some can already be seen or one of them was pressed. Its pitch is searched before the others
- The keys look like FL Studio's, as the author asked. They're flat boxes, as shading them looked too 3D. Each C is darker, and reaches halfway behind the black key above it like the other white keys. They fill the space below the track list, up to `WIDEST_KEYS`, with the track's name beside them. If the track list is hidden they're on top of the notes. C4 is the middle one, the same as the spectrogram, where FL Studio calls it C5
- It has its own scrolling, as `#pianoRoll`, which is built like `#scroller` so the scrollbars are the same width. The wheel does the same as over the tracks: it zooms, Shift moves sideways and Ctrl moves up and down. Scrolling used to move up and down, with Ctrl changing the height of the rows, but the author preferred them to match. Over the piano keys, scrolling moves up and down, and Ctrl changes the height of the rows
- `view.onDraw` draws it along with the timeline, before `pitchLines.search`, so the pitch it needs is searched too. It searches `MARGIN` past the edges of the screen, as notes at the edge of what's known can still change

Notes and clips are separate. Clips are pieces of a recording, and notes are the pitch inside one. `findNotes` in `Notes.js` finds them for the whole recording, so trimming a clip only hides them, and nothing is saved until one is moved:
- They end at silence, at the start and end of each word, and wherever the pitch settles somewhere new. That means staying within `SETTLED_RANGE` for `SETTLED_TIME`, then doing so again at least `SMALLEST_STEP` away. Steady glides never leave, so they're one note
- Phonemes were tried instead of words, but the notes were tiny, and the author chose words. The transcript is only a starting point, so notes never change it
- Pieces shorter than `SHORTEST_NOTE` join the note they touch
- The pitch is the one it's at for half of its time. Counting peaks instead made glides too high, as higher pitches have more of them
- If a clip only plays part of a note, its box goes to the middle of that part instead, in `getInsidePitch` in `PianoRoll.js`. It used to always be the middle of the whole note, so cutting one left its box far from its line, and the author wanted it close at all times. So both sides of a split clip can have different heights. It waits until a drag is finished, like the slip tool. This doesn't change the sound, but the keys, snapping and flattening use the height of the box. The halves of a split note are flattened and snapped separately, even if they're joined, as the author wants anything which looks split on the piano roll to be its own thing
- An octave jump is a gap of two short periods, so the longer period decides if the voice carries on. Otherwise short mistakes in the pitch divided notes
- Unpitched sound is striped at the height of its note. Quiet sections form a thin dashed line. The pitch line and preview still use only voiced peaks

Notes are shaped by how loud they are, over `LOUDNESS_WINDOW` so their outline doesn't follow every wave. That uses a square root, or quiet ones would be too thin. The pitch line is hidden past 0.015 seconds per pixel, as it hid the notes of a real voice.

The pitch line is made from the dots on the waveform, in `getHeardPitch` in `ClipDrawing.js`. Both come from `getShownWaves`, and `measurePitch` works out the pitch from how far apart the peaks are. So fades bend the line, as they line up the peaks. Both clips have the same line there, even though their notes stay where they are. Each also uses the other clip's peaks just past the fade, or their lines would fork at the edges, as the pitch of a peak depends on those on both sides. Until the sound of a changed clip is made, its dots are out of date, so the line is worked out from the recording and its notes instead, and keeps up while dragging. Two things have to stay true for it not to flicker each time a sound is late:
- Fades still glide. `estimateFade` takes the peaks of the rough fade, made from the last finished sounds, and changes their pitch by as much as `createGlide` says it changed since. If there isn't one, it's what `createGlide` says by itself. Each clip used to draw its own pitch straight through the fade instead
- The pitch is never measured between a peak from a sound and one from the recording, as those are in different places, see `measureUnknown`

The line in a fade can still step by a semitone or two while dragging. That's real, as a whole number of periods has to fit in it, see "Joining voices" in `psola.md`.

`NoteEditing.js` moves notes up and down:
- Selected notes are a lighter colour, which the author preferred to an outline
- Click a note or drag a box to select, with the same keys as clips to add or remove. Ctrl+A selects every note if the piano roll was used last, which is the "notes" area in `setArea`. Delete then only affects notes, never a selected clip
- Delete and ripple delete work like they do for clips, as the author asked. `removeParts` cuts the time of the notes out of their clip, and out of anything linked to it, so trimming can bring them back. Other clips which overlap it are left alone, unless every track ripples. Attached sounds at both ends go with the note, including pieces timed separately. A solid boundary leaves the detached piece alone
- Cut, copy and ripple cut also work on notes, as the author asked. They're copied as ordinary clips by `copyParts`, which has the same rules as deleting, so pasting them is the same as pasting clips and they can go in any session. Deleting part of a selected clip keeps what's after it selected, or its notes would become ghosts. `canCopy` decides between notes and clips
- Duplicate and ripple duplicate work on notes too, as the author asked. The copy goes straight after the last selected note, as ordinary clips which land on whatever is there, the same as duplicating part of a clip with a range. Rippling makes room for it instead. The new notes are selected, so doing it again carries on from there. If time was selected, its clips are selected instead, or the copies would be ghosts. `canDuplicate` decides between notes and clips
- `findClipCuts` shows the same dotted or solid clip boundary as the tracks. Inside one clip notes are joined for timing, with the dots only shown while using the split tool. K inside a note divides the pitch region. K where two notes touch splits their underlying clip and separates the pieces. J at that edge rejoins them, then merges both clips and notes if the recording continues
- Dragging the start or end of a note changes its timing, see "Timing of notes"
- Drag any selected note to move all of them by whole rows. The author wanted this to work like Melodyne, so notes which are slightly off a key stay that way. The key for ignoring snapping, which is Alt like in Melodyne, moves them freely. The magnet button is only for time
- Double click a selected note to put all of them on their closest keys, or right click for "Snap to keys". The first click leaves only one selected, so `pressed` remembers what was before it. The others are still drawn as selected for `DOUBLE_CLICK_TIME`, or they'd flash, see `narrow`. Double clicks have to change every selected note, which the author noticed they didn't always:
  - `undoShaking` puts back what moving the mouse by a few pixels during either click did. Going past `MOST_SHAKE` makes it a drag, not a double click
  - Where two notes meet, it only joins them if the user split them there or fewer than two notes were selected, as nothing shows where other edges are
  - Pressing a note brings its track to the front, and `heldTracks` keeps the tracks of the other selected notes from becoming ghosts
- Q snaps and Shift+B flattens with any tool, and so does Alt+double click for flattening (`flattenClick`), as the author asked. The keys use the selected notes, or the one under the mouse if there are none (`startTuning`). Flattening is the same toggle as double clicking with the pitch drift tool, and leaves each note at its own pitch. Alt was chosen as Ctrl+click already changes what's selected, and Alt ignores snapping
- The pitch drift tool, B, is beside the other tools. It and the pitch glide tool are for notes instead of clips, but the author wanted no gap before them, as they are all tools. Overwrite has a gap on both sides, as it switches on and off instead. Dragging down brings the pitch closer to the middle of each note, and dragging up takes it further away, by 1% for each pixel. 100% is how it was recorded, 0% is flat and below that is upside down. `WIDEST_DRIFT` is the most either way, which is 1000%, as the author asked. Double clicking makes the selected notes flat, or puts them back to 100% if they're all flat already, as the author asked. On the timeline it's the same as the select tool
- The pitch glide tool, N, changes how long the pitch takes to get from one note to the next, as the author asked. It's meant to be like Melodyne's, and works on notes which were never moved too:
  - Dragging where two notes meet changes that glide. If it's beside one of several selected notes, it changes every glide into or out of those instead. A single selected note doesn't count, as clicking one always selects it. `getGroup` decides, and everything which would change lights up. Double clicking, dragging a side and "Reset pitch glide" follow it too
  - Selected clips and time never make it change more. It used to change every glide in the selected clips, but the author said that's wrong. Everything in the piano roll is based on which notes are selected, and the selected clips only decide which notes are ghosts
  - Dragging a selected note changes every glide into or out of the selected ones, all by the same time. Up is longer and down is shorter, by `TIME_PER_PIXEL`
  - Dragging the left or right side of a box moves only that side, as the author asked, and the middle still changes both. `findSide` decides which, and always leaves some middle for short ones. Changing the length keeps it around where it is now, not where it was recorded
  - All of a box can be pressed. It used to be limited by the length of the notes beside it, so long crossfades between short notes ignored most clicks. If one glide is inside another, the shorter one is pressed
  - It goes from instant to reaching the middle of both notes. Double clicking makes it instant, or puts it back if it already is. "Reset pitch of note" and "Reset pitch glide" put it back too
  - Glides are only drawn while it's chosen. Notes with noise or silence between them have none, and nor do those where a clip was split and both halves still sound the same
  - It works on crossfades too, as the author asked, since the pitch follows the fade. They go between the closest notes of both clips, even if those don't reach the fade. `findCrossfades` and `resizeCrossfade` in `Crossfades.js` do this, and both sides move by the same amount until one can't go further. Clips which overlap are trimmed, like dragging the corners of the fade. Once they no longer overlap they meet in the middle. Clips which touch stay where they are, and use more or less of what they hide
  - Double clicking a crossfade cuts it, or puts it back to what clips like those usually have. That's `USUAL_SETTINGS.fade` if they usually have none. Only undo can bring back an overlap. "Reset pitch of note" leaves crossfades alone, as they change more than the pitch
- Clicking nothing moves the playhead, like on the timeline, and has the same cursor, as the author asked. It snaps like clicking the front track would. It keeps the time selection, which only the timeline clears. Dragging selects with a box instead, and leaves the playhead where it is. The time selection isn't drawn on the piano roll, as the author asked, but it decides which notes are shown
- The arrow keys move them by a row, or an octave with Shift. Right clicking has "Reset pitch of note"
- K splits a note where the mouse is, or at the playhead if the mouse isn't over any, as the author asked. Selected notes come first there, and all of them are split, even if their clips were already split at that time. So are the other selected notes if the one under the mouse is selected, like clips. `findCuts` decides what happens to each. Right clicking has it too. J joins selected notes which are beside each other. If there are cut clips between them it joins those at the same time, and `findChains` makes notes on both sides of a merged cut into one. If there are none, it joins the note under the mouse, the only selected one or the one at the playhead, in that order, to the one beside it on the closest side. So J straight after K undoes the split, for every note it split. Double clicking the edge between two which touch also joins them, unless several notes are selected and the user didn't split them there. These are the same commands as for clips. The mouse decides which they're for if it's over the piano roll or a clip, or else whichever was used last
- Notes with noise or silence between them can be joined, as it's hard to see that they don't touch. The note then has `gaps`, and splitting it inside one takes it apart again. It can only happen once everything between them has been searched, which is when they have the same `piece`. Notes can't be shorter than `SHORTEST_NOTE`
- If joined notes were changed differently, the longest one's pitch and drift are used for all of it, like joining clips
- The selection is a list of times inside notes, as notes have no IDs and are found again whenever more of the pitch is known. It isn't saved or undone

A clip stores what was changed as `notes`, a list of `{ start, end, shift }`, with `{ drift, center }` too if the drift was changed. The center is the pitch of the note in the recording, or of the part its clip played when the drift was changed. Times are in the recording, so trimming, stretching, reversing and splitting need nothing special, and the shift is a ratio which multiplies the Pitch knob. Joining clips keeps the part each one had. Sentences drop them if the recording changes:
- Splits and joins are in `noteEdges`, as `{ cuts, joins }`. Joins are the edges which were taken away. `findNotes` applies both after finding its own, and times within `SAME_EDGE` are the same edge, as it can move slightly when more of the pitch is known. They don't change the sound, or the transcript. Edges moved with the slip tool also have `slides` in there, which do change the sound, see "Sliding the edge between notes"
- `createShift` turns the list into a function. It needs the pitch in the recording for the drift. `ShiftWorker.js` gives it to the PSOLA library, which passes it the pitch between each two peaks, and the pitch line uses the same one until the sound is ready, so it doesn't jump once it is
- If a glide was changed, the second note has a `glide`. `measureGlide` finds when the recording goes from one note to the other, by trying many smooth curves and keeping the closest. `createShift` takes that curve out of the pitch and puts one of the new length in, so vibrato and anything else on the way is kept, and the recorded length changes nothing. Notes which were moved or flattened use the new curve as well
- Otherwise, notes which touch glide into each other over `GLIDE`, which is a guess nobody has compared by ear. The notes beside a moved one are stored too, with a shift of 1, as a gap in the list means there's silence and nothing to glide to
- Only the grains near whatever changed are made again, see "Only making what changed" in `psola.md`. `ShiftWorker.js` remembers the last result of each clip for this, up to `MOST_KEPT`. Moving a note in the 259 second "Babysitter" by Rosen takes about 0.15 seconds, which was 2.2
- The first change to a clip needs the peaks of all of it, which took several seconds for "Babysitter". So `searchAhead` finds the pitch of every clip which can be changed while the piano roll is open, once everything on screen has been searched. The first change then takes about 0.4 seconds

#### Timing of notes
The author wanted the tracks and the piano roll to be like yin and yang, so both edit the same clips and use the same keys. A clip only has one stretch, so `NoteTiming.js` splits it around the notes and changes the pieces, which then show on the tracks with dotted lines. `NoteEdges.js` decides which edge is pressed, and draws the brackets.
- Dragging an edge trims the note, like a clip. Shift stretches it. A joined neighbour makes up for that so the outer ends stay still. A solid clip edge stops the stretch. Holding Ctrl too only stretches the one note. Dragging used to stretch without Shift, but the author wanted both views to be fully consistent
- Trimming stops before the note disappears. At the end of a clip it carries on into the next note, as it's the edge of the clip
- `findUnpitched` divides unpitched sound between notes using word timing, then the longest detected pause, then proximity. If that would split a burst from the vowel following it within 150 ms, the edge moves back to the attack, no earlier than the last voiced peak. A pause of 30 ms or more after the burst blocks this, and manual slip corrections take priority. For recorded pauses over one second, each side takes up to 250 ms of silence. The rest stays on the track. Empty timeline space stays empty. A recording with no detected note has no parent to draw
- `attachSounds` gives the note its sections. Pitch edits keep using `start` and `end` in the recording. Timing, drawing and selection use `noteSpan` including the leading and trailing sound. An outer Shift drag scales the entire note, including sections on either side of joined cuts in the same recording. Shift at an internal edge redistributes time between sections. Ctrl+Shift changes the side pressed
- K or the split tool at a striped boundary detaches the section by separating the underlying clips. It can still be selected, trimmed, stretched, copied or deleted. J at the boundary restores the attachment. `NoteEdges.family` follows continuous joined pieces so a retimed consonant still belongs to its note
- The ripple edit tool trims, or stretches with Shift, and moves everything after it
- If several notes are selected, dragging the start of the first or the end of the last changes them all like one note, along with any notes and silence between them. `findGroup` in `NoteEdges.js` finds the time they cover, and the edits are the same as for the selected time, see "Sections". Edges inside the group only change the notes beside them, and so do notes which aren't selected. Trimming can go past whole notes. Trimming outwards reveals the recording over what's beside them, like with one note. The next note makes up for stretching, along with the sound before it if that's shorter than `SHORTEST_BESIDE`
- With Edit every edge on, any edge of a selected note changes the same end of them all (`findEvery` in `NoteEdges.js` and `moveEveryNote` in `NoteTiming.js`). Trimming stops each note before it disappears, even at the end of a clip. Stretching uses the same ratio for each. Notes which touch, or have less than `SHORTEST_BESIDE` of silence between them, stretch as one block. Shift+dragging where two of them touch only moves that line
- Ctrl+Shift+drag only stretches the note which is pressed, even if several are selected
- The slip tool slides where one note becomes the next, see below
- Dragging an edge straight up or down moves the note, as edges are most of a short one. Dragging notes sideways doesn't move them, as the author asked
- The pitch tools don't use edges. Once a clip was split, the pitch glide tool changes the crossfade there instead of a glide
- Joining the pieces evens out their stretch, which loses the timing
- Pieces of a selected clip get selected too, or their notes would become ghosts, see `followSelection`

#### Sliding the edge between notes
The slip tool moves the edge between two notes without changing the timing. Whatever crosses it takes the pitch of the note it joins, as the author asked: two halves slid to 25% and 75% have those amounts of each pitch. It used to only move the edge on screen, which couldn't be heard.
- `NoteSlides.js` works it out. The recording already changes from one pitch to the other somewhere, so a slide takes that change out and puts it at the new edge, like a changed glide. What crosses keeps its vibrato, and there's no bump left behind at the old edge. Sliding it back gives the recording again
- Slides come before shifts, drift and glides, as if it was recorded like that. `createMove` in `Notes.js` turns them into a function. Anything which reads the pitch of a clip's recording has to use it, such as `ShiftWorker.js`, the pitch line, `NotePreview.js` and measuring glides. Notes are still divided by the original pitch, so the others never change
- Both notes stay at the same height on the piano roll while dragging, and go to the middle of what's left inside them once the mouse is let go of, as the author asked. Updating it during the drag made them go up and down along the pitch curve. Never updating it was tried too. `hold` in `PianoRoll.js` only changes what's shown
- Sliding within unpitched audio changes which note owns it. Sliding an internal stripe edge corrects the timing division. Both are stored on the clip as `soundEdges` in recording seconds, with the original position, new position and whether the edge is between notes. Neither changes the detected pitch. Sliding past the gap into voice changes pitch as before
- On the piano roll it stops before either note disappears. The first and last edges have nothing to slide against
- Sliding a dotted line between clips does the same, from the tracks or the piano roll, with `slideClips` in `NoteEdges.js`. Each clip has its own copy of the slides. A clip can take several notes, which all get the pitch of the one beside its end. The change is `HIDDEN` seconds past the end of the clip, so the tiny fade there doesn't have both pitches. If a clip only has noise, the pitch comes from the note in the clip after that, see `findSetting`
- A single drag can cross several clips of noise or silence left by timing edits. Once the pointer passes one, `slidePair` moves the next edge and leaves the crossed clip at its original length. This only works along joined edges where the recording continues and pitch detection has covered the whole clip. Dragging back starts from the original clips again
- Clips which don't carry on from each other keep their pitch, as what's revealed isn't from the other clip
- The tracks need the pitch too, so `searchSlide` finds it around the edge under the mouse, even if the piano roll is hidden

#### Hearing notes
A note is heard while the mouse holds it, as the author asked. `NotePreview.js` repeats the peak closest to the mouse at the pitch it has now, so moving sideways plays through the note at any speed.
- `GrainWorklet.js` makes the sound on the audio thread with `GrainLoop.js`, so it doesn't wait for the clip to be made again. It uses the same grains as the real thing, with the clip's formants, window and smoothing, and the playback quality. The pitch includes the Pitch knob, moved notes and drift. It goes through the volume, panning, mute and solo of the clip and track, but leaves out fades
- Only the note which was pressed is heard, even if several are selected and move together. Playing one on each track was tried, but the author preferred one. Past its ends it stays on its closest peak. Playing the note beside it instead meant the pitch didn't change while dragging
- Notes don't glide into the ones beside them here, or the edges of a moved note would be partly at the pitch of the next one
- The position glides for `POSITION_GLIDE`, as the mouse moves in steps. The pitch only glides for `PITCH_GLIDE`, as the author found 0.03 seconds way too long. In noise or silence it stays on the closest peak
- The author didn't want to hear sibilance, only what the pitch detection says is pitched. The first and last peaks of each piece of voice are left out by `isInsideVoice`, as their windows reach into the noise beside them
- It works with the drift tool too. Moving sideways by more than `MOST_SHAKE` isn't a click, so listening to several selected notes keeps them selected
- It's silent while the project is playing, and pressing play stops it
- The peaks and sound of the note are sent once, when it's pressed. Only the position and pitch are sent after that. Reversed clips are sent backwards

Holding a piano key plays a sine wave at its pitch, and dragging over the others plays those, as the author asked. `PianoKeys.js` does this, and the held key is sky blue. It follows the session's tuning, and is also heard while the project plays. Like notes, it fades in and out over `FADE` so it doesn't pop. `findKey` uses the shapes which are drawn, so a white key can also be pressed beside the black ones.

#### Tunings
View > Tuning... changes which pitches the rows are at, as described under "Tuning systems" in `design.md`. Each session has its own, as `tuning`, and the standard one isn't stored. Changing it can be undone, and never changes the sound or moves a note, as notes store how far they moved as a ratio. `Tunings.js` explains the format.
- The window has the scale, the note it starts from and the frequency of A4. Scala files (`.scl`) can be imported there. They belong to the session, so they're only in the list while it uses them
- `Rows` has the rows. A row is everything closer to its note than to the others, so uneven steps have uneven rows, and their notes aren't always in the middle. Rows have an index which goes on forever, so nothing assumes an octave or 12 steps
- Moving notes moves each by the same number of rows, which can be different distances. They stay as far off their row as they were, compared to its size, so moving back gives the same pitch. Shift and an arrow key moves by every step of the tuning, which is an octave in most
- 12 steps within `NAMED_RANGE` of the standard notes have the same names and keys. In others, the status bar says "Step 3 of 19", and the first step has the name of the closest standard note. If they repeat at the octave and have more than 7 steps, those closest to the white keys are white. Otherwise all of them are
- `rowHeight` is still the height of a semitone. With smaller steps it can be made taller, and notes are drawn smaller to fit

### Exporting audio
Choose File > Export audio... in a session. An active time selection is the default. The selection sets the start and end across all tracks. The whole session runs from zero to the last clip's end. Both follow playback volume, pan, mute and solo, without looping or the metronome.

It can be one file, or several in a folder. The author asked for this after seeing Audacity's export window. `planExport` in `AudioExport.js` decides what goes in each:
- **Tracks as separate files** all start and end together, so they line up in other software, and add up to the whole mix. Each keeps its volume and pan. Tracks with nothing to hear are left out, including muted ones
- **Clips as separate files** only have their own sound, and are named by what they say, or their recording. All of a sentence is one file. They don't fade into clips outside their file
- **Trim blank space** starts from the first sound in the range. Every track is trimmed by the same amount. It's greyed out if there's nothing to trim, and for clips
- Names which are taken get a number, and it asks before replacing anything. Separate files need `showDirectoryPicker`, so they're greyed out except in Chrome and Edge

There's no range for the loop like Audacity has, as looping here repeats the selected time. The browser remembers everything except the range.

- Stereo keeps both sides of the mix. Mono (merged) averages the left and right channels after panning. Mono (left only) and Mono (right only) keep just the chosen side
- The playback sample rate skips conversion. Choosing a different rate converts it with the chosen interpolation
- Interpolation is separate from the playback quality, and starts at 64-point sinc. It's used for clips whose pitch, length or formants were changed, and for converting the sample rate. It's disabled if there's neither. Exporting makes the sounds of those clips again if it's different from playback
- WAV offers the playback rate plus 44100, 48000 and 96000 Hz. 16-bit and 24-bit PCM clip peaks above full scale. 32-bit float preserves them
- FLAC offers the same rates, as 16-bit or 24-bit PCM. Both clip peaks above full scale, as FLAC only stores whole numbers. Its size depends on the sound, so the window shows the most it could be
- MP3 offers 44100 and 48000 Hz and constant bitrates from 128 to 320 kbps. The default is 192 kbps. The size is an estimate. MP3 adds encoder delay and padding, so use WAV for sample-exact cuts
- Opus is always 48000 Hz, as that's what it uses inside, from 64 to 320 kbps. M4A has AAC inside, at 44100 or 48000 Hz and from 96 kbps. Both sizes are estimates. They line up with the WAV, but can have up to about 20 ms of silence at the end
- Browsers with a save picker write blocks directly to the chosen file. Others collect the blocks for one download. Closing the window stops the export. Standard WAV files must fit the 32-bit RIFF size limit (about 4 GB)

FLAC encoding is our own, in `Flac.js`, as browsers can only decode it. It follows [RFC 9639](https://www.rfc-editor.org/rfc/rfc9639), with blocks of 4096 samples, linear prediction up to order 12 and whichever stereo layout is smallest. The header is written before the sound is made, so it has the length but leaves out the optional MD5 checksum. Some tools warn about that. Each frame still has its own checksums.

Opus and M4A use the browser's own encoders, in `BrowserEncoder.js`, and [Mediabunny](https://mediabunny.dev/) writes the files. It only loads when exporting them. It measures the delay which encoders add to the start, and writes it in the file so players skip it. What works depends on the browser and computer, so `findFormats` in `AudioExportWindow.js` asks when the page opens. Formats which don't work are greyed out, and bitrates which don't work are hidden. AAC in Chrome on Windows stops at 192 kbps. It also fails if the first block of sound is under 2048 samples, so shorter sounds get silence after them. An M4A is kept in memory until it's finished, as its start says where everything is.

MP3 encoding runs locally using [LAME](https://lame.sourceforge.io/) via [@breezystack/lamejs 1.2.7](https://www.npmjs.com/package/@breezystack/lamejs/v/1.2.7). The studio loads the unmodified ES module in `scripts/lib/lamejs.js` only for MP3 exports. See the [source](https://github.com/shijinyu/lamejs), [package notice](../scripts/lib/lamejs-license.txt), [LGPL v3](../scripts/lib/lgpl-3.0.txt) and [GPL v3](../scripts/lib/gpl-3.0.txt).

### Exporting sessions
File > Export session... writes a session for other software, which is chosen in its window, and a folder of WAVs beside it. It needs `showDirectoryPicker`, so it only works in Chrome and Edge. The author asked for one menu item instead of one for each format. `SessionExport.js` works out where every clip and fade goes, and each format only writes that down. To add one, make an object like `reaper` in `Reaper.js` and add it to `FORMATS` in `SessionExportWindow.js`. The browser remembers what was chosen:

- **Pitch** and **Stretch** use the other software's own, so they can be changed there. The author asked for this to be the default
- **Bake pitch and stretch into the audio** uses ours instead, from `Shifter.js`. Each clip gets its own WAV, which only has the part it plays, so it can't be made longer there
- **Fades** includes the tiny ones which prevent pops. Clips which overlap fade into each other, but their peaks aren't lined up
- **Volume and pan** is for clips and tracks. Mute and solo are always kept

Other clips use a WAV of their whole recording, so they can be trimmed longer. Clips are named by what they say. The window says if anything would be lost without baking.

### Exporting to Audition
Audition has one pitch for each clip, so a clip whose notes were changed uses its longest changed note, if most of the clip was changed. Formants and glides are lost. It can't reverse clips, so those use a reversed copy.

There's no documentation for the format, so these were measured by mixing down test sessions in Audition 2025:
- `sourceInPoint` and `sourceOutPoint` are in stretched time, so they're multiplied by `stretchRatio`, which is the same as our stretch. `pitchAdjustment` is in semitones. Everything from 0.1 to 10 times and 4 octaves each way works. `realtime` stretching doesn't make the user wait when opening it
- "cosine" fades with a shape of 0 are the same curve as ours. Shapes are whole numbers, and `SHAPES` has how loud each is halfway
- Panning to one side turns the other down to `1 - pan`, and keeps the power the same. Ours follows a cosine, so `convertPan` changes the number, and panned clips show a smaller pan there
- Tracks are 3 dB quieter even in the middle, whatever `panPower` is. The `static gain` of the master track undoes that, which isn't shown in Audition. It's also used for volumes above 15 dB, where the faders stop
- Overlapping clips only play together with `playOverlappingClips`, which is off by default

Baked sessions were within 0.0001 of our own mix, except inside crossfades.

### Exporting to REAPER
REAPER keeps more than Audition. It reverses clips itself, and changes to notes become a pitch envelope on the clip, with glides and drift. `findCurve` in `SessionExport.js` makes it, with only as many points as it needs. Only formants are lost without baking.

Projects are text, and REAPER's own were the example to follow. These were measured by rendering test projects in REAPER 7.86:
- `SOFFS` is where the clip starts in the recording, and isn't stretched. `PLAYRATE` has the speed, which is 1 divided by our stretch, then the semitones and the pitch mode. Everything from 0.1 to 10 times and 4 octaves each way works
- Points in a `PITCHENV` are timed from the start of the clip, but at the speed of the recording, so they're divided by the stretch. They add to the clip's own pitch
- Reversed clips have their `SOURCE WAVE` inside a `SOURCE SECTION` with `MODE 3`, and count from the end of the recording
- Panning to one side turns the other down to `1 - pan`, and ours follows a cosine, so `convertReaperPan` changes the number. Nothing is quieter in the middle with `PANLAW 1`. Volumes can be as loud as ours
- Fades with shape 5 are within about 1% of ours. `CURVES` has how loud they are halfway when they're curved
- The tempo counts quarter notes like ours, whatever the time signature is
- The pitch mode is élastique Soloist, monophonic. With a synthetic voice its loudness and formants were nearly the same as ours. The Pro modes changed one or the other, including those which preserve formants, and so did Soloist's speech mode
- Names can't have anything escaped, so they're put in whichever of the three kinds of quotes they don't have

Baked projects were within 0.0005 of our own mix, except inside crossfades. Without baking, clips had the same timing, pitch and levels.

### Exporting presets
"Export preset..." is in the File menu, and when right clicking anything in the Files panel, which only exports what's selected. It writes `index.json` and a `recordings` folder, which can be uploaded anywhere. It needs `showDirectoryPicker`, so it only works in Chrome and Edge.

- Links in the index are relative. Videos from presets stay as links to where they were, unless the user chooses to copy them
- Preset transcripts include timing corrections from both views. `createTranscript` writes Gentle JSON so `old-mixer.html` can read it, plus `tiers` with the exact timing, which `readTranscript` prefers
- Sound taken from a video becomes a 16 bit WAV. Any other audio is copied as it is
- The index is written last, and files which are already the same are left alone. Files from an earlier export which aren't used any more aren't deleted

### Videos
Importing a video lists two grouped files: the video, and its sound as ordinary audio. The video itself is always silent, so nothing about playback has to change. If there's already audio with the same name and about the same length, such as a WAV beside it, the video is grouped with that instead. `addVideo` in `Files.js` does this.

- Adding a preset skips downloading its videos. The browser can play them from their link, so their status goes straight to "ready". Their length isn't known until `files.prepare` needs it, which is only if they're used without audio
- A video in the library only has a `blob`, or a link as its `path`. The Video panel opens it only while visible and releases it when hidden. A wheel turns over the picture while it's buffering, once that has taken 0.3 seconds. Playback doesn't wait for it, as the audio engine keeps the time
- The Video panel previews sessions and recording tabs. It is under the Clip panel by default, and Window > Video opens it if closed. Muted tracks have no picture, and solo hides the others
- The author asked for it to show everything at once, like a contact sheet. Each track has a cell, which is a `VideoCell` with its own canvas and video element. Where clips overlap on a track only the last one drawn is shown, as it's usually a crossfade. `getGrid` picks the number of columns which makes the pictures biggest. The author also asked for these modes, in `VIDEO_MODES`. They're chosen with buttons in the corner of the panel, which are there while the mouse is over it, by right clicking or in the View menu. The browser remembers it
  - **All tracks** only has the tracks with a picture at the playhead, so the grid changes as they start and stop. It's the default
  - **Split tracks** keeps a cell for each track with any videos, so nothing moves. Those without a picture have the track's name
  - **Current track** only shows the selected one
- `lookAhead` sorts the pictures of every track by how soon they're needed, or the first would use all the memory. There's a decoder for each track, up to `MOST_AT_ONCE`. Pictures are smaller when more tracks have videos. That uses how many could play instead of how many are, as changing the size decodes everything again
- The preview follows the playhead through trims, cuts and loops, forwards or reversed. `lookAhead` lists the pictures for the next 2 seconds, or 0.5 seconds before as well when paused, and `FrameCache.js` decodes them with WebCodecs. They're drawn on a canvas. If one isn't ready the last one stays
- Pictures are shrunk to about the size of the panel, at most 1280x720, and the ones used longest ago are forgotten past 256 MB. Hiding the panel frees everything
- Most pictures need others since the last whole one, so `VideoReader.js` finds them in groups, and only the groups which are needed. Each decoder carries on from where it stopped if it can, so long clips aren't decoded from the start of the group every time
- `scripts/lib/mediabunny.js` is version 1.66.8 of [Mediabunny](https://mediabunny.dev/), and only loads once there's a video to show, or for exporting Opus and M4A. For videos it only reads files, as `FrameCache.js` does the decoding. It was as fast as a reader made just for H.264 in MP4s, and its own decoding was about 15% slower
- Links go through `openLink` instead of the library's own source, which downloaded much more than it needed. That made opening 25 videos at once take about 4 times as long
- MP4, MOV, WebM and MKV work with H.264, HEVC, VP8, VP9 and AV1, including rotated videos, if the browser can decode them. Anything else uses a video element, which seeks at every cut, so short clips can pass before it shows anything. That includes files with over 3000 pictures in a group. The console says why a video uses it
- `tests/video/` compares the two. With 200 random phonemes in a row from all 49 Rosen videos by link, decoding ahead always showed the right picture, and the video element did 5% of the time. This was on one computer
- A missing video only turns a clip red if the clip has no audio or transcript
- Videos don't need any sound. One without it is only listed as a video, and its clip is silent

### Images
The author asked for pictures which have nothing to do with the audio to go on the timeline, and show in the Video panel like a video. They're files of their own kind, `image`, with `Image.js` reading them.

- A new clip is `IMAGE_LENGTH` long, but images have no start or end, so both edges can be dragged as far as the user wants. `isStill` in `Recordings.js` decides this, and `getSpare` in `Clips.js` is then `Infinity`. Use those instead of the duration of the group
- It depends on what leads the clip. An image grouped with audio is as long as the audio, until the clip is ungrouped
- Images are never grouped automatically with files which have the same name, as they're usually for something else. The user still can
- If a recording has a video and an image, the Video panel shows the video
- `ImageCache` shrinks them to 1280x720 and forgets the ones used longest ago. Hiding the panel frees them all
- Clips show their image too, as the author asked. It's drawn once, like in Premiere Pro, at the start of the clip or the left of the screen if that's later. Repeating it along the clip was tried, and the author didn't want that. That's only if they have no audio or video. `drawThumbnail` in `ClipDrawing.js` draws it, from the smaller copies in `library.thumbnails`
- Animated images only show their first picture
- Missing ones are recognised by name alone, as there's no length to compare. So a different image with the same name would be used
- Presets leave them out, as their index has no place for images

### Folders
Folders organise the Files panel. "New folder" and "Move to folder" are in its right click menu. Dropping files on the middle of a folder puts them in it, and dropping them between the rows inside puts them there. Dropping them anywhere else takes them out. The folder they would go in is highlighted.

- `library.folders` has every folder, and each file's `folder` is the ID of the one it's in. Those from presets are the same as the user's own, except that they have a `url`. So files can be moved in and out of them too, and the user's folders can also be chosen as a voice for sentences, see `getPacks` in `Mixing.js`
- The user's folders are shown while they're empty, until they're deleted (`isListed`). Those from presets are hidden once nothing is left in them
- Deleting a folder deletes its files, with one undo
- Recordings move whole. Sessions and other folders can't go in a folder
- Sessions save folders, along with everything in them, used or not. That keeps the whole preset ready for making sentences. Files outside of folders are still only saved if clips use them
- Folders are shared by every session, like files. Each session saves those it uses anything from, and those no session uses (`getSaved` in `FileFolders.js`)
- Opening a session finds its folders if they're already here, by their link or name, and then leaves their names and the files already in folders alone

### Undo for files
Files are shared by every session, so `FileHistory` has its own undo for importing, adding presets, adding folders, moving files between them, grouping, renaming, resetting names, reordering and deleting, which includes sessions and folders. Reordering tabs is also in it. Ctrl+Z undoes whichever was last, out of that and the tab on screen. Redo does the same with whichever was undone last. `push` in `Project.js` remembers the order.

- Wrap anything new in `fileHistory.record(label, change)`. It compares the library before and after, and only keeps what's different. The change can't wait for anything, and can only edit each session once
- Files which were listed before `record` was called, as importing them took a while, go in its `added` list
- Importing and deleting files edit the sessions which use them, and undoing that undoes all of those edits. A session which was edited since keeps its edits, and its own undo brings its clips back later
- Undoing an import leaves files which another session has started using. Undoing a preset stops its downloads, and `presets.resume` starts them again if the files come back
- Deleted sessions are kept in the history, along with their files. They're shown again if they were on screen. `addSessions` catches them up with files which were renamed or grouped while they were gone. If their file was opened again meanwhile, they come back unsaved and without it
- A tab moves while it's being dragged, but only `finishMove` records it, so a drag is one undo
- Undoing something makes sessions as saved as they were before it, unless they were saved since
- Editing the session on screen clears what could be redone. Changing files doesn't clear a session's redo
- Tabs which closed because of a change aren't opened again, and lose their own undo. The timing and text in them stays
- Making or opening a session, opening and closing tabs, and finding missing files can't be undone

### Switching
There is one `Project`, one `TimelineView` and one of everything else on the page. Switching tabs changes what they hold, instead of building the page again. `tabs.show` puts the current one away and brings out another.

| Kept for each session | Where |
|---|---|
| State, undo, redo and what was last saved | `tab.session`, made by `createSession` in `Project.js` |
| Zoom, scrolling, playhead, range, looping, and selected clips, track and gap | `tab.view`, made by `createViewState` in `TimelineView.js` |
| Where playback starts, name and file | The tab itself |

The Files panel, copied clips, snapping, the kind of grid, following the playhead and how, and the panels are shared. To make something else in the view belong to each session, add it to `createViewState`.

- `tab.view` and `tab.cursor` are out of date for the tab on screen. They're only filled in when switching away
- Anything which waits, such as importing, has to remember which tab it began in, as the user can switch or delete it meanwhile. `getProject(tab)` edits a session which isn't on screen
- Switching pauses playback, and finishes a recording or a drag in the session it was started in
- IDs are only unique inside one session. File IDs are unique across all of them, as they share one `Library`. `pasteOnRow` uses this to bring recordings along with pasted clips
- Files are only removed from the library once they aren't listed, copied, or in any session's undo or `FileHistory`. Those which only `FileHistory` needs are unloaded, so their audio is decoded again when it's next used
- Opening a file which is already loaded shows its session, if the browser can tell. Files which were dropped in can't be recognised

### Recordings in tabs
A recording can be open in a tab beside the sessions. `design.md` calls this the single view. It opens by double clicking a recording in the Files panel, or "Open" in its menu. Double clicking the title bar opens the recording zoomed to the part the clip uses.

"Open in single view" in a clip's right click menu also selects a part. `getRecordingPart` in `Menus.js` decides which: the selected time if the mouse is inside it, or else the word or phoneme under the mouse, or else all of the clip. Selected time only counts on the clip under the mouse, and those beside it which carry on the same recording. If the part is exactly one label, `openClip` in `Tabs.js` selects the label too, ready to rename or delete.

- It's a session with one track and one clip, made by `createFileTab`, so playing, zooming, ranges, looping and undo all work without their own code. These tabs are in `tabs.open` and `tabs.fileTabs`, but never in `tabs.sessions`. `studio.isFile` is whether one is on screen, and `view.isSingle` is the same for the timeline
- The clip can't be selected or changed. Only commands with a `where` of `"open"` or `"anywhere"` in `Commands.js` work. A range can be copied, and pasted into a session
- The audio, the transcript and both together are three different tabs, as the author sees them as separate things. `tab.files` is which files it shows, like a group's. Opening a file inside a Files panel group opens only that file
- A video or image without audio fills the view, where the waveform would be, as the author asked. `SinglePicture.js` is a Video panel with no buttons which the mouse goes through, so the playhead and selecting time still work. A selected range is behind the picture, so only the ruler shows all of it. If there's a transcript, words go above and phonemes below. The last picture stays at the end
- A transcript's tab knows nothing about any audio, whether or not it's grouped. It makes no sound, the overview draws its words instead of a waveform, and it's as long as its labels, with a second spare so the last one can be made longer. Words fill the top half and phonemes the bottom half
- In single view, `timing.set` shares corrections with the recording tabs showing that transcript.
- There's no tempo, metronome or recording, and the ruler always shows time
- Dragging the line where a label starts or ends changes its timing, at any height. `moveBoundary` moves everything at that time in every tier, so words stay lined up with their phonemes. Nothing can overlap
- Phonemes can't leave their word, and those which touch inside a word can't be separated. The author asked for both. `findWord` in `Labels.js` decides which word one belongs to. Labels which aren't in a word are left alone
- Dragging a word's label slides it with its phonemes, and stops at the words beside it. Dragging a phoneme's slides it between its neighbours, which change length to stay joined. The first and last in a word can't slide, so dragging those selects a range as usual. If a word only has one phoneme, dragging that slides the word
- Labels completely inside the range are selected, and drawn brighter. With two or more, dragging any of them by its label slides them all, and the range and playhead follow. Dragging through the waveform still selects a new range, and clicking clears it. `findBlock` finds what's selected and `moveBlock` slides it
	- Selected words keep the gaps between them, and stop at the words beside them. Where the selection begins or ends partway through a word, the phonemes beside it change length to stay joined, and the edge of the word inside the selection moves
	- The range isn't part of undo, so undoing a slide leaves it where it was dragged to
	- Holding Shift uses `stretchWords`, which treats words like clips being stretched, so their phonemes are spread out evenly. If two words touch there, both are stretched and stay joined. Lines inside a word move as usual
	- Holding Ctrl only moves the start or the end, which separates words that touch. Inside a word it does the same as without Ctrl. With Shift as well, only one word is stretched
	- If an end of the range is on the same line, dragging it through the waveform moves the range. Dragging it on a row of labels, or with Ctrl or Shift, changes the timing
- Clicking a label selects it and draws an outline. Shift+click extends the selection within its tier. Double clicking also selects the time. F2 or right click and Rename opens a text box. Escape cancels and Enter applies the edit
- Select a range and use Add word or Add phoneme in Edit or the right click menu. A new label replaces that interval in its tier, retaining the outside portions of existing labels. Word edges divide any phoneme they cross. A phoneme can be added outside words or within one word. Confirming the first label on bare audio creates and groups a transcript in Files. Undo in single view removes the label, while Files has its own undo for creating the transcript
- Delete removes selected labels. Deleting a word removes its phonemes unless the option to keep them is chosen. Deleting a phoneme expands neighbours that touch it in the same word. The split tool divides a label and opens the right half for renaming. J merges a selection or joins one label with the next. These changes affect every use of the transcript and leave the audio in place
- Tabs have the name of their file, or the group's name when several files are open together. `tabs.describe` chooses this
- Ungrouping closes the tab with everything in it, and leaves those of its files
- The state also has the transcript's `tiers` and `importedTiers`, and `timing.share` copies them to the library after every edit or undo, so all clips show them. Nothing inside this state is changed in place, so its copies are shallow, which keeps dragging fast with long transcripts
- Closed tabs keep their undo until the file is deleted
- They can't be saved by themselves, see "Transcripts"

### Names
Double click a tab or track to rename it, or right click anything in the Files panel. Double clicking there already opens things. `createNameBox` in `Page.js` is the text box, apart from tracks, whose names are always text boxes.

Renaming a file or recording only changes what Phomeme calls it. Its `path` stays the same, as that's how sessions find it again, and they save its `name` if it's different. Files keep their extension, which isn't shown. Renaming a recording also renames the files inside it which had the same name as its lead. Every session follows, but it isn't part of their undo, see "Undo for files". `files.renameFiles` does this, and "Reset name" (`files.resetNames`) puts back the names from before, including of everything inside a recording. Folders can be renamed too, and sessions save that.

A session's name is always its file's name, and the editor can't rename files. So renaming one which has a file counts as an unsaved change, and saving it asks where to put a new file. The old one is left alone.

Alt+W closes a tab, and Alt+Left and Alt+Right switch between them, as browsers keep Ctrl+W and Ctrl+Tab for themselves.

## Session files
A `.phome` file is JSON: `{ format, files, folders, state }`. There's only `folders` if it has any. It doesn't contain any audio. `files` describes every file by its ID, and transcripts are included whole. The session stores source file groups in `state.groups` and timeline links on each linked clip as `clip.link`.

    "files": { "file1": { "kind": "audio", "path": "voices/a.wav", "duration": 6 }, "file2": { "kind": "transcript", "path": "a.json", "duration": 5, "tiers": [] } }

    "folders": [{ "name": "Voice", "url": "https://example.com/index.json", "author": "Me", "description": "", "isOpen": true, "recordings": [{ "name": "Poem", "files": ["file1", "file2"] }] }]

The user's own folders have no `url`, `author` or `description`. Transcripts from links which no clip uses are saved with no tiers, as they're downloaded again. The files are in the same order as the Files panel.

An earlier version was a ZIP with the audio inside. The author chose JSON, as sessions only use files and shouldn't copy them. Opening checks everything first, and refuses damaged files instead of half loading them. The format has no version number, and nothing converts old files. Phomeme hasn't been released, so change the structure freely and don't add code for older ones.

### Open recent
File > Open recent lists the last ten sessions opened or saved with file handles, newest first. Dropped sessions count when the browser supplies a handle. Files with the same name in different folders are separate entries. Choosing an open session switches to its tab.

IndexedDB stores the handles for this site in `phomeme-recent`. The browser may ask for permission when a session is chosen. Refusing access keeps the entry. If the file is missing, the editor removes the entry. Clear list forgets the handles and leaves the files and open tabs alone. Without persistent storage the list lasts until the page closes. Uploads and downloads without handles don't appear.

### Missing files
Browsers can't open a file from its path, so audio is missing whenever a session is opened, unless it can be found without asking. A missing file is in the library and the Files panel as usual, with "missing" as its `status`. Its clips can be edited but are silent and drawn in red. `files.fillAudio` gives it the audio, which fixes every session and their undo at once.

Files are looked for in this order:
1. The Files panel, by name and length
2. The last 1000 files the user located, imported or dropped, if their name matches and the browser lets the page read them without asking
3. The last 10 folders the user picked, in the same way
4. Remembered files which need permission. It asks as soon as the session opens, as these are probably the right ones. Browsers only allow that soon after a click, so the Missing files window has a button for them too
5. Remembered folders which need permission, after pressing a button in the Missing files window. The browser only asks after a click. It asks for one folder at a time, starting with those named in the missing paths, and stops once everything is found
6. Wherever the user says, in the Missing files window. They can locate one file, or choose a folder to search along with the folders inside it

- `rankMatches` decides which files to try: the same name, then the same name with another type. If several match, those in the most similar folders are first. A file is only used by itself if its length matches too, as names like `1.wav` are common
- A file the user located is always used, after asking if it's too short. The session remembers its new name and length
- Picking a file doesn't let the page see the others beside it. So after one is located, the window suggests its folder, and the browser's picker opens there. A desktop app could skip this, as it could read folders itself, but there isn't one
- The full path is never known. It's only a name, unless the file came from a chosen folder
- Files and folders are remembered as handles in IndexedDB, not as paths. Chrome and Edge can do this. Other browsers only keep the files from picked folders until the page closes
- Files used to be forgotten when the page closed, and only folders were remembered. So a located file went missing again every time its session was opened, however often it was saved. Any new way to add files from the computer should pass their handles to `files.keep`
- Chrome asks for permission again after every tab of the site was closed, unless the user chooses to allow it on every visit
- Importing or dropping a missing file finds it too. Sessions can be dropped along with their audio

### Recordings
A recording isn't in any file at first, so its library item has `isUnsaved`. Saving a session which uses one offers to save the recording too, beside the session. Existing files are never replaced: it's given another name if needed, and the session is saved again to refer to it. Leaving the page with unsaved recordings gives a warning.

## Presets
File > Add preset lists the voices in `presets.json` under "Built-in", then those the user added by link under "Custom", which the browser remembers. The box for adding a link stays below the list while it scrolls, and isn't focused when the window opens, as the author asked. Only custom ones can be removed, with the X on their row or by right clicking. Anything already in the Files panel stays there. Ticking a voice picks all of it, and opening it allows picking particular recordings.

What was picked appears in the Files panel straight away, as a folder with only those recordings in it, see "Folders". Adding more from the same preset puts them in the same folder. The author asked for this instead of a separate panel, and for each row to show what it really contains, such as "Transcript + audio".

Files from presets are the same as any others once they're listed. `addRecording` puts them in the library with a `folder`, and groups them. Users can ungroup them and group them with their own files.

- Audio is downloaded straight away, but only decoded by `files.prepare` when it's first used. All 57 minutes of Rosen is 54 MB before that, but over 1 GB once decoded
- `DecodedAudio.js` decodes whatever the session on screen uses, after each change. Once over 512 MB is decoded, it forgets what was used longest ago, which keeps its file and is decoded again if it's needed. Open tabs, unsaved recordings and anything used in the last 30 seconds are never forgotten. So a file's `buffer` can become null at any time: call `files.prepare` first, and don't keep it for later
- A recording grouped with a file outside its folder is shown where its audio is. Ungrouping puts each file back where it was
- Files which are downloading have a bar along the bottom of their row, as the author asked. A recording's combines the bars of its files, and a preset's folder combines its recordings. Audio fills 90% of a recording's, as it's nearly all of the download (`SHARES` in `FileRows.js`). Sites give the size of compressed files, such as most transcripts, before they're unpacked, so once more than that arrives the progress is null and the bar pulses instead
- Failed downloads stay in the list so they can be retried, from the right click menu
- The folder is saved with the session, as the author wants it to be permanent

A recording's `path` is its link, so it's downloaded again when a session with it is opened. Those which clips use are first, and opening only waits for them. The rest of the folder carries on afterwards, and isn't in the Missing files window if it fails. If the user refuses a site, `isRefused` stops undo downloading from it, until they choose "Retry download".

### Format
A preset is an `index.json`, either a list of recordings or an object with details:

    { "name": "Voice", "author": "Me", "description": "...", "recordings": [
        { "name": "Poem", "audio": "audio/poem.mp3", "transcript": "audio/poem.json" }
    ] }

- Each recording needs `audio`, `transcript` or both, and can have a `video`, see "Videos". Links can be relative to the index. Anything else is ignored
- A plain list has no name, so it's named after its folder. `old-mixer.html` can only read plain lists with full links
- A GitHub repository can be added by its link, without GitHub Pages. Its `index.json` is read from the default branch. Other hosts have to allow other sites to use their files (CORS)

### Safety
Anyone can host a preset or share a session, so neither is trusted.
- `checkLink` only allows `https`, or `http` on the user's own computer. Use it for every link which comes from a file
- `download` has a size limit for each kind of file, which it counts itself. Audio over 3 hours is refused before decoding, if the browser can tell how long it is
- `readIndex` copies only the values it expects. Names lose invisible characters, and must only be shown with `textContent`
- Opening a session asks before downloading from anywhere which isn't in the folder of a listed preset, or a session could reveal who opened it

## Transcripts
A transcript is a list of tiers, like in Praat: `{ name, labels }`, where the labels are `{ start, end, label }` in order. Only timing connects the tiers, and nothing assumes they're words and phonemes. Gentle gives `words` and `phones`, WebMAUS gives `ORT`, `KAN` and `MAU`.

- Every session shares the recording's transcript in the library. Single view edits update all uses of the transcript.
- Sessions save transcripts, unlike audio. A transcript in the library is the same one if it has the same name and was imported with the same timing. If only one of the two has changed timing since, the changes are used. If both have, the one already loaded is kept, and the status bar says so
- `importedTiers` keeps the original timing and text. After insertions or deletions, surviving labels keep their original indices as IDs. New labels get negative IDs. This lets Reset find the original label and lets `followTiming` distinguish timing edits from replacements. Sessions only save it if it's different. Right click a word or phoneme in single view and choose Reset to undo every change to its timing and text, everywhere. "Reset transcript" does this for all of them. `resetLabel` also resets the phonemes inside a word, and anything which would overlap
- Single-view corrections are saved in sessions which use the transcript. Its tab has a dot until one is saved, and leaving the page gives a warning
- Clips stretch to fit corrected timing, using `followTiming` in `ClipTiming.js`. They keep their place and length on the timeline, and what they use of the recording changes
	- A clip follows if both of its ends are at labels, or if it plays exactly what its sentence says. Clips which were cut anywhere else are left alone, and so are whole recordings, and any which would stretch past the limits
	- Correcting a boundary inside a clip doesn't change how it sounds, as a clip has the same stretch throughout
	- Dragging changes them once it's let go of. It isn't part of a session's own undo. Instead it updates every version in the undo of every session, along with copied clips and deleted sessions, like file grouping does. Undoing the correction in the recording's tab puts them back
	- If a session is opened and the timing which is already loaded is kept, its clips follow that
- Labels keep the symbols of the aligner which made them, except that Gentle's position endings are removed (`k_B` becomes `k`). Mixing converts them to shared symbols without changing the transcript
- Silence is a gap, but WebMAUS also has its own label for it, `<p:>`, which is kept
- Labels wrap around the waveform, so each word is one box with its sound inside. The first tier is along the top, the last along the bottom, and lines through the waveform join them. The author asked for this instead of separate rows underneath. Tiers between them aren't drawn, such as `KAN`. Text and lines only appear once there's room
- Point tiers in TextGrids are skipped, as points have no length

### FacePoser
Source engine games keep a transcript inside each WAV, in a chunk called `VDAT`. `readEmbedded` finds it, and importing the WAV lists it as a separate `.vdat` file, already grouped with the audio. Loose `.vdat` files work too. The format is from `sentence.cpp`, `soundcombiner.cpp` and `phonemeconverter.cpp` in the [Source SDK](https://github.com/ValveSoftware/source-sdk-2013/tree/master/src/public).
- A word's times often don't match its phonemes, and a phoneme can even end before its word starts. Everything else here finds a word's phonemes by their times, so words get their times from their phonemes
- Words without phonemes are left out if others have them. FacePoser leaves some behind which aren't said
- If a transcript with the same name is imported along with the WAV, or the audio already has one, the one inside is ignored
- A damaged transcript doesn't stop the audio from being imported
- Many of these WAVs use Microsoft ADPCM, which browsers can't decode. `Library.decode` tries the browser first, then `readAdpcm`. It gave exactly the same samples as the Windows codec for one real file
- Only importing looks for them. The audio of presets isn't checked, as presets link to their transcripts

Tiers are replaced as a whole and never changed in place. Edits belong in `Labels.js`, and share whatever stayed the same.

## Sentences
A sentence is what some clips say. The author wants there to be no difference between typed ones and imported ones, so any clip with audio and a transcript is one. It's never final: its text, settings and choices are in the session, so it can be changed after reopening. Opening one never searches again, so it sounds the same until something is changed.

### Choosing recordings
`scripts/mixing/` has no connection to the editor, and never touches the page.

| File | What it does |
|---|---|
| `Symbols.js` | Converts the phonemes of any aligner to shared symbols, which are ARPAbet without stress. It works out which alphabet each tier uses. It also knows which phonemes sound similar |
| `Dictionary.js` | How words are pronounced |
| `Guesser.js` | Guesses the words which aren't in the dictionary, and turns numbers into words |
| `Units.js` | The money and units which can be beside a number, such as "$5" and "10km" |
| `Corpus.js` | Every word and phoneme in some recordings, and what's beside each of them |
| `Search.js` | Chooses them |

The data is in `data/mixing/`. `cmudict.dict` is the CMU Pronouncing Dictionary, from https://github.com/cmusphinx/cmudict, with its license beside it. `symbols.json` has the alphabets and similar phonemes, and was written by hand. `spelling.txt` is made from the dictionary by `tools/train-guesser.py`, which needs Python and explains the format.

### Guessing words
The dictionary comes first, then how the recordings say the word, then a guess. `Guesser.js` predicts which phonemes each letter makes from the ones before it, as learned from the dictionary.

- With every 20th word left out of the learning, it got 73% of those exactly right, and 94% of their phonemes. Most of the rest are names, or vowels which sound nearly the same. `tests/guesser/` measures this
- Taking words apart was tried, such as "un" and "friended", or two words joined together. It was wrong much more often than the spelling alone, as most words which look joined are surnames. Only an "s" on the end was better, so that's all it does
- If a second guess is at least half as likely as the best, both are offered, and the search uses whichever fits the recordings best
- Short words with no vowels are spelled out, such as "npc"
- `readNumber` turns numbers into words when a sentence is typed, so they can use whole words from the recordings. A number which a transcript has as it is stays that way
- Money and units are in `Units.js`, which has lists to add more to. `splitPieces` keeps them together when there's a space or slash inside, such as "$5 million", "10 km" and "10km/h". Capitals matter for single letters, so "5m" is meters but "5M" isn't. "5 in" needs to be "5in" to mean inches, and "5 L" to be "5L" or "5 l", as `L` is a phoneme
- Units are always plural unless there's exactly one, so "a $5 bill" is said as "a five dollars bill"
- Guessed words are shown in the window and the status bar, and "Say as" changes them

`findBest` finds the cheapest way to say the whole sentence, not the best choice for each word separately. Each piece has these costs, which are multiplied by its word's settings:
- `before` and `after`: how few labels in a row match on that side. There are no special cases for diphones and triphones, every extra match is just worth less than the last
- `duration`: how far its length is from the usual one for that word or phoneme
- `cuts`: whether it isn't from straight after the piece before it
- Using a similar phoneme costs much more than those, and leaving one out costs the most

After each piece, `addPiece` drops anything which costs more than the cheapest by over a whole cut, as cutting from the cheapest would always be better. Dropping them makes long searches about twice as fast and never changes the result, but it relies on `highestCut` being the most any cut can cost. How well each unit fits is also remembered for each corpus by `getMeasured`, before any weights, so dragging a weight doesn't work it out again.

Settings are percentages, and 100 is normal. Pitch can be another cost once it can be detected. `usesWords` allows whole words, and `usesSimilar` allows similar phonemes even where the right one exists. Similar ones are always allowed where it doesn't. Both are on by default, and the author asked for the second. It rarely changes much, as similar phonemes cost more.

### How they're stored
- An imported clip has nothing stored until it's changed. `joinClips` reads its words from the transcript, and makes a sentence which sounds exactly the same. `getSelected` does this to a copy of the state to show what's selected, and every edit does it again in the project
- Anything which isn't a word or phoneme, such as music, pauses and words which are mostly cut off, is a word with no key whose only part is a "sound". It's never searched for, so swapping a word leaves the rest of the recording alone. `isSpoken` leaves them out
- `joinClips` also makes one sentence out of selected clips which touch on the same track, and updates sentences whose clips were moved, trimmed, split or deleted by hand. That's why the text of a sentence changes after trimming it
- `words` are `{ text, key, pause, say, settings, parts, cut }`. `settings` only has those which are different from the sentence's. `say` is a pronunciation which was typed, or null
- `parts` are what a word is made of: one whole word, or phonemes. They're `{ id, type, key, said, group, start, end, joins, isLocked }`. `key` is what was wanted and `said` is what was used, which is different for a similar phoneme. `group` is null if nothing could say it
- A clip's `parts` are the IDs of those it plays. Parts which follow each other in a recording share one clip
- `sources` are which transcripts it can use, or null for everything in Files. `getTranscriptKey` makes these: a link for presets, or the path and a hash of the labels for files from the computer, as two voices can both have a `words.json`. The labels are the ones from before any changes to the timing. For an imported clip that's only its own recording. "Edit sentence..." can change them. If only some words are edited, the new sources are added to the old ones. `addSessionFiles` changes them if the same transcript is somewhere else when a session is opened
- A sentence with no clips is left out when saving

### Changing them
- Changing some words only searches for those, but what's beside them still counts. Everything after them moves to stay joined up, including other clips on the track which touch the end of the sentence, and the next which touch those. The author chose this over keeping the timing. Clips after a gap never move, so it can grow over them
- Editing the text compares it with the old words, and keeps those which are in both. Sounds stay after the word they were after, and those at either end always stay
- Changing the pack chooses every word again. Sounds are dropped as they're from the old recordings, but long pauses stay as gaps
- Cutting a sentence makes two, each with its own bar, so part of one can be moved by itself. The author asked for this. `splitAt` does it for K and the split tool, and `editBoundaries` for separating clips. Both keep the settings, sources and choices. Anything else which splits clips should use `splitClips`, which keeps the sentence whole, such as stretching a word or taking a sound off a note
- Cutting through a word leaves it on the side with the most of it. The other side has phonemes, or a sound if there's less than half of one. `cut` in `words` marks the pieces, so joining can put the word back. It's forgotten once something else is chosen for them
- Joining clips makes one sentence out of both of theirs, see `combineSentences`. Clips which were never in one are left as they are
- Anything done to clips by hand is kept, such as moving, trimming, splitting and deleting. Nothing records this: `readLayout` notices clips which no longer match their parts. Gaps, volume and pan are kept even if another recording is chosen. That only matters for an edit which skips `joinClips`, for clips on other tracks and for reversed ones
- Choosing an alternative sets `isLocked`, so it's kept when the text or the rest of the sentence changes. Changing the settings for exactly those words chooses them again, and so does "Reset alternatives"
- The edits return false if nothing could be heard. `mixing.try` and `mixing.step` put the state back when they do
- Copying a whole sentence makes a separate one. Copying part of one makes clips which aren't connected, and so does Sentence > Separate sentence into clips

### Making one
Tab opens `SentenceWindow.js` with the text box focused, and Enter adds the sentence at the playhead on the active track. A single word or phoneme works too, and is still a sentence, so it can be changed later.

- New sentences all use one pack, `mixing.picked`, which the window, the Sentence panel and the Phonemes panel show and change with the same `PackMenu`. The author asked for this, as each used to choose its own. It stays once it's picked, until the page is closed or Automatic is chosen. `getNewChoices` decides what it is. Existing sentences keep their own, so changing it never changes them. With one selected, the menus in both panels are for that sentence instead
- Automatic guesses the pack with `getSourceChoices`, from whichever was used last, the timeline or Files. It's the most common pack of the selected clips, or what's selected in Files. Otherwise it's everything. The list has each pack, and each group outside of them. Recordings inside a pack aren't listed, as there can be hundreds
- It lists different ways to say what's typed. The up and down arrows choose one, pointing at one plays it, and clicking one adds it
- Typing never plays anything, here or in the Sentence panel. Only pointing at alternatives and the up and down arrows do. Both are in `AlternativeList.js`, and `SentenceMaker.js` has the rest of turning what's typed into a sentence. The author wants the window and the panel to always share code instead of each having their own. The window used to have a Preview box which played what was typed, and the panel always did, but the author had both removed
- Sentences and alternatives don't play by themselves while the timeline is playing or recording, as the author didn't want both at once. Starting either stops them. `mixing.canListen` decides
- Anything in capitals which is a phoneme, such as `HH`, is a phoneme instead of a word. So is anything in small letters which is a phoneme but not a word
- The Phonemes panel lists every phoneme with an example, as the author asked for help with what can be typed. It's closed at first, and opens from Window or by right clicking the Sentence panel. It shows the pack at the top, and those which that pack doesn't have say which similar one is used instead
- The same window changes the text, pack or settings of an existing sentence, without the list of alternatives. If only some words are selected, it only has those
- Tab still moves between controls in windows and text boxes, and after Shift+Tab has reached a button

The author wants the settings available everywhere a sentence is made, so anything new which makes them should have a `SentenceSettings` too. It builds the controls, including the menu of packs, and changes whatever `getTarget` gives it.

- The menu of packs ends with Add preset, as the author asked. From the window for typing a sentence, that closes it and opens the one for presets, which loses anything typed there
- For new sentences that's `mixing.newSettings`, a `DraftSettings` which the window and the panel share. It stays for the next sentence, until the page is closed. Right clicking a setting resets it
- For an existing sentence, the panel changes the session straight away, as part of undo. The window has a `DraftSettings` of its own, which `changeText` applies along with the text as a single undo
- In the window, Enter or Escape in a number only finishes typing it and goes back to the sentence, so the result can be checked before Enter adds it

The Sentence panel can also make them by itself while nothing is selected, as the author asked. It has a text box, the same packs in a menu, the settings and the alternatives.

- The up and down arrows highlight one and play it, like in the window. Enter adds the highlighted one at the playhead, clicking any adds that one, and they can be dragged to the timeline. The new sentence is then selected, so the panel changes to its settings
- It has the same warnings and errors as the window, above the alternatives so a long list can't hide them. Without any recordings, it says so before anything is typed
- What was typed stays if the text box loses the focus, until it's added.
- With something selected, the menu changes the pack of those words, which chooses them again
- `isNew` in `SentencePanel.js` is for this. The list is kept while the timeline changes, unless the recordings, pack, text or settings do

### Alternatives
The Sentence panel lists other ways to say everything that's selected, together. They're below the settings, and change with them. Pointing at one plays it, and clicking one uses it. Nothing outside the selection changes, but it still counts as what's beside it. They used to be in the right click menu, but the author wanted them here.

- The list is made again a moment after the selection or anything in the session changes, including while a setting is dragged. It can't be clicked while it's out of date
- Nothing is searched while the panel can't be seen. `docking.onRender` is for when it's shown again
- Searching a big voice can take seconds, so `findAlternatives` is a generator. `mixing.findAlternatives` runs it a few milliseconds at a time, and gives up if something changes. After a second of searching, a few are enough
- They can also be dragged to the timeline, as the author asked. This adds a separate sentence there, and leaves the original alone. Dropping one below the last track adds a track. It only has the words or phonemes which were selected, with their settings, and sounds as it did in the list. `addAlternative` does this. `SentencePanel.drag` stops the list from changing until the drag ends, as the browser never says so if what's dragged was replaced

Each one is drawn as the clips it's made of, here and in the window: words, waveform and phonemes, without the bar for their names. The author asked for this instead of text, and for it to look exactly as it would on the timeline while only showing what's heard.

- `ClipStrip.js` and `TimelineView.js` both extend `ClipDrawing.js`, so changing how the timeline draws clips changes these too. Anything which only the timeline has, such as the bar for names, has a method there which does nothing until `TimelineView.js` replaces it
- Each is a `Preview` from `mixing.previews.create`, which is a small session with a sentence in it. `load` gets its sounds and `play` uses `createSchedule`, while `ClipDrawing.js` draws it, so it has the same crossfades and softened ends as the timeline. The fades come from the "Fade" setting of the words, see `getRunFades`, and `getSoundKey` includes them. They use some of the recording on both sides, so snippets are slightly longer than what's heard. `mixing.listen` waits for the peaks beside each fade, so they're always lined up
- There are still no pitch changes or volumes. If `mixing.listen` ever plays those, `ClipStrip.js` has to draw them too
- Every one is as wide as the list, however long it is. The length and the recordings are in the tooltip
- The colour is the track's, and the chosen one looks like a selected clip
- A sky blue line follows whichever is playing, including when typing or the arrow keys play it. `mixing.playing` says where it is
- Alternatives can be from dozens of recordings, which would take gigabytes if they all stayed decoded. `Snippets.js` decodes one, keeps the pieces and drops the rest. Only rows on screen are loaded, from the top, and they're grey with a flat line and a spinner until then. Listening uses the same pieces

More about the search:

- `findAlternatives` searches again and again, and each search avoids the sounds which the ones before used. Otherwise they'd all be the same except for one small piece
- Selections of up to three words can also use phonemes, as there are fewer choices. Similar phonemes are only listed if they're turned on or there's nothing else, so the list matches the settings
- `getSelection` decides what's selected. Part of a whole word can be, such as one phoneme, which splits the word into phonemes once an alternative is used

### On the timeline
- Clips are titled with what they say instead of their file's name, cut off with dots if it's too long. `getTitle` in `ClipDrawing.js` is for those which were never changed, and the one in `Sentences.js` is for the rest. Clips with no words still show the name
- A sentence with several clips has one bar along the top of them all. Pressing it selects every clip, so dragging it moves them all. Labels still drag one clip
- Double clicking a title changes the text. It opens the recording if there are no words. "Open in single view" in the right click menu always does
- The Sentence panel changes what's selected. Selected time is for every word it touches, in any clip, as the author asked. It used to need at least half of a word, so a little of two clips beside each other did nothing. Time inside a single word is for the phonemes it touches instead. The author doesn't want a list of words there, but asked for a text box at the top with the selected words, which can be edited to replace them. It uses `changeText`, like the window, and plays the result while typing. Leaving it empty changes nothing
- An edit can replace the selected clips. Between `mixing.hold` and `release` the same words stay selected. They're counted without sounds, as an edit can remove the pause between two words

## Playing
Pause leaves the playhead where it is. Stop returns it to where playback started. Space plays and stops. It plays silence too, and stops at the end of the timeline instead of the last clip.

Dragging along the ruler only moves the playhead. Ranges are selected on the tracks, see "Selecting".

If there's a range, only the range plays: it starts at the beginning of it, or at the playhead if that's inside, and stops at the end. With looping on the range repeats, or everything up to the last clip if there's no range.

Timeline > Follow playhead is whether the view moves by itself while playing or recording. It's off by default, as the author asked. The author asked for it to only affect that, so dragging the playhead past the edges still scrolls without it, and typing a time and going to the end still scroll there. It's `view.followsPlayhead`. Timeline > Follow behavior is how, which is kept while Follow is off. The author asked for these to be named like Ableton's. With Page, which is the default, the view turns a page at a time. With Scroll, it scrolls to keep the playhead in the middle instead, except near the ends of the timeline, where the view stops and the playhead moves. `view.scrollsContinuously` is the option, `view.canCentre` is whether both are on, and `view.isCentring` is whether it's happening now. Scrolling sideways pauses it, so the user can look elsewhere, until the playhead reaches the middle or leaves the view. Scrolling over the overview zooms to the mouse's place in the bar, which also pauses it. The overview, ruler, tracks and zoom commands share the same easing. `startGlide` accumulates wheel steps and `stepGlide` moves towards the target on each draw. The ruler and tracks keep the time under the pointer steady. Buttons and shortcuts zoom around the visible playhead or the middle of the view. While it's scrolling they follow the moving playhead, as does wheel zoom over the ruler and tracks. Shift + wheel glides sideways at the current zoom. Repeated steps accumulate, and reversing direction immediately drops any remaining movement. Horizontal trackpad scrolling stays direct. Fitting the timeline cancels either glide. Anything new which scrolls sideways for the user should set `isCentring` to false.

The stop button pauses, or goes to 0:00 if nothing is playing. The author asked for this. Space is different: it returns the playhead to where playing started, so the same part can be replayed.

### Metronome
`Metronome.js` ticks on every beat while playing or recording, with a higher sound on the first beat of each bar. The engine starts and stops it, and gives it the same passes it uses for clips, so it stays in time while looping. Changing the tempo, time signature or sound while it's running only replaces ticks which haven't played yet.

- The tempo tapper plays the chosen sound on every tap, even while the metronome is running. The first tap and the start of each bar after it are higher, following the time signature. It finds the best fit through up to 32 taps, rounded to a whole number, which replaces "Tap" on the button. It starts again after 3 seconds without one. The tempo only changes with "Apply", which also closes the panel, so it's a single undo. Its panel is a `dialog` which isn't modal, so look for `dialog:modal` to tell if the page is blocked. Any key except Enter taps while it has the focus, and clicking elsewhere gives the keys back to the page
- To add a sound, add it to `SOUNDS`. They're made from numbers, so there are no files to load
- It plays through `engine.output`, so it's on the level meter in the top bar. That meter shows everything being played, and nothing else. While recording, the microphone is only on its track's meter
- If recording without the other tracks, it plays by itself, and the recording is lined up with it. The microphone can hear it if it's played through speakers

## Recording
Recording starts at the playhead on the selected track, or on the blank row which was clicked, adding tracks to reach it like pasting does. If there's a range it only fills the range, like playback. Pressing record again or the stop button leaves the playhead at the end of the new clip, and Space returns it to where recording started.

- Until it's finished, the recording is `view.recording` instead of part of the project's state, so it isn't in undo and can't be saved. Finishing adds it as one change
- The browser's echo cancellation, noise suppression and volume adjustment are turned off, as they damage music. A stereo recording with two identical sides becomes mono
- It's kept as a 32 bit float WAV, which loses nothing
- While the other tracks play, the start of the recording is skipped by the delays the browser reports for the speakers and microphone, so it lines up with what was heard. The timing was tested by feeding the editor's output back in. Real devices can report too short a delay, and the author found recordings landed too late. Measuring it by playing chirps and listening for them was tried, but the author didn't want it
- The track being recorded on is silent. Edits made to clips while recording are only heard afterwards, as restarting playback would put it out of time. `seek` does nothing
- Browsers hide the names of microphones until one has been allowed, so choosing a device can ask for permission
- Browsers only allow recording on `https` pages and `localhost`

## Selecting
`studio.area` is whatever was last clicked: `"files"`, `"tracks"`, `"clips"` or `"notes"`. It decides what Delete and Ctrl+A affect. After a track is deleted it goes back to clips, so pressing Delete twice can't remove two tracks.

Nothing has a delete button beside it, because those are too easy to click by accident. Use Delete or the right click menu.

Double clicking the space before a clip selects the gap, and Delete closes it. That cuts the time out of that track, or every track if Ripple all tracks is on. There's no gap after the last clip. `view.gap` and selected clips are never set together.

A bracket, `[` or `]`, marks each edge which is being moved, or would be from where the mouse is: white usually, sky blue for the ripple edit tool. `findTrimEdge` decides, and has to match what `press` would do. Clips which share an edge both get one, and so do linked clips. `drawBracket` in `ClipDrawing.js` draws them, and the sides of pitch glides, which the author wanted to look the same. On clips they're the full height, over the title too. Titles are bright, so `drawOverName` in `TimelineView.js` makes the part of anything over them dark.

### Neighbouring clips
Clips which touch on the same track can share their edge. The author wanted to swap between trimming, changing neighbours and joining without tools, as they dislike joining and splitting all the time in Melodyne. The edits are in `Neighbours.js`.
- Dragging an edge only trims the clip which was pressed and any others selected with it, whether or not the line is dotted, as the author asked. What's beside it stays still, so this leaves a gap or overlaps it. Shift (`stretchClip`) always means stretching, which changes both sides at a dotted line so the outer ends stay still. At a solid line only the side pressed stretches. Holding Ctrl (`moveAlone`) too only stretches the one which was pressed. They can be pressed or let go of halfway. Trimming both, and stretching dotted lines without Shift, were tried first
- Each side of the line belongs to its own clip, so which side is pressed decides what's trimmed. `findClip` only reaches outside a clip if there isn't another there
- `isJoined` decides where the dotted lines go. Clips which carry on in the recording and touching clips in a sentence join automatically. A manual choice overrides this. `ClipJoins.js` pairs `joinOut` and `joinIn` with the same signed ID, positive for joined and negative for separate. Splits and merges keep the outer choices. Pasted pairs get fresh IDs. Moving the ends apart drops the choice, so only automatic joins return when they touch again
- K inside a clip splits it with a dotted line. K there separates the two clips and removes their crossfade. Clips which carry straight on from each other have none, so those sound the same. J or double clicking a solid line joins them. Repeating that on a dotted line merges them if `carriesOn` says the recording continues. J also works on selected neighbours or at the playhead. K, J and the split tool never change what's selected, as the author asked (`changeAndKeep` in `ClipEditing.js`). Both halves of anything selected stay selected, and a merged clip or note is selected if any part of it was, so nothing selected is ever lost. That includes notes when their clip is split on the tracks, the range, and whichever of clips and notes was used last. `mergeClips` keeps both ends where they are. One clip can only have one stretch, so different ones are evened out, and everything else comes from the longest clip
- Clips which overlap have no edge to share until they're joined or separated, which trims both so they touch. The author asked for this. J trims them to the middle of the crossfade and saves the rest of it as `tail` and `lead`, so it sounds the same and only the timing is joined. J again merges them if the recording continues. K and the split tool cut at the mouse or playhead instead of splitting either clip, and remove the crossfade. `closeOverlaps` does the trimming, and linked clips meet at the same time. If the mouse is over a crossfade whose clips are both selected, J joins the whole selection. On the piano roll, J and K don't do this yet
- Shift+dragging the line beside a word inside a clip (`findJunction`) splits out what's on both sides, up to the next word boundaries, and stretches them against each other. It only splits once it's dragged, and it's one undo. Shift+dragging the middle of a word still splits it out. Inside the selected time, only its ends do this
- The slip tool slides a dotted line or a crossfade instead, with `slideEdge`. If the clips have different stretches, trimming would repeat or skip some of the recording, so both speeds change slightly by the same ratio to keep the outer ends still. The pitch follows, see "Sliding the edge between notes"
- `findSharedEdges` brings in linked clips on other tracks, and what those are joined to. The Clip panel and trimming to the playhead only change one side
- The ripple edit tool also only changes one side, as what's beside it moves along instead. Shift stretches the clip, or the word on the side of the line which was pressed, and the rest still carries on from it. `rippleEdit` does both. Trimming a dotted edge cuts out or repeats some of the recording, so that line becomes solid
- Holding Shift on an edge stretches even if the selected time ends there, such as after double clicking a word. Anywhere else inside the selected time, it moves what's selected

Where an end of the range is on the edge of a clip, such as after double clicking it, dragging moves both, as the author asked. That's how Audacity does it. While the range is active this changes everything in it, see "Sections". If it's dimmed, only that clip changes: `findSharedEdge` finds the clip, and `findFollowing` in `TimelineDrags.js` decides which ends of the range move. Any other end stays still. Like other ranges, it isn't part of undo.

Every edge works the same way, whether it belongs to a clip, the range, a word or a phoneme: dragging moves it, and clicking moves the playhead exactly to it. `getEdgeTime` says which edge was pressed, so add anything new with edges there. `click` does everything which happens when the mouse is let go without dragging. Clicking an end of the range keeps the range, and clicking anywhere else clears it. Clicking the name or edge of a clip with Shift or Ctrl only changes what's selected (`addClips`). Anywhere else, clicking with Shift or Ctrl moves the playhead and keeps the range and the selected clips (`keepRange`). The range is drawn dimmer, as Delete, Cut and Copy then affect those clips instead. The author likes this, so it's not a bug.

`findClip` says which part of a clip the mouse is over. Dragging the bar with its name (`"bar"`) moves it, dragging its edges trims it, and dragging anywhere else (`"body"`, or empty space) selects a range. It covers every row between where the drag began and the mouse, including empty ones below the tracks. Its ends can be dragged afterwards, which keeps the same rows. A range can be any length, but one with no length is cleared when the mouse is released. Loops last at least 0.01 seconds, however short the range is. There's no separate box selection. Double clicking on a phoneme's label selects its time as a range, and anywhere else within a word's time selects the word. Between words, or without a transcript, it selects all of the clip. On the clip's name, it opens the recording. Holding Shift or Ctrl extends the range to reach it. `findLabel` in `TimelineView.js` finds labels, and ignores ones which are too small to have lines around them. Holding Shift and dragging a word or phoneme splits it out of its clip (`splitWord`), using the same places as double clicking. Without a key, dragging a label moves the whole clip. Users can right click it in Preferences and choose "Use no keys" to split by dragging labels with no key. Holding Shift and dragging inside the range (`splitPiece`) cuts that part out instead and moves it, leaving a gap, as one undo. Everything in the range moves, on every track it covers, whether or not it lines up with words. `findPiece` in `TimelineInput.js` decides which, and `MoveDrag` in `TimelineDrags.js` splits it out, then moves it the same as a clip by its bar. Clicking the bar or a label on the timeline selects the clip. Clicking the rest of it is the same as clicking empty space: it moves the playhead, and clears the range and selection. Escape clears the range too.

`view.range` is `{ top, bottom, start, end }`, where the top and bottom are rows. Those can be below the last track, and the range stays where it is if tracks are added, deleted or reordered. `cutRange` removes that part of the clips on those tracks and leaves a gap, so nothing else moves. Selecting a range with `selectRange` also selects the clips it covers, so they can be moved or changed together, but Delete, Cut, Copy and Duplicate only affect the range. Selecting or moving clips afterwards, or selecting a gap, keeps the range so it can still loop, but those commands affect the clips or gap instead and the range is drawn dimmer. `view.isRangeActive` is whether they would use the range. `getRangeClips` gives the parts of clips inside a range, which is what Cut, Copy and Duplicate take. Duplicate (`duplicateRange`) puts them straight after the range, including any silence at its ends, and moves the range to the copy so it can be repeated. Ctrl+Delete and Ctrl+Backspace (`deleteWhole`) delete all of every clip the range touches instead, and keep the range. Without an active range, they delete the selected clips. Ripple delete uses Shift.

Pasting begins on the selected track, or on a blank row below the tracks if one was clicked since (`view.blankRow`), which adds tracks to reach it. The highest copied clip goes there, or the top of the copied range, and the rest keep their arrangement below it, adding tracks if needed. Finishing a range selects its top track, so cutting and pasting puts it back.

### Edges of several clips
The tracks and the piano roll follow the same rule, as the author asked. Dragging the very start or end of what's selected trims or stretches all of it as if it was one big clip or note. Any other edge only changes its own clip or note, and its joined neighbour when stretching. Dragging an edge used to change the same end of every selected clip, which the author found annoying.

The Edit every edge button after Overwrite brings that back, and does the same for notes. It's also in the Timeline menu. It's `input.editsEveryEdge`, starts turned off, and the browser remembers it. It can't be switched during a drag.

The edits are `moveEdges` and `moveEdgesWithSound` in `Together.js`, and `getTogether` in `TimelineInput.js` decides which clips. With only one clip they're the same as `moveEdge`, `trimLinked` and `trimWithSound`. For notes, see "Timing of notes".

As one:
- `findGroup` in `Together.js` decides if an edge is an outer one, and what changes. With several tracks, only the earliest start and the latest end count. Clips between the selected ones on the same track are included, or they'd run into each other. Other clips are never split or cut, unless Ripple all tracks is on
- Trimming uses `trimSection`, with the clips as `ids` in the range. Trimming inwards can go past whole clips, which removes them
- Stretching scales the gaps too. What's joined to either end makes up for it, including on tracks which begin or end at a different time
- The slip tool only changes the clip which is pressed, and so do its handles

With Edit every edge on:
- Trimming moves every edge by the same distance, each as far as its own recording goes. Stretching uses the same ratio for each, until it reaches a limit. Linked clips stop together
- Selected clips which touch or overlap stretch as one block, or they would run into each other. What's joined after a block makes up for it, like with one clip. Shift+dragging where two of them touch only changes that line, so it still works after K, which leaves both halves selected

Either way:
- Pressing a clip which isn't selected only changes that one. So does holding Ctrl as well as Shift. Clicking an edge first selects only that clip
- Clips which were only selected by an active range change one at a time. Dragging an edge selects just that clip, and Escape puts the range back
- Every edge which would move has a bracket
- `drag.together` is decided when the drag begins. If they're split halfway, `interrupt` follows the same ends with Edit every edge on, or keeps every piece without it, instead of using what's selected by then
- When rippling, later clips move by the total of every edit before them. With Ripple all tracks on, time which several clips lose or gain at once only counts once (`trimTape`), and clips at the same time stretch as one block. Trimming can cut out other selected clips completely if they're short, like in "Sections"

### Sections
Dragging an end of the selected time treats everything in it as one big clip, on every track it covers. The author asked for this, as a way to stretch or trim a whole section. The edits are `stretchSection` and `trimSection` in `Sections.js`, and the drag is `SectionDrag` in `TimelineDrags.js`, which begins where `findSectionEnd` in `TimelineInput.js` says.
- Shift stretches it, from anywhere on that end. Without Shift it trims, but only from the edge of a clip, as anywhere else has to resize the range. Shift can be pressed or let go of halfway. Shift+dragging the middle still splits it out. Ctrl for splitting was considered, but the author found Ctrl uncomfortable before, and it already switches Overwrite
- The range has to be active. Once it's dimmed, its clips are changed instead, see "Edges of several clips"
- Stretching scales the clips and the gaps by the same ratio, so everything stays lined up. It stops once any clip reaches its limit. The lengths of fades stay the same
- Clips which carry on past the end are split there, once it's dragged. Like other dotted lines, what's beside the end makes up for the change, up to the next word (`findLimits` in `SectionDrag`). Pauses and ends of words shorter than `SHORTEST_BESIDE` count as part of the one after, or the end would stop almost straight away. Ctrl stops all of this
- Trimming inwards hides everything between the old end and the new one, even on tracks which end earlier, and keeps what's outside. Clips which are completely covered are removed, so only undo brings those back. Trimming outwards only reveals more of clips which end exactly there, each as far as its recording goes
- If a clip ends where the range does, another which fades into it there isn't part of the section, so crossfades aren't cut (`divide`)
- The ripple edit tool moves everything after it, and keeps the start where it is
- `stretchSection` also returns the clips from after splitting but before stretching, for `overwriteClips`. Otherwise the new pieces would all count as having landed on something

### Snapping and the grid
`SNAPS` in `Grid.js` is the menu beside the magnet. To add a size, add it there. `view.snapId` is the chosen one, `view.showsBeats` is whether the grid counts bars and beats, and `input.canSnap` is whether things snap to it, which the magnet switches. `grid.change` in `GridOptions.js` changes and remembers them. Choosing a size shows the kind of grid it belongs to, and changing the tempo or time signature shows bars and beats.
- The grid's snapping is off until the user turns it on. The dropdown looks disabled until then, but still opens, and choosing a size turns it on. No size is ticked while it's off
- With bars and beats showing, the background alternates between two shades. `getBand` swaps them after as many bars as there are beats in one: 4 bars in 4/4, 3 in 3/4. The author wants this to follow the tempo and time signature only, so it never changes with the zoom
- Clips, their edges, ranges, dropped files and the playhead all snap. With the grid, slipping moves the recording in whole steps from where it was, instead of lining it up with a line. Typing, dragging or scrolling a number doesn't snap. `snapTime` is for a single time, and `snap` is for the current drag
- The grid moves things to the closest line however far it is, like FL Studio. Clips line up by their start. Moving one straight up or down leaves its time alone
- "Grid lines" is the default, like "Line" in FL Studio. It uses the lines on screen, so zooming in makes them finer. A fixed size stays the same at any zoom, even when its lines are too close together to draw
- Clips, words and phonemes are separate from the grid. `input.snapsTo` has a switch for each, all on by default, and they work while the magnet is off. They're ticks at the top of the snap menu, and in the Timeline menu
	- They only attract things within a few pixels, so anything can still be placed freely. With the grid on too, whichever is closer wins
	- "Clips" includes the playhead and 0:00
	- A line down the screen (`view.snapLine`) shows what it lined up with, except for the grid
	- Labels too small to have lines around them are left out, so zooming in gives more to snap to. `Boundaries.js` finds the rest
	- Inside a clip with a transcript, ranges and the playhead only use the rows they cover. The ruler and blank space use every track
	- Trimming and slipping use the clip's own recording, including hidden words. Slipping puts a boundary at either end of the clip
- The two halves of the time signature are separate boxes, so each can be dragged or typed. Typing 3/4 into either sets both
- `addNumberEditing` in `NumberEditing.js` makes a text box work by typing, dragging and scrolling. The knob beside it scrolls too, if it has one. A scroll is one undo, ending after half a second or when anything is pressed. Tempo changes by whole numbers unless Ctrl is held
- Tempo counts quarter notes, whatever the time signature. In 6/8 at 120 BPM, each beat is a quarter of a second

### Closing windows
Windows close with an X in the top right corner, never a "Close" or "Cancel" button. The author asked for this everywhere. File > Close is the only exception, along with the items in right click menus.

- Clicking the dark background outside a window always dismisses it, the same as the X. The author asked for this in every window, with no exceptions. That includes stopping an export, and answering "cancel" to a question
- `addCloseButton(dialog, onClose)` in `Page.js` adds the X and handles the background. Call it for every new `dialog`. Without `onClose` it only closes the window. Put everything inside one element which fills the `dialog`, such as `.window`, as the `dialog` itself counts as the background
- The tempo tapper isn't modal, so it has no background to click. It stays open while the session is used
- Escape has to do the same as the X. If closing does something else, such as stopping an export, listen for the dialog's `cancel` event too
- Buttons along the bottom are only for doing something, such as "Export..." or "Apply"
- A `dialog`'s `close` event can arrive long after it was closed, even once it's open again. Check `dialog.open` before cleaning up in one, as `SentenceWindow.js` does
- Questions from `studio.ask` have the X already, which answers "cancel". Only list the answers which do something, such as "Save" and "Don't save"

### Enter and Escape
Everything which opens should work without the mouse, as the author asked. Enter confirms and Escape cancels or closes, wherever that makes sense.

- Windows: `confirmWithEnter` in `Controls.js` does this for every modal `dialog`. Enter presses the button with the `primary` class, so give each window one. Nothing happens if it's disabled. Without one, such as in Preferences, Enter closes the window
- Buttons reached with Tab are pressed by Enter instead. Those which were clicked aren't, so Enter still confirms. Space ticks boxes
- A text box with its own button, such as the link in Add preset, uses that while it has text in it
- Text boxes outside windows: Enter applies what was typed, and Escape puts back what was there
- Menus: Enter chooses, and Escape closes. Escape also cancels dragging
- If part of a window needs either key for itself, such as choosing a shortcut in Preferences, call `preventDefault`
- Panels which aren't modal handle both keys themselves. In the tempo tapper, Enter applies the tempo and any other key taps

### Greying things out
Anything which can't do anything yet is greyed out, as the author asked, instead of only saying so once it's used. If the reason isn't obvious, a message says why.

- Use `disabled`, as `studio.css` greys out the label with it. Knobs have `setDisabled`. Menu items use `canRun` or `disabled`
- Leave on whatever could fix the problem, and anything which still works. Without recordings, the Sentence panel and window keep their menu of packs, which can add a preset. A sentence which was already made keeps its text box and fade, as neither needs to choose recordings
- It has to come back by itself once it works. `mixing.checkRecordings` does this for sentences when something finishes downloading
- Don't disable a text box while it's being typed in, as browsers don't say it lost the focus
- The Clip panel greys out the settings for sound if no selected clip has any, such as images. Smoothing and Window also wait until the pitch, stretch or formants of one are changed, as they do nothing before that. `isShifted` decides, so moving its notes counts too
- Export preset greys out everything if the browser can't save to a folder or nothing can be exported, and the name of anything which isn't ticked

### Split tool
K splits the clip under the mouse, as the author asked, along with everything else selected if that clip is. It snaps like the playhead does. If the mouse isn't over a clip, or something is being dragged, it splits at the playhead: the selected clips, or all of them if none are. `splitPlace` in `ClipEditing.js` decides, and right clicking has "Split here".

Shift+K, "Split at selection ends", splits at both ends of the selected time (`splitRange`), on every track it covers. The Clip panel changes the whole of every clip which is selected, so this is how to change only part of one. The pieces inside are selected afterwards and the time is dimmed. Sentences are split too, like with K. Clips which only fade into the selected time aren't cut, like in "Sections".

The author asked for this as K and J are hard to reach. It's in `SplitTool.js`, with `ClipSplitting` for the tracks and `NoteSplitting` for the piano roll. The commands still work the same.
- Clicking inside a clip or note splits it there. Clicking a dotted line merges both sides, the same as double clicking with the select tool, and clicking a solid line joins them. The author asked for this, as it used to separate them. K still does. `getBoundaryStep` decides. Dotted lines where the recording doesn't continue, like in sentences, can't merge, so those are separated instead. Separating is drawn as a solid line, and joining or merging as a wide band. Clicking anywhere in a crossfade where clips overlap cuts it there. At an internal striped edge, clicking detaches the sound. A gap without an attached section can still be clicked to join across it
- `find` says what would happen at a point. That's what is drawn, and letting go of the mouse does exactly that, so holding it and dragging adjusts where. Escape stops it
- Clips snap like the playhead does, and also to the playhead. Notes split at the closest peak, which `findCutTime` finds without dividing the recording into notes again each time the mouse moves. It has to match `findNotes`
- Shift (`splitAll`) does every track, but only the edges which would change in the same way as the one clicked. On the piano roll that's every note which isn't a ghost
- Only what was clicked is split, with anything linked to it, not everything selected like K. The same things stay selected afterwards, so it can be used several times in a row
- The second click of a double click is ignored, or it would undo the first
- Clicking within `JOIN_REACH` of an outer edge with no neighbour does nothing but say why, or it would leave a sliver
- Notes with up to `WIDEST_GAP` of noise between them can be joined by clicking the gap. Otherwise clicking the same place twice wouldn't put them back
- Edges between notes are only drawn while this tool is chosen, as the author found them too busy
- Anywhere else, it selects time or moves the playhead like the select tool

Anything which would do nothing should be greyed out. `canSplit`, `canTrim` and `canRippleCutRange` in `Clips.js` decide for edits which depend on the playhead or range. Main buttons lose their accent colour when disabled

### Tools
The tools are in the top bar, so nothing moves when the track list is resized or hidden. Only the select and split tools are available for recordings. The button to add a track fills the empty row below the last track, in the track list. It's hidden with the list, but adding tracks is still in the Timeline menu, in the right click menu and on a shortcut. Below 150 pixels, tracks hide their volume and panning. When hidden, the list only has no width, as its height is what makes the tracks scroll. The tools have shortcuts like any other command: Q, W and E, in the same order as the buttons. S turns the grid's snapping on or off, the same as Premiere Pro.
- **Select** does everything described above
- **Ripple edit** trims or extends a clip, or stretches it with Shift, and moves everything after it. The author wants it to be the same as the select tool everywhere else, including fades, the selected time and every key, so only check for it where later clips move (`isRippling`). Ctrl changes one clip by itself and moves nothing else, the same as it does with the select tool. Dragging the start leaves the clip where it is, so later clips move instead. That snaps to the clip's own words and phonemes, or trims in whole steps of the grid
- **Slip** changes which part of the recording a clip plays, without moving its ends, the same as in FL Studio. Dragging the middle of a clip slides every selected clip, each as far as its own recording goes. A clip which uses its whole recording can't slide. On a dotted line or a crossfade, it slides that instead, see `findSlide`. The author chose this over another key. Clicking, and dragging over empty space, are the same as with the select tool
	- The ends of a clip have the same brackets as when trimming. Dragging one moves that end along with the sound (`trimWithSound`), and the other end is locked, so the sound is hidden or revealed there instead. The author described it as the inverse of the ripple edit tool. A clip which already reaches the end of its recording can only get shorter. With Edit every edge on, it changes every selected clip, like trimming. Words and phonemes snap to the locked end, as well as the edge snapping like usual
	- Holding Shift over a clip shows a handle at both ends (`findHandles`). Dragging one stretches the recording inside the clip (`stretchInside`), and the clip's own ends don't move. The sound at that end follows the mouse, and the other end keeps its sound. The author asked for handles, as it used to work from anywhere in the clip and keep the furthest end still. Shift+dragging the middle slides it as usual
	- Every selected clip stretches by the same ratio, until its own recording runs out or its stretch reaches a limit. Linked clips stop together. Unlike sliding, this can slow down a clip which uses its whole recording
	- Words and phonemes snap to the end which isn't still (`snapInside`), and the grid moves the handle in whole steps. Shift can be pressed or let go of halfway, which switches between moving the end and stretching. `view.dragLabel` shows the stretch beside the mouse. Pressing a clip which isn't selected only stretches that one, even though Shift+click adds to the selection
	- Handles come before dotted lines and crossfades, which only slide without Shift. The rest of a crossfade still slides with it

`input.tool` is the current one. To add another, add a button to `#tools` and a command, then decide what it does in `press` in `TimelineInput.js`. Once it's dragged, `createDrag` in `TimelineDrags.js` chooses its class, so a new kind of drag needs one there.

### Ripple edits
Normal edits never move other clips. The ripple versions have their own commands, which are the usual keys with Ctrl or Shift added, and their own functions in `Clips.js`.
- With Ripple all tracks on, they act as if the whole project was one tape. Time is cut out of every track or added to every track, straight through any clips which are there, and the result sounds the same as doing it to the exported audio. The author asked for this. An earlier version left overlapping clips on other tracks whole, which they didn't want. `cutTime` and `insertTime` do it
- Timeline > Ripple all tracks switches this, and so does right clicking the ripple edit tool. It starts turned off, as the author asked, so only tracks which are part of the edit change. It's `input.ripplesAllTracks`, and the browser remembers it. Closing a gap uses it too
- Ripple cut only copies what was selected, not what it cuts from other tracks
- With only the edited tracks, `closeSpans` fills time which was removed separately on each, but only where nothing else is using it, so clips never end up overlapping
- `rippleEdit` is for the ripple edit tool. Unlike `trimStart`, it can reveal the start of a clip which is already at 0:00
- `insertTime` makes room for pasting and duplicating. A clip in the way is split, and its second half moves
- Ripple trimming the start moves the playhead back to where the clip begins, so it stays on the same sound
- Ripple delete does nothing if files or tracks were clicked last. For notes, see "Piano roll"

### Overwriting
Clips which land on others usually overlap, which makes a crossfade. The author wanted a way to replace what's underneath instead, so the Overwrite button after the tools does that, as well as O and the Timeline menu. It's `input.overwrites`. It starts turned off, and the browser remembers it.
- It applies to anything which adds, moves or lengthens clips on the timeline: pasting, duplicating, dropping files and alternatives, new sentences, recording, dragging clips and their edges, moving or trimming to the playhead, and the start and length in the Clip panel. Ripple edits make room instead, and dragging the corners of a crossfade still changes the overlap
- `overwriteClips` in `Clips.js` compares the clips with an earlier state to find where they landed. Clips which were added or moved cut everything under them. Those which changed length only cut what they newly cover, so a crossfade at the other end stays. Clips which changed together never cut each other
- New edits which can put clips on top of others should end with `editing.overwrite(state)`, or `overwriteUnder` while dragging on the timeline
- Like `cutRange`, it only hides what was cut, so trimming brings it back, and it cuts the same time out of linked clips. Clips which were completely covered are removed, and only undo brings those back
- Every movement of a drag starts again from the beginning, so nothing is lost by passing over a clip
- Ctrl (`switchOverwrite`) switches it while held, when moving or trimming clips. Not while stretching or with the ripple edit tool, where Ctrl already means changing one clip by itself, and not when dropping things from outside the timeline
- Notes on the piano roll don't use it yet, see `todo.md`

## Commands and shortcuts

The menus along the top are in `Menus.js`. Edit has the commands for changing the selection, with ripple cut, paste, duplicate and delete in Ripple editing. Timeline adds tracks and sentences and has Overwrite, Ripple all tracks, snapping, Bars and beats and the two options for following the playhead. View has zoom, pitch, video and UI scale. It shows piano roll options in multitrack and spectrogram options in single view. Window lists the panels and track list.

Right clicking shows actions for what was clicked, with deletions at the bottom. A clip has Trim for trimming to the playhead. Edit sentence stays at the top and Sentence groups the other sentence actions. Right click a note for pitch and timing edits, or empty piano roll space or the keys for display settings. Right click empty space in Files for Import, Add preset, New folder and Select all. A file's menu has actions for that file or selection, including recovery options at the top when needed.

Preferences opens on Audio and keeps the last selected tab while the page is open. Keyboard shortcuts and Mouse shortcuts each have their own scroll position and reset button. Use the left and right arrows on the tabs to switch. The Mouse controls reference expands below the mouse bindings.

To add a command, add it to `COMMANDS` in `Commands.js`. The comment there describes what each one can have. It then appears in Preferences and its shortcut works. For a button, add one to `index.html` with the same ID and set `hasButton`, which also gives it a tooltip. For a menu, use `getItem(id)` in `Studio.js`, which fills in the name, shortcut, tick and whether it's disabled. Its second argument replaces any of those, such as "Delete gap" instead of "Delete". Don't write commands out as menu items by hand.

Menus disable commands which have nothing to do, but shortcuts still run them, so each one has to cope with that. Some say what's wrong, such as grouping files which can't be.

Most commands work while something is being dragged, see `runWhileDragging`. A command which edits the project needs `dragging: "edit"`, or the drag would undo it. `interrupt` in `TimelineDrags.js` finishes the drag so far, runs the command, then carries on from the result, so each part is its own undo. Undo itself waits until clips are released, and commands which open windows, switch sessions or record don't work during any drag. Splitting keeps every piece selected, so it can be repeated while dragging.

The browser remembers only the shortcuts which were changed. Keys never belong to two commands: choosing keys which are in use takes them from the other command. Escape and the keys inside the file list can't be changed, and Tab can't be chosen. It's only the default for "Add sentence".

Browsers keep Ctrl+N, Ctrl+W and Ctrl+T for themselves, and a page in a normal tab never hears about them, so `preventDefault` can't help. Chrome and Edge do pass them on when the editor is installed as an app ("Install page as app" in the browser's menu) or is full screen. So New and Close have those keys as well as Alt+N and Alt+W, which work everywhere. A command's first key is the one menus show, so put one which always works first. In text boxes, only the commands in `WORKS_WHILE_TYPING` in `Studio.js` work, and only with Ctrl.

Preferences shows held modifiers while waiting for a shortcut. Release Shift, Ctrl, Alt or a combination of them to assign it. Command counts as Ctrl. Modifier-only shortcuts run on release, so using Shift with another key or scrolling with Shift held won't also run the Shift shortcut. Lock keys can be assigned too.

Under Mouse shortcuts, click the keys beside a gesture and press the replacement keys. The gesture stays fixed. For example, assign Ctrl+K to splitting out a word and hold both keys as you start dragging it. Right click to remove or reset bindings, or to choose which timeline action uses the wheel alone. That's also the No keys button, which is only there while waiting for keys. The mouse instructions in this document describe the defaults.

Scrolling zooms, Shift and scrolling moves sideways, and Ctrl and scrolling moves through the tracks. The piano roll is the same. The author tried it with Ctrl for zooming, and preferred this. Scrolling over the track list without keys always moves through the tracks, except that knobs and numbers there use the wheel themselves. Ctrl there changes the height of the tracks. `turnWheel` in `TimelineInput.js` does this. It leaves plain vertical scrolling to the browser, which is smoother, and does everything else itself, or Ctrl would zoom the whole page. Single view has no tracks to move through, so Ctrl moves sideways there. Trackpads can always move sideways without any keys, and pinching always zooms. Browsers say Ctrl is held while pinching, so `isCtrlHeld` remembers if it really is.

Mouse shortcuts share the keyboard shortcut storage and reset controls. Actions compete for keys within the same context, such as scrolling the timeline. The same keys can be used for other gestures and for keyboard commands. When a command shares its keys with a mouse action, tapping the keys runs the command on release. Using the mouse while holding them cancels the pending command.

Clicking a button, slider or tick box never leaves it focused, or it would take keys such as Space from the shortcuts. `releaseFocusAfterMouse` in `Controls.js` does this for the whole page, so new controls don't need anything. Those reached with Tab keep the focus until the mouse is used, or Escape or Space is pressed. Enter presses them. Space never does unless the user removes its shortcut, so it always plays or stops. Text boxes, the file list, menus and windows keep it as usual.

## Panels

Right click a standalone panel's tab or the space beside it and choose Hide header. Restore it from Window. Window always lists Show piano header or Hide piano header, even when Piano is closed. Shared tab bars stay visible so you can switch tabs. Reset layout hides Piano's header and shows the others.

View > UI scale changes the size of the whole editor from 50% to 200% in steps of 25%. It starts at 100% and the browser remembers the choice across sessions. Stacked panels share the available height in proportion to their saved sizes.

CSS zoom applies to the root element. Use `uiX`, `uiY` and `uiBounds` from `UiScale.js` for positions that need to match layout sizes such as `clientWidth`. Use `pixelRatio()` for drawing canvases at screen resolution.

To add a panel, put its element in `#parked` in `index.html`, then list it where `Studio.js` creates `Docking`. Add it to `DEFAULT_LAYOUT` if it should be open at first, which is also where it goes when it's opened again. Its side is where it opens if nothing it's beside there is open. If the default changes, use "Reset layout" in a panel tab's right click menu to see it. The Window menu lists it automatically.

- A tick in the Window menu means the panel is open somewhere, even behind another tab, and unticking it removes it completely. The author asked for this, as it seemed to choose which tab was in front before
- `findUsualPlace` decides where a panel opens: a tab beside those it shares a group with in the default layout, or above or below its neighbours there. So Sentence goes next to Clip, and Video goes below them, wherever those were moved to
- Closed panels, and those behind another tab, are moved back to `#parked`. Their elements always exist, so other code can use them without checking
- Show messages with `showMessage` in `Page.js`, or `setStatus` for the status bar. Both take a tone, which is `"warning"`, `"error"`, `"busy"` or nothing. The status bar is one line which cuts off the end, and its tooltip has the rest. Use `summarise` for several problems
- Panels which can be completely blank have a `.hint` saying what to do. The style sheet hides them once there's something to show, except `SentencePanel.js` hides its own
- The timeline is the main panel. It can be moved but not closed, and takes the leftover space when the window is resized

## Icons
Each icon is a file in `icons/studio/`, 16 by 16 pixels. The style sheet uses them as masks filled with the text colour, so they can turn sky blue. Only the shape matters: any colour in the file is ignored, and transparent parts stay empty.

To add one, save the file, add a `.picture.name` rule beside the others in `studio.css`, then use `<span class="picture name"></span>`.

## Drawing
The timeline is as long as its clips plus some space after them, or 30 seconds when empty. It grows as they move later, but never gets shorter by itself, or moving clips earlier would zoom in. "Fit to window" zooms to the clips, but leaves the length alone, as the author expects it to only change the view. Opening a project starts without any space the clips don't need. Adding the first clip only zooms out, and only if everything was visible and the clip is too long to fit. It used to shorten the timeline to a short clip, which the author disliked.

The view can scroll past the end, like in FL Studio, Premiere Pro and Ableton, as the author asked. This doesn't change the length:
- `view.reach` is the length, or the end of what's visible if that's later. The overview, grid, seeking and selecting use it, so they work out there
- Zooming out still stops at the length. If it's past the end, it comes back as it zooms out, so zooming out fully always shows the whole timeline
- Only scrolling and dragging go past the end. `setView` needs `canPass` for that, so turning pages or following the playhead doesn't show empty space. `view.isPast` stops the next draw from pulling it back
- Selecting a range or adding a clip out there makes the timeline longer
- Single view still stops at the end, as recordings have nothing after it

One canvas covers the visible part of the timeline, and only the clips in view are drawn. The playhead is a separate element, so playing only redraws clips when the view scrolls. That's every frame if the playhead is centred. `getFade` remembers what it found until the frame is finished, as every clip asks for its fades several times. The piano roll gives `addShifts` a filter, so it only works out the pitch of the notes each clip plays instead of every note in its recording. `drawSentences` groups the clips by sentence once, and only makes the titles of those on screen. The Files panel isn't updated while dragging. With 2,005 clips on 12 tracks in Chromium on the author's computer, JavaScript took 2.6 ms to draw everything and 5.6 ms per movement while dragging every clip.

### Spinners
Anything which makes the user wait for an unknown time has a small turning wheel, as the author asked. Anything with a percentage, a count or a bar doesn't need one.

- The style sheet hides each one for its first 0.3 seconds, so quick things don't flicker. Nothing else has to wait or use a timer
- For text which says what's being waited for, add the `busy` class and the wheel goes after it. `studio.setStatus(text, "busy")` does this for the status bar, until the next status replaces it. So every wait has to end with another status, even if it fails or is cancelled
- `Spinners.js` is for canvases. The wheels are elements on top, so the canvas isn't drawn again to turn them. Pass `show` everything that's waiting on each draw. Those with the same key as before carry on turning
- Clips are grey with a wheel in the middle while their recording is downloaded or decoded, or their image is read, as the author asked. `ClipDrawing.isLoading` decides. Each clip has its own, even in sentences, so they get their colour back one by one. If all of a sentence's loading clips are too small for one, it has one on its name instead
- Stretched and shifted clips also stay grey, with a flat line, until their sound has been made for the first time, as they're silent until then. The author found it confusing when a waveform was shown but couldn't be heard. `hasBeenReady` remembers which have been ready
- After that, clips have one on their name while their sound is being made again, or the peaks on screen or for their fades are being found. They keep their colour, and sentences share one. `TimelineView.isWorking` decides
- The overview draws clips whose recording is loading in the same grey, with no wheels as there's no room. It's only drawn again when something changes, so call `view.showLoading` when a recording starts or stops loading
- Nothing redraws the timeline as downloads progress, only when they start and finish. Start them with `PresetFiles.startDownloads`
- The piano roll has a grey band wherever the notes of a clip aren't known yet, with a wheel for each clip. It covers every row, as the pitch could be anything. `PianoRoll.getLoading` finds them, from when the download starts until the pitch is found. They're elements from `Spinners.js`, so they wait 0.3 seconds too. Ghost notes have none, as they would cover the notes in front
- Each piece of an alternative is grey until its sound is ready, see `ClipStrip.isLoading`. They share one wheel, as pieces can be tiny
- The corner of single view has one while the pitch or spectrogram on screen is being found. Searching ahead for clips off screen doesn't count, as that can take minutes
- A wheel can't appear while the page is frozen, so slow work on the page itself has to be split up or moved to a worker instead
- Opening a session with many recordings used to freeze the page as each one finished decoding. The wheels weren't the cause, as hiding them made no difference. `Peaks.js` now only reads the parts of a recording which are drawn, `ShiftWorker.js` mixes the channels together instead of the page, `Shifter.getKey` remembers its last answer for each run, and the dictionary lets the page draw before the spellings are read

## Playback
A clip with no volume changes plays the original samples exactly, and splitting it can't be heard. This only holds because `scheduleClips` rounds to whole samples, and ends each clip a quarter of a sample early: without that, rounding errors occasionally made a clip one sample too long, which doubled up with the next clip. The checks cover this.

The browser converts recordings to the sample rate of the user's audio device when importing, so "exactly" means after that conversion.

Browsers can't play backwards, so `getReversed` in `Crossfades.js` makes a reversed copy of the part a clip plays, when it's scheduled. They're remembered for playing again, and clips inside a part which was already reversed share it. Together they never take more memory than the recording. `getClipSound` gives reversed clips the original buffer with `isBackwards`, and a position which counts from its end, so anything which reads that sound has to turn it around. Fades and softened ends do with `crop`, as they only need a moment of it.

The author asked for volume to have no upper limit. `LOUDEST` is 300 dB, only because a clip and its track multiply together, and the browser's audio can't hold more than about 770 dB. Going past it would play nothing.

Panning turns down the opposite side, which keeps the centre exact. `StereoPannerNode` isn't used because it makes mono recordings 3 dB quieter in the centre. Clips and tracks use the same method, but a clip only gets the extra nodes once it's panned.

`Engine` only schedules clips which start in the next 3 seconds, and `lookAhead` adds more as it plays. Clips which haven't started still use processing time: with everything scheduled, a real session with 4000 clips played at 32% of its speed, and pressing play took about 0.4 seconds. Looking ahead, it keeps up, and pressing play takes about 0.02 seconds.

- `createSchedule` makes the plan for one time through, and its `addUntil` schedules more of it. `scheduleClips` does all of it at once, for exporting
- It looks 90 seconds ahead while the page is hidden, as browsers can slow its timer down a lot after a long silence
- Clips which are scheduled late, such as after the page froze, skip what was missed so they stay in time
- `trim` disconnects clips which have finished, as those use processing time too
- Each clip gets the volume and panning it has when it's scheduled. Anything else needs playback to restart, see `getTiming`

Playback can begin before everything has loaded. Clips with no sound when they're due are skipped, and `addMissed` starts them partway through once they have some, in time with the rest. If one fades into another clip, playback restarts from the same place instead. `Engine.update` does this, so call it whenever a sound could have become ready. It used to pause when a recording finished loading, which looked like the audio was broken.

For looping, `Engine` schedules each repeat a few seconds early with `scheduleClips`, at exact samples, so there's no silence or overlap between them. Every repeat shares the same track nodes.

The level meters measure after track volumes, panning, mute and solo. They have to use the audio thread: measuring from the page misses loud sounds whenever the page is busy. The peak number is the loudest since playback last began from stopped, rounded up so it never claims more headroom than there is. Clicking a meter clears it. Each track keeps one measuring node (a "probe" in `Engine.js`) for as long as it exists, because they run until they're told to stop.

Volume and panning changes are heard immediately. Other edits to clips restart playback from the same place once they're finished.

### Memory
`MemoryUse.js` shows roughly how much memory the editor uses in the bottom right, once a second. Its tooltip has what uses it, and how big the session's original files are.

Browsers only tell a page its real memory use if the server sends special headers, which GitHub Pages can't. So this adds up what the editor keeps: decoded audio, sounds made for clips, and pictures. It leaves out small things such as transcripts and waveform summaries, recordings on their way to a worker, and the browser itself, so Task Manager shows more. Original files are listed separately, as the browser decides whether those are in memory or on disk. Add anything new which keeps a lot to `measureMemory`.

## Checks
Open `tests/studio/` in a browser. `Checks.js` runs them, and there's a file for each area:

| File | Checks |
|---|---|
| `ClipChecks.js` | Editing clips: cutting, trimming, stretching, joining, ripples and sections |
| `TimelineChecks.js` | Using the mouse on the timeline, and its zoom, scrolling, grid and tempo |
| `PianoChecks.js` | The piano roll |
| `SoundChecks.js` | Pitch, crossfades, playback, recording and exporting audio |
| `LabelChecks.js` | Transcripts, and clips following their timing |
| `FileChecks.js` | The Files panel, presets and files on the user's computer |
| `SessionChecks.js` | Undo, saving and opening sessions, and remembered settings |
| `PictureChecks.js` | Videos and images |
| `ControlChecks.js` | Shortcuts, commands, number boxes, docking and other controls |
| `MixingChecks.js` | Sentences |
| `PageChecks.js` | The real page, see below |

To add one, call `check` in the function for what it's about. New functions also have to be added to the list at the end of their file. `Helpers.js` has what they share, such as example sessions.

If one of them breaks, that counts as a failure and the rest still run.

Most of them run parts of the editor by themselves, so they can't tell if the page puts them together wrong. `PageChecks.js` is for that. It opens the real `index.html` in a hidden frame with its own settings, then sends it mouse and keyboard events. It covers the basics which would make the editor useless if they broke: selecting time with every tool, selecting, moving and trimming clips, undo, copying, pasting, deleting, splitting and the playhead. Each check also fails if the page had an error during it. When adding something which people would use all the time, add a check there too. It gets the editor from `Studio.js`, which exports it only for this.
