// Decodes the pictures of videos before they're needed and keeps them in memory, as browsers can't seek quickly enough for short clips.
// The decoding is on other threads. Any picture needs others since the last whole one, so VideoReader.js finds them in groups

import { VideoReader } from "./VideoReader.js";

const LIMIT = 256 * 1024 * 1024; // Bytes of pictures
const MOST_WANTED = 0.75; // How much of that can be asked for. The rest is for pictures which decoders give back early
const GROUP_LIMIT = 64 * 1024 * 1024; // Bytes of groups which haven't been decoded, so those don't have to be read again
const AT_ONCE = 3; // Groups to decode together
const MOST_AT_ONCE = 10; // With several videos playing together. Each needs its own decoder, or they'd keep starting their groups again
const EXTRA = 8; // Decoders keep some pictures until they're given more
const STALLED = 100; // Milliseconds without a picture, before making it finish the ones it has

function getName(video, time) {
	return `${video.id} ${time}`;
}

// Decodes one group at a time. It can carry on from where it stopped, which is much quicker than starting a long group again
class Worker {
	constructor(onPicture) {
		this.onPicture = onPicture;
		this.decoder = null;
		this.video = null; // What the decoder is set up for
		this.isBusy = false;
		this.job = null;
		this.lastUsed = 0;
		this.forget();
	}

	forget() {
		this.group = null;
		this.next = 0; // The position of the next packet to give it
		this.pending = new Set(); // The times of pictures it has been given, but hasn't given back
	}

	get isClosed() {
		return !this.decoder || this.decoder.state === "closed"; // Browsers can take a decoder away while it isn't being used
	}

	canContinue({ group, times }) {
		return !this.isClosed && this.group === group && times.every((time) => group.positions.get(time) >= this.next || this.pending.has(time));
	}

	start({ video, group }) {
		if (this.isClosed) {
			this.video = null;
			this.decoder = new VideoDecoder({ output: (picture) => this.receive(picture), error: () => {} }); // Errors reach flush too
		} else if (this.group) {
			this.decoder.reset();
			this.video = null;
		}
		if (this.video !== video) this.decoder.configure(video.reader.config);
		this.video = video;
		this.forget();
		this.group = group;
	}

	receive(picture) {
		const time = picture.timestamp;
		const { job } = this;
		this.pending.delete(time);
		job.decoded++;
		// The ones after are probably next
		if (job.left.has(time) || time > job.lastTime) job.saving.push(this.onPicture(job.video, time, picture));
		else picture.close();
		job.left.delete(time);
		if (this.onReceive) this.onReceive();
	}

	give(chunks, count) {
		for (; this.next < Math.min(count, chunks.length); this.next++) {
			this.pending.add(chunks[this.next].timestamp);
			this.decoder.decode(chunks[this.next]);
		}
	}

	// Returns whether every picture came, rather than it waiting for more
	waitForAll() {
		return new Promise((resolve) => {
			let timer = null;
			const finish = (isDone) => {
				clearTimeout(timer);
				this.onReceive = null;
				resolve(isDone);
			};
			const check = () => {
				clearTimeout(timer);
				if (this.job.left.size === 0) finish(true);
				else timer = setTimeout(() => !this.isClosed && this.decoder.decodeQueueSize > 0 ? check() : finish(false), STALLED);
			};
			this.onReceive = check;
			check();
		});
	}

	// Jobs are { video, group, times, last }, where the last is a position in the group
	async run(job, chunks) {
		Object.assign(job, { left: new Set(job.times), lastTime: Math.max(...job.times), decoded: 0, saving: [] });
		if (!this.canContinue(job)) this.start(job);
		this.job = job;
		this.give(chunks, job.last + 1 + EXTRA);
		if (this.next >= chunks.length || !(await this.waitForAll())) {
			await this.decoder.flush();
			this.forget(); // It needs a whole picture next
		}
		await Promise.all(job.saving);
	}

	close() {
		if (!this.isClosed) this.decoder.close();
		this.decoder = null;
		this.forget();
	}
}

export class FrameCache {
	// Calls onVideo after more is known about a video or it has failed, and onPicture after each picture is ready
	constructor({ onVideo, onPicture, limit = LIMIT }) {
		Object.assign(this, { onVideo, onPicture, limit });
		this.videos = new Map(); // By source, which is a Blob or a link: { id, source, status, reader, problems, looking }. The status is "loading", "ready" or "failed"
		this.pictures = new Map(); // { bitmap, bytes, round }, by name. The least recently used are first
		this.bytes = 0;
		this.groups = new Map(); // The ones which have been read. The least recently used are first
		this.waiting = new Set(); // The names of pictures which are being decoded
		this.workers = [];
		this.setStreams(1);
		this.wanted = [];
		this.names = new Set(); // Of everything wanted
		this.round = 0; // Goes up each time something is wanted
		this.size = { width: 0, height: 0 };
		this.closing = new AbortController();
	}

	get isClosed() {
		return this.closing.signal.aborted;
	}

	// How many videos play together
	setStreams(count) {
		const wanted = Math.min(MOST_AT_ONCE, AT_ONCE - 1 + count);
		while (this.workers.length < wanted) this.workers.push(new Worker((video, time, picture) => this.keep(video, time, picture)));
	}

	// Pictures are never kept bigger than this. Returns whether the old ones were too small, so they have to be decoded again
	setSize(width, height) {
		const last = this.size;
		if (width === last.width && height === last.height) return false;
		this.size = { width, height };
		if (width <= last.width && height <= last.height) return false;
		for (const name of [...this.pictures.keys()]) this.forget(name);
		return true;
	}

	// Starts reading a video the first time it's asked for
	open(source) {
		if (!this.videos.has(source)) {
			const video = { id: this.videos.size, source: source, status: "loading", reader: null, problems: 0, looking: new Set() };
			this.videos.set(source, video);
			this.load(video);
		}
		return this.videos.get(source);
	}

	async load(video) {
		try {
			if (!("VideoDecoder" in window)) throw new Error("this browser can't decode video directly");
			video.reader = await VideoReader.open(video.source, this.closing.signal);
			video.status = "ready";
		} catch (error) {
			this.fail(video, error);
			return;
		}
		if (!this.isClosed) this.onVideo();
	}

	fail(video, error) {
		if (this.isClosed || video.status === "failed") return;
		video.status = "failed";
		console.info(`Video is played without decoding ahead, as ${error.message}`);
		this.onVideo();
	}

	// Connections drop, so everything gets another try
	addProblem(video, error) {
		if (++video.problems > 1) this.fail(video, error);
	}

	async look(video, time) {
		if (video.looking.has(time)) return;
		video.looking.add(time);
		try {
			await video.reader.loadGroup(time);
		} catch (error) {
			video.reader.loading.clear();
			this.addProblem(video, error);
		}
		video.looking.delete(time);
		if (!this.isClosed && video.status === "ready") this.onVideo();
	}

	// The picture on screen at a time in a video, as { video, group, time }, or null if it isn't known yet
	findFrame(video, time) {
		const group = video.reader.findGroup(time);
		return group && { video: video, group: group, time: group.times[group.find(time)] };
	}

	// Every picture between two times which is known so far. It looks for the rest
	findFrames(video, from, to) {
		const [low, high] = [Math.min(from, to), Math.max(from, to)];
		const frames = [];
		for (let time = low; ;) {
			const group = video.reader.findGroup(time);
			if (!group) {
				this.look(video, time);
				if (!video.reader.findGroup(high)) this.look(video, high);
				break;
			}
			const last = group.find(high);
			for (let i = group.find(low); i <= last; i++) frames.push({ video: video, group: group, time: group.times[i] });
			if (group.isLast || group.end / 1e6 > high) break;
			time = group.end / 1e6;
		}
		return from <= to ? frames : frames.reverse();
	}

	get({ video, time }) {
		const picture = this.pictures.get(getName(video, time));
		return picture ? picture.bitmap : null;
	}

	getSize({ width, height }) {
		const scale = Math.min(1, this.size.width / width, this.size.height / height);
		return [width, height].map((size) => Math.max(1, Math.round(size * scale)));
	}

	// Says what will be shown soon, as frames from above with the soonest first. Anything else can be forgotten. If that's too much to keep,
	// the last ones are left out, so this returns how many it used
	want(frames) {
		this.round++;
		let bytes = 0;
		const names = new Set();
		let count = 0;
		for (const { video, time } of frames) {
			const name = getName(video, time);
			if (!names.has(name)) {
				const [width, height] = this.getSize(video.reader);
				bytes += width * height * 4;
				if (bytes > this.limit * MOST_WANTED && names.size > 0) break;
				names.add(name);
				const picture = this.pictures.get(name);
				if (picture) {
					picture.round = this.round;
					this.pictures.delete(name);
					this.pictures.set(name, picture);
				}
			}
			count++;
		}
		this.wanted = frames.slice(0, count);
		this.names = names;
		this.startNext();
		return count;
	}

	startNext() {
		while (!this.isClosed) {
			const free = this.workers.filter(({ isBusy }) => !isBusy);
			const job = free.length > 0 ? this.findJob() : null;
			if (!job) return;
			const worker = free.find((worker) => worker.canContinue(job)) || free.reduce((oldest, worker) => worker.lastUsed < oldest.lastUsed ? worker : oldest);
			this.start(worker, job);
		}
	}

	// The soonest picture which isn't here, and every other one which can be decoded along with it
	findJob() {
		let job = null;
		for (const { video, group, time } of this.wanted) {
			if (video.status !== "ready" || (job && group !== job.group)) continue;
			const name = getName(video, time);
			if (this.pictures.has(name) || this.waiting.has(name)) continue;
			const position = group.positions.get(time);
			// Something is already on its way there, and can carry on afterwards
			if (!job && this.workers.some((worker) => worker.isBusy && worker.current.group === group && worker.current.last < position)) continue;
			job ??= { video: video, group: group, last: 0, times: [] };
			job.last = Math.max(job.last, position);
			job.times.push(time);
			this.waiting.add(name);
		}
		return job;
	}

	async start(worker, job) {
		const { video, group, times } = job;
		Object.assign(worker, { isBusy: true, current: job, lastUsed: this.round });
		try {
			const chunks = await this.readGroup(video, group);
			if (!this.isClosed) await worker.run(job, chunks);
			if (!this.isClosed && job.left.size > 0) {
				if (job.decoded === 0) throw new Error("some of it can't be decoded");
				for (const time of job.left) group.remove(time); // Some formats have hidden pictures, which others are made from
				this.onVideo();
			}
			video.problems = 0;
		} catch (error) {
			worker.close();
			this.groups.delete(group);
			this.addProblem(video, error);
		}
		worker.isBusy = false;
		for (const time of times) this.waiting.delete(getName(video, time));
		this.startNext();
	}

	readGroup(video, group) {
		const loading = this.groups.get(group) || (group.bytes > GROUP_LIMIT ? Promise.reject(new Error("it has too much between whole pictures")) : video.reader.readPackets(group));
		this.groups.delete(group);
		this.groups.set(group, loading);
		let total = [...this.groups.keys()].reduce((total, { bytes }) => total + bytes, 0);
		for (const other of this.groups.keys()) {
			if (total <= GROUP_LIMIT || other === group) break;
			total -= other.bytes;
			this.groups.delete(other);
		}
		return loading;
	}

	// Decoders only have a few pictures to reuse, so this copies each one and gives it back
	async keep(video, time, picture) {
		const { size } = this;
		const name = getName(video, time);
		const [width, height] = this.getSize(video.reader);
		this.waiting.add(name);
		const bitmap = await this.copy(picture, video.reader, width, height).finally(() => {
			picture.close();
			this.waiting.delete(name);
		});
		if (this.isClosed || size !== this.size) {
			bitmap.close();
			return;
		}
		this.forget(name);
		this.pictures.set(name, { bitmap: bitmap, bytes: width * height * 4, round: this.names.has(name) ? this.round : 0 });
		this.bytes += width * height * 4;
		for (const [old, { round }] of this.pictures) {
			if (this.bytes <= this.limit) break;
			if (round !== this.round) this.forget(old);
		}
		this.onPicture();
	}

	// Phones often film sideways, and leave turning it to whatever plays it
	async copy(picture, { rotation, isFlipped }, width, height) {
		if (rotation === 0 && !isFlipped) return createImageBitmap(picture, { resizeWidth: width, resizeHeight: height });
		const canvas = new OffscreenCanvas(width, height);
		const context = canvas.getContext("2d");
		const [across, down] = rotation % 180 === 0 ? [width, height] : [height, width];
		context.translate(width / 2, height / 2);
		if (isFlipped) context.scale(-1, 1);
		context.rotate(rotation * Math.PI / 180);
		context.drawImage(picture, -across / 2, -down / 2, across, down);
		return canvas.transferToImageBitmap();
	}

	forget(name) {
		const picture = this.pictures.get(name);
		if (!picture) return;
		picture.bitmap.close();
		this.bytes -= picture.bytes;
		this.pictures.delete(name);
	}

	// Stops everything and frees the memory. It can't be used again
	close() {
		this.closing.abort();
		this.wanted = [];
		for (const name of [...this.pictures.keys()]) this.forget(name);
		this.groups.clear();
		for (const worker of this.workers) worker.close();
	}
}
