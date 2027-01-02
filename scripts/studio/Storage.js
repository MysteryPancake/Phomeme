// What the browser remembers between visits, such as the layout and shortcuts. Browsers can refuse to store anything, and what they stored could be
// damaged. Nothing here ever throws, so everything still works until the page is closed

// Some browsers throw as soon as window.localStorage is used, so this only does that when it's needed
export const browserStorage = {
	getItem: (key) => window.localStorage.getItem(key),
	setItem: (key, value) => window.localStorage.setItem(key, value)
};

// Returns null if there's nothing. Without any storage, nothing is remembered
export function loadText(key, storage = browserStorage) {
	try {
		return storage ? storage.getItem(key) : null;
	} catch (error) {
		return null;
	}
}

export function saveText(key, text, storage = browserStorage) {
	try {
		if (storage) storage.setItem(key, text);
	} catch (error) {
		// It won't be remembered
	}
}

// Anything which can be JSON. Returns null if there's nothing or it's damaged. It can still be the wrong kind of value, so check it before using it
export function loadSetting(key, storage) {
	try {
		return JSON.parse(loadText(key, storage));
	} catch (error) {
		return null;
	}
}

export function saveSetting(key, value, storage) {
	saveText(key, JSON.stringify(value), storage);
}
