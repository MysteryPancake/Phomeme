# PSOLA library

`scripts/psola/` changes the pitch, length and formants of a voice separately. The studio uses it for clips and for drawing the pitch, see "Pitch and stretching" in `studio.md`. `docs/design.md` has the reasoning behind it.

It uses JavaScript modules, unlike the older scripts, so it has no globals. Only `Psola.js` needs importing:

    const voice = new Psola([samples], sampleRate);
    const result = voice.render({ pitch: 1.5, stretch: 2, formants: 1, window: "hann", interpolation: "sinc16", blend: true, start: 0, end: 44100 });

Creating it finds the pitch and peaks once. `render` can then be called repeatedly, and returns `channels` and the `grains` used. All settings are optional ratios. `pitch` can also be a function of the source position, meant for the piano roll. `start` and `end` are in samples.

The pitch detection can be changed for the whole recording or any part of it, for places where a method goes wrong. Settings left out stay the same:

    voice.setDetection({ method: "yin", maxPitch: 300 }, 44100, 88200);
    voice.detection.parts; // Every part, as { start, end, settings }

`Psola` searches the whole recording, which takes about 1.5 seconds for 40 seconds of sound. `VoiceRegions` only searches the parts which are rendered, and remembers them. It measures the whole recording first, which is much faster, as how loud the voice is, which way up it is and its constant offset can't be judged from one phoneme:

    const regions = new VoiceRegions([samples], sampleRate);
    const { first, last } = getNeeded(start, end, samples.length, sampleRate);
    const result = regions.render([samples.slice(first, last)], first, { start: start, end: end, pitch: 1.5 });

    const { times, pitches } = regions.findPitch([samples.slice(first, last)], first, { start: start, end: end });

Both can also have `detection`, a list of parts like the one above, and each combination of settings is remembered separately. Parts which touch are joined, the same way as two detection methods. Pieces under 0.1 seconds are searched again with some of what's beside them, as they could have a single peak, which would be lost. `findPitch` also searches 0.1 seconds past both ends of what it's asked for. Otherwise a piece with a single peak would lose it, as one has no pitch. Searching lots of tiny pieces in a row isn't reliable, as each can choose a different bump of the period. So whatever was already searched grows by at least `GROWTH`, which is 0.5 seconds, and `getNeeded` includes enough sound for that. Without it, dragging the edges of 10 shifted clips from "A Ball" by Rosen outwards, 3 ms at a time, lost or moved 671 of 1054 peaks. Now it's 17. Where two methods meet, they can put their peaks on different parts of a period, so the pitch can jump for one period there.

| File | Job |
|---|---|
| `Psola.js` | The class above. Sizes the windows and adds the grains together |
| `VoiceRegions.js` | The same for only parts of a recording |
| `Joins.js` | Lines up the peaks of two voices, for fading between them |
| `Detection.js` | The list of methods, and which part of the recording uses which. Joins the voice where two methods meet |
| `VoiceAudio.js` | Prepares a recording for detection, shared by every method |
| `PeakFinder.js` | Finds the peaks of the voice, see below |
| `LagMethods.js` | pYIN, AMDF, YIN, MPM, NCC and ACF |
| `Dio.js` | DIO |
| `ZeroCrossings.js` | ZCR |
| `PitchMarks.js` | Puts marks on the peaks, and labels everything else as noise, silence or burst |
| `Grains.js` | Chooses which grains go where. Touches no audio |
| `scripts/audio/Resample.js` | The list of interpolation methods, and a low-pass filter |

## Finding the peaks
Every method finds a pitch for each moment first. The same search then finds the real peaks near that pitch, so every method places peaks equally well. They only differ in which pitch they choose and what they count as voice. The default is pYIN:

1. Every bump in the waveform is a possible peak
2. Pairs of bumps about one period apart are compared to see if the audio around them repeats
3. The best chain of pairs wins, preferring good matches and steady spacing
4. Each mark settles between the actual peak and the measured period, as raw peaks wobble

The default used to be "Peak matching", which was this search without a pitch to guide it. The author noticed it missed peaks and asked for pYIN instead, so it was removed, see "How the methods compare".

To add a method, add it to the list in `Detection.js`. The list is sorted from worst to best, and `quality` (low, medium or high) groups it in the dropdown. The default is set in `detectionDefaults`.

Things tried which didn't work, so they aren't tried again:
- Only keeping the tallest bump nearby. The real peak is sometimes slightly shorter, so high voices were read an octave or more too low
- Penalising gaps which also repeat halfway through. It lost real voice without fixing octave mistakes
- Estimating AMDF dips with a parabola. They are V shaped, so it read a clean 150 Hz vowel an octave too low
- Using the raw peaks as marks. The pitch wobbled
- Stopping the first and last periods from stretching towards a nearby bump, where a voice stops suddenly. Preferring gaps near the guide, not rewarding long gaps, and trimming poor matches from the ends all lost voice or added wrong pitches in real speech
- Ignoring volume when comparing. The ringing after a voice stops was mistaken for a pitch

## Rules
- Nothing shifted must give back the original samples
- Each side of a window is the smaller of the original spacing (resized by the formant shift) and the new spacing
- Pitch and formant shifts only affect pitched sounds
- The library's only limit on them is half the sample rate, though the studio has a lower one. Each period stops being raised once its lowest harmonic would pass that, where there's nothing left to hear. Lowering has no limit
- A window narrower than the original spacing mostly covers the peak, which leans to one side, so raising the pitch or lowering the formants would add a constant offset. Each grain is moved back to the level its full window would have had, measured at the samples which will be heard, as lowering the formants a lot reads less than one sample of the recording. Nothing else is filtered, and grains with full windows don't change
- Every part stretches by the same ratio, noise and silence included, so each sound lands in the right place
- Bursts are the exception. They keep their length, and the noise and silence around them make up the difference
- `blend` mixes the peaks on both sides instead of repeating the nearest one, and glides the pitch between them. It avoids steps in long stretches, and is on by default. Averaging can soften breathy detail, so it can be turned off
- When stretched, repeated noise and silence is moved around and every second grain is flipped, to avoid a buzz

## Joining voices
`alignVoices` in `Joins.js` takes two voices which are already in place, and moves their peaks so both have them at the same times. Whatever uses it does the fading:

1. The peaks it was given are split wherever the voice stops, and the longest time when both have a voice is used
2. The shared peaks begin on one from the first voice and end on one from the second, so neither moves where it's the loudest
3. The pitch glides from one voice to the other in between, following `getMix`, which is how much of the second voice is heard at each moment. This way the louder voice always changes the least. Without it the pitch glides evenly. A whole number of periods has to fit, so the pitch changes by slightly more or less than it would have. That change is largest for short joins
4. Each voice is rebuilt with its own sound at the shared peaks, and left alone outside them

It returns null if they don't share at least half a period. A voice joined to itself doesn't change at all.

On 26 joins of 0.08 seconds between different vowels in "A Ball" by Rosen, the middle similarity went from 0 to 0.31, where 1 is identical, and none got noticeably worse. 17 were within about a tenth of a period of the best place. Most of the rest have marks on different parts of a period, see "Where marks land in each period".

## Testing
Serve the root over HTTP and open `/tests/psola/`. "Run checks" tests it against made up voices with known answers. Run it after any change here, and listen to real speech too, as the checks can't judge how it sounds.

## How the methods compare
Praat 6.1.55 (a speech analysis program, not used by Phomeme) was the answer key for real recordings. Made up voices have known answers. The score is how often the pitch was right within a semitone, out of every moment which either side counted as voice, so marking noise as voice lowers it:

| Method | Real speech | Rosen (3 poems) | DK Rap | Made up high voice | Made up low voice |
|---|---|---|---|---|---|
| Peak matching (removed) | 80.6 | 80 to 85 | 75.9 | 93.6 | 77.6 |
| pYIN | 81.3 | 81 to 83 | 78.5 | 94.1 | 59.6 |
| AMDF | 80.1 | 79 to 83 | 76.6 | 93.1 | 63.9 |
| DIO | 81.0 | 82 to 83 | 76.3 | 41.9 | 22.1 |
| YIN | 76.4 | 75 to 79 | 76.0 | 93.0 | 68.9 |
| MPM | 75.8 | 74 to 78 | 75.5 | 93.3 | 68.5 |
| NCC | 75.6 | 74 to 78 | 74.8 | 93.1 | 67.6 |
| ACF | 76.1 | 75 to 79 | 74.4 | 92.3 | 61.6 |
| ZCR | 17.9 | 12 to 15 | 31.6 | 35.1 | 0.0 |

- This was before pYIN compared 1 period of the lowest pitch instead of 1.5
- Real recordings are 40 seconds each. Settings were tuned on other recordings, though these were used while designing peak matching
- The top four are too close on real speech to separate, so they are ordered by how well they cope with everything else. YIN to ACF are just as close
- The made up voices have a weak lowest harmonic, unlike most real voices. DIO relies on it, so expect it to fail on thin recordings such as phone calls. It was tuned on real speech only for this reason
- pYIN did best on the DK Rap, which has music. Peak matching makes the most octave mistakes there
- DIO marks the least noise as voice, but misses the most quiet voice. YIN, MPM and NCC are the opposite
- pYIN needed a strong bias towards voice. Without it, it treated about half of the speech as noise
- ZCR counts harmonics as extra crossings. Lowering the highest pitch to just above the voice helps it
- Peak matching was still the best on the made up low voice. Lowering the lowest pitch, or trying YIN, may help very low voices

Before removing peak matching, both were compared on 40 seconds of 5 Rosen poems and the DK Rap. There was no answer key, so "missed" is how many of the moments nearly every other method agreed on had no peaks:

| Method | Missed in Rosen | Missed in the DK Rap | Gaps under 0.05 seconds in Rosen | Time for each second |
|---|---|---|---|---|
| Peak matching | 4.9% | 3.7% | 199 | 20 ms |
| pYIN | 2.9% | 1.8% | 134 | 11 ms |

- YIN, MPM and NCC missed nearly nothing, but that's partly because they are so alike, and they mark the most noise as voice
- Comparing 1.5 periods of the lowest pitch, pYIN lost 30% of a voice sweeping between 100 and 400 Hz in under half a second. With 1 it loses none, and real speech barely changed
- Raising `bias` from 4 to 5 misses less than half as much, but marks more noise as voice and gets more pitches wrong
- Praat isn't always right, so treat this as a comparison, not a score to maximise

## Where marks land in each period
Marks should be on the same part of every period, or peaks won't line up when clips are joined. This measured it on the first 40 seconds (after the first 5) of 8 Rosen poems, against where the vocal cords close. That was estimated from the LPC residual, which was within 0.05 periods of the answer on made up vowels. Real speech has no answer key, so only compare the rows:

| Marks | Within a tenth of a period of the usual place | In stretches of voice which are mostly in the wrong place | Change in pitch between periods |
|---|---|---|---|
| Peak matching, which has been removed | 63% | 9% | 32 cents |
| The deepest dips near those marks, as in the paper below | 69% | 5% | 85 cents |
| Moving the marks towards those dips, then settling with a `hold` of 0.2 | 66% | 5% | 35 cents |

- The third isn't used yet. It fixes about half of the misplaced stretches, and the pitch stays nearly as steady
- The usual place was the same in all 8 poems, 0.08 to 0.14 periods after the vocal cords close, and they all had the same polarity. No other speaker was tested
- Raising `hold` alone barely helps. Raising `heightReward` to 0.3 helps, but loses about 10% of the marks
- The DK Rap has too much music for the estimate to be trusted
- Dips were found the way "An Efficient and Robust Pitch Marking Algorithm on the Speech Waveform for TD-PSOLA" (Chalamandaris and others) does it, but with our periods instead of its three pitch trackers

## Interpolation
Pitch and formant shifts read between samples. `interpolation` chooses how, from `interpolations` in `scripts/audio/Resample.js`, sorted from fastest to slowest and also grouped by `quality`. Pass the method to each `render`. The studio uses the same list for WAV and MP3 exports when converting the mix to a different sample rate.

Rendering 22 seconds with the pitch and formants raised by 20%:

| Method | Time | Difference from 128 point sinc |
|---|---|---|
| None (nearest sample) | 74 ms | -30 dB |
| Linear | 85 ms | -44 dB |
| Cubic (Hermite) | 79 ms | -55 dB |
| Sinc, 8 points | 93 ms | -60 dB |
| Sinc, 16 points | 109 ms | -77 dB |
| Sinc, 32 points | 137 ms | -93 dB |
| Sinc, 64 points | 187 ms | -108 dB |
| Sinc, 128 points | 286 ms | |

- Much of the time is spent elsewhere, so the fastest methods save little. The first three are within the error of the measurement
- Only sinc removes frequencies which no longer fit when formants are raised. The others alias
- More than 128 points isn't offered, as the differences are already far below what can be heard

What's left to do is under "Pitch and stretching" and "Audio" in `todo.md`.
