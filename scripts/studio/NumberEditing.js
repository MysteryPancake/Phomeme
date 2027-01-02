// Text boxes for times and other numbers, which can also be dragged and scrolled

import { uiY } from "./UiScale.js";
import { getDragSpeed, isFine } from "./Controls.js";

export const TIME_STEP = 0.1; // Seconds for each notch of the mouse wheel
const WHEEL_PAUSE = 500; // Milliseconds before scrolling again is another undo

// How much several different values are being changed by, as they can't show one value
export function formatOffset(amount, unit = "") {
	return `${amount > 0 ? "+" : ""}${amount}${unit}`;
}

// Lets a text box edit a time or another number, by typing, dragging it up or down, or scrolling. Enter or clicking away applies what was typed, Escape cancels.
// The drag actions are { getScale(), step, isWhole, start(), move(amount, isFine), end(), cancel() }. The scale is seconds
// per pixel, the step is how much each notch of the mouse wheel changes it, and move gets the total distance from the start.
// Boxes are blank when several things are selected and they're different. Then moving should change each of them by the same amount, and can return
// what to show in the box meanwhile, from formatOffset.
// Whole numbers can't change by less than a step, so Ctrl doesn't slow scrolling them.
// A knob beside the box can scroll it too
export function addNumberEditing(input, onChange, actions, knob = null) {
	let before = "";
	let drag = null;
	const move = function(amount, isFine) {
		const text = actions.move(amount, isFine);
		if (typeof text === "string") input.value = text;
	};
	const finishDrag = function(isAccepted) {
		const { moved } = drag;
		drag = null;
		if (moved) (isAccepted ? actions.end : actions.cancel)();
	};
	// Pressing it might be the start of a drag, so it's only selected for typing afterwards
	input.addEventListener("mousedown", function(e) {
		if (document.activeElement !== input) e.preventDefault();
	});
	input.addEventListener("pointerdown", function(e) {
		if (e.button !== 0 || input.disabled || document.activeElement === input) return;
		document.activeElement.blur();
		input.setPointerCapture(e.pointerId);
		drag = { y: uiY(e), distance: 0, seconds: 0, moved: false };
	});
	input.addEventListener("pointermove", function(e) {
		if (!drag) return;
		const up = drag.y - uiY(e);
		drag.y = uiY(e);
		drag.distance += Math.abs(up);
		if (!drag.moved) {
			if (drag.distance < 3) return;
			drag.moved = true;
			actions.start();
		}
		drag.seconds += up * actions.getScale() * getDragSpeed(e);
		move(drag.seconds, isFine(e));
	});
	input.addEventListener("pointerup", function() {
		if (!drag) return;
		const { moved } = drag;
		finishDrag(true);
		if (!moved) input.focus();
	});
	input.addEventListener("pointercancel", function() {
		if (drag) finishDrag(false);
	});
	window.addEventListener("keydown", function(e) {
		if (!drag || e.key !== "Escape") return;
		e.preventDefault();
		e.stopPropagation();
		finishDrag(false);
	}, true);
	// Scrolling is the same as a drag, which ends after a pause or once anything else is pressed. So it's a single undo
	let wheel = null;
	const finishWheel = function() {
		if (!wheel) return;
		clearTimeout(wheel.timer);
		wheel = null;
		actions.end();
	};
	window.addEventListener("pointerdown", function(e) {
		finishWheel();
		// Applies what was typed before the press can select something else, which would get it instead
		if (document.activeElement === input && e.target !== input) input.blur();
	}, true);
	window.addEventListener("keydown", function(e) {
		if (e.key !== "Control" && e.key !== "Meta") finishWheel();
	}, true);
	const turnWheel = function(e) {
		if (input.disabled) return;
		e.preventDefault();
		if (drag || e.buttons !== 0) return;
		if (document.activeElement === input) input.blur(); // Applies what was typed
		const distance = -(e.deltaY || e.deltaX);
		if (distance === 0) return;
		if (!wheel) {
			wheel = { amount: 0, timer: null };
			actions.start();
		}
		// Trackpads send many small movements instead of notches
		const notches = e.deltaMode === 0 && Math.abs(distance) < 50 ? distance / 100 : Math.sign(distance);
		wheel.amount += notches * actions.step * (actions.isWhole ? 1 : getDragSpeed(e));
		clearTimeout(wheel.timer);
		wheel.timer = setTimeout(finishWheel, WHEEL_PAUSE);
		move(wheel.amount, isFine(e));
	};
	for (const element of knob ? [input, knob] : [input]) element.addEventListener("wheel", turnWheel, { passive: false });
	input.addEventListener("focus", function() {
		before = input.value;
		input.select();
	});
	input.addEventListener("keydown", function(e) {
		if (e.key === "Escape") input.value = before;
		if (e.key === "Enter" || e.key === "Escape") input.blur();
	});
	input.addEventListener("blur", function() {
		if (input.value !== before) onChange(input.value);
	});
}
