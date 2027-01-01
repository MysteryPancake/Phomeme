// Panels which can be dragged around, resized, stacked as tabs and closed.
//
// The layout is a tree. Each node is one of these, where the size is in pixels along the split it's inside:
// { type: "split", direction: "row" or "column", size, children }
// { type: "tabs", panels, active, size }
//
// One panel is the main one, which can't be closed. Whatever contains it takes the leftover space when the window is resized

import { showMenu } from "./Menu.js";

const DRAG_START = 5; // Pixels before a click becomes a drag
const SMALLEST = 70; // Pixels
const NARROWEST_MAIN = 240; // So the track list can't cover all of the timeline
const EDGE = 0.27; // How much of a panel's edge splits it, instead of adding a tab
const WINDOW_EDGE = 12; // Pixels from the edge of the whole area which go beside everything
const NEW_SIZE = { row: 272, column: 200 };

function copy(value) {
	return JSON.parse(JSON.stringify(value));
}

export class Docking {
	// Panels are { id: { title, element, side } }, where the side of the window is where it opens if nothing it's usually beside is open.
	// Those which aren't visible are kept in the parked element
	constructor(container, parked, panels, main, defaultLayout, storageKey) {
		Object.assign(this, { container, parked, panels, main, defaultLayout, storageKey });
		this.elements = new Map(); // From nodes to what's on screen
		this.indicator = document.createElement("div");
		this.indicator.className = "dropIndicator";
		this.layout = this.load() || copy(defaultLayout);
		this.render();
	}

	/* Saving */

	load() {
		try {
			const layout = JSON.parse(localStorage.getItem(this.storageKey));
			return this.isValid(layout) ? layout : null;
		} catch (error) {
			return null; // Damaged, or the browser doesn't allow storage
		}
	}

	save() {
		try {
			localStorage.setItem(this.storageKey, JSON.stringify(this.layout));
		} catch (error) {
			// The layout still works, it just won't be remembered
		}
	}

	// What the browser stored could be damaged, or have panels which don't exist
	isValid(layout) {
		const seen = [];
		const check = (node) => {
			if (!node) return false;
			if (node.type === "split") return Array.isArray(node.children) && node.children.length > 1 && ["row", "column"].includes(node.direction) && node.children.every(check);
			if (node.type !== "tabs" || !Array.isArray(node.panels) || !node.panels.includes(node.active)) return false;
			seen.push(...node.panels);
			return true;
		};
		return check(layout) && seen.includes(this.main) && new Set(seen).size === seen.length && seen.every((id) => Object.hasOwn(this.panels, id));
	}

	onReset() {} // Can be replaced, to reset anything else which counts as the layout

	onRender() {} // Can be replaced, for panels which only do some things while they're visible

	reset() {
		this.layout = copy(this.defaultLayout);
		this.finishChange();
		this.onReset();
	}

	/* Finding things in the tree */

	getGroups(node = this.layout) {
		return node.type === "tabs" ? [node] : node.children.flatMap((child) => this.getGroups(child));
	}

	findGroup(id) {
		return this.getGroups().find((group) => group.panels.includes(id));
	}

	findParent(target, node = this.layout) {
		if (node.type === "tabs") return null;
		if (node.children.includes(target)) return node;
		return node.children.map((child) => this.findParent(target, child)).find(Boolean) || null;
	}

	hasMain(node) {
		return this.getGroups(node).some((group) => group.panels.includes(this.main));
	}

	// Anywhere, including behind another tab
	isOpen(id) {
		return Boolean(this.findGroup(id));
	}

	// In front of any other tabs
	isVisible(id) {
		const group = this.findGroup(id);
		return Boolean(group) && group.active === id;
	}

	/* Changing the tree */

	// Records the sizes on screen, so they're all in pixels before something is added or removed
	measure(node = this.layout) {
		if (node.type === "tabs") return;
		for (const child of node.children) {
			const element = this.elements.get(child);
			if (element) child.size = node.direction === "row" ? element.offsetWidth : element.offsetHeight;
			this.measure(child);
		}
	}

	remove(id) {
		const group = this.findGroup(id);
		if (!group) return;
		const index = group.panels.indexOf(id);
		group.panels.splice(index, 1);
		if (group.active === id) group.active = group.panels[Math.max(0, index - 1)];
	}

	// Removes empty groups, and splits which only have one thing left
	tidy(node = this.layout) {
		if (node.type === "tabs") return node.panels.length > 0 ? node : null;
		node.children = node.children.map((child) => this.tidy(child)).filter(Boolean).flatMap(function(child) {
			return child.type === "split" && child.direction === node.direction ? child.children : [child];
		});
		if (node.children.length > 1) return node;
		if (node.children.length === 1) node.children[0].size = node.size;
		return node.children[0] || null;
	}

	finishChange() {
		this.layout = this.tidy();
		this.render();
		this.save();
	}

	// Puts a new group beside another part of the tree. The side is left, right, top or bottom
	insertBeside(target, side, group, size) {
		const direction = side === "left" || side === "right" ? "row" : "column";
		const isBefore = side === "left" || side === "top";
		const parent = this.findParent(target);
		group.size = size;
		if (parent && parent.direction === direction) {
			target.size = Math.max(SMALLEST, target.size - size);
			parent.children.splice(parent.children.indexOf(target) + (isBefore ? 0 : 1), 0, group);
			return;
		}
		const element = this.elements.get(target);
		const split = { type: "split", direction: direction, size: target.size, children: isBefore ? [group, target] : [target, group] };
		if (parent) {
			parent.children[parent.children.indexOf(target)] = split;
		} else {
			this.layout = split;
		}
		target.size = Math.max(SMALLEST, (direction === "row" ? element.offsetWidth : element.offsetHeight) - size);
	}

	// Places are { group, index } for a tab, or { target, side, size } for a new group
	move(id, place) {
		this.measure();
		// Take it out after finding where it goes, as the index counts it
		if (place.group) {
			const from = place.group.panels.indexOf(id);
			this.remove(id);
			place.group.panels.splice(place.index - (from >= 0 && from < place.index ? 1 : 0), 0, id);
			place.group.active = id;
		} else {
			this.remove(id);
			this.insertBeside(place.target, place.side, { type: "tabs", panels: [id], active: id }, place.size);
		}
		this.finishChange();
	}

	close(id) {
		if (id === this.main) return;
		this.measure();
		this.remove(id);
		this.finishChange();
	}

	open(id) {
		const group = this.findGroup(id);
		if (group) {
			group.active = id;
			this.finishChange();
			return;
		}
		this.move(id, this.findUsualPlace(id) || { target: this.layout, side: this.panels[id].side, size: NEW_SIZE.row });
	}

	// Where a closed panel goes to match the default layout, or null if nothing it's beside there is open. That's a tab next to the panels it shares
	// a group with, or else above or below its neighbours, wherever those are now
	findUsualPlace(id) {
		const usual = this.getGroups(this.defaultLayout).find((group) => group.panels.includes(id));
		if (!usual) return null;
		// Closest first, and those before it come before those after it
		const getNearby = (list, item) => {
			const index = list.indexOf(item);
			return [...list.slice(0, index).reverse().map((other) => ({ other, isAfter: true })), ...list.slice(index + 1).map((other) => ({ other, isAfter: false }))];
		};
		for (const { other, isAfter } of getNearby(usual.panels, id)) {
			const group = this.findGroup(other);
			if (group) return { group: group, index: group.panels.indexOf(other) + (isAfter ? 1 : 0) };
		}
		const parent = this.findParent(usual, this.defaultLayout);
		if (!parent || parent === this.defaultLayout) return null; // It has a side of the window to itself
		const isRow = parent.direction === "row";
		for (const { other, isAfter } of getNearby(parent.children, usual)) {
			const group = this.getGroups(other).flatMap(({ panels }) => panels).map((panel) => this.findGroup(panel)).find((group) => group && !this.hasMain(group));
			if (!group) continue;
			const element = this.elements.get(group);
			// The same share as usual, as the window could be any size
			const size = (isRow ? element.offsetWidth : element.offsetHeight) * usual.size / (usual.size + other.size);
			return { target: group, side: isRow ? (isAfter ? "right" : "left") : isAfter ? "bottom" : "top", size: size };
		}
		return null;
	}

	// For the Window menu. Ticks are for whether a panel is open at all, not which tab is in front
	getMenuItems() {
		const ids = Object.keys(this.panels).filter((id) => id !== this.main);
		return [
			...ids.map((id) => ({
				label: this.panels[id].title,
				checked: this.isOpen(id),
				action: () => this.isOpen(id) ? this.close(id) : this.open(id)
			})),
			null,
			{ label: "Reset layout", action: () => this.reset() }
		];
	}

	/* Showing it */

	render() {
		// Moving an element forgets how far it was scrolled
		const scrolled = Object.values(this.panels).flatMap(({ element }) => [element, ...element.querySelectorAll("*")])
			.filter((element) => element.scrollTop > 0).map((element) => [element, element.scrollTop]);
		this.elements.clear();
		this.parked.append(...Object.values(this.panels).map((panel) => panel.element));
		this.container.replaceChildren(this.build(this.layout));
		for (const [element, top] of scrolled) {
			element.scrollTop = top;
		}
		this.onRender();
	}

	build(node) {
		const element = node.type === "tabs" ? this.buildGroup(node) : this.buildSplit(node);
		this.elements.set(node, element);
		return element;
	}

	buildSplit(node) {
		const element = document.createElement("div");
		element.className = `split ${node.direction}`;
		node.children.forEach((child, i) => {
			if (i > 0) element.append(this.buildDivider(node, i));
			element.append(this.build(child));
		});
		this.applySizes(node);
		return element;
	}

	applySizes(node) {
		const main = node.children.find((child) => this.hasMain(child));
		for (const child of node.children) {
			// Without the main panel, everything shares the space in proportion
			this.elements.get(child).style.minWidth = child === main && node.direction === "row" ? `${NARROWEST_MAIN}px` : "";
			this.elements.get(child).style.flex = child === main ? "1 1 0" : main ? `0 1 ${child.size}px` : `${child.size} 1 0`;
		}
	}

	buildDivider(node, index) {
		const divider = document.createElement("div");
		divider.className = "divider";
		const isRow = node.direction === "row";
		const [before, after] = [node.children[index - 1], node.children[index]];
		const getSmallest = (child) => isRow && this.hasMain(child) ? NARROWEST_MAIN : SMALLEST;
		let drag = null;
		divider.addEventListener("pointerdown", (e) => {
			if (e.button !== 0) return;
			divider.setPointerCapture(e.pointerId);
			this.measure();
			drag = { from: isRow ? e.clientX : e.clientY, before: before.size, after: after.size };
		});
		divider.addEventListener("pointermove", (e) => {
			if (!drag) return;
			const wanted = (isRow ? e.clientX : e.clientY) - drag.from;
			const moved = Math.max(Math.min(0, getSmallest(before) - drag.before), Math.min(Math.max(0, drag.after - getSmallest(after)), wanted));
			before.size = drag.before + moved;
			after.size = drag.after - moved;
			this.applySizes(node);
		});
		for (const name of ["pointerup", "pointercancel"]) {
			divider.addEventListener(name, () => {
				if (drag) this.save();
				drag = null;
			});
		}
		return divider;
	}

	buildGroup(node) {
		const element = document.createElement("section");
		element.className = "dock";
		const tabs = document.createElement("div");
		tabs.className = "tabs";
		tabs.setAttribute("role", "tablist");
		tabs.append(...node.panels.map((id) => this.buildTab(node, id)));
		const body = document.createElement("div");
		body.className = "dockBody";
		body.append(this.panels[node.active].element);
		element.append(tabs, body);
		return element;
	}

	buildTab(node, id) {
		const tab = document.createElement("button");
		tab.className = "tab";
		tab.textContent = this.panels[id].title;
		tab.setAttribute("role", "tab");
		tab.setAttribute("aria-selected", node.active === id);
		tab.addEventListener("click", () => {
			if (node.active !== id) this.open(id);
		});
		tab.addEventListener("contextmenu", (e) => {
			e.preventDefault();
			e.stopPropagation();
			showMenu(e.clientX, e.clientY, [
				{ label: `Close ${this.panels[id].title}`, disabled: id === this.main, action: () => this.close(id) },
				null,
				{ label: "Reset layout", action: () => this.reset() }
			]);
		});
		this.addTabDragging(tab, id);
		return tab;
	}

	/* Dragging panels */

	addTabDragging(tab, id) {
		let start = null;
		let place = null;
		let isDragging = false;
		const finish = () => {
			start = null;
			isDragging = false;
			this.indicator.remove();
			tab.classList.remove("dragging");
			window.removeEventListener("keydown", cancel, true);
		};
		const cancel = function(e) {
			if (e.key !== "Escape") return;
			e.stopPropagation();
			finish();
		};
		tab.addEventListener("pointerdown", function(e) {
			if (e.button !== 0) return;
			start = { x: e.clientX, y: e.clientY };
			tab.setPointerCapture(e.pointerId); // Now, as a fast mouse could leave before it counts as dragging
		});
		tab.addEventListener("pointermove", (e) => {
			if (!start) return;
			if (!isDragging) {
				if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < DRAG_START) return;
				isDragging = true;
				place = null;
				tab.classList.add("dragging");
				document.body.append(this.indicator);
				window.addEventListener("keydown", cancel, true);
			}
			place = this.findPlace(e.clientX, e.clientY, id);
			this.indicator.hidden = !place;
			if (place) {
				const { left, top, width, height } = place.box;
				Object.assign(this.indicator.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
			}
		});
		tab.addEventListener("pointerup", () => {
			const target = isDragging ? place : null;
			finish();
			if (target) this.move(id, target);
		});
		tab.addEventListener("pointercancel", finish);
	}

	// Where a panel would go if it was dropped here, or null if nothing would change
	findPlace(x, y, id) {
		const whole = this.container.getBoundingClientRect();
		if (x < whole.left || x > whole.right || y < whole.top || y > whole.bottom) return null;
		const getSide = function(box, size) {
			const distances = { left: x - box.left, right: box.right - x, top: y - box.top, bottom: box.bottom - y };
			const side = Object.keys(distances).reduce((best, name) => distances[name] / size[name] < distances[best] / size[best] ? name : best);
			return distances[side] < size[side] ? side : null;
		};
		const getBox = function(box, side, size) {
			return {
				left: side === "right" ? box.right - size : box.left,
				top: side === "bottom" ? box.bottom - size : box.top,
				width: side === "left" || side === "right" ? size : box.width,
				height: side === "top" || side === "bottom" ? size : box.height
			};
		};
		const isOnly = this.getGroups().length === 1 && this.layout.panels.length === 1;
		// The top is left out, as tabs are there
		const outer = getSide(whole, { left: WINDOW_EDGE, right: WINDOW_EDGE, top: 0, bottom: WINDOW_EDGE });
		if (outer && !isOnly) {
			const size = Math.min(NEW_SIZE[outer === "bottom" ? "column" : "row"], (outer === "bottom" ? whole.height : whole.width) / 2);
			return { target: this.layout, side: outer, size: size, box: getBox(whole, outer, size) };
		}

		const group = this.getGroups().find((node) => {
			const box = this.elements.get(node).getBoundingClientRect();
			return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
		});
		if (!group) return null;
		const element = this.elements.get(group);
		const isAlone = group.panels.length === 1 && group.panels[0] === id;
		const strip = element.firstChild.getBoundingClientRect();
		if (y <= strip.bottom) {
			const tabs = [...element.firstChild.children].map((tab) => tab.getBoundingClientRect());
			const index = tabs.filter((tab) => x > tab.left + tab.width / 2).length;
			const from = group.panels.indexOf(id);
			if (from >= 0 && (index === from || index === from + 1)) return null;
			const left = index < tabs.length ? tabs[index].left : tabs[tabs.length - 1].right;
			return { group: group, index: index, box: { left: left - 1, top: strip.top, width: 3, height: strip.height } };
		}
		if (isAlone) return null;
		const box = element.lastChild.getBoundingClientRect();
		const side = getSide(box, { left: box.width * EDGE, right: box.width * EDGE, top: box.height * EDGE, bottom: box.height * EDGE });
		if (!side) return group.panels.includes(id) ? null : { group: group, index: group.panels.length, box: box };
		const direction = side === "left" || side === "right" ? "row" : "column";
		const half = (direction === "row" ? box.width : box.height) / 2;
		// The main panel keeps most of its space
		const size = group.panels.includes(this.main) && id !== this.main ? Math.min(half, NEW_SIZE[direction]) : half;
		return { target: group, side: side, size: size, box: getBox(box, side, size) };
	}
}
