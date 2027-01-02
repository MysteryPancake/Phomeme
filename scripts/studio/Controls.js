import { uiY } from "./UiScale.js";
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

// Enter presses the main button of the window which is open, or closes it if there's nothing to confirm. Browsers only do this
// inside forms, and not after a button was clicked. Anything which needs Enter for itself should call preventDefault
export function confirmWithEnter() {
	let usedTab = false; // Whether the focus was moved with the keyboard, so Enter presses what it reached
	window.addEventListener("pointerdown", () => usedTab = false, true);
	window.addEventListener("keydown", (e) => {
		if (e.key === "Tab") usedTab = true;
	}, true);
	window.addEventListener("keydown", (e) => {
		const dialog = [...document.querySelectorAll("dialog:modal")].pop(); // Questions are last, and can be over another window
		if (e.key !== "Enter" || e.defaultPrevented || e.isComposing || !dialog) return;
		if (!e.repeat) {
			if (usedTab && e.target.matches("button:not([role=tab]), summary")) return;
			// A text box can have its own button, such as for adding a link
			if (e.target.matches("input[type=text]") && e.target.form && e.target.value.trim()) return;
		}
		// Holding Enter shouldn't confirm a window it just opened
		e.preventDefault();
		e.stopImmediatePropagation(); // Or it could also be a shortcut, once the window has closed
		if (e.repeat) return;
		const button = dialog.querySelector(".primary");
		if (button) button.click();
		else dialog.close();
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

// For the line above something which shares its height with what's above it. Escape puts it back, and double clicking resets it.
// Shares are fractions of the total, and heights are in pixels
export function addSplitDragging(edge, { getHeight, getTotal, getShare, change, save, reset }) {
	let drag = null;
	edge.addEventListener("pointerdown", (e) => {
		if (e.button !== 0) return;
		edge.setPointerCapture(e.pointerId);
		drag = { y: uiY(e), height: getHeight(), before: getShare() };
	});
	edge.addEventListener("pointermove", (e) => {
		if (drag) change((drag.height + drag.y - uiY(e)) / getTotal());
	});
	edge.addEventListener("pointerup", () => {
		if (drag) save();
		drag = null;
	});
	const cancel = () => {
		if (drag) change(drag.before);
		drag = null;
	};
	edge.addEventListener("pointercancel", cancel);
	window.addEventListener("keydown", (e) => {
		if (!drag || e.key !== "Escape") return;
		e.preventDefault();
		e.stopPropagation();
		cancel();
	}, true);
	edge.addEventListener("dblclick", () => {
		reset();
		save();
	});
}
