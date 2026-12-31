// Right click menus, and menus which open from a button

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

// Items are { label, shortcut, action, disabled, checked }, or null for a gap. "checked" is only for things which switch on and off
export function showMenu(x, y, items, owner = null) {
	closeMenu();
	const element = document.createElement("div");
	element.className = "menu";
	element.tabIndex = -1;
	element.setAttribute("role", "menu");
	for (const item of items) {
		if (!item) {
			const gap = document.createElement("div");
			gap.className = "gap";
			gap.setAttribute("role", "separator");
			element.append(gap);
			continue;
		}
		const button = document.createElement("button");
		button.disabled = Boolean(item.disabled);
		button.setAttribute("role", item.checked === undefined ? "menuitem" : "menuitemcheckbox");
		if (item.checked !== undefined) button.setAttribute("aria-checked", item.checked);
		const label = document.createElement("span");
		label.textContent = item.label;
		const shortcut = document.createElement("span");
		shortcut.className = "shortcut";
		shortcut.textContent = item.shortcut || "";
		button.append(label, shortcut);
		button.addEventListener("click", function() {
			closeMenu(); // First, so the action can move the focus somewhere else
			item.action();
		});
		button.addEventListener("pointerenter", () => button.focus({ preventScroll: true }));
		element.append(button);
	}
	element.addEventListener("contextmenu", (e) => e.preventDefault());
	element.addEventListener("keydown", function(e) {
		e.stopPropagation(); // Or it would also trigger the page's shortcuts
		const buttons = [...element.querySelectorAll("button:not(:disabled)")];
		const index = buttons.indexOf(document.activeElement);
		const targets = {
			ArrowDown: index + 1,
			ArrowUp: index < 0 ? buttons.length - 1 : index - 1 + buttons.length,
			Home: 0,
			End: buttons.length - 1
		};
		if (e.key in targets) {
			if (buttons.length > 0) buttons[targets[e.key] % buttons.length].focus();
			e.preventDefault();
		} else if (e.key === "Escape" || e.key === "Tab") {
			closeMenu();
			e.preventDefault();
		}
	});
	const previousFocus = document.activeElement;
	// Everything outside an open dialog is blocked, so it has to go inside
	(document.querySelector("dialog[open]") || document.body).append(element);
	// Keep it on the screen
	element.style.left = `${Math.max(0, Math.min(x, window.innerWidth - element.offsetWidth - 4))}px`;
	element.style.top = `${Math.max(0, Math.min(y, window.innerHeight - element.offsetHeight - 4))}px`;
	element.focus({ preventScroll: true });
	current = { element, owner, previousFocus };
}

// For a button which opens a menu below it, and closes it if it's already open
export function toggleMenu(button, items) {
	if (current && current.owner === button) {
		closeMenu();
		return;
	}
	const box = button.getBoundingClientRect();
	showMenu(box.left, box.bottom, items, button);
	button.setAttribute("aria-expanded", true);
}

// A row of menus like File and Edit. It takes a Map of buttons to functions which return their items.
// While one is open, pointing at another or pressing left and right switches to it
export function addMenuBar(menus) {
	const buttons = [...menus.keys()];
	const open = function(button) {
		const box = button.getBoundingClientRect();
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
		e.preventDefault();
		e.stopPropagation();
		open(buttons[(buttons.indexOf(current.owner) + step + buttons.length) % buttons.length]);
	}, true);
}

window.addEventListener("pointerdown", function(e) {
	if (current && !current.element.contains(e.target) && !(current.owner && current.owner.contains(e.target))) closeMenu();
}, true);
window.addEventListener("wheel", closeMenu, { capture: true, passive: true });
window.addEventListener("blur", closeMenu);
window.addEventListener("resize", closeMenu);
