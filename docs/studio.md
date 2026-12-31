# The new editor

Notes on `index.html` and `scripts/studio/`. It was written from scratch to replace `old-editor.html`, see `design.md` for the plan.

## What works
- Importing audio and videos, from the File menu, by right clicking or by dropping files. Anything the browser can decode works. Videos can't be watched yet, but they can be linked, edited and saved like anything else
- Moving, trimming, splitting, copying and deleting clips, on any number of tracks
- Recording from a chosen microphone, while hearing the other tracks
- Sliding the recording inside a clip, with the slip tool
- Trimming a clip and moving the ones after it, with the ripple edit tool
- Reversing clips, from the Clip panel, the menus or a shortcut. It has no keys by default
- Selecting a range of time on one or more tracks, to cut, copy, delete or loop it. The whole project can loop too
- Selecting the gap between two clips, and closing it
- Ripple versions of delete, cut, paste, duplicate and trim, which move later clips to fill the space or make room
- A level meter on each track, and one for everything together. The main one shows everything being played, including the metronome. While recording, the track being recorded on shows the microphone
- Holding Ctrl for fine changes to any slider, dial or time
- Reordering, renaming and resizing tracks. Dragging one below the last adds more tracks above it. Volume, panning, mute and solo
- Selecting, dragging, reordering and deleting several files at once
- Choosing the columns of the Files panel by right clicking them, and sorting by clicking one
- Right click menus for clips, tracks, files, the ruler, the overview and panel tabs
- A tempo and time signature for each session, beside the time. The grid and ruler can show time, or bars and beats
- A metronome, beside the time signature. Right clicking it chooses the sound. The browser remembers both
- Snapping to visible grid lines, bars, beats, seconds or frames, chosen beside the magnet in the top bar. The magnet turns it on and off. The browser remembers it
- Continuous scrolling, which keeps the playhead centred while playing or recording. It has a button above the track names, and is under View. The browser remembers it
- Keyboard shortcuts which can be changed, under Edit > Preferences
- The track list can be resized by dragging its right edge, or hidden with Window > Track list or by right clicking it. The browser remembers both, and Window > Reset layout restores them
- Panels which can be moved, stacked as tabs, resized and closed. The browser remembers the layout
- Undo for everything which changes the project
- Saving and opening sessions as `.phomeme` files, and locating audio which is missing
- Importing Gentle and TextGrid transcripts, and showing their labels on clips
- Double clicking a word or phoneme to select its time, and dragging words, phonemes or any selected time out of their clip with Ctrl
- Opening a recording by itself in a tab, to fix when its words and phonemes start and end, and resetting them
- Opening a clip to see its audio and transcript as separate layers, which can be moved, trimmed, split, deleted or taken out
- Linking any audio, transcript and video in the Files panel, and unlinking them, including those from presets
- Linking clips into one, unlinking them, and resetting a clip to how its recording is
- Downloading preset voices, including ones people host themselves
- Several sessions open at once, in tabs inside the timeline. They share one list of files, and clips can be copied between them

`todo.md` lists what isn't built yet. Until there are crossfades, overlapping clips play on top of each other.

## Files
| File | What it does |
|---|---|
| `Studio.js` | Makes every part of the editor, and has what they share: what's selected, messages and running commands |
| `Tabs.js`, `Tab.js` | Which sessions and recordings are open, and switching between them. The second is what a tab is |
| `Playback.js` | Playing, the playhead, and how the view follows it |
| `Recording.js` | Recording onto the timeline |
| `ClipEditing.js` | Decides what each editing command is done to. The edits are in `Clips.js` and `Layers.js` |
| `ClipPanel.js` | The Clip panel |
| `GridOptions.js` | The tempo, time signature and snapping options |
| `TrackList.js` | How wide the track list is, and hiding it |
| `Files.js` | Everything which can be done to the files in the Files panel |
| `Links.js` | Linking and unlinking files, and choosing transcripts for audio |
| `Timing.js` | Sharing changes to a transcript's timing between tabs |
| `PresetFiles.js` | Adding files from presets, and downloading them again |
| `MissingSearch.js` | Finding missing files |
| `Saving.js` | Opening and saving sessions, and saving recordings |
| `Dropping.js` | Dragging files onto the page |
| `Menus.js` | What's in every menu |
| `Project.js` | Holds the session being edited, undo and redo |
| `ProjectTabs.js` | Draws the row of open sessions and recordings |
| `Clips.js` | Every edit, as plain functions which change the project's state |
| `Layers.js` | What's linked inside a clip, and every edit to it |
| `Boundaries.js` | Finds where words and phonemes start and end, for snapping |
| `Labels.js` | Changes and resets the timing of labels |
| `Library.js` | Every audio file, transcript and video, and the links between them |
| `Peaks.js` | Summaries of audio which make waveforms fast to draw |
| `Engine.js` | Playback. `scheduleClips` works on an `OfflineAudioContext` too, so exporting can use it |
| `Metronome.js` | The metronome and its sounds |
| `Recorder.js`, `RecorderWorklet.js` | Recording from a microphone. The second runs on the browser's audio thread |
| `RecordingSettings.js` | The chosen microphone, which the browser remembers |
| `Wav.js` | Makes WAV files. Exporting can use it too |
| `Grid.js` | Works out the lines on the timeline, and the snap sizes |
| `TimelineView.js` | Draws the timeline, and converts between pixels, times and tracks |
| `TimelineInput.js` | Mouse editing |
| `TrackHeaders.js` | Track names and buttons, and reordering tracks |
| `Meter.js`, `MeterWorklet.js` | The level meters. The second measures on the browser's audio thread |
| `MixControls.js` | The pan dial and volume slider, shared by tracks and the Clip panel |
| `FileList.js`, `FileRows.js` | Draws the Files panel. The second describes what's in the library as rows for it |
| `FileColumns.js` | The columns of the Files panel, which are shown, and sorting by them |
| `Menu.js` | Draws right click menus, and the menus along the top |
| `Docking.js` | Movable panels |
| `Commands.js` | Every command: its names, default keys, what it does and when it works |
| `Shortcuts.js` | Which keys each command uses, and reading them |
| `Preferences.js` | The Preferences window |
| `Overview.js` | The bar along the top. `tests/psola/` uses it too |
| `ProjectFile.js` | Reading and writing `.phomeme` files |
| `Presets.js` | Downloading presets, and checking they're safe |
| `PresetWindow.js` | The window for choosing presets, and adding them by link |
| `Downloads.js` | Downloads the files of presets, a few at a time |
| `Transcripts.js` | Reads transcripts, and matches them to recordings |
| `ExportWindow.js` | The window for exporting a preset |
| `PresetExport.js` | Writes recordings and their index to a folder |
| `Video.js` | Recognises videos, and reads how long they are |
| `Folders.js` | The folders the user has picked, which the browser remembers |
| `FileFinder.js`, `MissingFiles.js` | Working out which files are the missing ones, and the window which lists them |
| `NumberEditing.js` | Text boxes for numbers, which can be dragged and scrolled |
| `Controls.js`, `Page.js`, `Time.js` | Small shared helpers. The first decides how much Ctrl slows dragging |

`Clips.js`, `Layers.js`, `Boundaries.js`, `Labels.js`, `Project.js`, `Peaks.js`, `FileFinder.js`, `Wav.js`, `ProjectFile.js`, `Transcripts.js`, `FileRows.js`, `FileColumns.js` and `Time.js` never touch the page, so they can be tested alone.

### How they fit together
`Studio.js` makes one of each part, such as `studio.files` and `studio.links`. Each part gets the `Studio`, keeps its own state, and reaches the others through it, for example `this.studio.links.apply()`. `project`, `library`, `view`, `engine` and `input` are used everywhere, so parts keep their own reference to those.

The parts are made in order, so a constructor can only use the ones before it. Nothing else depends on the order. The classes which draw things or hold data, such as `TimelineView`, `FileList` and `Library`, don't know about the `Studio`, and are given functions to call instead.

When adding something, put it in the part which owns the state it changes. `Studio.js` should only have what several parts need.

## The project
`project.state` is plain data which can be saved as JSON:

    {
        nextId, bpm, beats, beatUnit,
        groups: [{ id, name, files: { audio, transcript, video }, duration }],
        tracks: [{ id, name, color, volume, pan, muted, solo, height }],
        clips: [{ id, group, track, start, offset, duration, volume, pan, reversed }]
    }

- Times are in seconds, volumes in decibels, and `pan` is from -100 (left) to 100 (right). `offset` is where the clip begins in its recording. A clip's `start` can be negative
- `bpm` is in quarter notes per minute, and `beats` and `beatUnit` are the time signature. They only affect the grid, so changing them never moves clips
- `reversed` is left out unless it's true. A reversed clip plays the same part of its recording backwards, so `offset` is still the earliest time it uses, which is heard at the clip's end. Use `toRecordingTime` and `fromRecordingTime` in `Clips.js` to convert times instead of adding `offset`
- `height` is in pixels, and is left out until a track is resized by dragging its bottom edge. Rows can all be different, so use `getHeight`, `rowToY` and `yToRow` in `Clips.js` instead of multiplying. Short tracks hide their meter, then their volume and panning, and clips on them hide their labels
- `color` is an index into `TRACK_COLORS`. The order of `tracks` is the order on screen
- A group is a recording the session uses. Its `files` are IDs in the library, and it has whichever kinds are linked. Audio and transcripts aren't part of the state, so undo doesn't copy them

### Changing it
Never change `project.state` directly, or undo and redrawing will miss it.
- `project.change((state) => ...)` makes one edit
- For dragging, call `begin()`, then `update((state) => ...)` for each movement, then `commit()` or `cancel()`. Each update starts again from how things were at `begin()`, so give it the total movement, not the difference. The whole drag is one undo

Everything on screen updates through `project.onChange`. The selection, range, gap, view and playhead aren't part of the project, so they aren't saved or undone.

### Links and layers
`design.md` explains what these are for. In short, a clip is a window over its contents, which are normally one recording.

- Clips with no `layers` have every file of their group. That's the hard link, and most clips never need more. `getLayerParts` gives every clip's layers in the same form, so nothing else has to check
- The library decides the hard links, see "Links between files". Groups only follow them
- Linking, unlinking or editing a layer gives a clip its own `layers`, which is the soft link. The comment at the top of `Layers.js` describes them. The clip's `offset` and `duration` then say which part of those shows, so moving, trimming, splitting, slipping and reversing work the same as for any clip
- `getLayerParts` returns parts, which have the same times as a simple clip. So `toRecordingTime`, drawing and playback use parts instead of clips
- Never change layers in place, as split and copied clips share them
- `clip.group` is only the first recording. Use `getClipGroups` for all of them
- Editing one layer keeps only what the clip shows, then `fit` makes the clip fit around it. Anything touching an end of the clip gets the rest of its recording back, so trimming can still reveal it
- `pairLayers` decides what the combined view draws together: each transcript goes over the audio of the same recording, or otherwise any audio without one. Videos have nothing to draw, so it leaves them out, and a clip with only a video is blank. Their layers show the file's name
- `isOpen` is whether a clip shows its layers. `track.openLayers` is how many rows that takes, which `fitOpenLayers` works out after every edit
- `view.findClip` never finds layers, and `view.findLayer` finds nothing else. Only one part of a layer can be selected, in `view.layer`, and never along with clips
- Layers have no title bars, as the author found them unnecessary. Any part of a layer drags it, and the recording's name is only shown if the clip has several. They have no mute or solo either, as the track's are enough
- A range covers whole clips, even when it's drawn across their layers

## Sessions and files
This follows the old editor. The Files panel is one list of everything which is loaded: sessions, and the audio and transcripts they can all use. New things go at the end, and dragging reorders them. The tabs have their own order, which is also changed by dragging. A session isn't a container for files, it only uses them. The code calls a session's state a project, and its place in the list a tab, even when it isn't open.

- `tabs.sessions` is every session in the list, and `tabs.open` is the ones which are open, along with recordings. `library.listed` is the files
- Names and formats are shown by default, as the author asked. Names never have an extension, in the panel or the tabs, as the format says it. A row's tooltip has the whole file name. Right clicking the header shows other columns, and clicking one sorts by it: up, down, then back to the user's own order. The browser remembers both. To add a column, add it to `COLUMNS` in `FileColumns.js`, and give the rows its value in `FileRows.js`, and in `getEntries` for sessions
- Sorting never changes `order`, so the user's own order comes back afterwards. Dragging can't reorder rows while they're sorted. Folders sort like anything else, and so do the recordings inside them. Rows with nothing in the column are last
- There's no column for sample rate, as the browser converts audio to its own rate and doesn't say what it was
- `FileList` doesn't update while rows are being dragged, as sorting could rebuild the list, and the browser then never says the drag ended
- Importing only adds to the list, so it isn't an edit and can't be undone. Dragging a file, or "Add at playhead" in its menu, puts it in the current session
- Double clicking a session opens it in a tab. So does double clicking a file or a linked recording. A recording's arrow shows its files as rows inside it, and double clicking one of those opens only that. Double clicking used to show the rows, but the author didn't like it
- Those rows can be dragged separately, which gives a clip with only that layer. `findChosen` turns selected rows into a file with a `kind`, and `library.getSource` makes what `placeSources` needs from it. Choosing every file is the same as choosing the recording
- Every row has `files`, the IDs of everything which belongs to it, so commands don't need to know what kind of row it is. `getRowFiles` collects them
- Deleting one file of a recording unlinks it first, so the others stay
- `state.groups` is only the recordings a session has used. `placeSources` adds a group the first time one is placed. Groups stay if their clips are deleted, but aren't saved
- Loading exactly the same file twice gives the one which is already listed
- Closing a tab only hides the session. It stays in the list with its undo, view and unsaved changes, so closing doesn't ask anything. That's why its close button is safe, when the author otherwise finds those too easy to click by accident
- Deleting a session from the list is what removes it, and asks about unsaved changes. Its files stay in the list
- Deleting a file deletes it from the clips of every session, as an edit each of them can undo. It asks first if any session uses it, open or not. Files are only marked as not listed, and recordings deleted whole stay linked, so `files.addUsed` can bring them back if undo or pasting needs them. Unlinking can't be undone, so deleting only a transcript can't be either
- Only deleting takes something off the list, even a session which was never used
- There can be no sessions open. Then `tabs.current` is `tabs.nothing`, an empty stand-in so other code doesn't need to check, and the timeline is hidden. It must never be edited: commands which work without a session have `where: "anywhere"` in `Commands.js`. Menu items which aren't commands have to check `hasSession`

### Links between files
Audio, transcripts and videos are separate files, which know nothing about each other. A link in `library.links` is the only relation between them, and is what `design.md` calls a hard link. It has at most one file of each kind in `KINDS`. The Files panel shows it as one row with its files inside.

- Selecting files and choosing "Link" or "Unlink" makes and removes them, whatever the files are called and wherever they came from. Ctrl+L and Ctrl+Shift+L do this if the Files panel was used last, and otherwise link clips
- Presets, opening a session and importing make them too. New files are linked to the only other one with the same name, in either order, preferring files imported along with them. If several of a kind match, none of that kind are linked
- Linking a file to one which is already linked adds it to that link, if there's none of its kind. Unlinking only some of a recording's files takes those out, and the rest stay linked
- Dropping one transcript onto a clip or a file, or "Import transcript..." in their menus, links it to that one. If the audio already had one, that becomes a separate file
- `getLinkProblem` says why files can't be linked. A transcript which lasts over a second longer than the audio is probably for something else. That isn't known for presets until the audio is decoded, so `links.checkLength` unlinks them then
- After changing any links, call `links.apply`. It closes tabs which showed all of a recording, if it isn't the same any more. It runs `followLinks` on every version of every session, so undo never goes back to an old link. Links can't be undone, but unlinking and linking again gets everything back
- One file leads each recording: the audio, or otherwise the video, or otherwise the transcript. `getLeadKind` decides this, and `KINDS` is only the order of the layers. The recording is as long as its lead. Clips of the whole recording belong to the audio, so they gain and lose its transcript and video. A transcript placed by itself stays by itself, even if it's linked later. Clips with their own `layers` keep them, and `separateFile` gives those a group with only that file

### Exporting presets
"Export preset..." is in the File menu, and when right clicking anything in the Files panel, which only exports what's selected. It writes `index.json` and a `recordings` folder, which can be uploaded anywhere. It needs `showDirectoryPicker`, so it only works in Chrome and Edge.

- Links in the index are relative. Videos from presets stay as links to where they were, unless the user chooses to copy them
- Transcripts include any edited timing. `createTranscript` writes Gentle JSON so `old-mixer.html` can read it, plus `tiers` with the exact timing, which `readTranscript` prefers
- Sound taken from a video becomes a 16 bit WAV. Any other audio is copied as it is
- The index is written last, and files which are already the same are left alone. Files from an earlier export which aren't used any more aren't deleted

### Videos
Importing a video lists two linked files: the video, and its sound as ordinary audio. The video itself is always silent, so nothing about playback has to change. If there's already audio with the same name and about the same length, such as a WAV beside it, the video is linked to that instead. `addVideo` in `Files.js` does this.

- Videos from presets are never downloaded, as they're huge. The browser can play them from their link, so their status goes straight to "ready". Their length isn't known until `files.prepare` needs it, which is only if they're used without audio
- A video in the library only has a `blob`, or a link as its `path`. The player will need one or the other
- A missing video only turns a clip red if the clip has no audio or transcript. Otherwise only its layer is red

### Switching
There is one `Project`, one `TimelineView` and one of everything else on the page. Switching tabs changes what they hold, instead of building the page again. `tabs.show` puts the current one away and brings out another.

| Kept for each session | Where |
|---|---|
| State, undo, redo and what was last saved | `tab.session`, made by `createSession` in `Project.js` |
| Zoom, scrolling, playhead, range, looping, and selected clips, track and gap | `tab.view`, made by `createViewState` in `TimelineView.js` |
| Where playback starts, name and file | The tab itself |

The Files panel, copied clips, snapping, the kind of grid, following the playhead, continuous scrolling and the panels are shared. To make something else in the view belong to each session, add it to `createViewState`.

- `tab.view` and `tab.cursor` are out of date for the tab on screen. They're only filled in when switching away
- Anything which waits, such as importing, has to remember which tab it began in, as the user can switch or delete it meanwhile. `getProject(tab)` edits a session which isn't on screen
- Switching pauses playback, and finishes a recording or a drag in the session it was started in
- IDs are only unique inside one session. File IDs are unique across all of them, as they share one `Library`. `pasteOnRow` uses this to bring recordings along with pasted clips
- Files are only removed from the library once they aren't listed, copied, or in any session's undo
- Opening a file which is already loaded shows its session, if the browser can tell. Files which were dropped in can't be recognised

### Recordings in tabs
A recording can be open in a tab beside the sessions. `design.md` calls this the single view. It opens by double clicking a recording in the Files panel, or "Open" in its menu. Double clicking a clip's name on the timeline shows its layers, like the arrow, and double clicking one of those opens the recording zoomed to the part the clip uses. Clips with no layers to show open straight away.

- It's a session with one track and one clip, made by `createFileTab`, so playing, zooming, ranges, looping and undo all work without their own code. These tabs are in `tabs.open` and `tabs.fileTabs`, but never in `tabs.sessions`. `studio.isFile` is whether one is on screen, and `view.isSingle` is the same for the timeline
- The clip can't be selected or changed. Only commands with a `where` of `"open"` or `"anywhere"` in `Commands.js` work. A range can be copied, and pasted into a session
- The audio, the transcript and both together are three different tabs, as the author sees them as separate things. `tab.files` is which files it shows, like a group's. Opening a layer, from a clip or the Files panel, opens only that one
- A transcript's tab knows nothing about any audio, whether or not it's linked. It makes no sound, the overview draws its words instead of a waveform, and it's as long as its labels, with a second spare so the last one can be made longer. Words fill the top half and phonemes the bottom half
- Timing can be changed in two of the tabs, so `timing.set` gives each change to the other one, where it's another step in its undo
- There's no tempo, metronome or recording, and the ruler always shows time
- Dragging the line where a label starts or ends changes its timing, at any height. `moveBoundary` moves everything at that time in every tier, so words stay lined up with their phonemes. Nothing can overlap
	- Holding Ctrl uses `stretchWords`, which treats words like clips being stretched, so their phonemes are spread out evenly. If two words touch there, both are stretched and stay joined. Lines inside a word move as usual
	- Holding Shift only moves the start or the end, which separates labels that touch. With Ctrl as well, only one word is stretched
	- If an end of the range is on the same line, dragging it through the waveform moves the range. Dragging it on a row of labels, or with Ctrl or Shift, changes the timing
- Tabs have the name of their file, or of the link if there are several. `tabs.describe` chooses this
- Unlinking closes the tab with everything in it, and leaves those of its files
- The state also has the transcript's `tiers` and `importedTiers`, and `timing.share` copies them to the library after every edit or undo, so every clip shows them. Nothing inside this state is changed in place, so its copies are shallow, which keeps dragging fast with long transcripts
- Closed tabs keep their undo until the file is deleted
- They can't be saved by themselves, see "Transcripts"

### Names
Double click a tab to rename it, or right click it. The name is always the file's name, and the editor can't rename files. So renaming a session which has a file counts as an unsaved change, and saving it asks where to put a new file. The old one is left alone.

Browsers keep Ctrl+W and Ctrl+Tab for themselves, so closing and switching have no shortcuts until the user chooses some.

## Session files
A `.phomeme` file is JSON: `{ format, files, state }`. It doesn't contain any audio. `files` describes every file by its ID, and transcripts are included whole. Which are linked comes from the groups in the state:

    "files": { "file1": { "kind": "audio", "path": "voices/a.wav", "duration": 6 }, "file2": { "kind": "transcript", "path": "a.json", "duration": 5, "tiers": [] } }

An earlier version was a ZIP with the audio inside. The author chose JSON, as sessions only use files and shouldn't copy them. Opening checks everything first, and refuses damaged files instead of half loading them. The format has no version number, and nothing converts old files. Phomeme hasn't been released, so change the structure freely and don't add code for older ones.

### Missing files
Browsers can't open a file from its path, so audio is missing whenever a session is opened, unless it can be found without asking. A missing file is in the library and the Files panel as usual, with "missing" as its `status`. Its clips can be edited but are silent and drawn in red. `files.fillAudio` gives it the audio, which fixes every session and their undo at once.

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

Files from presets are the same as any others once they're listed. `addRecording` puts them in the library with a `folder`, and links them. So they can be unlinked, and linked to the user's own files.

- Audio is downloaded straight away, but only decoded by `files.prepare` when it's first used. All 57 minutes of Rosen is 54 MB before that, but over 1 GB once decoded
- A recording linked to a file outside its folder is shown where its audio is. Unlinking puts each file back where it was
- Failed downloads stay in the list so they can be retried, from the right click menu
- Folders aren't saved. A session's own recordings are listed by themselves when it's opened, unless their folder is there

A used recording's `path` is its link, so sessions which use it download it again when they're opened.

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
A transcript is a list of tiers, like in Praat: `{ name, labels }`, where the labels are `{ start, end, label }` in order. Nothing links tiers except their times, and nothing assumes they're words and phonemes. Gentle gives `words` and `phones`, WebMAUS gives `ORT`, `KAN` and `MAU`.

- They're files in the library like audio is, not in `project.state`. So every session shares them, and copying the state for undo stays fast. Changing the timing can only be undone in a tab which shows it. It does make the sessions which use it unsaved
- Sessions save them, unlike audio. A transcript in the library is the same one if it has the same name and was imported with the same timing. If only one of the two has changed timing since, the changes are used. If both have, the one already loaded is kept, and the status bar says so
- `importedTiers` is the timing from before the user changed any, and always has the same labels. Sessions only save it if it's different. "Reset all timing" and "Reset timing of" in the right click menu of its tab use it. `resetLabel` also resets the phonemes inside a word, and anything which would overlap
- Changed timing is only saved in sessions which use the transcript. Its tab has a dot until one is saved, and leaving the page gives a warning
- Clips don't stretch to fit corrected timing yet, as there's no stretching. Only their labels move
- Labels keep the symbols of the aligner which made them, except that Gentle's position endings are removed (`k_B` becomes `k`). Mixing will need `tools/lookup/lookup.json` to compare aligners
- Silence is a gap, but WebMAUS also has its own label for it, `<p:>`, which is kept
- Labels wrap around the waveform, so each word is one box with its sound inside. The first tier is along the top, the last along the bottom, and lines through the waveform join them. The author asked for this instead of separate rows underneath. Tiers between them aren't drawn, such as `KAN`. Text and lines only appear once there's room
- Point tiers in TextGrids are skipped, as points have no length

Tiers are replaced as a whole and never changed in place. Edits belong in `Labels.js`, and share whatever stayed the same.

## Playing
Pause leaves the playhead where it is. Stop returns it to where playback started. Space plays and stops. It plays silence too, and stops at the end of the timeline instead of the last clip.

Dragging along the ruler only moves the playhead. Ranges are selected on the tracks, see "Selecting".

If there's a range, only the range plays: it starts at the beginning of it, or at the playhead if that's inside, and stops at the end. With looping on the range repeats, or everything up to the last clip if there's no range.

View > Follow playhead turns off everything here, so the view only moves when the user moves it, and dragging the playhead stops at the edges instead of scrolling. Typing a time and going to the end still scroll there, as those are asking to see it. It's `view.followsPlayhead`. Continuous scrolling needs it, so turning that on turns this on, and turning this off turns that off. While playing, the view turns a page at a time. With View > Continuous scrolling on, it scrolls to keep the playhead in the middle instead, except near the ends of the timeline, where the view stops and the playhead moves. `view.scrollsContinuously` is the option, and `view.isCentring` is whether it's happening now. Scrolling sideways pauses it, so the user can look elsewhere, until the playhead reaches the middle or leaves the view. Scrolling over the overview zooms to the mouse's place in the bar, which also pauses it. `glideTo` moves there smoothly, and any other call to `setView` stops it. Anything new which scrolls sideways for the user should set `isCentring` to false.

The stop button pauses, or goes to 0:00 if nothing is playing. The author asked for this. Space is different: it returns the playhead to where playing started, so the same part can be replayed.

### Metronome
`Metronome.js` ticks on every beat while playing or recording, with a higher sound on the first beat of each bar. The engine starts and stops it, and gives it the same passes it uses for clips, so it stays in time while looping. Changing the tempo, time signature or sound while it's running only replaces ticks which haven't played yet.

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
`studio.area` is whatever was last clicked: `"files"`, `"tracks"` or `"clips"`. It decides what Delete and Ctrl+A affect. After a track is deleted it goes back to clips, so pressing Delete twice can't remove two tracks.

Nothing has a delete button beside it, because those are too easy to click by accident. Use Delete or the right click menu.

Double clicking the space before a clip selects the gap, and Delete closes it. That cuts the time out of every track, unless Ripple all tracks is off, where only that track moves. There's no gap after the last clip. `view.gap` and selected clips are never set together.

`findClip` says which part of a clip the mouse is over. Dragging the bar with its name (`"bar"`) moves it, dragging its edges trims it, and dragging anywhere else (`"body"`, or empty space) selects a range. It covers every row between where the drag began and the mouse, including empty ones below the tracks. Its ends can be dragged afterwards, which keeps the same rows. A range can be any length, but one with no length is cleared when the mouse is released. Loops last at least 0.01 seconds, however short the range is. There's no separate box selection. Word and phoneme labels act like the bar: dragging or clicking them moves or selects the whole clip. `findHandle` in `TimelineInput.js` decides that. The waveform between the two rows is still for ranges, even within a word. Double clicking on a phoneme's label selects its time as a range, and anywhere else within a word's time selects the word. Between words, or without a transcript, it selects all of the clip. On the clip's name, it opens the recording. Holding Shift or Ctrl extends the range to reach it. `findLabel` in `TimelineView.js` finds labels, and ignores ones which are too small to have lines around them. Holding Ctrl and dragging a word or phoneme splits it out of its clip, using the same places as double clicking. If the mouse is inside the range, it takes the range instead: it cuts that part out and moves it, leaving a gap, as one undo. Everything in the range moves, on every track it covers, whether or not it lines up with words. `findPiece` in `TimelineInput.js` decides which, and `pickUpPiece` turns it into the same kind of drag as moving a clip by its bar. Clicking only selects a clip on its bar or labels. Clicking the rest of it is the same as clicking empty space: it moves the playhead, and clears the range and selection. Escape clears the range too.

`view.range` is `{ top, bottom, start, end }`, where the top and bottom are rows. Those can be below the last track, and the range stays where it is if tracks are added, deleted or reordered. `cutRange` removes that part of the clips on those tracks and leaves a gap, so nothing else moves. Selecting a range with `selectRange` also selects the clips it covers, so they can be moved or changed together, but Delete, Cut and Copy only affect the range. Selecting or moving clips afterwards, or selecting a gap, keeps the range so it can still loop, but those commands affect the clips or gap instead and the range is drawn dimmer. `view.isRangeActive` is whether they would use the range. `getRangeClips` gives the parts of clips inside a range, which is what Cut and Copy take.

Pasting begins on the selected track, or on a blank row below the tracks if one was clicked since (`view.blankRow`), which adds tracks to reach it. The highest copied clip goes there, or the top of the copied range, and the rest keep their arrangement below it, adding tracks if needed. Finishing a range selects its top track, so cutting and pasting puts it back.

### Snapping and the grid
`SNAPS` in `Grid.js` is the menu beside the magnet. To add a size, add it there. `view.snapId` is the chosen one, `view.showsBeats` is whether the grid counts bars and beats, and `input.canSnap` is whether things snap to it, which the magnet switches. `grid.change` in `GridOptions.js` changes and remembers them. Choosing a size shows the kind of grid it belongs to, and changing the tempo or time signature shows bars and beats.
- The grid's snapping is off until the user turns it on. The dropdown looks disabled until then, but still opens, and choosing a size turns it on. No size is ticked while it's off
- With bars and beats showing, the background alternates between two shades. `getBand` swaps them after as many bars as there are beats in one: 4 bars in 4/4, 3 in 3/4. The author wants this to follow the tempo and time signature only, so it never changes with the zoom
- Clips, their edges, ranges, dropped files and the playhead all snap. With the grid, slipping moves the recording in whole steps from where it was, instead of lining it up with a line. Typing, dragging or scrolling a number doesn't snap. `snapTime` is for a single time, and `snap` is for the current drag
- The grid moves things to the closest line however far it is, like FL Studio. Clips line up by their start. Moving one straight up or down leaves its time alone
- "Grid lines" is the default, like "Line" in FL Studio. It uses the lines on screen, so zooming in makes them finer. A fixed size stays the same at any zoom, even when its lines are too close together to draw
- Clips, words and phonemes are separate from the grid. `input.snapsTo` has a switch for each, all on by default, and they work while the magnet is off. They're ticks at the top of the snap menu, and in the View menu
	- They only attract things within a few pixels, so anything can still be placed freely. With the grid on too, whichever is closer wins
	- "Clips" includes the playhead and 0:00
	- A line down the screen (`view.snapLine`) shows what it lined up with, except for the grid
	- Labels too small to have lines around them are left out, so zooming in gives more to snap to. `Boundaries.js` finds the rest
	- Inside a clip with a transcript, ranges and the playhead only use the rows they cover. The ruler and blank space use every track
	- Trimming and slipping use the clip's own recording, including hidden words. Slipping puts a boundary at either end of the clip
- The two halves of the time signature are separate boxes, so each can be dragged or typed. Typing 3/4 into either sets both
- `addNumberEditing` in `NumberEditing.js` makes a text box work by typing, dragging and scrolling. A scroll is one undo, ending after half a second or when anything is pressed. Tempo changes by whole numbers unless Ctrl is held
- Tempo counts quarter notes, whatever the time signature. In 6/8 at 120 BPM, each beat is a quarter of a second

### Greying things out
Anything which would do nothing should be greyed out. `canSplit`, `canTrim` and `canRippleCutRange` in `Clips.js` decide for edits which depend on the playhead or range. Main buttons lose their orange when disabled

### Tools
The toolbar is beside the continuous scrolling button, above the track names. When the track list is too narrow for it or hidden, `trackList.show` moves it to the right of the session tabs. Below 150 pixels, tracks hide their volume and panning. When hidden, the list only has no width, as its height is what makes the tracks scroll. The tools have shortcuts like any other command: V, B and Y, the same as Premiere Pro. So is S, which turns the grid's snapping on or off.
- **Select** does everything described above
- **Ripple edit** trims or extends a clip and moves everything after it. Only dragging the edges of clips is different from the select tool, and it only changes the clip being held. Dragging the start leaves the clip where it is, so later clips move instead. That snaps to the clip's own words and phonemes, or trims in whole steps of the grid
- **Slip** changes which part of the recording a clip plays, without moving its ends, the same as in FL Studio. Dragging anywhere on a clip slides every selected clip, each as far as its own recording goes. A clip which uses its whole recording can't slide. Clicking, and dragging over empty space, are the same as with the select tool

`input.tool` is the current one. To add another, add a button to `#tools` and a command, then decide what it does in `press` and `start` in `TimelineInput.js`.

### Ripple edits
Normal edits never move other clips. The ripple versions have their own commands, which are the usual keys with Ctrl or Shift added, and their own functions in `Clips.js`.
- By default, they act as if the whole project was one tape. Time is cut out of every track or added to every track, straight through any clips which are there, and the result sounds the same as doing it to the exported audio. The author asked for this. An earlier version left overlapping clips on other tracks whole, which they didn't want. `cutTime` and `insertTime` do it
- Edit > Ripple all tracks switches this off, and so does right clicking the ripple edit tool. Then only tracks which are part of the edit change. It's `input.ripplesAllTracks`, and the browser remembers it. Closing a gap uses it too
- Ripple cut only copies what was selected, not what it cuts from other tracks
- With only the edited tracks, `closeSpans` fills time which was removed separately on each, but only where nothing else is using it, so clips never end up overlapping
- `rippleEdit` is for the ripple edit tool. Unlike `trimStart`, it can reveal the start of a clip which is already at 0:00
- `insertTime` makes room for pasting and duplicating. A clip in the way is split, and its second half moves
- Ripple trimming the start moves the playhead back to where the clip begins, so it stays on the same sound
- Ripple delete does nothing if files or tracks were clicked last

## Commands and shortcuts
To add a command, add it to `COMMANDS` in `Commands.js`. The comment there describes what each one can have. It then appears in Preferences and its shortcut works. For a button, add one to `index.html` with the same ID and set `hasButton`, which also gives it a tooltip. For a menu, use `getItem(id)` in `Studio.js`, which fills in the name, shortcut, tick and whether it's disabled. Its second argument replaces any of those, such as "Delete gap" instead of "Delete". Don't write commands out as menu items by hand.

Menus disable commands which have nothing to do, but shortcuts still run them, so each one has to cope with that. Some say what's wrong, such as linking files which can't be.

Most commands work while something is being dragged, see `runWhileDragging`. A command which edits the project needs `dragging: "edit"`, or the drag would undo it. `interrupt` in `TimelineInput.js` finishes the drag so far, runs the command, then carries on from the result, so each part is its own undo. Undo itself waits until clips are released, and commands which open windows, switch sessions or record don't work during any drag. Splitting while dragging keeps every piece selected, so it can be repeated.

The browser remembers only the shortcuts which were changed. Keys never belong to two commands: choosing keys which are in use takes them from the other command. Escape, Tab and the keys inside the file list can't be changed. The browser keeps a few for itself, such as Ctrl+W.

Clicking a button, slider or tick box never leaves it focused, or it would take keys such as Space from the shortcuts. `releaseFocusAfterMouse` in `Controls.js` does this for the whole page, so new controls don't need anything. Those reached with Tab keep the focus until the mouse is used, or Escape or Space is pressed. Enter presses them. Space never does unless the user removes its shortcut, so it always plays or stops. Text boxes, the file list, menus and windows keep it as usual.

## Panels
To add a panel, put its element in `#parked` in `index.html`, then list it where `Studio.js` creates `Docking`. Its side is where it opens after being closed. Add it to `DEFAULT_LAYOUT` if it should be open at first. If the default changes, use "Reset layout" in a panel tab's right click menu to see it. The Window menu lists it automatically.

- Closed panels, and those behind another tab, are moved back to `#parked`. Their elements always exist, so other code can use them without checking
- The timeline is the main panel. It can be moved but not closed, and takes the leftover space when the window is resized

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
