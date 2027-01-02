// Makes WAV files. The depth is 32 for floats so nothing is lost, or 16 or 24 for whole numbers

function writeText(view, position, text) {
	for (let i = 0; i < text.length; i++) {
		view.setUint8(position + i, text.charCodeAt(i));
	}
}

export function toInteger(sample) {
	return Math.max(-32768, Math.min(32767, Math.round(sample * 32768)));
}

export function createWav(channels, sampleRate, depth = 32) {
	const count = channels.length;
	const length = channels[0].length;
	return new Blob([wavHeader(count, length, sampleRate, depth), encodeSamples(channels, depth), wavPadding(count, length, depth)], { type: "audio/wav" });
}

export function encodeSamples(channels, depth) {
	const count = channels.length;
	const length = channels[0].length;
	if (depth === 24) return encode24(channels);
	const isFloat = depth === 32;
	const samples = new (isFloat ? Float32Array : Int16Array)(length * count);
	for (let i = 0; i < length; i++) {
		for (let j = 0; j < count; j++) {
			samples[i * count + j] = isFloat ? channels[j][i] : toInteger(channels[j][i]);
		}
	}
	return samples;
}

// There's no array for 24-bit numbers, so each is written as 3 bytes, smallest first
function encode24(channels) {
	const bytes = new Uint8Array(channels.length * channels[0].length * 3);
	for (const [i, channel] of channels.entries()) {
		let position = i * 3;
		for (const sample of channel) {
			const value = Math.max(-8388608, Math.min(8388607, Math.round(sample * 8388608)));
			bytes[position] = value;
			bytes[position + 1] = value >> 8;
			bytes[position + 2] = value >> 16;
			position += channels.length * 3;
		}
	}
	return bytes;
}

// Goes after the samples, as WAVs need an even number of bytes
export function wavPadding(count, length, depth) {
	return new Uint8Array(length * count * depth / 8 % 2);
}

export function wavHeader(count, length, sampleRate, depth) {
	const size = depth / 8;
	const bytes = length * count * size;
	const padding = bytes % 2;
	if (bytes + padding + 50 > 0xffffffff) throw new Error("WAV files can't be over 4 GB. Choose a shorter range");
	const header = new DataView(new ArrayBuffer(58));
	writeText(header, 0, "RIFF");
	header.setUint32(4, 50 + bytes + padding, true); // Everything after this number
	writeText(header, 8, "WAVEfmt ");
	header.setUint32(16, 18, true);
	header.setUint16(20, depth === 32 ? 3 : 1, true);
	header.setUint16(22, count, true);
	header.setUint32(24, sampleRate, true);
	header.setUint32(28, sampleRate * count * size, true);
	header.setUint16(32, count * size, true);
	header.setUint16(34, size * 8, true);
	header.setUint16(36, 0, true);
	writeText(header, 38, "fact");
	header.setUint32(42, 4, true);
	header.setUint32(46, length, true);
	writeText(header, 50, "data");
	header.setUint32(54, bytes, true);
	return header;
}
