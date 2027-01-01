// Draws pieces of spectrograms for Spectrogram.js, away from the page so nothing freezes
import { drawSpectrum } from "../audio/Spectrum.js";

onmessage = function({ data: { samples, sampleRate, moments, columns, rows } }) {
	const pixels = drawSpectrum(samples, sampleRate, moments, columns, rows);
	postMessage(pixels, [pixels.buffer]);
};
