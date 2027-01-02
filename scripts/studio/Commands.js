// Everything the user can do with a shortcut, and what it does. Preferences, menus, buttons and tooltips all use this list, so
// adding a command here is enough for it to work. It's in the order the Preferences window shows


const ZOOM_STEP = 1.5;

// Browsers keep Ctrl+N and Ctrl+W for themselves, and pages can't stop them. They only reach the editor when it's installed as an
// app or is full screen, so those commands also have keys which always work. Those are first, as menus show the first

// Each command has these:
// - label: what Preferences calls it
// - name: what menus and tooltips call it, if that's different
// - keys: the default shortcuts, as it can have several or none
// - run: does it. Like the functions below, it's given the Studio
// - canRun: if there's anything for it to do. Only menus check this, so shortcuts can say what's wrong
// - isChecked: for things which switch on and off, if they're on
// - where: "session" (or nothing) if it needs a session, "open" if a recording's tab works too, or "anywhere" if nothing has to be open
// - usesFiles: if it's for the Files panel when that was used last, which works wherever it is
// - once: if holding the keys down shouldn't do it over and over
// - hasButton: if there's a button for it, which has the same ID
// - dragging: what happens if something is being dragged. Without this, it runs as usual
//     "edit" for anything which changes the project, or the drag would undo it. The drag makes way for it, then carries on
//     "wait" can't happen until things are let go
//     "never" can't happen during any drag, as it opens windows, switches sessions or waits for something
//     "play" chooses whether it plays once the playhead is let go
//     "zoom" means the mouse will be over a different time
export const COMMANDS = [
	{ id: "playStop", group: "Playback", label: "Play or stop", name: "Play", keys: ["Space"], where: "open", once: true, dragging: "play", run: (studio) => studio.playback.togglePlaying() },
	{ id: "playPause", group: "Playback", label: "Play or pause", name: "Pause", keys: [], where: "open", once: true, dragging: "play", run: (studio) => studio.playback.playOrPause() },
	{ id: "record", group: "Playback", label: "Record", keys: ["R"], once: true, hasButton: true, dragging: "never", run: (studio) => studio.recording.toggle() },
	{ id: "toStart", group: "Playback", label: "Go to start", keys: ["Home"], where: "open", hasButton: true, run: (studio) => studio.playback.seek(0) },
	{ id: "toEnd", group: "Playback", label: "Go to end", keys: ["End"], where: "open", hasButton: true, run: (studio) => studio.playback.goToEnd() },
	{ id: "loop", group: "Playback", label: "Loop on or off", name: "Loop", keys: ["L"], where: "open", once: true, hasButton: true, run: (studio) => studio.playback.toggleLoop(), isChecked: (studio) => studio.view.isLooping },
	{ id: "metronome", group: "Playback", label: "Metronome on or off", name: "Metronome", keys: ["Ctrl+M"], once: true, hasButton: true, run: (studio) => studio.playback.toggleMetronome(), isChecked: (studio) => studio.metronome.isOn },

	{ id: "undo", group: "Editing", label: "Undo", keys: ["Ctrl+Z"], where: "anywhere", dragging: "wait", run: (studio) => studio.editing.undo(), canRun: (studio) => studio.project.undoStack.length + studio.fileHistory.undoStack.length > 0 },
	{ id: "redo", group: "Editing", label: "Redo", keys: ["Ctrl+Y", "Ctrl+Shift+Z"], where: "anywhere", dragging: "wait", run: (studio) => studio.editing.redo(), canRun: (studio) => studio.project.redoStack.length + studio.fileHistory.redoStack.length > 0 },
	{ id: "cut", group: "Editing", label: "Cut", keys: ["Ctrl+X"], dragging: "edit", run: (studio) => studio.editing.cut(), canRun: (studio) => studio.editing.canCopy },
	{ id: "copy", group: "Editing", label: "Copy", keys: ["Ctrl+C"], where: "open", run: (studio) => studio.editing.copy(), canRun: (studio) => studio.editing.canCopy },
	{ id: "paste", group: "Editing", label: "Paste at playhead", keys: ["Ctrl+V"], dragging: "edit", run: (studio) => studio.editing.paste(), canRun: (studio) => studio.editing.copied.clips.length > 0 },
	{ id: "duplicate", group: "Editing", label: "Duplicate", keys: ["Ctrl+D"], dragging: "edit", run: (studio) => studio.editing.duplicate(), canRun: (studio) => studio.editing.canDuplicate },
	{ id: "renameLabel", group: "Editing", label: "Rename label", keys: ["F2"], where: "open", once: true, dragging: "never", run: (studio) => {
		if (studio.tabs.isFile && studio.area === "clips") studio.timing.startRenaming();
	}, canRun: (studio) => Boolean(studio.timing.selected && studio.timing.selected.index === studio.timing.selected.last) },
	{ id: "delete", where: "open", group: "Editing", label: "Delete", keys: ["Delete", "Backspace"], usesFiles: true, dragging: "edit", run: (studio) => studio.editing.delete(), canRun: (studio) => studio.editing.canDelete },
	{ id: "deleteWhole", group: "Editing", label: "Delete whole clips", keys: ["Ctrl+Delete", "Ctrl+Backspace"], dragging: "edit", run: (studio) => studio.editing.deleteWhole(), canRun: (studio) => studio.editing.wholeClips.size > 0 },
	{ id: "selectAll", group: "Editing", label: "Select all", keys: ["Ctrl+A"], where: "open", usesFiles: true, dragging: "edit", run: (studio) => studio.selectAll(), canRun: (studio) => studio.canSelectAll },
	{ id: "overwrite", group: "Editing", label: "Overwrite on or off", name: "Overwrite", keys: ["O"], once: true, hasButton: true, run: (studio) => studio.editing.toggleOverwrite(), isChecked: (studio) => studio.input.overwrites },
	{ id: "everyEdge", group: "Editing", label: "Edit every edge on or off", name: "Edit every edge", keys: [], once: true, hasButton: true, dragging: "never", run: (studio) => studio.editing.toggleEveryEdge(), isChecked: (studio) => studio.input.editsEveryEdge },
	{ id: "addSentence", group: "Editing", label: "Add sentence", name: "Add sentence...", keys: ["Tab"], once: true, dragging: "never", run: (studio) => studio.mixing.window.show() },
	{ id: "addTrack", group: "Editing", label: "Add track", keys: ["T"], once: true, hasButton: true, dragging: "edit", run: (studio) => studio.editing.addTrack() },

	{ id: "selectTool", where: "open", group: "Tools", label: "Select tool", keys: ["Z"], hasButton: true, run: (studio) => studio.editing.setTool("select") },
	{ id: "splitTool", where: "open", group: "Tools", label: "Split tool", keys: ["X"], hasButton: true, run: (studio) => studio.editing.setTool("split") },
	{ id: "slipTool", group: "Tools", label: "Slip tool", keys: ["C"], hasButton: true, run: (studio) => studio.editing.setTool("slip") },
	{ id: "rippleTool", group: "Tools", label: "Ripple edit tool", keys: ["V"], hasButton: true, run: (studio) => studio.editing.setTool("ripple") },
	{ id: "driftTool", group: "Tools", label: "Pitch drift tool", keys: ["B"], hasButton: true, run: (studio) => studio.editing.setTool("drift") },
	{ id: "glideTool", group: "Tools", label: "Pitch glide tool", keys: ["N"], hasButton: true, run: (studio) => studio.editing.setTool("glide") },

	{ id: "split", group: "Clips", label: "Split", keys: ["K"], dragging: "edit", run: (studio) => studio.editing.split(), canRun: (studio) => studio.editing.canSplit },
	{ id: "splitRange", group: "Clips", label: "Split at selection ends", keys: ["Shift+K"], once: true, dragging: "edit", run: (studio) => studio.editing.splitRange(), canRun: (studio) => studio.editing.rangeCuts.length > 0 },
	{ id: "join", where: "open", group: "Clips", label: "Join", keys: ["J"], once: true, dragging: "edit", run: (studio) => studio.tabs.isFile ? studio.timing.join() : studio.editing.join(), canRun: (studio) => studio.tabs.isFile ? Boolean(studio.timing.selected) : studio.editing.canJoin },
	{ id: "moveStart", group: "Clips", label: "Move start to playhead", keys: ["["], dragging: "edit", run: (studio) => studio.editing.moveToPlayhead(true) },
	{ id: "moveEnd", group: "Clips", label: "Move end to playhead", keys: ["]"], dragging: "edit", run: (studio) => studio.editing.moveToPlayhead(false) },
	{ id: "trimStart", group: "Clips", label: "Trim start to playhead", keys: ["Ctrl+["], dragging: "edit", run: (studio) => studio.editing.trimToPlayhead(true), canRun: (studio) => studio.editing.canTrimToPlayhead(true) },
	{ id: "trimEnd", group: "Clips", label: "Trim end to playhead", keys: ["Ctrl+]"], dragging: "edit", run: (studio) => studio.editing.trimToPlayhead(false), canRun: (studio) => studio.editing.canTrimToPlayhead(false) },
	{ id: "reverse", group: "Clips", label: "Reverse on or off", name: "Reverse", keys: ["Shift+R"], once: true, dragging: "edit", run: (studio) => studio.editing.toggleReverse(), canRun: (studio) => studio.selected.length > 0, isChecked: (studio) => studio.editing.isReversed },
	{ id: "link", group: "Clips", label: "Link", keys: ["Ctrl+L"], once: true, dragging: "edit", run: (studio) => studio.editing.link(), canRun: (studio) => studio.area !== "files" && studio.editing.canLink },
	{ id: "unlink", group: "Clips", label: "Unlink", keys: ["Ctrl+Shift+L"], once: true, dragging: "edit", run: (studio) => studio.editing.unlink(), canRun: (studio) => studio.area !== "files" && studio.editing.canUnlink },
	{ id: "group", group: "Files", label: "Group", keys: ["Ctrl+G"], usesFiles: true, once: true, dragging: "never", run: (studio) => studio.fileGroups.group(studio.files.getSelected()), canRun: (studio) => studio.area === "files" && studio.files.getSelected().length > 1 && studio.files.getSelected().some((file) => !studio.library.getGroup(file.id)) },
	{ id: "ungroup", group: "Files", label: "Ungroup", keys: ["Ctrl+Shift+G"], usesFiles: true, once: true, dragging: "edit", run: (studio) => studio.area === "files" ? studio.fileGroups.ungroup(studio.files.getSelected()) : studio.editing.ungroup(), canRun: (studio) => studio.area === "files" ? studio.files.getSelected().some((file) => studio.library.getGroup(file.id)) : studio.editing.canUngroup },

	{ id: "noteUp", group: "Piano roll", label: "Move notes up", keys: ["Up"], dragging: "edit", run: (studio) => studio.pianoRoll.editing.step(1), canRun: (studio) => studio.pianoRoll.editing.canStep },
	{ id: "noteDown", group: "Piano roll", label: "Move notes down", keys: ["Down"], dragging: "edit", run: (studio) => studio.pianoRoll.editing.step(-1), canRun: (studio) => studio.pianoRoll.editing.canStep },
	{ id: "noteOctaveUp", group: "Piano roll", label: "Move notes up an octave", keys: ["Shift+Up"], dragging: "edit", run: (studio) => studio.pianoRoll.editing.stepOctave(1), canRun: (studio) => studio.pianoRoll.editing.canStep },
	{ id: "noteOctaveDown", group: "Piano roll", label: "Move notes down an octave", keys: ["Shift+Down"], dragging: "edit", run: (studio) => studio.pianoRoll.editing.stepOctave(-1), canRun: (studio) => studio.pianoRoll.editing.canStep },
	{ id: "snapNotes", group: "Piano roll", label: "Snap notes to the piano keys", name: "Snap to keys", keys: ["Q"], once: true, dragging: "edit", run: (studio) => studio.pianoRoll.editing.snapChosen(), canRun: (studio) => studio.pianoRoll.editing.canTune },
	{ id: "flattenNotes", group: "Piano roll", label: "Flatten the pitch of notes, or put it back", name: "Flat pitch", keys: ["Shift+B"], once: true, dragging: "edit", run: (studio) => studio.pianoRoll.editing.flattenChosen(), canRun: (studio) => studio.pianoRoll.editing.canTune, isChecked: (studio) => studio.pianoRoll.editing.areFlat },
	{ id: "ghostNotes", group: "Piano roll", label: "Show or hide ghost notes", name: "Ghost notes", keys: [], once: true, run: (studio) => studio.pianoRoll.setGhosts(!studio.pianoRoll.showsGhosts), canRun: (studio) => studio.tabs.hasSession && !studio.tabs.isFile && studio.pianoRoll.isShown, isChecked: (studio) => studio.pianoRoll.showsGhosts },
	{ id: "autoFit", group: "Piano roll", label: "Turn Auto-Fit on or off", name: "Auto-Fit", keys: [], once: true, run: (studio) => studio.pianoRoll.setFitting(!studio.pianoRoll.fitsNotes), canRun: (studio) => studio.tabs.hasSession && !studio.tabs.isFile && studio.pianoRoll.isShown, isChecked: (studio) => studio.pianoRoll.fitsNotes },
	{ id: "tuning", group: "Piano roll", label: "Tuning", name: "Tuning...", keys: [], once: true, dragging: "never", run: (studio) => studio.tuningWindow.show(), canRun: (studio) => studio.tuningWindow.available },

	{ id: "rippleDelete", group: "Ripple", label: "Ripple delete", keys: ["Shift+Delete", "Shift+Backspace"], dragging: "edit", run: (studio) => studio.editing.rippleDelete(), canRun: (studio) => studio.editing.canRippleDelete },
	{ id: "rippleCut", group: "Ripple", label: "Ripple cut", keys: ["Ctrl+Shift+X"], dragging: "edit", run: (studio) => studio.editing.rippleCut(), canRun: (studio) => studio.editing.canCopy },
	{ id: "ripplePaste", group: "Ripple", label: "Ripple paste at playhead", keys: ["Ctrl+Shift+V"], dragging: "edit", run: (studio) => studio.editing.paste(true), canRun: (studio) => studio.editing.copied.clips.length > 0 },
	{ id: "rippleDuplicate", group: "Ripple", label: "Ripple duplicate", keys: ["Ctrl+Shift+D"], dragging: "edit", run: (studio) => studio.editing.duplicate(true), canRun: (studio) => studio.editing.canDuplicate },
	{ id: "rippleTrimStart", group: "Ripple", label: "Ripple trim start to playhead", keys: ["Ctrl+{"], dragging: "edit", run: (studio) => studio.editing.rippleTrimToPlayhead(true), canRun: (studio) => studio.editing.rippleTrimmed.length > 0 },
	{ id: "rippleTrimEnd", group: "Ripple", label: "Ripple trim end to playhead", keys: ["Ctrl+}"], dragging: "edit", run: (studio) => studio.editing.rippleTrimToPlayhead(false), canRun: (studio) => studio.editing.rippleTrimmed.length > 0 },
	{ id: "rippleAll", group: "Ripple", label: "Ripple all tracks on or off", name: "Ripple all tracks", keys: [], once: true, run: (studio) => studio.editing.toggleRipple(), isChecked: (studio) => studio.input.ripplesAllTracks },

	{ id: "zoomIn", group: "View", label: "Zoom in", keys: ["+", "="], where: "open", hasButton: true, dragging: "zoom", run: (studio) => studio.view.zoomBy(1 / ZOOM_STEP) },
	{ id: "zoomOut", group: "View", label: "Zoom out", keys: ["-"], where: "open", hasButton: true, dragging: "zoom", run: (studio) => studio.view.zoomBy(ZOOM_STEP) },
	{ id: "fit", group: "View", label: "Fit to window", keys: ["\\"], where: "open", dragging: "zoom", run: (studio) => studio.view.showAll() },
	{ id: "snap", group: "View", label: "Snap to grid on or off", name: "Snap to grid", keys: ["S"], where: "open", once: true, hasButton: true, run: (studio) => studio.grid.toggleSnap(), isChecked: (studio) => studio.input.canSnap },
	{ id: "beats", group: "View", label: "Bars and beats on or off", name: "Bars and beats", keys: [], once: true, run: (studio) => studio.grid.toggleBeats(), isChecked: (studio) => studio.view.showsBeats },
	{ id: "followPlayhead", group: "View", label: "Follow on or off", name: "Follow", keys: ["F"], where: "open", once: true, run: (studio) => studio.playback.toggleFollowing(), isChecked: (studio) => studio.view.followsPlayhead },
	{ id: "continuousScrolling", group: "View", label: "Switch follow behavior between page and scroll", keys: [], where: "open", once: true, run: (studio) => studio.playback.setScrolling(!studio.view.scrollsContinuously) },
	{ id: "pitch", group: "View", label: "Show or hide pitch", name: "Pitch", keys: ["P"], where: "open", once: true, run: (studio) => studio.pitch.toggle(), isChecked: (studio) => studio.view.showsPitch },
	{ id: "windows", group: "View", label: "Show or hide PSOLA windows", name: "PSOLA windows", keys: [], where: "open", once: true, run: (studio) => studio.pitch.toggleWindows(), isChecked: (studio) => studio.view.showsWindows },
	{ id: "spectrogram", group: "View", label: "Show or hide the spectrogram", name: "Spectrogram", keys: ["Shift+D"], where: "open", once: true, run: (studio) => studio.spectrogramSplit.toggle(), canRun: (studio) => studio.tabs.isFile, isChecked: (studio) => studio.view.showsSpectrogram },
	{ id: "pianoRoll", group: "View", label: "Show or hide the piano roll", name: "Piano roll", keys: ["Shift+P"], once: true, run: (studio) => studio.pianoRoll.toggle(), isChecked: (studio) => studio.pianoRoll.isShown },
	{ id: "trackList", group: "View", label: "Show or hide the track list", name: "Track list", keys: [], once: true, run: (studio) => studio.trackList.toggle(), isChecked: (studio) => !studio.trackList.isHidden },

	{ id: "new", group: "Project", label: "New", keys: ["Alt+N", "Ctrl+N"], where: "anywhere", once: true, dragging: "never", run: (studio) => studio.tabs.create() },
	{ id: "open", group: "Project", label: "Open", name: "Open...", keys: ["Ctrl+O"], where: "anywhere", once: true, dragging: "never", run: (studio) => studio.saving.choose() },
	{ id: "save", group: "Project", label: "Save", keys: ["Ctrl+S"], where: "open", once: true, dragging: "never", run: (studio) => studio.saving.save(), canRun: (studio) => !studio.tabs.isFile },
	{ id: "exportAudio", group: "Project", label: "Export audio", name: "Export audio...", keys: ["Ctrl+E"], once: true, dragging: "never", run: (studio) => studio.audioExport.show(), canRun: (studio) => studio.audioExport.available },
	{ id: "exportSession", group: "Project", label: "Export session", name: "Export session...", keys: [], once: true, dragging: "never", run: (studio) => studio.sessionExport.show(), canRun: (studio) => studio.audioExport.available },
	{ id: "exportPreset", group: "Project", label: "Export preset", name: "Export preset...", keys: ["Ctrl+Shift+E"], where: "anywhere", once: true, dragging: "never", run: (studio) => studio.presets.showExport(studio.library.listed), canRun: (studio) => studio.library.listed.length > 0 },
	{ id: "close", group: "Project", label: "Close", keys: ["Alt+W", "Ctrl+W"], where: "open", once: true, dragging: "never", run: (studio) => studio.tabs.close(studio.tabs.current) },
	{ id: "nextProject", group: "Project", label: "Next session", keys: ["Alt+Right"], where: "open", dragging: "never", run: (studio) => studio.tabs.step(1) },
	{ id: "previousProject", group: "Project", label: "Previous session", keys: ["Alt+Left"], where: "open", dragging: "never", run: (studio) => studio.tabs.step(-1) },
	{ id: "import", group: "Project", label: "Import", name: "Import...", keys: ["Ctrl+I"], where: "anywhere", once: true, dragging: "never", run: (studio) => studio.files.choose() },
	{ id: "preferences", group: "Project", label: "Preferences", name: "Preferences...", keys: ["Ctrl+,"], where: "anywhere", once: true, dragging: "never", run: (studio) => studio.preferences.open() }
];

const byId = new Map(COMMANDS.map((command) => [command.id, command]));

export function getCommand(id) {
	return byId.get(id);
}

// If a command makes sense for what's open. It might still have nothing to do, see canRun
export function isAvailable({ where, usesFiles }, { hasSession, isFile, area }) {
	if (where === "anywhere" || (usesFiles && area === "files")) return true;
	return hasSession && (!isFile || where === "open");
}
