// One worker per export. An empty block flushes the last partial frame.
import { Mp3Encoder } from "../lib/lamejs.js";
import { toInteger } from "./Wav.js";

let encoder;
self.onmessage = function({ data: { channels, outputRate, bitrate } }) {
	if (!encoder) encoder = new Mp3Encoder(channels.length, outputRate, bitrate);
	const samples = channels.map((channel) => Int16Array.from(channel, toInteger));
	const bytes = samples.length ? encoder.encodeBuffer(...samples) : encoder.flush();
	self.postMessage(bytes, [bytes.buffer]);
};
