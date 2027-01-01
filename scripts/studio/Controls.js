import { mouseMatches } from "./MouseBindings.js";
// Command does the same on a Mac, where Ctrl and clicking is a right click
export function isCtrl(e) {
	return e.ctrlKey || e.metaKey;
}

// How much dragging a slider, dial or number changes it. Use the fine adjustment shortcut for small changes
export function isFine(e) {
	return mouseMatches(e.type === "wheel" ? "fineWheel" : "fineDrag", e);
}

export function getDragSpeed(e) {
	return isFine(e) ? 0.1 : 1;
}

// Stops a button or slider keeping the keyboard to itself. Text boxes, the file list, menus and windows still need it
export function releaseFocus() {
	const element = document.activeElement;
	if (element && !element.matches("body, input[type=text], [role=listbox]") && !element.closest(".menu, dialog")) element.blur();
}

// Browsers leave the focus on whatever was clicked, so the next key could press it again instead of being a shortcut.
// Controls reached with Tab keep it, as that's the only way to use them from the keyboard
export function releaseFocusAfterMouse() {
	let isMouse = false;
	window.addEventListener("pointerup", function() {
		isMouse = true;
		releaseFocus();
	}, true);
	window.addEventListener("keydown", function() {
		isMouse = false; // Pressing a button with the keyboard counts as a click too
	}, true);
	// Clicking a label focuses its tick box, and closing a menu returns the focus, so check again afterwards
	window.addEventListener("click", function() {
		if (isMouse) releaseFocus();
	});
}

// Fills a slider from its default to its value, and marks it if it was changed
export function fillSlider(slider) {
	const percent = (value) => 100 * (value - slider.min) / (slider.max - slider.min);
	const ends = [percent(slider.defaultValue), percent(slider.value)].sort((a, b) => a - b);
	slider.style.setProperty("--from", `${ends[0]}%`);
	slider.style.setProperty("--to", `${ends[1]}%`);
	slider.parentElement.classList.toggle("changed", slider.value !== slider.defaultValue);
}
