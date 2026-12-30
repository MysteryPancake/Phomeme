# PSOLA library

`scripts/psola/` changes the pitch, length and formants of a voice separately. It is standalone and not used by either page yet. `docs/design.md` has the reasoning behind it.

It uses JavaScript modules, unlike the older scripts, so it has no globals. Only `Psola.js` needs importing:

    const voice = new Psola([samples], sampleRate);
    const result = voice.render({ pitch: 1.5, stretch: 2, formants: 1, window: "hann", interpolation: "sinc16", blend: true, start: 0, end: 44100 });

Creating it finds the pitch and peaks once. `render` can then be called repeatedly, and returns `channels` and the `grains` used. All settings are optional ratios. `pitch` can also be a function of the source position, meant for the piano roll. `start` and `end` are in samples.

The pitch detection can be changed for the whole recording or any part of it, for places where a method goes wrong. Settings left out stay the same:

    voice.setDetection({ method: "yin", maxPitch: 300 }, 44100, 88200);
    voice.detection.parts; // Every part, as { start, end, settings }

| File | Job |
|---|---|
| `Psola.js` | The class above. Sizes the windows and adds the grains together |
| `Detection.js` | The list of methods, and which part of the recording uses which. Joins the voice where two methods meet |
| `VoiceAudio.js` | Prepares a recording for detection, shared by every method |
| `PeakFinder.js` | Finds the peaks of the voice, see below |
| `LagMethods.js` | pYIN, AMDF, YIN, MPM, NCC and ACF |
| `Dio.js` | DIO |
| `ZeroCrossings.js` | ZCR |
| `PitchMarks.js` | Puts marks on the peaks, and labels everything else as noise, silence or burst |
| `Grains.js` | Chooses which grains go where. Touches no audio |
| `Resample.js` | The list of interpolation methods, and a low-pass filter |

## Finding the peaks
The default method, "Peak matching", has no separate pitch detector. The peaks are found directly, and the pitch is the distance between them:

1. Every bump in the waveform is a possible peak
2. Pairs of bumps are compared to see if the audio around them repeats
3. The best chain of pairs wins, preferring good matches, steady spacing and short periods
4. Each mark settles between the actual peak and the measured period, as raw peaks wobble

The other methods find a pitch for every moment instead. That is passed to the same search as a guide, which finds the real peaks near that pitch. So every method places peaks equally well, and they only differ in which pitch they choose and what they count as voice.

To add a method, add it to the list in `Detection.js`. The list is sorted from worst to best, and `quality` (low, medium or high) groups it in the dropdown. The default is set in `detectionDefaults`.

Things tried which didn't work, so they aren't tried again:
- Only keeping the tallest bump nearby. The real peak is sometimes slightly shorter, so high voices were read an octave or more too low
- Penalising gaps which also repeat halfway through. It lost real voice without fixing octave mistakes
- Estimating AMDF dips with a parabola. They are V shaped, so it read a clean 150 Hz vowel an octave too low
- Using the raw peaks as marks. The pitch wobbled
- Ignoring volume when comparing. The ringing after a voice stops was mistaken for a pitch

## Rules
- Nothing shifted must give back the original samples
- Each side of a window is the smaller of the original spacing (resized by the formant shift) and the new spacing
- Pitch and formant shifts only affect pitched sounds
- Every part stretches by the same ratio, noise and silence included, so each sound lands in the right place
- Bursts are the exception. They keep their length, and the noise and silence around them make up the difference
- `blend` mixes the peaks on both sides instead of repeating the nearest one, and glides the pitch between them. It avoids steps in long stretches, and is on by default. Averaging can soften breathy detail, so it can be turned off
- When stretched, repeated noise and silence is moved around and every second grain is flipped, to avoid a buzz

## Testing
Serve the root over HTTP and open `/tests/psola/`. "Run checks" tests it against made up voices with known answers. Run it after any change here, and listen to real speech too, as the checks can't judge how it sounds.

## How the methods compare
Praat 6.1.55 (a speech analysis program, not used by Phomeme) was the answer key for real recordings. Made up voices have known answers. The score is how often the pitch was right within a semitone, out of every moment which either side counted as voice, so marking noise as voice lowers it:

| Method | Real speech | Rosen (3 poems) | DK Rap | Made up high voice | Made up low voice |
|---|---|---|---|---|---|
| Peak matching | 80.6 | 80 to 85 | 75.9 | 93.6 | 77.6 |
| pYIN | 81.3 | 81 to 83 | 78.5 | 94.1 | 59.6 |
| AMDF | 80.1 | 79 to 83 | 76.6 | 93.1 | 63.9 |
| DIO | 81.0 | 82 to 83 | 76.3 | 41.9 | 22.1 |
| YIN | 76.4 | 75 to 79 | 76.0 | 93.0 | 68.9 |
| MPM | 75.8 | 74 to 78 | 75.5 | 93.3 | 68.5 |
| NCC | 75.6 | 74 to 78 | 74.8 | 93.1 | 67.6 |
| ACF | 76.1 | 75 to 79 | 74.4 | 92.3 | 61.6 |
| ZCR | 17.9 | 12 to 15 | 31.6 | 35.1 | 0.0 |

- Real recordings are 40 seconds each. Settings were tuned on other recordings, though these were used while designing peak matching
- The top four are too close on real speech to separate, so they are ordered by how well they cope with everything else. YIN to ACF are just as close
- The made up voices have a weak lowest harmonic, unlike most real voices. DIO relies on it, so expect it to fail on thin recordings such as phone calls. It was tuned on real speech only for this reason
- pYIN did best on the DK Rap, which has music. Peak matching makes the most octave mistakes there
- DIO marks the least noise as voice, but misses the most quiet voice. YIN, MPM and NCC are the opposite
- pYIN needed a strong bias towards voice. Without it, it treated about half of the speech as noise
- ZCR counts harmonics as extra crossings. Lowering the highest pitch to just above the voice helps it
- Praat isn't always right, so treat this as a comparison, not a score to maximise

## Interpolation
Pitch and formant shifts read between samples. `interpolation` chooses how, from `interpolations` in `Resample.js`, sorted from fastest to slowest and also grouped by `quality`. It is meant to be one setting for a whole project, with a separate choice for previews and exports, so the library doesn't remember it: pass it to each `render`.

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

## Not done yet
- Crossfading two clips with their peaks lined up
- Running in a worker. Analysing 40 seconds takes about 1.5 seconds, so long recordings will briefly freeze the page
