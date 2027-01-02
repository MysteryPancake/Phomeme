// Exports Opus and M4A with the browser's own encoders. Mediabunny writes the files, and removes the delay which encoders add to the start

// Each has the codec as Mediabunny and the browser call it
const CODECS = { opus: ["opus", "opus"], m4a: ["aac", "mp4a.40.2"] };
const SHORTEST = 2048; // Samples. The AAC encoder in Windows fails if the first block has less, even with more after it

export function isBrowserFormat(format) {
	return format in CODECS;
}

// Which of some bitrates in kbps the browser can encode. They depend on the computer, as it can use the system's encoder
export async function findBitrates(format, bitrates, sampleRate, numberOfChannels) {
	if (!window.AudioEncoder) return [];
	const [, codec] = CODECS[format];
	const works = await Promise.all(bitrates.map((bitrate) => {
		return AudioEncoder.isConfigSupported({ codec, sampleRate, numberOfChannels, bitrate: bitrate * 1000 }).then(({ supported }) => supported, () => false);
	}));
	return bitrates.filter((_, i) => works[i]);
}

function lengthen(channel) {
	const longer = new Float32Array(SHORTEST);
	longer.set(channel);
	return longer;
}

// Takes blocks of channels, and gives the parts of the file in order
export async function* encodeInBrowser({ format, outputRate, bitrate }, blocks) {
	const { AppendOnlyStreamTarget, AudioSample, AudioSampleSource, Mp4OutputFormat, OggOutputFormat, Output } = await import("../lib/mediabunny.js");
	let parts = [];
	const output = new Output({
		// The start of an M4A says where everything is, so all of it is kept until the end
		format: format === "m4a" ? new Mp4OutputFormat({ fastStart: "in-memory" }) : new OggOutputFormat(),
		target: new AppendOnlyStreamTarget(new WritableStream({ write: (part) => { parts.push(part.slice()); } }))
	});
	const source = new AudioSampleSource({ codec: CODECS[format][0], bitrate: bitrate * 1000 });
	output.addAudioTrack(source);
	let position = 0;
	const add = async (channels) => {
		const length = channels[0].length;
		const data = new Float32Array(length * channels.length);
		for (const [i, channel] of channels.entries()) data.set(channel, i * length);
		const sample = new AudioSample({ format: "f32-planar", sampleRate: outputRate, numberOfChannels: channels.length, timestamp: position / outputRate, data });
		position += length;
		try {
			await source.add(sample);
		} finally {
			sample.close();
		}
	};
	const take = () => {
		const taken = parts;
		parts = [];
		return taken;
	};
	try {
		await output.start();
		for await (const channels of blocks) {
			// Only very short sounds have a first block this small, so this adds silence after them
			const isShort = format === "m4a" && position === 0 && channels[0].length < SHORTEST;
			await add(isShort ? channels.map(lengthen) : channels);
			yield* take();
		}
		await output.finalize();
		yield* take();
	} finally {
		if (output.state !== "finalized") await output.cancel().catch(() => {}); // Stopped early
	}
}
