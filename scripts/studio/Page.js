// Small things for working with the page, which don't belong to any part of it

export function getElement(id) {
	return document.getElementById(id);
}

export function isTyping(element) {
	return element.matches("input[type=text]");
}

export function count(number, noun) {
	return `${number} ${noun}${number === 1 ? "" : "s"}`;
}

// For browsers which can only pick files with an input. Nothing happens if it's cancelled
export function pickFiles(id) {
	const input = getElement(id);
	return new Promise(function(resolve) {
		input.onchange = function() {
			const files = [...input.files];
			input.value = ""; // So the same file can be chosen again
			if (files.length > 0) resolve(files);
		};
		input.click();
	});
}

// The icon for a kind of file
export function getPicture(kind) {
	return kind === "audio" ? "waveform" : kind;
}
