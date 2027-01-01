# Test files

Example alignments in `tests/formats/`. The results here are from running them through `scripts/index/Convert.js` in December 2026. The new editor has its own reader, `scripts/studio/Transcripts.js`, which `tests/studio/` checks with the Gentle, TextGrid and FacePoser files. It doesn't have the TextGrid problems below, except that it also skips point tiers. It keeps `KAN` as a tier of its own.

| File | What it is | Result |
|---|---|---|
| `gentle/rosen.json` | Gentle alignment of "Conversations with a Two Year Old", copied from the Phomeme-Rosen repo | 93 words, 270 phonemes. 2 more words are marked not found, and skipped |
| `textgrid/rosen-long.TextGrid` | The same poem in the layout WebMAUS uses. **Generated**, see below | 93 words, 295 phonemes including 25 silences |
| `textgrid/rosen-short.TextGrid` | The same again in Praat's short layout | Identical to the long one |
| `faceposer/too-sexy.vdat` | FacePoser (Source engine) alignment, normally stored in a WAV's `VDAT` chunk | 16 words, 55 phonemes |
| `faceposer/vdat-test.wav` | The author's own recording and FacePoser alignment, with the `VDAT` chunk inside. 16 seconds of uncompressed audio | Only the new editor reads it: 16 words, 51 phonemes. 2 more words have no phonemes, and are skipped |
| `textgrid/empty-*.TextGrid` | One small TextGrid in four valid layouts | See below |

## The Rosen TextGrids
These didn't come from WebMAUS. A script built them from the Gentle file, translating the phonemes to WebMAUS symbols with `tools/lookup/lookup.json`. They test reading the format, but say nothing about how WebMAUS aligns speech. Don't use them to compare aligners.

All three Rosen files should give the same words and phonemes in the same order, apart from the silences, when "Generalize phoneme symbols" is on.

WebMAUS files have three tiers: `ORT` (words), `KAN` (each word's pronunciation) and `MAU` (phonemes). `convertTextGrid` skips `KAN`. It used to read it as extra words, which placed every clip twice. Using a Rosen TextGrid as both source and destination should give 93 clips at 93 positions.

Any other tier between the first and last is still read as words.

## The empty TextGrids
The four `empty-*` files are the same document: two empty interval tiers and one empty point tier.
- `empty-short-indented` gives junk, a word called "." with no start time, because blank lines aren't skipped
- `empty-free-form` has comments and several values per line. The converter doesn't understand it and returns nothing. That looks right only because the file is empty
- Point tiers (`TextTier`) aren't supported

As they contain no labels, these files can't prove a parser works.

## Kept out of this repo
The author has these locally:
- A real WebMAUS alignment and a Gentle alignment of one private recording, with its audio. The converter was also checked against these
- `gman_03.wav`, a WAV with a real `VDAT` chunk. The name suggests it is from Half-Life 2, so it shouldn't go in a public repository
- `wav_cues.wav`, a WAV with cue markers and labels
