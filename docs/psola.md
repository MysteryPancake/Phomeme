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

    const { times, pitches, silence, bursts } = regions.findPitch([samples.slice(first, last)], first, { start: start, end: end });

`silence` lists runs of silent marks as `{ start, end }` in recording seconds. The piano roll uses them to divide unpitched sound between notes. They are measured separately from the pitch peaks, so a pause does not add a note. `bursts` lists attack times in recording seconds. It includes the start of each run of burst marks and sharp releases after short quiet intervals around the last voiced peak. The extra check only affects note timing in the editor.

Both can also have `detection`, a list of parts like the one above, and each combination of settings is remembered separately. Parts which touch are joined, the same way as two detection methods. Pieces under 0.1 seconds are searched again with some of what's beside them, as they could have a single peak, which would be lost. `findPitch` also searches 0.1 seconds past both ends of what it's asked for. Otherwise a piece with a single peak would lose it, as one has no pitch. Searching lots of tiny pieces in a row isn't reliable, as each can choose a different bump of the period. So whatever was already searched grows by at least `GROWTH`, which is 0.5 seconds, and `getNeeded` includes enough sound for that. Without it, dragging the edges of 10 shifted clips from "A Ball" by Rosen outwards, 3 ms at a time, lost or moved 671 of 1054 peaks. Now it's 17. Where two methods meet, they can put their peaks on different parts of a period, so the pitch can jump for one period there.

| File | Job |
|---|---|
| `Psola.js` | The class above. Sizes the windows and adds the grains together |
| `VoiceRegions.js` | The same for only parts of a recording |
| `GrainLoop.js` | Repeats the peak at one position for as long as it's needed, a block at a time. For hearing notes while they're held |
| `Joins.js` | Lines up the peaks of two voices, for fading between them |
| `Detection.js` | The list of methods, and which part of the recording uses which. Joins the voice where two methods meet |
| `VoiceAudio.js` | Prepares a recording for detection, shared by every method |
| `PeakFinder.js` | Finds the peaks of the voice, see below |
| `Pyin.js` | pYIN |
| `Praat.js` | Praat's four methods |
| `LagMethods.js` | AMDF, YIN, MPM, NCC and ACF |
| `Dio.js` | DIO |
| `ZeroCrossings.js` | ZCR |
| `PitchMarks.js` | Puts marks on the peaks, and labels everything else as noise, silence or burst |
| `Grains.js` | Chooses which grains go where. Touches no audio |
| `scripts/audio/Resample.js` | The list of interpolation methods, and a low-pass filter |

## Only making what changed
Adding the grains together takes most of the time. `renderMarks` and `VoiceRegions.render` can be given the last result as `before`, if only the pitch is different. They still plan every grain, but only add those which changed and copy the rest. Without a last result, the original recording is used if the length and formants are the same, as unshifted grains add up to exactly that.

This only works because a change can't reach far. Grains start again on the first mark of each kind of sound, so moving a note changes the rest of that piece of voice at most. The random numbers for stretched noise also start again for each piece of noise. The checks compare it with making everything.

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
- Window shapes have to add up to 1 with their own mirror image, or nothing shifted wouldn't give back the original. Blackman, Gaussian and sine windows don't. Hamming does once it's scaled, but the author had it removed, as it never reaches 0 and so its edges jump. Tukey replaced it, which fades over the middle half of each side. The author listened to it with real voices and likes it, so `TUKEY_FADE` is settled
- `stretch` applies one ratio to the whole selection. Alternatively `stretches` lists increasing `{ end, output }` pairs in samples from the selection start. The last pair gives the full input and output lengths. `Grains.js` divides periods at those positions and carries the grain phase across each change of rate. Each span stretches its noise and silence too
- Bursts are the exception. They keep their length, and the noise and silence around them make up the difference
- `blend` mixes the peaks on both sides instead of repeating the nearest one, and glides the pitch between them. It avoids steps in long stretches, and is on by default. Averaging can soften breathy detail, so it can be turned off
- When stretched, repeated noise and silence is moved around and every second grain is flipped, to avoid a buzz

## Joining voices
`alignVoices` in `Joins.js` takes two voices which are already in place, and moves their peaks so both have them at the same times. Whatever uses it does the fading:

1. The peaks it was given are split wherever the voice stops, and every time when both have a voice is lined up, one after another. Only the longest used to be, so a fade over several words had two voices at different pitches in the rest
2. Each time begins and ends on a peak which doesn't move. At the edges of the fade that's the louder voice's, so the first's and then the second's. Where one voice starts or stops on the way, it's from the one which carries on, so that stays in step with the rest of itself, unless it's less than `QUIETEST` of the mix. The pitch there is that voice's too, and takes `RAMP` periods to leave or reach it
3. The pitch glides from one voice to the other in between, following `getMix`, which is how much of the second voice is heard at each moment. This way the louder voice always changes the least. Without it the pitch glides evenly. A whole number of periods has to fit, so the pitch changes by slightly more or less than it would have. That change is largest for short joins. It's the most in the middle and nothing at both ends. It used to be spread evenly, which made the pitch jump as the join began and finished, and go past the notes on both sides
4. Each voice is rebuilt with its own sound at the shared peaks, and left alone outside them

It returns null if they don't share at least half a period. A voice joined to itself doesn't change at all.

On 26 joins of 0.08 seconds between different vowels in "A Ball" by Rosen, the middle similarity went from 0 to 0.31, where 1 is identical, and none got noticeably worse. 17 were within about a tenth of a period of the best place. Most of the rest have marks on different parts of a period, see "Where marks land in each period".

## Testing
Serve the root over HTTP and open `/tests/psola/`. "Run checks" tests it against made up voices with known answers. Run it after any change here, and listen to real speech too, as the checks can't judge how it sounds.

## How the methods compare
Praat 6.1.55 (a speech analysis program) was the answer key for real recordings. Made up voices have known answers. The score is how often the pitch was right within a semitone, out of every moment which either side counted as voice, so marking noise as voice lowers it:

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

- Praat's own methods were added later, and aren't here as Praat was the answer key. See "Praat" below
- This was before pYIN was replaced with the original, and MPM and DIO were changed, see below
- Real recordings are 40 seconds each. Settings were tuned on other recordings, though these were used while designing peak matching
- The top four are too close on real speech to separate, so they are ordered by how well they cope with everything else. YIN to ACF are just as close
- The made up voices have a weak lowest harmonic, unlike most real voices. DIO relies on it, so expect it to fail on thin recordings such as phone calls. It was tuned on real speech only for this reason
- pYIN did best on the DK Rap, which has music. Peak matching makes the most octave mistakes there
- DIO marks the least noise as voice, but misses the most quiet voice. YIN, MPM and NCC are the opposite
- Our old pYIN needed a strong bias towards voice. Without it, it treated about half of the speech as noise
- ZCR counts harmonics as extra crossings. Lowering the highest pitch to just above the voice helps it
- Peak matching was still the best on the made up low voice. Lowering the lowest pitch, or trying YIN, may help very low voices

Before removing peak matching, both were compared on 40 seconds of 5 Rosen poems and the DK Rap. There was no answer key, so "missed" is how many of the moments nearly every other method agreed on had no peaks:

| Method | Missed in Rosen | Missed in the DK Rap | Gaps under 0.05 seconds in Rosen | Time for each second |
|---|---|---|---|---|
| Peak matching | 4.9% | 3.7% | 199 | 20 ms |
| pYIN | 2.9% | 1.8% | 134 | 11 ms |

- YIN, MPM and NCC missed nearly nothing, but that's partly because they are so alike, and they mark the most noise as voice
- Comparing 1.5 periods of the lowest pitch, our old pYIN lost 30% of a voice sweeping between 100 and 400 Hz in under half a second. With 1 it loses none, and real speech barely changed
- Praat isn't always right, so treat this as a comparison, not a score to maximise

### pYIN
`Pyin.js` follows the original by Mauch and Dixon, with three settings changed so it skips less. The author asked for this, as our own version read parts of "faster" and "stronger" in the DK Rap an octave wrong. That version had the same votes, but chose the path with the search in `LagMethods.js`, which allows any jump for a price. It also had a strong bias towards voice, and compared less audio. Every pYIN score above is from it.

What matters is the tracker: the pitch moves at most 2.4 semitones between measurements (1 in the original), even while there's no voice, so it can't jump an octave for a moment. "stronger" repeats almost perfectly at 140 Hz for 60 ms in the middle of 290 Hz, and every other lag method reads that. This leaves a gap there instead.

"Octave high" and "low" are out of every moment where DIO and AMDF agreed. "Missed" is how many of those had no pitch:

| | DK Rap: octave high | Octave low | Missed | Rosen (5 poems): octave high | Octave low | Missed |
|---|---|---|---|---|---|---|
| Our old version | 1.35% | 0.00% | 0.51% | 0.05% | 0.00% | 1.08% |
| The original | 0.00% | 0.00% | 5.29% | 0.00% | 0.01% | 3.82% |
| `REACH` of 12 instead of 5 | 0.00% | 0.00% | 0.82% | 0.04% | 0.01% | 1.44% |
| And `UNVOICED` at 0.6 instead of 1 | 0.00% | 0.00% | 0.73% | 0.04% | 0.06% | 0.77% |
| And `WINDOW` of 0.02 instead of 0.023, which is used | 0.00% | 0.00% | 0.89% | 0.04% | 0.07% | 0.71% |
| Votes from their program instead of the paper | 0.00% | 1.92% | 4.60% | 0.00% | 0.31% | 3.14% |
| Votes and settings from librosa | 0.00% | 0.17% | 6.73% | 0.00% | 0.06% | 8.55% |

- Their program differs from their paper: each threshold votes for every period under it, not only the shortest. Every multiple of a period repeats equally well in a clean voice, so made up vowels were read at a third of their pitch
- `REACH` made the biggest difference. At 15 or more, "stronger" can drop an octave again, and made up voices get worse
- `UNVOICED` finds more quiet and rough voice, such as the last syllable of "faster". It marks more noise as voice: 5.7% in Rosen, where the original marks 2.1% and YIN 18%
- Lowering `STRICTNESS` to 8 or 5 brought back octave mistakes in the DK Rap. Raising `LEAST_VOTE` or `TRUST` found less voice for the same amount of noise
- `WINDOW` only matters for very fast changes. The original lost about 5% of a voice sweeping between 100 and 400 Hz in 0.4 seconds. Any shorter than 0.02 read more pitches wrong in Rosen
- Still different from the original: the audio is the same filtered copy every method uses, the lowest and highest pitch are settings, and quiet parts are decided by the Silence setting instead of a fixed volume

### Praat
`Praat.js` has the four methods from Praat, translated from its code. Phomeme became GPL for this. They use Praat's default costs, but the highest and lowest pitch are our settings. Raw autocorrelation is the one most people know as Praat's pitch, and filtered autocorrelation is what Praat now recommends for intonation.

Judged the same way as pYIN above, where DIO and AMDF agreed. "Noise" is how many of the moments where neither found a pitch were marked as voice:

| | DK Rap: octave low | Missed | Noise | Rosen (5 poems): octave low | Missed | Noise |
|---|---|---|---|---|---|---|
| Filtered autocorrelation | 0.18% | 7.34% | 0.91% | 0.00% | 1.92% | 0.75% |
| Filtered cross-correlation | 0.19% | 4.87% | 1.07% | 0.00% | 1.23% | 1.27% |
| Raw autocorrelation | 0.30% | 0.22% | 1.83% | 0.07% | 0.34% | 2.10% |
| Raw cross-correlation | 0.46% | 0.03% | 2.87% | 0.09% | 0.15% | 2.98% |
| pYIN | 0.00% | 0.79% | 1.80% | 0.07% | 0.71% | 5.67% |
| YIN | 0.04% | 0.09% | 4.46% | 0.06% | 0.12% | 12.64% |

- None read an octave too high. The raw ones read "stronger" and "faster" in the DK Rap an octave low for a moment, like our other lag methods. The filtered ones don't
- The filtered ones miss quiet and high voices in music, as the bass is louder after muffling. Lowering the Silence setting helps: a third of it missed 0.84% of the DK Rap instead of 20.82%, before the change for loud moments below
- Praat itself wasn't available to compare with, so they were only checked against the other methods and made up voices

What's different from Praat:
- They search the same copy every method uses, which has nothing above 2000 Hz and fewer samples. Searching the full recording took about 10 times longer. In 10 seconds of each recording, it gave nearly the same answers for the filtered methods. The raw ones missed more voice (1.7% instead of 0.3% in Rosen for autocorrelation) and marked about half as much noise
- Volume is compared to the loudest moment, but the loudest 2% of seconds are ignored. One moment in the DK Rap is over twice as loud as anything else, so without this the filtered ones missed about 20% of it. Recordings under 50 seconds are the same as Praat
- The Silence setting scales Praat's silence threshold, so its default of 1% gives 3% for the raw methods and 9% for the filtered ones, the same as Praat
- Cross-correlation is centered on each moment. Praat's only looks forwards from a fixed place, so its pitch was early, and 5% of the DK Rap was wrong while the pitch was moving
- Muffling adds up the samples directly instead of using an FFT, and is the same curve. How loud the whole recording is after muffling is only measured for four highest pitches, and blended for others
- Autocorrelation measures every 0.01 seconds and cross-correlation every 0.005. Praat decides this from the lowest pitch, which gives 0.0125 and 0.0042 for 60 Hz

### The other methods
These were compared with the originals too: DIO with WORLD by its author, MPM with TarsosDSP and another program, YIN with aubio, and AMDF with TarsosDSP. Missed, wrong and noise are judged against where pYIN and one other method agree.

- DIO only counts sound which is loud enough after filtering, which WORLD doesn't do. `quiet` was 0.07, which missed 19.2% of the DK Rap and 8.4% of Rosen. At 0.02 it's 6.5% and 4.7%. It marks more noise in Rosen as voice, 11.4% instead of 6.5%, and reads 0.9% an octave too high instead of 0.1%. At 0, made up voices were read an octave too low
- WORLD follows the pitch over time in four steps instead of using `findPath`. Copying them made little difference
- MPM used to count repeats from before the first crossing, where the sound has barely moved. Noise marked as voice in the DK Rap went from 19.9% to 18.6% without them
- Choosing one period for each moment, as YIN and MPM do in their papers, makes more octave mistakes than keeping them all for `findPath`. For YIN in the DK Rap it was 1.4% instead of 0.3%
- Correcting ACF for having less to compare at long lags didn't help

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
