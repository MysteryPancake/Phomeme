// Runs the PSOLA library for VoiceWorker.js, away from the page so nothing freezes
import { Kind } from "../psola/PitchMarks.js";
import { VoiceRegions } from "../psola/VoiceRegions.js";

const voices = new Map(); // By the source numbers from VoiceWorker.js

onmessage = function({ data }) {
	const { id, type, source, whole, sampleRate, channels, first, settings, isReversed } = data;
	try {
		if (whole) voices.set(source, new VoiceRegions(whole, sampleRate));
		const voice = voices.get(source);
		if (type === "pitch") {
			postMessage({ id: id, result: voice.findPitch(channels, first, settings) });
			return;
		}
		const { channels: made, grains } = voice.render(channels, first, settings);
		let marks = grains.filter(({ kind }) => kind === Kind.VOICED).map(({ output }) => output);
		if (isReversed) {
			made.forEach((samples) => samples.reverse());
			marks = marks.map((mark) => made[0].length - 1 - mark);
		}
		postMessage({ id: id, result: { channels: made, marks: marks } }, made.map((samples) => samples.buffer));
	} catch (error) {
		postMessage({ id: id, problem: error.message });
	}
};
