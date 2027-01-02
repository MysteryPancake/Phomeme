# Phomeme
Simple sentence mixing tool.

https://mysterypancake.github.io/Phomeme

## How to use
1. Import a recording and its transcript (Gentle JSON or a Praat TextGrid), or add a preset voice
2. Press Tab, type a sentence and press Enter
3. Select any part of it, or of any clip with a transcript, to change how it's chosen or pick an alternative in the Sentence panel

Sentences stay editable, even after saving and reopening.

This is a new editor and it's still in progress. The [old mixer](https://mysterypancake.github.io/Phomeme/old-mixer.html) can also copy the timing of another recording, and export to Adobe Audition.

To run it yourself, use `run.bat` on Windows or `sh run.sh` on Mac and Linux. Both need Python.

## Experiments

These were all made using the old version of Phomeme from around 2017.

[![YouTube Wants You Gone](https://img.youtube.com/vi/B6BDVJbobwY/mqdefault.jpg)](https://youtu.be/B6BDVJbobwY)
[![See D Again](https://img.youtube.com/vi/MHPQJgmPjko/mqdefault.jpg)](https://youtu.be/MHPQJgmPjko)
[![Bon Appétit](https://img.youtube.com/vi/oEyb8g7Ze-w/mqdefault.jpg)](https://youtu.be/oEyb8g7Ze-w)
[![Pitch Aligned](https://img.youtube.com/vi/aPsaWqvyO6E/mqdefault.jpg)](https://youtu.be/aPsaWqvyO6E)

## License
Phomeme is under the [GNU General Public License, version 3](LICENSE). Libraries in `scripts/lib` have their own licenses.

## Credits
Used by Phomeme:
- [CMU Pronouncing Dictionary](https://github.com/cmusphinx/cmudict) for pronunciations
- [Gentle](https://github.com/lowerquality/gentle) for aligning transcripts in the old mixer, and its JSON format
- [Mediabunny](https://mediabunny.dev) by Vanilagy for reading videos, and exporting Opus and M4A
- [lamejs](https://www.npmjs.com/package/@breezystack/lamejs), a version of [LAME](https://lame.sourceforge.io), for exporting MP3s
- [FLAC](https://xiph.org/flac/) by Josh Coalson and Xiph.Org for its [file format](https://www.rfc-editor.org/rfc/rfc9639), which audio can be exported to
- [Praat](https://www.praat.org) by Paul Boersma and David Weenink for four pitch detection methods, translated from [its code](https://github.com/praat/praat.github.io) under GPL v3, and for the TextGrid format, which [WebMAUS](https://clarin.phonetik.uni-muenchen.de/BASWebServices/interface/WebMAUSBasic) can export
- [pYIN](https://doi.org/10.1109/ICASSP.2014.6853678) by Matthias Mauch and Simon Dixon for pitch detection
- [YIN](https://doi.org/10.1121/1.1458024) by Alain de Cheveigné and Hideki Kawahara for pitch detection
- [MPM](http://hdl.handle.net/2027/spo.bbp2372.2005.107) by Philip McLeod and Geoff Wyvill for pitch detection
- [DIO](https://github.com/mmorise/World) by Masanori Morise, Hideki Kawahara and Haruhiro Katayose for pitch detection
- [Signal-Matched Power-Complementary Cross-Fading and Dry-Wet Mixing](https://dafx.de/paper-archive/details/gUO-U6xEDk0Z_m4S-PivJQ) by Marco Fink, Martin Holters and Udo Zölzer for the shape of crossfades
- [Scala](https://www.huygens-fokker.org/scala/) by Manuel Op de Coul for its [file format](https://www.huygens-fokker.org/scala/scl_format.html), which tunings can be imported from

Only used for inspiration:
- [TD-PSOLA](https://github.com/sannawag/TD-PSOLA) by sannawag for pitch shifting
- [OpenUtau](https://github.com/openutau/OpenUtau) for pitch detection
- [PocketSphinx](https://github.com/cmusphinx/pocketsphinx) and [Kaldi](https://kaldi-asr.org) (used by Gentle) for transcript alignment
- [Source SDK](https://github.com/ValveSoftware/source-sdk-2013) by Valve for reading FacePoser transcripts
- [Audacity](https://www.audacityteam.org), [FL Studio](https://www.image-line.com/fl-studio) and [Adobe Audition](https://www.adobe.com/products/audition.html) for design
