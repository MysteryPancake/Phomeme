// Makes WAV files. The samples are 32 bit floats, so nothing is lost

function writeText(view, position, text) {
	for (let i = 0; i < text.length; i++) {
		view.setUint8(position + i, text.charCodeAt(i));
	}
}

export function createWav(channels, sampleRate) {
	const count = channels.length;
	const length = channels[0].length;
	const samples = new Float32Array(length * count);
	for (let i = 0; i < length; i++) {
		for (let j = 0; j < count; j++) {
			samples[i * count + j] = channels[j][i];
		}
	}
	const header = new DataView(new ArrayBuffer(58));
	writeText(header, 0, "RIFF");
	header.setUint32(4, 50 + samples.byteLength, true); // Everything after this number
	writeText(header, 8, "WAVEfmt ");
	header.setUint32(16, 18, true);
	header.setUint16(20, 3, true); // Floats
	header.setUint16(22, count, true);
	header.setUint32(24, sampleRate, true);
	header.setUint32(28, sampleRate * count * 4, true);
	header.setUint16(32, count * 4, true);
	header.setUint16(34, 32, true);
	header.setUint16(36, 0, true);
	writeText(header, 38, "fact");
	header.setUint32(42, 4, true);
	header.setUint32(46, length, true);
	writeText(header, 50, "data");
	header.setUint32(54, samples.byteLength, true);
	return new Blob([header, samples], { type: "audio/wav" });
}
