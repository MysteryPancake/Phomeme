// Reads what's needed to use a video in the editor. Its sound is separate audio, see addVideo in Files.js

const LONGEST_WAIT = 15000; // Milliseconds

export function isVideo({ name, type }) {
	return /^video\//.test(type) || /\.(mp4|m4v|mov|webm|mkv|ogv|avi)$/i.test(name);
}

// Takes a Blob or a link, and returns { duration }. It's null if the browser can't show it, or there's only sound inside.
// Links aren't downloaded, as the browser only reads as much as it needs
export async function readVideo(source) {
	const video = document.createElement("video");
	const url = source instanceof Blob ? URL.createObjectURL(source) : source;
	const isKnown = await new Promise(function(resolve) {
		// Videos which were recorded by a browser don't say how long they are until something looks for the end
		const check = function() {
			if (video.duration === Infinity) video.currentTime = Number.MAX_SAFE_INTEGER;
			else resolve(video.videoWidth > 0 && video.duration > 0);
		};
		video.onloadedmetadata = check;
		video.ondurationchange = () => video.readyState > 0 && video.duration !== Infinity && check();
		video.onerror = () => resolve(false);
		setTimeout(() => resolve(false), LONGEST_WAIT);
		video.muted = true;
		video.preload = "metadata";
		video.crossOrigin = "anonymous"; // Sends no cookies
		video.src = url;
	});
	const { duration } = video;
	video.onerror = null;
	video.removeAttribute("src");
	video.load(); // Otherwise it can carry on downloading
	if (source instanceof Blob) URL.revokeObjectURL(url);
	return isKnown ? { duration: duration } : null;
}
