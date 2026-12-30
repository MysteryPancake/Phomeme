# The new editor

Notes on `studio.html` and `scripts/studio/`. It was written from scratch to replace `editor.html`, see `design.md` for the plan.

## What works
- Importing audio, from the File menu, by right clicking or by dropping files. Anything the browser can decode works
- Moving, trimming, splitting, copying and deleting clips, on any number of tracks
- Recording from a chosen microphone, while hearing the other tracks
- Reversing clips, from the Clip panel, the menus or a shortcut. It has no keys by default
- Selecting a range of time on one or more tracks, to cut, copy, delete or loop it. The whole project can loop too
- Selecting the gap between two clips, and closing it
- Ripple versions of delete, cut, paste, duplicate and trim, which move later clips to fill the space or make room
- A level meter on each track, and one for everything together. While recording, the track being recorded on and the main one show the microphone
- Holding Ctrl for fine changes to any slider, dial or time
- Reordering, renaming and resizing tracks. Dragging one below the last adds more tracks above it. Volume, panning, mute and solo
- Selecting, dragging, reordering and deleting several files at once
- Right click menus for clips, tracks, files, the ruler, the overview and panel tabs
- Keeping the playhead centred while playing or recording, under View. The browser remembers it
- Keyboard shortcuts which can be changed, under Edit > Preferences
- Panels which can be moved, stacked as tabs, resized and closed. The browser remembers the layout
- Undo for everything which changes the project
- Saving and opening sessions as `.phomeme` files, and locating audio which is missing
- Importing Gentle and TextGrid transcripts, and showing their labels on clips
- Clicking a word or phoneme to select its time, or dragging it out of its clip
- Downloading preset voices, including ones people host themselves
- Several sessions open at once, in tabs inside the timeline. They share one list of files, and clips can be copied between them

Not built yet: editing labels, sentence mixing, crossfades (overlapping clips play on top of each other), pitch and stretching, and exporting.

## Files
| File | What it does |
|---|---|
| `Studio.js` | Connects the page's buttons and shortcuts to everything else |
| `Project.js` | Holds the session being edited, undo and redo |
| `ProjectTabs.js` | The row of open sessions |
| `Clips.js` | Every edit, as plain functions which change the project's state |
| `Library.js`, `Peaks.js` | Decoded audio, and the summaries which make waveforms fast to draw |
| `Engine.js` | Playback. `scheduleClips` works on an `OfflineAudioContext` too, so exporting can use it |
| `Recorder.js`, `RecorderWorklet.js` | Recording from a microphone. The second runs on the browser's audio thread |
| `RecordingSettings.js` | The chosen microphone, which the browser remembers |
| `Wav.js` | Makes WAV files. Exporting can use it too |
| `TimelineView.js` | Draws the timeline, and converts between pixels, times and tracks |
| `TimelineInput.js` | Mouse editing |
| `TrackHeaders.js` | Track names and buttons, and reordering tracks |
| `Meter.js`, `MeterWorklet.js` | The level meters. The second measures on the browser's audio thread |
| `MixControls.js` | The pan dial and volume slider, shared by tracks and the Clip panel |
| `FileList.js` | The Files panel, which lists sessions and audio |
| `Menu.js` | Right click menus, and the menus along the top |
| `Docking.js` | Movable panels |
| `Shortcuts.js` | The list of commands, and which keys they use |
| `Preferences.js` | The Preferences window |
| `Overview.js` | The bar along the top. `tests/psola/` uses it too |
| `ProjectFile.js` | Reading and writing `.phomeme` files |
| `Presets.js` | Downloading presets, and checking they're safe |
| `PresetWindow.js` | The window for choosing presets, and adding them by link |
| `PresetGroups.js` | The presets in the Files panel, and their downloads |
| `Transcripts.js` | Reads transcripts, and matches them to recordings |
| `Folders.js` | The folders the user has picked, which the browser remembers |
| `FileFinder.js`, `MissingFiles.js` | Working out which files are the missing ones, and the window which lists them |
| `Controls.js`, `Time.js` | Small shared helpers. The first decides how much Ctrl slows dragging |

`Clips.js`, `Project.js`, `Peaks.js`, `FileFinder.js`, `Wav.js`, `ProjectFile.js`, `Transcripts.js` and `Time.js` never touch the page, so they can be tested alone.

## The project
`project.state` is plain data which can be saved as JSON:

    {
        nextId,
        groups: [{ id, name, audio, duration }],
        tracks: [{ id, name, color, volume, pan, muted, solo, height }],
        clips: [{ id, group, track, start, offset, duration, volume, pan, reversed }]
    }

- Times are in seconds, volumes in decibels, and `pan` is from -100 (left) to 100 (right). `offset` is where the clip begins in its recording. A clip's `start` can be negative
- `reversed` is left out unless it's true. A reversed clip plays the same part of its recording backwards, so `offset` is still the earliest time it uses, which is heard at the clip's end. Use `toRecordingTime` and `fromRecordingTime` in `Clips.js` to convert times instead of adding `offset`
- `height` is in pixels, and is left out until a track is resized by dragging its bottom edge. Rows can all be different, so use `getHeight`, `rowToY` and `yToRow` in `Clips.js` instead of multiplying. Short tracks hide their meter, then their volume and panning, and clips on them hide their labels
- `color` is an index into `TRACK_COLORS`. The order of `tracks` is the order on screen
- `audio` is an ID in the library. Audio isn't part of the state, so undo doesn't copy it

### Changing it
Never change `project.state` directly, or undo and redrawing will miss it.
- `project.change((state) => ...)` makes one edit
- For dragging, call `begin()`, then `update((state) => ...)` for each movement, then `commit()` or `cancel()`. Each update starts again from how things were at `begin()`, so give it the total movement, not the difference. The whole drag is one undo

Everything on screen updates through `project.onChange`. The selection, range, gap, view and playhead aren't part of the project, so they aren't saved or undone.

## Sessions and files
This follows the old editor. The Files panel is one list of everything which is loaded: sessions, and the audio they can all use. New things go at the end, and dragging reorders them. The tabs have their own order, which is also changed by dragging. A session isn't a container for files, it only uses them. The code calls a session's state a project, and its place in the list a tab, even when it isn't open.

- `studio.sessions` is every session in the list, and `studio.tabs` is the ones which are open. `studio.audioFiles` is the audio
- Importing only adds to the list, so it isn't an edit and can't be undone. Double clicking audio puts it in the current session. Double clicking a session opens it
- `state.groups` is only the files a session has used. `placeFiles` adds a group the first time a file is placed. Groups stay if their clips are deleted, but aren't saved
- Loading exactly the same file twice gives the one which is already listed
- Closing a tab only hides the session. It stays in the list with its undo, view and unsaved changes, so closing doesn't ask anything. That's why its close button is safe, when the author otherwise finds those too easy to click by accident
- Deleting a session from the list is what removes it, and asks about unsaved changes. Its files stay in the list
- Deleting audio deletes its clips from every session, as an edit each of them can undo. It asks first if any session uses it, open or not. Audio which no session uses is deleted without asking. `listUsedFiles` lists the audio again if undo or pasting brings its clips back
- Only deleting takes something off the list, even a session which was never used
- There can be no sessions open. Then `studio.tab` is `studio.nothing`, an empty stand-in so other code doesn't need to check, and the timeline is hidden. It must never be edited: add commands which work without a session to `withoutSession` in `addShortcuts`, and disable the rest in menus with `hasSession`

### Switching
There is one `Project`, one `TimelineView` and one of everything else on the page. Switching tabs changes what they hold, instead of building the page again. `showTab` puts the current one away and brings out another.

| Kept for each session | Where |
|---|---|
| State, undo, redo and what was last saved | `tab.session`, made by `createSession` in `Project.js` |
| Zoom, scrolling, playhead, range, looping, and selected clips, track and gap | `tab.view`, made by `createViewState` in `TimelineView.js` |
| Where playback starts, name and file | The tab itself |

The Files panel, copied clips, snapping, the centred playhead and the panels are shared. To make something else in the view belong to each session, add it to `createViewState`.

- `tab.view` and `tab.cursor` are out of date for the tab on screen. They're only filled in when switching away
- Anything which waits, such as importing, has to remember which tab it began in, as the user can switch or delete it meanwhile. `getProject(tab)` edits a session which isn't on screen
- Switching pauses playback, and finishes a recording or a drag in the session it was started in
- IDs are only unique inside one session. Audio IDs are unique across all of them, as they share one `Library`. `pasteOnRow` uses this to bring recordings along with pasted clips
- Audio is only removed from the library once it isn't listed, copied, or in any session's undo
- Opening a file which is already loaded shows its session, if the browser can tell. Files which were dropped in can't be recognised

### Names
Double click a tab to rename it, or right click it. The name is always the file's name, and the editor can't rename files. So renaming a session which has a file counts as an unsaved change, and saving it asks where to put a new file. The old one is left alone.

Browsers keep Ctrl+W and Ctrl+Tab for themselves, so closing and switching have no shortcuts until the user chooses some.

## Session files
A `.phomeme` file is JSON: `{ format, audio, state }`. It doesn't contain any audio. `audio` gives the path, length and transcript of each file, by its ID:

    "audio": { "audio1": { "path": "voices/a.wav", "duration": 6, "tiers": [] } }

An earlier version was a ZIP with the audio inside. The author chose JSON, as sessions only use files and shouldn't copy them. Opening checks everything first, and refuses damaged files instead of half loading them. The format has no version number, and nothing converts old files. Phomeme hasn't been released, so change the structure freely and don't add code for older ones.

### Missing files
Browsers can't open a file from its path, so audio is missing whenever a session is opened, unless it can be found without asking. A missing file is in the library and the Files panel as usual, with no `buffer`. Its clips can be edited but are silent and drawn in red. `fillAudio` gives it the audio, which fixes every session and their undo at once.

Files are looked for in this order:
1. The Files panel, by name and length
2. The last 10 folders the user picked, if the browser lets the page read them without asking
3. Remembered folders which need permission, after pressing a button in the Missing files window. The browser only asks after a click. It asks for one folder at a time, starting with those named in the missing paths, and stops once everything is found
4. Wherever the user says, in the Missing files window. They can locate one file, or choose a folder to search along with the folders inside it

- `rankMatches` decides which files to try: the same name, then the same name with another type. If several match, those in the most similar folders are first. A file is only used by itself if its length matches too, as names like `1.wav` are common
- A file the user located is always used, after asking if it's too short. The session remembers its new name and length
- Picking a file doesn't let the page see the others beside it. So after one is located, the window suggests its folder, and the browser's picker opens there. A desktop app could skip this, as it could read folders itself, but there isn't one
- The full path is never known. It's only a name, unless the file came from a chosen folder
- Folders are remembered as handles in IndexedDB, not as paths. Chrome and Edge can do this. Other browsers only keep the files from picked folders until the page closes
- Importing or dropping a missing file finds it too. Sessions can be dropped along with their audio

### Recordings
A recording isn't in any file at first, so its library item has `isUnsaved`. Saving a session which uses one offers to save the recording too, beside the session. Existing files are never replaced: it's given another name if needed, and the session is saved again to refer to it. Leaving the page with unsaved recordings gives a warning.

## Presets
File > Add preset lists the voices in `presets.json`, then those the user added by link, which the browser remembers. Ticking a voice picks all of it, and opening it allows picking particular recordings.

What was picked appears in the Files panel straight away, as a folder with only those recordings in it. Adding more from the same preset puts them in the same folder. The author asked for this instead of a separate panel, and for each row to show what it really contains, such as "Transcript + audio".

- `PresetGroups` calls a folder a group and each recording in it a part. Parts aren't in `studio.audioFiles` at first, as only their downloaded files are kept. All 57 minutes of Rosen is 54 MB like that, but over 1 GB once decoded
- `usePart` decodes a part the first time it goes on the timeline, and adds it to `studio.audioFiles`. `findPartFile` matches the two by link, and the Files panel then shows the file inside the folder
- Rows in the Files panel have the ID of the part, not of its audio. `getAudioFiles` and `findPlaceable` accept either
- Failed downloads stay in the list so they can be retried, from the right click menu
- Folders aren't saved. A session's own recordings are listed by themselves when it's opened, unless their folder is there

A used recording's `path` is its link, so sessions which use it download it again when they're opened.

### Format
A preset is an `index.json`, either a list of recordings or an object with details:

    { "name": "Voice", "author": "Me", "description": "...", "recordings": [
        { "name": "Poem", "audio": "audio/poem.mp3", "transcript": "audio/poem.json" }
    ] }

- Each recording needs `audio`, `transcript` or both. Links can be relative to the index. `video` is listed in the window but not downloaded yet, and anything else is ignored
- A plain list has no name, so it's named after its folder. `index.html` can only read plain lists with full links
- A GitHub repository can be added by its link, without GitHub Pages. Its `index.json` is read from the default branch. Other hosts have to allow other sites to use their files (CORS)

### Safety
Anyone can host a preset or share a session, so neither is trusted.
- `checkLink` only allows `https`, or `http` on the user's own computer. Use it for every link which comes from a file
- `download` has a size limit for each kind of file, which it counts itself. Audio over 3 hours is refused before decoding, if the browser can tell how long it is
- `readIndex` copies only the values it expects. Names lose invisible characters, and must only be shown with `textContent`
- Opening a session asks before downloading from anywhere which isn't in the folder of a listed preset, or a session could reveal who opened it

## Transcripts
A transcript is a list of tiers, like in Praat: `{ name, labels }`, where the labels are `{ start, end, label }` in order. Nothing links tiers except their times, and nothing assumes they're words and phonemes. Gentle gives `words` and `phones`, WebMAUS gives `ORT`, `KAN` and `MAU`.

- They're in `tiers` on the audio's library item, not in `project.state`. So every session shares them, and copying the state for undo stays fast. Attaching or removing one can't be undone, but does make the sessions which use the audio unsaved
- Sessions save them, unlike audio. If a session is opened when its audio already has a different transcript, the one already loaded is kept, and the status bar says so
- Importing attaches a transcript to the audio with the same name, preferring audio imported along with it. If none or several match, it says so instead of guessing. Dropping one transcript onto a clip or a file, or using their right click menus, works with any name
- Transcripts which last over a second longer than the audio are refused, as they're probably for something else
- Labels keep the symbols of the aligner which made them, except that Gentle's position endings are removed (`k_B` becomes `k`). Mixing will need `tools/lookup/lookup.json` to compare aligners
- Silence is a gap, but WebMAUS also has its own label for it, `<p:>`, which is kept
- Labels wrap around the waveform, so each word is one box with its sound inside. The first tier is along the top, the last along the bottom, and lines through the waveform join them. The author asked for this instead of separate rows underneath. Tiers between them aren't drawn, such as `KAN`. Text and lines only appear once there's room
- Point tiers in TextGrids are skipped, as points have no length

Editing labels will need undo. Tiers are replaced as a whole and never changed in place, so one way is to keep an ID for them in the group, as is done for audio.

## Playing
Pause leaves the playhead where it is. Stop returns it to where playback started. Space plays and stops. It plays silence too, and stops at the end of the timeline instead of the last clip.

Dragging along the ruler only moves the playhead. Ranges are selected on the tracks, see "Selecting".

If there's a range, only the range plays: it starts at the beginning of it, or at the playhead if that's inside, and stops at the end. With looping on the range repeats, or everything up to the last clip if there's no range.

While playing, the view turns a page at a time. With View > Centred playhead on, it scrolls to keep the playhead in the middle instead, except near the ends of the timeline, where the view stops and the playhead moves. `view.centresPlayhead` is the option, and `view.isCentring` is whether it's happening now. Scrolling sideways pauses it, so the user can look elsewhere, until the playhead reaches the middle or leaves the view. Scrolling over the overview zooms to the mouse's place in the bar, which also pauses it. `glideTo` moves there smoothly, and any other call to `setView` stops it. Anything new which scrolls sideways for the user should set `isCentring` to false.

## Recording
Recording starts at the playhead on the selected track, or on the blank row which was clicked, adding tracks to reach it like pasting does. If there's a range it only fills the range, like playback. Pressing record again leaves the playhead at the end of the new clip, and stopping returns it to where recording started.

- Until it's finished, the recording is `view.recording` instead of part of the project's state, so it isn't in undo and can't be saved. Finishing adds it as one change
- The browser's echo cancellation, noise suppression and volume adjustment are turned off, as they damage music. A stereo recording with two identical sides becomes mono
- It's kept as a 32 bit float WAV, which loses nothing
- While the other tracks play, the start of the recording is skipped by the delays the browser reports for the speakers and microphone, so it lines up with what was heard. The timing was tested by feeding the editor's output back in. Real devices may report the wrong delay
- The track being recorded on is silent. Edits made to clips while recording are only heard afterwards, as restarting playback would put it out of time. `seek` does nothing
- Browsers hide the names of microphones until one has been allowed, so choosing a device can ask for permission
- Browsers only allow recording on `https` pages and `localhost`

## Selecting
`studio.area` is whatever was last clicked: `"files"`, `"tracks"` or `"clips"`. It decides what Delete and Ctrl+A affect. After a track is deleted it goes back to clips, so pressing Delete twice can't remove two tracks.

Nothing has a delete button beside it, because those are too easy to click by accident. Use Delete or the right click menu.

Clicking the space before a clip selects the gap, and Delete closes it by moving every later clip on that track back. Other tracks don't move. There's no gap after the last clip. `view.gap` and selected clips are never set together.

`findClip` says which part of a clip the mouse is over. Dragging the bar with its name (`"bar"`) moves it, dragging its edges trims it, and dragging anywhere else (`"body"`, or empty space) selects a range. It covers every row between where the drag began and the mouse, including empty ones below the tracks. Its ends can be dragged afterwards, which keeps the same rows. A range can be any length, but one with no length is cleared when the mouse is released. Loops last at least 0.01 seconds, however short the range is. There's no separate box selection. Clicking a word or phoneme selects its time as a range, and holding Shift or Ctrl extends the range to reach it. `findLabel` in `TimelineView.js` finds it, and ignores labels which are too small to have lines around them. Dragging a label cuts that part out of its clip and moves it, leaving a gap, as one undo. If the label is inside the active range, everything in the range moves. `pickUpLabel` in `TimelineInput.js` turns it into the same kind of drag as moving a clip by its bar. Double clicking the body of a clip selects a range over all of it, except on a label. Clicking only selects a clip on its bar. Clicking the rest of it is the same as clicking empty space: it moves the playhead, and clears the range and selection. Escape clears the range too.

`view.range` is `{ top, bottom, start, end }`, where the top and bottom are rows. Those can be below the last track, and the range stays where it is if tracks are added, deleted or reordered. `cutRange` removes that part of the clips on those tracks and leaves a gap, so nothing else moves. Selecting a range with `selectRange` also selects the clips it covers, so they can be moved or changed together, but Delete, Cut and Copy only affect the range. Selecting or moving clips afterwards, or selecting a gap, keeps the range so it can still loop, but those commands affect the clips or gap instead and the range is drawn dimmer. `view.isRangeActive` is whether they would use the range. `getRangeClips` gives the parts of clips inside a range, which is what Cut and Copy take.

Pasting begins on the selected track, or on a blank row below the tracks if one was clicked since (`view.blankRow`), which adds tracks to reach it. The highest copied clip goes there, or the top of the copied range, and the rest keep their arrangement below it, adding tracks if needed. Finishing a range selects its top track, so cutting and pasting puts it back.

### Ripple edits
Normal edits never move other clips. The ripple versions have their own commands, which are the usual keys with Ctrl or Shift added, and their own functions in `Clips.js`.
- Only tracks which are part of the edit move, like closing a gap. A range moves every track it covers by its whole length, so they stay lined up
- `closeSpans` fills time which was removed, but only where nothing else is using it, so clips never end up overlapping
- `insertTime` makes room for pasting and duplicating. A clip in the way is split, and its second half moves
- Ripple trimming the start moves the playhead back to where the clip begins, so it stays on the same sound
- Ripple delete does nothing if files or tracks were clicked last

## Shortcuts
To add a command, add it to `COMMANDS` in `Shortcuts.js` and to the actions in `addShortcuts` in `Studio.js`. It then appears in Preferences. Menus and tooltips should use `shortcuts.getFirst(id)` instead of writing the keys out, as the user can change them.

Most commands work while something is being dragged, see `runWhileDragging`. A command which edits the project has to be listed in `edits`, or the drag would undo it. `interrupt` in `TimelineInput.js` finishes the drag so far, runs the command, then carries on from the result, so each part is its own undo. Undo itself waits until clips are released, and commands which open windows, switch sessions or record don't work during any drag. Splitting while dragging keeps every piece selected, so it can be repeated.

The browser remembers only the shortcuts which were changed. Keys never belong to two commands: choosing keys which are in use takes them from the other command. Escape, Tab and the keys inside the file list can't be changed. The browser keeps a few for itself, such as Ctrl+W.

Clicking a button, slider or tick box never leaves it focused, or it would take keys such as Space from the shortcuts. `releaseFocusAfterMouse` in `Controls.js` does this for the whole page, so new controls don't need anything. Those reached with Tab keep the focus until the mouse is used, or Escape or Space is pressed. Enter presses them. Space never does unless the user removes its shortcut, so it always plays or stops. Text boxes, the file list, menus and windows keep it as usual.

## Panels
To add a panel, put its element in `#parked` in `studio.html`, then list it where `Studio.js` creates `Docking`. Its side is where it opens after being closed. Add it to `DEFAULT_LAYOUT` if it should be open at first. If the default changes, use "Reset layout" in a panel tab's right click menu to see it. The Window menu lists it automatically.

- Closed panels, and those behind another tab, are moved back to `#parked`. Their elements always exist, so other code can use them without checking
- The timeline is the main panel. It can be moved but not closed, and takes the leftover space when the window is resized
- Panels can't float outside the window yet

## Icons
Each icon is a file in `icons/studio/`, 16 by 16 pixels. The style sheet uses them as masks filled with the text colour, so they can turn orange. Only the shape matters: any colour in the file is ignored, and transparent parts stay empty.

To add one, save the file, add a `.picture.name` rule beside the others in `studio.css`, then use `<span class="picture name"></span>`.

## Drawing
The timeline is as long as its clips plus some space after them, or 30 seconds when empty. It grows as they move later, but never gets shorter by itself, or moving clips earlier would zoom in. "Fit to window" shows all of it, and removes any space the clips no longer need. So does opening a project, or adding the first clip.

One canvas covers the visible part of the timeline, and only the clips in view are drawn. The playhead is a separate element, so playing only redraws clips when the view scrolls. That's every frame if the playhead is centred. With 2,005 clips on 12 tracks in Chromium on the author's computer, JavaScript took 2.6 ms to draw everything and 5.6 ms per movement while dragging every clip.

## Playback
A clip with no volume changes plays the original samples exactly, and splitting it can't be heard. This only holds because `scheduleClips` rounds to whole samples, and ends each clip a quarter of a sample early: without that, rounding errors occasionally made a clip one sample too long, which doubled up with the next clip. The checks cover this.

The browser converts recordings to the sample rate of the user's audio device when importing, so "exactly" means after that conversion.

Browsers can't play backwards, so `Engine.js` makes a reversed copy of the whole recording the first time a reversed clip uses it. This doubles the memory for that recording, but every clip shares the copy, and trimming or splitting doesn't need another.

Panning turns down the opposite side, which keeps the centre exact. `StereoPannerNode` isn't used because it makes mono recordings 3 dB quieter in the centre. Clips and tracks use the same method, but a clip only gets the extra nodes once it's panned.

For looping, `Engine` schedules each repeat a few seconds early with `scheduleClips`, at exact samples, so there's no silence or overlap between them. Every repeat shares the same track nodes.

The level meters measure after track volumes, panning, mute and solo. They have to use the audio thread: measuring from the page misses loud sounds whenever the page is busy. The peak number is the loudest since playback last began from stopped, rounded up so it never claims more headroom than there is. Clicking a meter clears it. Each track keeps one measuring node (a "probe" in `Engine.js`) for as long as it exists, because they run until they're told to stop.

Volume and panning changes are heard immediately. Other edits to clips restart playback from the same place once they're finished.

## Checks
Open `tests/studio/` in a browser. They cover editing, undo, saving, transcripts, presets and playback, but not the mouse or the page.
