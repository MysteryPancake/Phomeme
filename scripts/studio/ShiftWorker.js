// Runs the PSOLA library for VoiceWorker.js, away from the page so nothing freezes
import { Kind } from "../psola/PitchMarks.js";
import { VoiceRegions } from "../psola/VoiceRegions.js";
import { createMove, createShift } from "./Notes.js";

const voices = new Map(); // By the source numbers from VoiceWorker.js
const MOST_KEPT = 128 * 1024 * 1024; // Bytes of sound to remember, for only making what changed
const kept = new Map(); // The last result of each part, by everything but its pitch. Those used longest ago are first

function getSize({ channels }) {
	return channels.reduce((total, samples) => total + samples.byteLength, 0);
}

// Returns how many bytes are remembered now
function keep(key, result) {
	kept.delete(key);
	kept.set(key, result);
	let total = [...kept.values()].reduce((total, result) => total + getSize(result), 0);
	for (const [other, result] of kept) {
		if (total <= MOST_KEPT) break;
		total -= getSize(result);
		kept.delete(other);
	}
	return total;
}

onmessage = function({ data }) {
	const { id, type, source, whole, sampleRate, channels, first, settings, isReversed } = data;
	try {
		if (whole) voices.set(source, new VoiceRegions(whole, sampleRate));
		const voice = voices.get(source);
		if (type === "pitch") {
			postMessage({ id: id, result: voice.findPitch(channels, first, settings) });
			return;
		}
		const { notes, slides, ...others } = settings;
		if (notes || slides) {
			const [getMove, getShift] = [createMove(slides), createShift(notes)];
			others.pitch = (position, original) => {
				const time = position / sampleRate;
				const move = getMove(time);
				return settings.pitch * move * getShift(time, original * move * sampleRate);
			};
		}
		const { pitch, ...same } = others;
		const key = JSON.stringify([source, same]);
		const { channels: made, grains } = voice.render(channels, first, others, kept.get(key));
		// These are sent to the page and might be turned around, so this needs its own
		const size = keep(key, { channels: made.map((samples) => samples.slice()), grains: grains });
		const voiced = grains.filter(({ kind }) => kind === Kind.VOICED);
		let marks = voiced.map(({ output }) => output);
		// How far each window goes to the left and right. Two peaks can be blended, so this is whichever is louder
		let reaches = voiced.map(({ parts }) => parts.reduce((loudest, part) => part.amount > loudest.amount ? part : loudest)).map(({ left, right }) => [left, right]);
		if (isReversed) {
			made.forEach((samples) => samples.reverse());
			marks = marks.map((mark) => made[0].length - 1 - mark);
			reaches = reaches.map(([left, right]) => [right, left]);
		}
		postMessage({ id: id, result: { channels: made, marks: marks, reaches: reaches }, size: size }, made.map((samples) => samples.buffer));
	} catch (error) {
		postMessage({ id: id, problem: error.message });
	}
};
