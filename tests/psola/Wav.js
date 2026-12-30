// Turns audio into a WAV file, using 32-bit floats so nothing is rounded or clipped

function writeText(view, position, text) {
	for (let i = 0; i < text.length; i++) {
		view.setUint8(position + i, text.charCodeAt(i));
	}
}

export function createWav(channels, sampleRate) {
	const frameSize = channels.length * 4;
	const dataSize = channels[0].length * frameSize;
	const view = new DataView(new ArrayBuffer(58 + dataSize));
	writeText(view, 0, "RIFF");
	view.setUint32(4, 50 + dataSize, true);
	writeText(view, 8, "WAVEfmt ");
	view.setUint32(16, 18, true);
	view.setUint16(20, 3, true); // Floating point
	view.setUint16(22, channels.length, true);
	view.setUint32(24, sampleRate, true);
	view.setUint32(28, sampleRate * frameSize, true);
	view.setUint16(32, frameSize, true);
	view.setUint16(34, 32, true);
	writeText(view, 38, "fact");
	view.setUint32(42, 4, true);
	view.setUint32(46, channels[0].length, true);
	writeText(view, 50, "data");
	view.setUint32(54, dataSize, true);
	channels.forEach(function(samples, channel) {
		for (let i = 0; i < samples.length; i++) {
			view.setFloat32(58 + i * frameSize + channel * 4, samples[i], true);
		}
	});
	return new Blob([view], { type: "audio/wav" });
}
