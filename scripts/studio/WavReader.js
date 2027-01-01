// Reads the parts of WAV files which browsers don't: the chunks beside the audio, and Microsoft ADPCM, which is how many Source
// engine games compress their speech

const ADPCM = 2;
const SMALLEST_DELTA = 16;
const ADAPTATION = [230, 230, 230, 230, 307, 409, 512, 614, 768, 614, 512, 409, 307, 230, 230, 230]; // In 256ths, like the coefficients

// Every chunk by its name, as blobs so large ones are only read if they're needed. It's empty if this isn't a WAV
export async function readChunks(blob) {
	const chunks = new Map();
	const readName = async (position) => new TextDecoder("latin1").decode(await blob.slice(position, position + 4).arrayBuffer());
	if (await readName(0) !== "RIFF" || await readName(8) !== "WAVE") return chunks;
	let position = 12;
	while (position + 8 <= blob.size) {
		const name = await readName(position);
		if (!/^[ -~]{4}$/.test(name)) break; // Whatever is left isn't chunks
		const size = new DataView(await blob.slice(position + 4, position + 8).arrayBuffer()).getUint32(0, true);
		if (!chunks.has(name)) chunks.set(name, blob.slice(position + 8, position + 8 + size));
		position += 8 + size + size % 2; // They always start on an even byte
	}
	return chunks;
}

// Returns { channels, sampleRate }, or null if it isn't a WAV which uses Microsoft ADPCM
export async function readAdpcm(blob) {
	const chunks = await readChunks(blob);
	if (!chunks.has("fmt ") || !chunks.has("data")) return null;
	const format = new DataView(await chunks.get("fmt ").arrayBuffer());
	if (format.byteLength < 22 || format.getUint16(0, true) !== ADPCM) return null;
	const count = format.getUint16(2, true);
	const blockSize = format.getUint16(12, true);
	const pairs = format.getUint16(20, true);
	const headerSize = count * 7;
	if (count === 0 || blockSize < headerSize || format.byteLength < 22 + pairs * 4) return null;
	const coefficients = Array.from({ length: pairs }, (_, i) => [format.getInt16(22 + i * 4, true), format.getInt16(24 + i * 4, true)]);

	const data = new DataView(await chunks.get("data").arrayBuffer());
	// Each block starts with two whole samples, then has 4 bits for each one after
	const getLength = (bytes) => bytes < headerSize ? 0 : 2 + Math.floor((bytes - headerSize) * 2 / count);
	let length = Math.floor(data.byteLength / blockSize) * getLength(blockSize) + getLength(data.byteLength % blockSize);
	// The last block is usually padded, and this says where the sound really ends
	if (chunks.has("fact") && chunks.get("fact").size >= 4) {
		const real = new DataView(await chunks.get("fact").arrayBuffer()).getUint32(0, true);
		if (real > 0) length = Math.min(length, real);
	}
	if (length === 0) return null;

	const channels = Array.from({ length: count }, () => new Float32Array(length));
	let first = 0;
	for (let start = 0; start + headerSize <= data.byteLength; start += blockSize) {
		const end = Math.min(start + blockSize, data.byteLength);
		const states = channels.map((samples, i) => {
			const word = (place) => data.getInt16(start + count + (place * count + i) * 2, true);
			return { samples: samples, pair: coefficients[data.getUint8(start + i)], delta: word(0), last: word(1), older: word(2) };
		});
		if (states.some(({ pair }) => !pair)) return null; // Damaged
		// Samples past the end of an array are ignored
		for (const { samples, last, older } of states) {
			samples[first] = older / 32768;
			samples[first + 1] = last / 32768;
		}
		const total = (end - start - headerSize) * 2;
		for (let i = 0; i < total; i++) {
			const byte = data.getUint8(start + headerSize + (i >> 1));
			const code = i % 2 === 0 ? byte >> 4 : byte & 15;
			const state = states[i % count];
			const guess = (state.last * state.pair[0] + state.older * state.pair[1]) >> 8; // Rounds down, like the decoder in Windows
			const sample = Math.max(-32768, Math.min(32767, guess + (code > 7 ? code - 16 : code) * state.delta));
			state.older = state.last;
			state.last = sample;
			state.delta = Math.max(SMALLEST_DELTA, Math.trunc(ADAPTATION[code] * state.delta / 256));
			state.samples[first + 2 + Math.floor(i / count)] = sample / 32768;
		}
		first += getLength(end - start);
	}
	return { channels: channels, sampleRate: format.getUint32(4, true) };
}
