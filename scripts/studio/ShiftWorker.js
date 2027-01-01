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
		const voiced = grains.filter(({ kind }) => kind === Kind.VOICED);
		let marks = voiced.map(({ output }) => output);
		// How far each window goes to the left and right. Two peaks can be blended, so this is whichever is louder
		let reaches = voiced.map(({ parts }) => parts.reduce((loudest, part) => part.amount > loudest.amount ? part : loudest)).map(({ left, right }) => [left, right]);
		if (isReversed) {
			made.forEach((samples) => samples.reverse());
			marks = marks.map((mark) => made[0].length - 1 - mark);
			reaches = reaches.map(([left, right]) => [right, left]);
		}
		postMessage({ id: id, result: { channels: made, marks: marks, reaches: reaches } }, made.map((samples) => samples.buffer));
	} catch (error) {
		postMessage({ id: id, problem: error.message });
	}
};
