// Small things for working with the page, which don't belong to any part of it

export function getElement(id) {
	return document.getElementById(id);
}

export function isTyping(element) {
	return element.matches("input[type=text]");
}

// A text box for renaming something, which the caller puts on the page and focuses. Enter or pressing anywhere else applies the
// name, and Escape cancels. "onFinish" gets the new name, or null if it's empty or hasn't changed
export function createNameBox(name, label, onFinish) {
	const input = document.createElement("input");
	input.type = "text";
	input.className = "nameBox";
	input.value = name;
	input.spellcheck = false;
	input.setAttribute("aria-label", label);
	input.addEventListener("keydown", function(e) {
		if (e.key === "Escape") input.value = name;
		if (e.key === "Enter" || e.key === "Escape") input.blur();
	});
	// Before whatever was pressed does anything, as it could be about to edit the same thing
	const press = function(e) {
		if (e.target !== input) input.blur();
	};
	window.addEventListener("pointerdown", press, true);
	input.addEventListener("blur", function() {
		window.removeEventListener("pointerdown", press, true);
		const value = input.value.trim();
		onFinish(value && value !== name ? value : null);
	}, { once: true });
	return input;
}

// The X in the corner of a window, which is the only button for closing or cancelling it. Escape should do the same as "onClose".
// It goes at the end, so opening the window focuses something more useful
export function addCloseButton(dialog, onClose = () => dialog.close()) {
	const button = document.createElement("button");
	button.type = "button"; // Or it would submit a form
	button.className = "icon closeWindow";
	button.title = "Close";
	button.setAttribute("aria-label", "Close");
	button.innerHTML = `<span class="picture close"></span>`;
	button.addEventListener("click", onClose);
	dialog.append(button);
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
