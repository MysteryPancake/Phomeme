# Editor notes

What an AI learned from reading `scripts/editor/Editor.js` and using `editor.html` in December 2026. It describes the existing prototype. See `design.md` for what the editor should become.

## What it was going for
A small Audacity or Audition for the browser, with the voice material in a sidebar.

- **Start screen:** "Add a Voice Bank" then "Step 2: Destination", the same source and destination idea as `index.html`. Only the first half leads anywhere
- **Sidebar:** sessions, imported files, recordings, mixdowns and presets. Drag a file onto a track, or double-click it to add it at the playhead
- **Session tabs:** several sessions can be open at once
- **Overview bar:** shows the whole session. Drag the box to scroll, drag its ends to zoom
- **Timeline and tracks:** click or drag the timeline to move the playhead. Clicking below the last track adds one, as does dragging a clip there
- **Clips:** drag to move, drag the edges to trim. Trimming is already nondestructive: a clip only stores `startTime`, `inTime` and `outTime`
- **Record:** adds a clip at the playhead on the selected track. The waveform grows and the playhead follows it live
- **Export:** renders a WAV into the sidebar

| Shortcut | Action |
|---|---|
| Space | Play or pause |
| K | Split the selected clips at the playhead |
| `[` / `]` | Move the clip's start / end to the playhead |
| Ctrl+`[` / Ctrl+`]` | Trim the clip's start / end to the playhead |
| Ctrl+A, X, C, V, D | Select all, cut, copy, paste, duplicate |
| Delete, Backspace | Delete the selected clips or files |
| Shift+click | Add to the selection |
| Ctrl+wheel | Zoom |

These work and are worth keeping.

## The old single view
The commented-out block at the end of `Editor.js` is an earlier version of the single view in `design.md`. It drew the waveform with words above and phonemes below, let word boundaries be dragged, and played a word when clicked. Useful as a reference for behaviour.

## Drawing
### How it works now
Every clip has its own canvas. To stay under the browser's canvas size limit, `Clip.updateCanvas` crops each canvas to the visible part of the clip, then shifts the element and its waveform offset to compensate. Every clip goes through this on every scroll, zoom and recorded chunk.

### Measurements
Times are per update, in Chromium on the author's computer, with 0.3 second clips on 4 tracks. They are for JavaScript only, unless noted.

| Clips | Scroll, whole session visible | Scroll, zoomed to 10 s | Drag with everything selected |
|---|---|---|---|
| 100 | 4 ms | 3 ms | 11 ms |
| 500 | 7 ms | 5 ms | 138 ms |
| 2000 | 26 ms | 9 ms | **2323 ms** |

A throwaway prototype drew the same clips on one canvas in under 1 ms. Including the time to produce the pixels, 2000 clips zoomed to 10 s took about 21 ms now and 6 ms with one canvas.

So the canvases are a real cost, but dragging is far worse. `moved` calls `setStart` for each selected clip, and each call recalculates the session length and redraws the overview by looping over every clip. That makes the work grow with the square of the clip count.

### Recommendation
Use one canvas the size of the **visible area**, not of the whole timeline. A timeline-sized canvas would hit the same size limit.

- Store the scroll and zoom as numbers, and draw only the clips in view
- Work out peaks once per recording: the lowest and highest sample in each small block, at several zoom levels. This took 40 ms for the DK Rap. Drawing currently picks single samples, so it can miss peaks when zoomed out
- Change data first, then redraw at most once per frame
- Draw the playhead on a second canvas on top, so playback doesn't redraw the clips
- Find what was clicked from the clip times, instead of using an element per clip

## Bugs found
All were reproduced unless marked (read).

- Exported and recorded stereo WAVs declare twice their real data size in the header. `BufferToFile.js` multiplies by `blockAlign` where it needs `bytesPerSample`. Chromium still opens them, stricter software may not
- Mixdowns are padded with silence to the width of the window: a 1.5 second clip exported as 10 seconds
- Placing the same file again decodes and stores it again. The DK Rap uses about 115 MB each time
- Loading a preset hides the open session. The only way back is double-clicking it in the sidebar
- Clips can be dragged to before 0:00
- With no session open, playing and exporting throw errors
- Pasting with no tracks throws an error
- Turning on Shake before anything has played throws an error
- Cuts have no fade, so they can click (read)
- Other tracks can't be heard while recording (read)
- There is no undo (read)

## Worth knowing
- `Clip.scale` was meant for stretching but nothing sets it. Playback would treat it as a speed change, which also changes pitch
- Recording uses `ScriptProcessorNode`, which is deprecated. `AudioWorklet` is the replacement
- `SpeechToSpeech.js` has a commented-out attempt at MIDI matching, which picks the source note with the closest pitch when there's no exact match
- The commit "refactor phone -> label (phones can be any data)" from April 2020 began the move to general labels

## Questions for the author
1. Should other tracks play while recording, like Audacity?
2. When clips overlap on one track, should they crossfade automatically or both play in full?
3. When a sentence is generated, should its clips go on one track, or one track per recording?
4. Should the "Step 1, Step 2" screens stay, or should the editor open straight into an empty session?
5. When a word boundary moves in the single view, should the phoneme boundary at the same spot move with it?
