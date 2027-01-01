// The row of open sessions and recordings. They can be dragged to reorder them

import { createNameBox, getElement } from "./Page.js";

const DRAG_START = 4; // Pixels before a click becomes a drag

export class ProjectTabs {
	// The actions are { show(tab), close(tab), rename(tab, name), move(tab, index), finishMove(tab, startIndex) }. Closing only hides it, as everything stays in the Files panel.
	// Tabs with "files" are recordings or single files, which can't be renamed
	constructor(list, actions) {
		this.list = list;
		this.actions = actions;
		this.holders = new Map(); // From tabs to their elements, kept between updates so they don't lose the focus
		this.drag = null;
		this.addScrolling();
		this.addDragging();
	}

	// Scroll the row without changing which session is playing. Measure against the entire strip
	// so the arrows don't keep themselves visible once the tabs fit again.
	addScrolling() {
		const strip = getElement("tabStrip");
		const scroll = getElement("tabScroll");
		const left = getElement("scrollTabsLeft");
		const right = getElement("scrollTabsRight");
		const updateButtons = () => {
			left.disabled = scroll.scrollLeft <= 0;
			right.disabled = scroll.scrollLeft + scroll.clientWidth >= scroll.scrollWidth - 1;
		};
		let previousWidth = 0;
		const observer = new ResizeObserver(() => {
			const width = strip.clientWidth;
			const fits = this.list.offsetWidth <= width;
			const reveal = !fits && (left.hidden || width < previousWidth);
			previousWidth = width;
			left.hidden = right.hidden = fits;
			if (reveal) this.holders.get(this.active)?.scrollIntoView({ block: "nearest", inline: "nearest" });
			updateButtons();
		});
		observer.observe(strip);
		observer.observe(this.list);
		scroll.addEventListener("scroll", updateButtons);
		for (const button of [left, right]) {
			button.addEventListener("click", () => {
				const step = Math.max(1, Math.round(scroll.clientWidth * 0.8));
				scroll.scrollBy({ left: button === left ? -step : step, behavior: "smooth" });
			});
		}
		strip.addEventListener("wheel", (e) => {
			if (e.ctrlKey || left.hidden || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
			e.preventDefault();
			const unit = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 28 : e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? scroll.clientWidth : 1;
			scroll.scrollLeft += e.deltaY * unit;
		}, { passive: false });
	}

	addDragging() {
		this.list.addEventListener("pointerdown", (e) => {
			if (e.button !== 0 || !e.target.closest(".projectTab")) return;
			const tab = this.find(e.target);
			this.drag = { tab: tab, x: e.clientX, startIndex: 0, moved: false };
		});
		// These are on the window for the same reasons as in TrackHeaders.js
		window.addEventListener("pointermove", (e) => {
			const drag = this.drag;
			if (!drag) return;
			if (!drag.moved) {
				if (Math.abs(e.clientX - drag.x) < DRAG_START) return;
				drag.moved = true;
				drag.startIndex = this.getOrder().indexOf(drag.tab);
				this.list.setPointerCapture(e.pointerId);
				this.list.classList.add("dragging");
				this.actions.show(drag.tab);
			}
			const order = this.getOrder();
			if (!order.includes(drag.tab)) return this.finishDrag(); // It was closed
			// It goes after every tab whose middle is to the left of the mouse
			const index = order.filter((tab) => {
				const box = this.holders.get(tab).getBoundingClientRect();
				return tab !== drag.tab && box.left + box.width / 2 < e.clientX;
			}).length;
			if (index !== order.indexOf(drag.tab)) this.actions.move(drag.tab, index);
			this.holders.get(drag.tab).scrollIntoView({ block: "nearest", inline: "nearest" });
		});
		window.addEventListener("pointerup", () => {
			const drag = this.drag;
			this.finishDrag();
			if (drag && drag.moved && this.holders.has(drag.tab)) this.actions.finishMove(drag.tab, drag.startIndex);
		});
		window.addEventListener("pointercancel", () => this.cancel());
	}

	// The tabs from left to right
	getOrder() {
		const holders = [...this.list.children];
		return [...this.holders.keys()].sort((a, b) => holders.indexOf(this.holders.get(a)) - holders.indexOf(this.holders.get(b)));
	}

	finishDrag() {
		this.drag = null;
		this.list.classList.remove("dragging");
	}

	cancel() {
		const drag = this.drag;
		this.finishDrag();
		if (drag && drag.moved && this.holders.has(drag.tab)) this.actions.move(drag.tab, drag.startIndex);
	}

	// Each button has a holder, as the text box for renaming can't go inside a button
	create(tab) {
		const holder = document.createElement("div");
		holder.className = "projectHolder";
		holder.setAttribute("role", "presentation");
		const button = document.createElement("button");
		button.className = "projectTab";
		button.setAttribute("role", "tab");
		const name = document.createElement("span");
		name.className = "name";
		if (tab.files) {
			button.append(document.createElement("span")); // Its picture, which update() chooses
		}
		button.append(name);
		// Keep the focus where it was, so Space still plays afterwards. This also stops the middle button scrolling
		holder.addEventListener("mousedown", (e) => {
			if (!e.target.matches("input")) e.preventDefault();
		});
		button.addEventListener("click", () => this.actions.show(tab));
		holder.addEventListener("auxclick", (e) => {
			if (e.button === 1) this.actions.close(tab);
		});
		button.addEventListener("dblclick", () => this.rename(tab));
		const close = document.createElement("button");
		close.className = "icon";
		close.title = "Close";
		close.setAttribute("aria-label", "Close");
		close.innerHTML = `<span class="picture close"></span>`;
		close.addEventListener("click", () => this.actions.close(tab));
		holder.append(button, close);
		return holder;
	}

	rename(tab) {
		const holder = this.holders.get(tab);
		const button = holder.firstChild;
		if (button.hidden) return;
		const input = createNameBox(button.querySelector(".name").textContent, "Name", (name) => {
			button.hidden = false;
			input.remove();
			if (name) this.actions.rename(tab, name);
		});
		input.style.width = `${Math.max(150, button.offsetWidth)}px`;
		button.hidden = true;
		button.after(input);
		input.focus();
		input.select();
	}

	// Which tab an element belongs to, or undefined
	find(target) {
		return [...this.holders.keys()].find((tab) => this.holders.get(tab).contains(target));
	}

	// Takes a function which describes a tab, as { name, isUnsaved, picture }. The picture is only for recordings
	update(tabs, active, describe) {
		for (const [tab, holder] of this.holders) {
			if (tabs.includes(tab)) continue;
			holder.remove();
			this.holders.delete(tab);
		}
		tabs.forEach((tab, i) => {
			if (!this.holders.has(tab)) this.holders.set(tab, this.create(tab));
			const holder = this.holders.get(tab);
			if (this.list.children[i] !== holder) this.list.insertBefore(holder, this.list.children[i] || null);
			const button = holder.firstChild;
			const { name, isUnsaved, picture } = describe(tab);
			button.querySelector(".name").textContent = name;
			if (tab.files) button.firstChild.className = `picture ${picture}`;
			button.title = isUnsaved ? `${name} (unsaved)` : name;
			button.classList.toggle("unsaved", isUnsaved);
			button.setAttribute("aria-selected", tab === active);
			holder.classList.toggle("shown", tab === active);
		});
		if (this.active !== active && this.holders.has(active)) this.holders.get(active).scrollIntoView({ block: "nearest", inline: "nearest" });
		this.active = active;
	}
}
