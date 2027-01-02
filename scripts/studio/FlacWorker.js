// One worker per export. An empty block flushes the last partial frame.
import { FlacEncoder } from "./Flac.js";

let encoder;
self.onmessage = function({ data: { channels, outputRate, depth } }) {
	if (!encoder) encoder = new FlacEncoder(channels.length, outputRate, depth);
	const bytes = channels.length ? encoder.encode(channels) : encoder.flush();
	self.postMessage(bytes, [bytes.buffer]);
};
