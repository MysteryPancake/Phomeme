// Reads still images, which are clips without any sound. The Video panel, single view and their clips show them, and they can be any length

export const IMAGE_LENGTH = 5; // Seconds, until the clip is trimmed or extended

export function isImage({ name, type }) {
	return /^image\//.test(type) || /\.(png|jpe?g|gif|webp|avif|bmp|svg|ico)$/i.test(name);
}

// Animated ones only give their first picture. Throws if the browser can't show it
async function loadImage(blob) {
	const image = new Image();
	const url = URL.createObjectURL(blob);
	image.src = url;
	try {
		await image.decode();
	} finally {
		URL.revokeObjectURL(url);
	}
	if (!(image.naturalWidth > 0 && image.naturalHeight > 0)) throw new Error("it has no size");
	return image;
}

// Returns { duration }, like readVideo, or null if the browser can't show it
export async function readImage(blob) {
	return loadImage(blob).then(() => ({ duration: IMAGE_LENGTH }), () => null);
}

// Big photos are shrunk to fit inside a size, as they'd use far more memory than the panel can show
async function readBitmap(blob, { width, height }) {
	const image = await loadImage(blob);
	const scale = Math.min(1, width / image.naturalWidth, height / image.naturalHeight);
	const [resizeWidth, resizeHeight] = [image.naturalWidth, image.naturalHeight].map((size) => Math.max(1, Math.round(size * scale)));
	const canvas = new OffscreenCanvas(resizeWidth, resizeHeight);
	const context = canvas.getContext("2d");
	context.imageSmoothingQuality = "high";
	context.drawImage(image, 0, 0, resizeWidth, resizeHeight);
	return canvas.transferToImageBitmap();
}

const MOST_KEPT = 64;
const RECENT = 1000; // Milliseconds. Anything used since then could be on screen, so it's always kept

// Images for the Video panel, single view and clips, which each have their own. FrameCache.js does the same for videos
export class ImageCache {
	// Calls onLoad after each image is ready or has failed
	constructor(size, onLoad) {
		Object.assign(this, { size, onLoad });
		this.images = new Map(); // By blob, as { blob, bitmap, hasFailed, lastUsed }. The bitmap is null until it's ready. The least recently used are first
		this.isClosed = false;
	}

	// Starts reading it the first time it's asked for
	get(blob) {
		let image = this.images.get(blob);
		if (!image) {
			image = { blob: blob, bitmap: null, hasFailed: false };
			this.load(image);
		}
		image.lastUsed = performance.now();
		this.images.delete(blob);
		this.images.set(blob, image);
		return image;
	}

	async load(image) {
		const bitmap = await readBitmap(image.blob, this.size).catch(() => null);
		if (this.isClosed || this.images.get(image.blob) !== image) {
			if (bitmap) bitmap.close();
			return;
		}
		Object.assign(image, { bitmap: bitmap, hasFailed: !bitmap });
		for (const old of [...this.images.values()]) {
			if (this.images.size <= MOST_KEPT || performance.now() - old.lastUsed < RECENT) break;
			this.forget(old);
		}
		this.onLoad();
	}

	forget({ blob, bitmap }) {
		if (bitmap) bitmap.close();
		this.images.delete(blob);
	}

	// Frees the memory. It can't be used again
	close() {
		this.isClosed = true;
		for (const image of [...this.images.values()]) this.forget(image);
	}
}
