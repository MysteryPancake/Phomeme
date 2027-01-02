// Downloads presets, which are voices hosted on other sites. Anyone can make one, so nothing in them is trusted:
// links have to be secure, everything has a size limit, and only the expected values are read, as plain text

import { toPath } from "./FileFinder.js";

export const MEGABYTE = 1024 * 1024;
export const LIMITS = { index: 2 * MEGABYTE, transcript: 20 * MEGABYTE, audio: 150 * MEGABYTE };
const MOST_RECORDINGS = 5000;
const LONGEST_NAME = 200;
const LONGEST_LINK = 2000;
const LONGEST_AUDIO = 3 * 3600; // Seconds. A small file can hold days of silence, which would run out of memory once decoded

// Returns the full link, or throws if it isn't safe to use. Relative links need a base
export function checkLink(text, base) {
	let url = null;
	try {
		url = new URL(text, base);
	} catch (error) {
		// It isn't a link
	}
	if (typeof text !== "string" || !url || url.href.length > LONGEST_LINK) throw new Error("it isn't a valid link");
	const isLocal = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname); // For people testing their own
	if (url.protocol !== "https:" && !(url.protocol === "http:" && isLocal)) throw new Error("the link has to start with https://");
	if (url.username || url.password) throw new Error("the link has a password in it");
	url.hash = "";
	return url.href;
}

export function isLink(path) {
	try {
		return Boolean(checkLink(path));
	} catch (error) {
		return false;
	}
}

// Finds the index from what the user typed: a link to it, to the folder it's in, or to a GitHub repository
export function findIndex(text) {
	const typed = text.trim();
	const url = new URL(checkLink(/^[a-z][a-z0-9+.-]*:/i.test(typed) && !/^localhost:/i.test(typed) ? typed : `https://${typed}`));
	if (["github.com", "www.github.com"].includes(url.hostname)) {
		const [user, repo, type, ...rest] = url.pathname.split("/").filter(Boolean);
		if (!repo) throw new Error("it isn't a link to a repository");
		const path = ["blob", "tree", "raw"].includes(type) && rest.length > 0 ? rest.join("/") : "HEAD";
		url.href = `https://raw.githubusercontent.com/${user}/${repo.replace(/\.git$/, "")}/${path}`;
	}
	if (!/\.json$/i.test(url.pathname)) url.pathname = `${url.pathname.replace(/\/+$/, "")}/index.json`;
	return url.href;
}

// Removes invisible characters, including those which reverse text to disguise it
export function cleanText(value) {
	return typeof value === "string" ? value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ").trim().slice(0, LONGEST_NAME) : "";
}

// The list of presets, from presets.json or the browser's storage. Leaves out anything damaged
export function readPresets(list) {
	if (!Array.isArray(list)) return [];
	return list.filter((preset) => preset && isLink(preset.url) && cleanText(preset.name)).map((preset) => ({
		name: cleanText(preset.name),
		author: cleanText(preset.author),
		description: cleanText(preset.description),
		url: checkLink(preset.url)
	}));
}

// What identifies a recording. Some only have a transcript
export function getKey(recording) {
	return recording.audio || recording.transcript;
}

// Such as "Transcript + audio". Each value only has to be something or nothing
export function describeContents({ transcript, audio, video, image }) {
	const parts = [transcript && "transcript", audio && "audio", video && "video", image && "image"].filter(Boolean).join(" + ");
	return parts.charAt(0).toUpperCase() + parts.slice(1);
}

// An index is a list of { name, audio, transcript, video }, or { name, author, description, recordings } with the list inside.
// Returns the second kind. Recordings which can't be used are left out and counted
export function readIndex(text, url) {
	let index = null;
	try {
		index = JSON.parse(text);
	} catch (error) {
		// It isn't JSON
	}
	const list = Array.isArray(index) ? index : index && index.recordings;
	if (!Array.isArray(list)) throw new Error("it isn't a list of recordings");
	if (list.length > MOST_RECORDINGS) throw new Error("it has too many recordings");
	const recordings = [];
	const seen = new Set();
	for (const item of list) {
		try {
			const [audio, transcript, video] = [item.audio, item.transcript, item.video].map((link) => link ? checkLink(link, url) : null);
			const key = getKey({ audio, transcript });
			if (!key || seen.has(key)) continue;
			seen.add(key);
			recordings.push({ name: cleanText(item.name) || cleanText(toPath(key).split("/").pop()), audio: audio, transcript: transcript, video: video });
		} catch (error) {
			// Its links aren't safe, or it has none
		}
	}
	if (recordings.length === 0) throw new Error("it has no usable recordings");
	const folders = toPath(url).split("/").slice(0, -1).filter((name) => name && name !== "HEAD");
	return {
		name: cleanText(index.name) || cleanText(folders.pop()) || new URL(url).hostname,
		author: cleanText(index.author),
		description: cleanText(index.description),
		recordings: recordings,
		skipped: list.length - recordings.length
	};
}

// The kind decides the size limit. The progress is from 0 to 1, or null if it isn't known.
// Sites say how big a compressed file is before it's unpacked, which the browser hides, so more than that can arrive
export async function download(url, kind, onProgress = () => {}) {
	const limit = LIMITS[kind];
	const tooBig = () => new Error(`it's over ${limit / MEGABYTE} MB`);
	const controller = new AbortController();
	try {
		// Nothing about the user is sent along
		const response = await fetch(checkLink(url), { credentials: "omit", referrerPolicy: "no-referrer", signal: controller.signal }).catch(function() {
			throw new Error("the site can't be reached, or doesn't allow other sites to use its files");
		});
		if (!response.ok) throw new Error(response.status === 404 ? "the file doesn't exist" : `the site gave error ${response.status}`);
		checkLink(response.url); // It might have been redirected
		const size = Number(response.headers.get("Content-Length"));
		if (size > limit) throw tooBig();
		const parts = [];
		let received = 0;
		// Sites can be wrong about the size, so this counts too
		for (const reader = response.body.getReader(); ;) {
			const { done, value } = await reader.read().catch(function() {
				throw new Error("the connection was lost");
			});
			if (done) break;
			received += value.length;
			if (received > limit) throw tooBig();
			parts.push(value);
			onProgress(received <= size ? received / size : null);
		}
		return new Blob(parts);
	} catch (error) {
		controller.abort();
		throw error;
	}
}

// Reads the length without decoding everything. Returns null if the browser can't tell
function getDuration(blob) {
	const audio = document.createElement("audio");
	const url = URL.createObjectURL(blob);
	return new Promise(function(resolve) {
		audio.preload = "metadata";
		audio.onloadedmetadata = () => resolve(audio.duration);
		audio.onerror = () => resolve(null);
		setTimeout(() => resolve(null), 5000);
		audio.src = url;
	}).finally(function() {
		audio.removeAttribute("src");
		URL.revokeObjectURL(url);
	});
}

export async function downloadAudio(url, onProgress) {
	const blob = await download(url, "audio", onProgress);
	const duration = await getDuration(blob);
	if (Number.isFinite(duration) && duration > LONGEST_AUDIO) throw new Error(`it's over ${LONGEST_AUDIO / 3600} hours long`);
	return blob;
}

export async function downloadIndex(url) {
	return readIndex(await (await download(url, "index")).text(), url);
}

// If a file is in the same folder as a preset, or a folder inside it
export function isFromPreset(link, presets) {
	return presets.some((preset) => link.startsWith(new URL(".", preset.url).href));
}
