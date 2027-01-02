import { loadSetting, saveSetting } from "./Storage.js";

const KEY = "phomeme-ui-scale";
const SCALES = [50, 75, 100, 125, 150, 175, 200];
export let uiScale = 1;

function apply(percent) {
	uiScale = percent / 100;
	document.documentElement.style.zoom = uiScale;
}

export function restoreUiScale() {
	const percent = loadSetting(KEY);
	apply(SCALES.includes(percent) ? percent : 100);
}

export function getUiScaleItem() {
	return {
		label: "UI scale",
		submenu: SCALES.map((percent) => ({
			label: `${percent}%`,
			checked: uiScale === percent / 100,
			action: function() {
				apply(percent);
				saveSetting(KEY, percent);
			}
		}))
	};
}

// Mouse positions and bounding rectangles include CSS zoom. Layout sizes and canvas drawing coordinates don't.
export function uiX(event) {
	return event.clientX / uiScale;
}

export function uiY(event) {
	return event.clientY / uiScale;
}

export function uiBounds(element) {
	const box = element.getBoundingClientRect();
	if (uiScale === 1) return box;
	return new DOMRect(box.left / uiScale, box.top / uiScale, box.width / uiScale, box.height / uiScale);
}

export function pixelRatio() {
	return (window.devicePixelRatio || 1) * uiScale;
}
