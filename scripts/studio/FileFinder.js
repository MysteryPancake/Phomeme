// Works out which files are the ones a session needs. Paths use forward slashes, and are often only a name,
// as browsers only say which folder a file is in when the user picks the whole folder

const TOLERANCE = 0.1; // Seconds. Browsers can disagree slightly about how long compressed audio is
const PART_SIZE = 4 * 1024 * 1024; // Bytes of a file to compare at once

// Files from presets have links for paths, where characters such as spaces are written as codes
export function toPath(path) {
	if (!/^https?:\/\//i.test(path)) return path;
	try {
		return decodeURIComponent(new URL(path).pathname);
	} catch (error) {
		return path;
	}
}

export function getFileName(path) {
	return toPath(path).split("/").pop();
}

function splitPath(path) {
	return toPath(path).normalize().toLowerCase().split("/");
}

function removeType(name) {
	return name.replace(/\.[^.]*$/, "");
}

export function isSameName(first, second) {
	return getFileName(first).normalize().toLowerCase() === getFileName(second).normalize().toLowerCase();
}

export function isSameLength(first, second) {
	return Math.abs(first - second) <= TOLERANCE;
}

// Whether two blobs have exactly the same contents. It only reads part of each at once, as they can be too big for memory
export async function hasSameBytes(first, second) {
	if (first.size !== second.size) return false;
	for (let start = 0; start < first.size; start += PART_SIZE) {
		const [a, b] = await Promise.all([first, second].map(async (blob) => new Uint8Array(await blob.slice(start, start + PART_SIZE).arrayBuffer())));
		if (a.some((value, i) => value !== b[i])) return false;
	}
	return true;
}

// Returns the files which could be the one at this path, with the most likely first. Files are anything with a path.
// The same name is best, then the same name with another type, such as a WAV converted to MP3.
// If there are several, the ones in the most similar folders come first
export function rankMatches(path, files) {
	const wanted = splitPath(path);
	const name = wanted.pop();
	const matches = [];
	for (const file of files) {
		const folders = splitPath(file.path);
		const other = folders.pop();
		if (removeType(other) !== removeType(name)) continue;
		let shared = 0;
		while (shared < Math.min(wanted.length, folders.length) && wanted[wanted.length - 1 - shared] === folders[folders.length - 1 - shared]) shared++;
		matches.push({ file: file, isExact: other === name, shared: shared });
	}
	return matches.sort((a, b) => b.isExact - a.isExact || b.shared - a.shared).map((match) => match.file);
}

// Lists everything in a folder and the folders inside it, as { path, getFile() }
export async function readFolder(folder, path = folder.name) {
	const files = [];
	const folders = [];
	try {
		for await (const [name, handle] of folder.entries()) {
			if (handle.kind === "file") {
				files.push({ path: `${path}/${name}`, getFile: () => handle.getFile() });
			} else {
				folders.push(handle);
			}
		}
	} catch (error) {
		// Some folders can't be read, which shouldn't stop it looking in the others
	}
	for (const inner of folders) {
		files.push(...await readFolder(inner, `${path}/${inner.name}`));
	}
	return files;
}
