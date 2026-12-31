// Makes WAV files. The samples are 32 bit floats so nothing is lost, or otherwise 16 bit to be half the size

function writeText(view, position, text) {
	for (let i = 0; i < text.length; i++) {
		view.setUint8(position + i, text.charCodeAt(i));
	}
}

function toInteger(sample) {
	return Math.max(-32768, Math.min(32767, Math.round(sample * 32768)));
}

export function createWav(channels, sampleRate, isFloat = true) {
	const count = channels.length;
	const length = channels[0].length;
	const size = isFloat ? 4 : 2; // Bytes
	const samples = new (isFloat ? Float32Array : Int16Array)(length * count);
	for (let i = 0; i < length; i++) {
		for (let j = 0; j < count; j++) {
			samples[i * count + j] = isFloat ? channels[j][i] : toInteger(channels[j][i]);
		}
	}
	const header = new DataView(new ArrayBuffer(58));
	writeText(header, 0, "RIFF");
	header.setUint32(4, 50 + samples.byteLength, true); // Everything after this number
	writeText(header, 8, "WAVEfmt ");
	header.setUint32(16, 18, true);
	header.setUint16(20, isFloat ? 3 : 1, true);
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
	header.setUint32(54, samples.byteLength, true);
	return new Blob([header, samples], { type: "audio/wav" });
}
