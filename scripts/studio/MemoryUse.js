// Shows how much memory the editor uses, in the bottom right. Browsers don't tell pages like this one the real number, so it adds up everything
// big which the editor keeps. The browser's own memory isn't included, so Task Manager always shows more

import { getReversedSize } from "./Crossfades.js";
import { formatSize } from "./FileColumns.js";
import { getFileUses } from "./Recordings.js";

const UPDATE_EVERY = 1000; // Milliseconds

function getSoundSize(sound) {
	return sound ? sound.length * sound.numberOfChannels * 4 : 0;
}

function getImageSize(image) {
	return image ? image.width * image.height * 4 : 0;
}

function add(list, getSize) {
	let total = 0;
	for (const item of list) total += getSize(item);
	return total;
}

// Returns { parts, total, files }, in bytes. The parts are [name, size], and the files are how big the session's are before decoding
export function measureMemory({ library, project, view, tabs, mixing, videoPanel, singlePicture }) {
	const used = new Set(getFileUses(project.state).keys());
	const files = [...library.files.values()];
	const addAudio = (isUsed) => add(files.filter(({ id }) => used.has(id) === isUsed), ({ buffer }) => getSoundSize(buffer));
	const pictures = [videoPanel, singlePicture];
	const images = [library.thumbnails, ...pictures.map(({ images }) => images)].filter(Boolean);
	const fades = [library.crossfades, mixing.previews.sounds.crossfades].flatMap(({ made }) => [...made.values()]);
	const parts = [
		[tabs.isFile ? "Audio in this recording" : "Audio in this session", addAudio(true)],
		["Other audio", addAudio(false)],
		["Reversed audio", add(files, ({ buffer }) => buffer ? getReversedSize(buffer) : 0)],
		["Changed pitch and length", add(library.shifter.made.values(), getSoundSize) + library.shifter.voices.size],
		["Crossfades", add(fades, ({ sounds }) => add(sounds, getSoundSize)) + view.mixSize],
		["Alternatives", mixing.previews.snippets.size],
		["Video", add(pictures, ({ cache }) => cache ? cache.bytes : 0)],
		["Images", add(images, ({ images }) => add(images.values(), ({ bitmap }) => getImageSize(bitmap)))],
		["Spectrograms", add(library.spectrogram.pieces.values(), ({ image }) => getImageSize(image))]
	];
	return { parts, total: add(parts, ([, size]) => size), files: add(files, ({ id, blob }) => used.has(id) && blob ? blob.size : 0) };
}

export class MemoryUse {
	constructor(studio, element) {
		Object.assign(this, { studio, element });
		this.update();
		// Most of it is made or forgotten in the background, without telling anything else
		setInterval(() => {
			if (!document.hidden) this.update();
		}, UPDATE_EVERY);
	}

	update() {
		const { parts, total, files } = measureMemory(this.studio);
		const text = `Memory: ${total > 0 ? formatSize(total) : "0 MB"}`;
		const details = [
			"Roughly how much memory the editor is using",
			...parts.filter(([, size]) => size > 0).map(([name, size]) => `${name}: ${formatSize(size)}`),
			...(files > 0 ? [`Original files, not counted above: ${formatSize(files)}`] : [])
		].join("\n");
		// Changing a tooltip can hide it
		if (this.element.textContent !== text) this.element.textContent = text;
		if (this.element.title !== details) this.element.title = details;
	}
}
