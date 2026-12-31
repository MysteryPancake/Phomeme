# Old experiments

What the author's earlier pitch and MIDI experiments (2018 to 2021) show. They are on the author's own drive, not in this repo. Measurements are from December 2026, using the converters and mixer in `scripts/index/`.

## MIDI and WAV markers already mix
The author ran `speechToSpeech` from Node on MIDI files and on drum recordings with labelled markers. Both still work when given parsed data: `new Midi(bytes)` with type `midi`, or `new WaveFile(bytes)` with type `cues`. `old-mixer.html` just has no way to upload them.

**Markers:** three WAVs with 18, 1255 and 587 markers all converted, and the times checked matched the files. Mixing one drum recording onto another, using the labels Kick, Snare and HiHat, placed all 1255 clips. This is a real example of labels which aren't speech.

**MIDI:** notes only match the exact same pitch, so many are dropped. The source here had 32 different notes:

| Destination | Notes | Placed | Dropped |
|---|---|---|---|
| Star Wars medley | 11,287 | 4,535 | 60% |
| DK Rap | 1,856 | 772 | 58% |
| Cat | 1,355 | 832 | 39% |

- Falling back to the nearest pitch and shifting it would place every pitched note. For DK Rap, 87% of them are within 2 semitones of a source note, but the furthest is 22 away. `SpeechToSpeech.js` has a commented-out attempt, written for plain objects rather than the Maps used now
- Drum tracks (MIDI channel 10) are matched as if they were pitched notes. They should match by drum instead
- Notes often overlap within a track (79% in Cat), so a destination can't be assumed to be one clip at a time
- Volume is set to `1 + target - match`. A ratio is probably what's wanted

## Pitch detection
`tools/detect-pitch.js` and the old autotune test use the same autocorrelation function. It was compared with a basic YIN on 24 synthetic vowels from 80 to 400 Hz:

| | Autocorrelation | YIN |
|---|---|---|
| Normal volume | 24 of 24 correct | 24 of 24 |
| Noisy | 24 of 24 | 24 of 24 |
| Quiet (peak 0.03) | 14 of 24, the rest skipped as silence | 24 of 24 |
| Time per 2048 samples | About 4 ms | About 1 ms |

Both were within about half a cent when right. On a 6 second real voice recording they agreed on 156 of the 161 frames where both found a pitch, and were an octave apart on the other 5. Which one was right wasn't checked.

YIN was used at first because of this, but it is now one of several methods, compared in `docs/psola.md`. The autocorrelation has a fixed loudness cutoff, so quiet recordings need normalizing first.

## Pitch shifting
- **`notmelodyne`** isolates notes with band-pass and notch filters. **`notmelodyne_fft`** does it with an FFT. Both are for separating notes in music, which is a harder problem than Phomeme's single voices
- The FFT version clicks, and its comments say so. From reading it, the likely cause is that it scales phases by the filter amount and adds two sets of phases together. Phases can't be mixed that way: the complex values should be scaled and added instead. The phase correction is commented out
- A 4096 sample FFT has bins 10.8 Hz apart, nearly 2 semitones at 100 Hz. That is too coarse to read a low voice's pitch from the peak bin
- `phasecalculations.js` is two alternative snippets, not a working file. It exports two defaults and never defines `PI`
- None of these control formants. PSOLA avoids the phase problem and handles formants, so it is still the better first step

A saved comparison table of JavaScript stretching libraries lists artifacts for nearly all of them, mostly smeared or missing transients. The author also considered compiling Rubber Band to WebAssembly. It is GPL or commercially licensed, so check that before using it.

## Other
- `OLD_SPHINX/saywords.js` is the ancestor of text to speech: random phonemes, all stretched to one fixed length. Scoring replaced the random choice
- `noteinversion` mirrors a note around an axis note. It could be a small piano roll feature
