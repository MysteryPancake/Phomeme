// Records from a microphone. It doesn't know about the project

import { GrowingPeaks } from "./Peaks.js";

const ERRORS = {
	NotAllowedError: "the browser isn't allowed to use the microphone",
	NotFoundError: "there's no microphone",
	NotReadableError: "another program might be using the microphone",
	OverconstrainedError: "the chosen input device isn't connected"
};

// The browser's processing is meant for calls, and damages music
function openMicrophone(deviceId) {
	if (!navigator.mediaDevices) throw new Error("the browser only allows it on secure pages");
	const audio = { autoGainControl: false, echoCancellation: false, noiseSuppression: false, channelCount: { ideal: 2 } };
	if (deviceId) audio.deviceId = { exact: deviceId };
	return navigator.mediaDevices.getUserMedia({ audio: audio }).catch(function(error) {
		throw new Error(ERRORS[error.name] || error.message);
	});
}

function closeMicrophone(stream) {
	for (const track of stream.getTracks()) {
		track.stop();
	}
}

// Returns a list of { id, label }. Browsers hide the names until the microphone has been allowed.
// If canAsk is false this returns null instead of asking
export async function getInputDevices(canAsk) {
	const find = async () => navigator.mediaDevices ? (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === "audioinput") : [];
	let devices = await find();
	if (!devices.some((device) => device.label)) {
		if (!canAsk) return null;
		const stream = await openMicrophone("");
		devices = await find();
		closeMicrophone(stream);
	}
	// Windows lists some devices again under these names
	const others = devices.filter((device) => !["default", "communications"].includes(device.deviceId));
	return [{ id: "", label: "Default" }, ...others.map((device) => ({ id: device.deviceId, label: device.label }))];
}

export class Recorder {
	constructor(context) {
		this.context = context;
		this.stream = null;
		this.onEnd = () => {}; // Can be replaced. Called if the microphone is unplugged
	}

	// Asks for the microphone, which can take a while. Throws if it can't be used
	async open(deviceId) {
		this.context.resume();
		if (!this.isLoaded) await this.context.audioWorklet.addModule(new URL("RecorderWorklet.js", import.meta.url));
		this.isLoaded = true;
		this.stream = await openMicrophone(deviceId);
	}

	// If it was opened but isn't needed after all
	close() {
		closeMicrophone(this.stream);
		this.stream = null;
	}

	start() {
		this.chunks = [];
		this.peaks = new GrowingPeaks();
		this.firstFrame = 0;
		this.levels = [0, 0];
		this.source = this.context.createMediaStreamSource(this.stream);
		this.node = new AudioWorkletNode(this.context, "recorder");
		this.node.port.onmessage = (e) => this.add(e.data);
		// It has no sound of its own, but only runs if it's connected to something
		this.source.connect(this.node).connect(this.context.destination);
		this.stream.getTracks()[0].onended = () => this.onEnd();
	}

	// To record along with something which plays at a time, in the context's time. Sound takes a moment to leave the
	// speakers and come back in, so this skips that much and the recording lines up with what was heard
	alignTo(time) {
		const input = this.stream.getTracks()[0].getSettings().latency || 0;
		const output = (this.context.baseLatency || 0) + (this.context.outputLatency || 0);
		this.firstFrame = Math.round((time + input + output) * this.context.sampleRate);
	}

	add({ frame, channels }) {
		const skip = this.firstFrame - frame;
		if (skip >= channels[0].length) return;
		const kept = skip > 0 ? channels.map((channel) => channel.subarray(skip)) : channels;
		this.chunks.push(kept);
		this.peaks.add(kept);
		this.levels = this.levels.map((level, i) => kept[i].reduce((loudest, sample) => Math.max(loudest, Math.abs(sample)), level));
	}

	// The loudest left and right samples since the last time this was called
	takeLevels() {
		const levels = this.levels;
		this.levels = [0, 0];
		return levels;
	}

	get duration() {
		return this.peaks.length / this.context.sampleRate;
	}

	// Closes the microphone, and returns the recording or null if there isn't any
	finish(longest = Infinity) {
		this.node.port.onmessage = null;
		this.source.disconnect();
		this.node.disconnect();
		this.stream.getTracks()[0].onended = null;
		closeMicrophone(this.stream);
		this.stream = null;
		const length = Math.min(this.peaks.length, Math.round(longest * this.context.sampleRate));
		if (length === 0) return null;
		const channels = [0, 1].map((number) => {
			const samples = new Float32Array(length);
			let position = 0;
			for (const chunk of this.chunks) {
				samples.set(chunk[number].subarray(0, length - position), position);
				position += Math.min(chunk[number].length, length - position);
			}
			return samples;
		});
		this.chunks = [];
		// Most microphones are mono, but some give two copies
		if (channels[0].every((sample, i) => sample === channels[1][i])) channels.pop();
		const buffer = this.context.createBuffer(channels.length, length, this.context.sampleRate);
		channels.forEach((samples, i) => buffer.copyToChannel(samples, i));
		return buffer;
	}
}
