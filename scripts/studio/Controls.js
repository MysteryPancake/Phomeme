// Command does the same on a Mac, where Ctrl and clicking is a right click
export function isCtrl(e) {
	return e.ctrlKey || e.metaKey;
}

// How much dragging a slider, dial or number changes it. Holding Ctrl is for small changes
export function getDragSpeed(e) {
	return isCtrl(e) ? 0.1 : 1;
}

// Fills a slider from its default to its value, and marks it if it was changed
export function fillSlider(slider) {
	const percent = (value) => 100 * (value - slider.min) / (slider.max - slider.min);
	const ends = [percent(slider.defaultValue), percent(slider.value)].sort((a, b) => a - b);
	slider.style.setProperty("--from", `${ends[0]}%`);
	slider.style.setProperty("--to", `${ends[1]}%`);
	slider.parentElement.classList.toggle("changed", slider.value !== slider.defaultValue);
}
