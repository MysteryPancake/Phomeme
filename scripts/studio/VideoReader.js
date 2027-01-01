// Finds the pictures in a video file with Mediabunny, for FrameCache.js to decode. Times of pictures are in whole microseconds, as that's
// what the browser's decoder uses. Times to look for are in seconds

const LONGEST_GROUP = 3000; // Pictures which need each other. Finding one in the middle would take too long
const LARGEST_DOWNLOAD = 256 * 1024 * 1024; // Bytes, for sites which can't send part of a file
const MICRO = 1e6;
const CLOSE_ENOUGH = 1e-4; // Seconds. Times in a session are rarely exactly when a picture starts

const FIRST_READ = 32 * 1024; // Bytes of a link to get at once, as it begins with many small parts
const SMALL_HEIGHT = 720; // Videos smaller than this are usually in the older colours

// Nothing about the user is sent along
const REQUEST = { credentials: "omit", referrerPolicy: "no-referrer" };

// It's large, so it only loads once there's a video
let library = null;
function getLibrary() {
	library ??= import("../lib/mediabunny.js").catch((error) => {
		library = null;
		throw error;
	});
	return library;
}

async function readLink(link, start, end, signal) {
	const response = await fetch(link, { ...REQUEST, signal: signal, headers: { Range: `bytes=${start}-${end - 1}` } });
	if (response.status === 206) return new Uint8Array(await response.arrayBuffer());
	if (response.body) response.body.cancel().catch(() => {});
	throw new Error(response.ok ? "the site can't send part of a file" : `the site gave status ${response.status}`);
}

// The library can open links itself, but it asks for everything after each place it reads from. Sites send a lot of that before it can be
// stopped, which is too slow with many videos at once
async function openLink(CustomSource, link, signal) {
	const about = await fetch(link, { ...REQUEST, signal: signal, method: "HEAD" });
	const size = Number(about.headers.get("Content-Length"));
	if (!about.ok || !(size > 0)) throw new Error("the site can't send part of a file, or say how big it is");
	const first = readLink(link, 0, Math.min(size, FIRST_READ), signal);
	first.catch(() => {}); // Reading it gives the error
	return new CustomSource({
		getSize: () => size,
		read: async (start, end) => end <= FIRST_READ ? (await first).slice(start, end) : readLink(link, start, end, signal),
		handleUnhandledError: () => {}
	});
}

// What browsers assume if an H.264 or HEVC video doesn't say. Their decoders can choose something else, so the colours would be slightly wrong
function addColors(config, height) {
	if (!/^(avc|hvc|hev)/.test(config.codec) || (config.colorSpace && config.colorSpace.matrix)) return;
	const name = height < SMALL_HEIGHT ? "smpte170m" : "bt709";
	config.colorSpace = { fullRange: false, ...config.colorSpace, matrix: name, primaries: name, transfer: name };
}

async function download(link, signal) {
	const response = await fetch(link, { ...REQUEST, signal: signal });
	const size = Number(response.headers.get("Content-Length"));
	if (response.ok && size > 0 && size <= LARGEST_DOWNLOAD) return response.blob();
	if (response.body) response.body.cancel().catch(() => {});
	throw new Error("the site can't send part of a file");
}

// Some pictures which are decoded together, beginning with a whole one. Each needs others, which can be later ones
class Group {
	constructor(start) {
		this.start = start;
		this.end = Infinity; // Where the next group starts, or the video ends
		this.isFirst = false;
		this.isLast = true;
		this.packets = []; // In the order they're decoded, as { time, before, key }, for reading them later
		this.positions = new Map(); // Where each picture is in that, by its time
		this.times = []; // In the order they're shown
		this.bytes = 0;
	}

	// The picture on screen at a time
	find(time) {
		const wanted = (time + CLOSE_ENOUGH) * MICRO;
		let [low, high] = [0, this.times.length - 1];
		while (low < high) {
			const middle = Math.ceil((low + high) / 2);
			if (this.times[middle] <= wanted) low = middle;
			else high = middle - 1;
		}
		return low;
	}

	// For pictures which turn out not to exist. The one before is shown instead
	remove(time) {
		this.times = this.times.filter((other) => other !== time);
	}
}

export class VideoReader {
	constructor(input, sink, details) {
		Object.assign(this, { input, sink }, details); // The details are { config, width, height, rotation, isFlipped }
		this.groups = []; // The ones which have been found so far, in order
		this.loading = new Map(); // By when they start
	}

	// Takes a Blob or a link. It throws if the browser can't decode it
	static async open(source, signal) {
		try {
			return await VideoReader.read(source, signal);
		} catch (error) {
			if (source instanceof Blob || signal.aborted || !/can't send part/.test(error.message)) throw error;
			return VideoReader.read(await download(source, signal), signal);
		}
	}

	static async read(source, signal) {
		const { Input, BlobSource, CustomSource, EncodedPacketSink, MP4, QTFF, MATROSKA, WEBM, OGG, MPEG_TS } = await getLibrary();
		const input = new Input({
			formats: [MP4, QTFF, MATROSKA, WEBM, OGG, MPEG_TS], // Not playlists, as those could make it open any other link
			source: source instanceof Blob ? new BlobSource(source) : await openLink(CustomSource, source, signal)
		});
		const stop = () => input.dispose();
		signal.addEventListener("abort", stop, { once: true });
		try {
			signal.throwIfAborted();
			const track = await input.getPrimaryVideoTrack();
			if (!track) throw new Error("it has no video");
			const config = await track.getDecoderConfig();
			if (config) addColors(config, config.codedHeight);
			if (!config || !(await VideoDecoder.isConfigSupported(config)).supported) throw new Error(`this browser can't decode ${config ? config.codec : "its format"}`);
			const [width, height, rotation, isFlipped] = await Promise.all([track.getDisplayWidth(), track.getDisplayHeight(), track.getRotation(), track.getFlip()]);
			if (!(width > 0 && height > 0)) throw new Error("it has no size");
			return new VideoReader(input, new EncodedPacketSink(track), { config, width, height, rotation, isFlipped });
		} catch (error) {
			signal.removeEventListener("abort", stop);
			input.dispose();
			throw error;
		}
	}

	// The group with the picture at a time, or null if it hasn't been found yet
	findGroup(time) {
		const wanted = (time + CLOSE_ENOUGH) * MICRO;
		const group = this.groups.findLast(({ start }) => start <= wanted);
		if (group) return wanted < group.end || group.isLast ? group : null;
		return this.groups.length > 0 && this.groups[0].isFirst ? this.groups[0] : null;
	}

	// Finds it. Only the times are read if the file has a list of them
	async loadGroup(time) {
		const options = { metadataOnly: true };
		const found = await this.sink.getKeyPacket(time + CLOSE_ENOUGH, options);
		const key = found || await this.sink.getFirstKeyPacket(options);
		if (!key) throw new Error("it has no whole pictures");
		const start = key.microsecondTimestamp;
		if (!this.loading.has(start)) this.loading.set(start, this.readGroup(key, options));
		const group = await this.loading.get(start);
		if (!found) group.isFirst = true;
		return group;
	}

	async readGroup(key, options) {
		const group = new Group(key.microsecondTimestamp);
		const add = (packet, before) => {
			const time = packet.microsecondTimestamp;
			const isShown = time >= group.start && time < group.end;
			// Ones before the start need the last group, which has them too
			if (!isShown && packet !== next) return;
			if (isShown) {
				group.positions.set(time, group.packets.length);
				group.times.push(time);
			}
			group.packets.push({ time: time, before: before, key: key });
			group.bytes += packet.byteLength;
		};
		let next = null; // The start of the next group
		let finish = 0;
		add(key, null);
		for (let before = key, packet; (packet = await this.sink.getNextPacket(before, options)); before = packet) {
			if (next && packet.microsecondTimestamp >= group.end) break;
			if (!next && packet.type === "key") {
				next = packet;
				group.end = packet.microsecondTimestamp;
				group.isLast = false;
			}
			add(packet, before);
			if (group.packets.length > LONGEST_GROUP) throw new Error("it has too few whole pictures");
			finish = Math.max(finish, packet.microsecondTimestamp + packet.microsecondDuration);
		}
		// The next group's whole picture is only needed if some of these were after it
		group.packets.length = Math.max(...group.positions.values()) + 1;
		group.times.sort((a, b) => a - b);
		if (group.isLast) group.end = Math.max(finish, key.microsecondTimestamp + key.microsecondDuration, group.times[group.times.length - 1] + 1);
		this.groups.push(group);
		this.groups.sort((a, b) => a.start - b.start);
		return group;
	}

	// Everything needed to decode a group, in order
	async readPackets({ packets }) {
		const read = await Promise.all(packets.map(({ before, key }) => before ? this.sink.getNextPacket(before) : this.sink.getKeyPacket(key.timestamp)));
		return read.map((packet) => packet.toEncodedVideoChunk());
	}
}
