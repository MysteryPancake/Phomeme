// Right click menus, and menus which open from a button

import { uiBounds, uiScale } from "./UiScale.js";

let current = null; // { element, owner, previousFocus }

export function closeMenu() {
	if (!current) return;
	const { element, owner, previousFocus } = current;
	current = null;
	if (owner) owner.setAttribute("aria-expanded", false);
	// Before it's removed, so listeners can tell the focus came from a menu
	if (previousFocus && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
	element.remove();
}

export function showMenu(x, y, items, owner = null) {
	closeMenu();
	const previousFocus = document.activeElement;
	const element = createMenu(items);
	// Everything outside an open dialog is blocked, so it has to go inside
	(document.querySelector("dialog:modal") || document.body).append(element);
	positionMenu(element, x, y);
	element.focus({ preventScroll: true });
	current = { element, owner, previousFocus };
}

function positionMenu(element, x, y) {
	element.style.left = `${Math.max(0, Math.min(x, window.innerWidth / uiScale - element.offsetWidth - 4))}px`;
	element.style.top = `${Math.max(0, Math.min(y, window.innerHeight / uiScale - element.offsetHeight - 4))}px`;
}

// Puts options which have a quality under a heading for each one, best first. They're sorted from worst to best, and getItem turns one into an item
export function groupByQuality(options, getItem) {
	return [...options].reverse().flatMap((option, i, all) => [
		...(i > 0 && all[i - 1].quality !== option.quality ? [null] : []),
		...(i === 0 || all[i - 1].quality !== option.quality ? [{ heading: option.quality }] : []),
		getItem(option)
	]);
}

// Items have an action or a submenu. A null item separates groups, and one with only a heading names the group below it.
function createMenu(items, back = null) {
	const element = document.createElement("div");
	element.className = "menu";
	element.tabIndex = -1;
	element.setAttribute("role", "menu");
	let expanded;
	function collapse() {
		if (!expanded) return;
		expanded.setAttribute("aria-expanded", false);
		element.lastElementChild.remove();
		expanded = null;
	}
	for (const item of items) {
		if (!item) {
			const gap = document.createElement("div");
			gap.className = "gap";
			gap.setAttribute("role", "separator");
			element.append(gap);
			continue;
		}
		if (item.heading) {
			const heading = document.createElement("div");
			heading.className = "heading";
			heading.textContent = item.heading;
			element.append(heading);
			continue;
		}
		const button = document.createElement("button");
		if (item.indent) button.className = "indented";
		button.disabled = Boolean(item.disabled);
		button.setAttribute("role", item.checked === undefined ? "menuitem" : "menuitemcheckbox");
		if (item.checked !== undefined) button.setAttribute("aria-checked", item.checked);
		const label = document.createElement("span");
		label.textContent = item.label;
		const shortcut = document.createElement("span");
		shortcut.className = "shortcut";
		shortcut.textContent = item.submenu ? "›" : item.shortcut || "";
		button.append(label, shortcut);
		if (back) button.title = item.label;
		if (item.submenu) {
			button.setAttribute("aria-haspopup", "menu");
			button.setAttribute("aria-expanded", false);
			const expand = function() {
				if (button.disabled || expanded === button) return;
				collapse();
				expanded = button;
				button.setAttribute("aria-expanded", true);
				const child = createMenu(item.submenu, () => {
					collapse();
					button.focus();
				});
				child.setAttribute("aria-label", item.label);
				element.append(child);
				const box = uiBounds(element);
				const x = box.right + child.offsetWidth > window.innerWidth / uiScale ? box.left - child.offsetWidth : box.right;
				positionMenu(child, x, uiBounds(button).top - 4);
			};
			button.addEventListener("pointerenter", expand);
			button.addEventListener("click", () => {
				expand();
				element.lastElementChild.querySelector("button:not(:disabled)")?.focus();
			});
		} else {
			button.addEventListener("click", function() {
				closeMenu(); // First, so the action can move the focus somewhere else
				item.action();
			});
		}
		button.addEventListener("pointerenter", () => {
			if (button !== expanded) collapse();
			button.focus({ preventScroll: true });
		});
		element.append(button);
	}
	element.addEventListener("contextmenu", (e) => e.preventDefault());
	element.addEventListener("keydown", function(e) {
		e.stopPropagation(); // Or it would also trigger the page's shortcuts
		const buttons = [...element.querySelectorAll(":scope > button:not(:disabled)")];
		const index = buttons.indexOf(document.activeElement);
		const targets = {
			ArrowDown: index + 1,
			ArrowUp: index < 0 ? buttons.length - 1 : index - 1 + buttons.length,
			Home: 0,
			End: buttons.length - 1
		};
		if (e.key in targets) {
			collapse();
			if (buttons.length > 0) buttons[targets[e.key] % buttons.length].focus();
			e.preventDefault();
		} else if (back && (e.key === "ArrowLeft" || e.key === "Escape")) {
			back();
			e.preventDefault();
		} else if (e.key === "ArrowRight" && buttons[index]?.hasAttribute("aria-haspopup")) {
			buttons[index].click();
			e.preventDefault();
		} else if (e.key === "Escape" || e.key === "Tab") {
			closeMenu();
			e.preventDefault();
		}
	});
	return element;
}

// For a button which opens a menu below it, and closes it if it's already open
export function toggleMenu(button, items) {
	if (current && current.owner === button) {
		closeMenu();
		return;
	}
	const box = uiBounds(button);
	showMenu(box.left, box.bottom, items, button);
	button.setAttribute("aria-expanded", true);
}

// A row of menus like File and Edit. It takes a Map of buttons to functions which return their items.
// While one is open, pointing at another or pressing left and right switches to it
export function addMenuBar(menus) {
	const buttons = [...menus.keys()];
	const open = function(button) {
		const box = uiBounds(button);
		showMenu(box.left, box.bottom, menus.get(button)(), button);
		button.setAttribute("aria-expanded", true);
	};
	buttons.forEach(function(button, i) {
		button.setAttribute("role", "menuitem");
		button.setAttribute("aria-haspopup", "menu");
		button.setAttribute("aria-expanded", false);
		// Keep the focus where it was, so Space still plays afterwards
		button.addEventListener("mousedown", (e) => e.preventDefault());
		button.addEventListener("click", function() {
			if (current && current.owner === button) {
				closeMenu();
			} else {
				open(button);
			}
		});
		button.addEventListener("pointerenter", function() {
			if (current && current.owner !== button && menus.has(current.owner)) open(button);
		});
	});
	window.addEventListener("keydown", function(e) {
		const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
		if (!step || !current || !menus.has(current.owner)) return;
		if (e.target.closest(".menu .menu") || (step === 1 && e.target.matches(".menu [aria-haspopup]"))) return;
		e.preventDefault();
		e.stopPropagation();
		open(buttons[(buttons.indexOf(current.owner) + step + buttons.length) % buttons.length]);
	}, true);
}

window.addEventListener("pointerdown", function(e) {
	if (current && !current.element.contains(e.target) && !(current.owner && current.owner.contains(e.target))) closeMenu();
}, true);
window.addEventListener("wheel", (e) => {
	const menu = e.target.closest(".menu");
	if (!menu || (menu === current?.element && menu.scrollHeight <= menu.clientHeight)) closeMenu();
}, { capture: true, passive: true });
window.addEventListener("blur", closeMenu);
window.addEventListener("resize", closeMenu);
