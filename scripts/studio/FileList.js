import { uiBounds, uiX, uiY } from "./UiScale.js";
import { mouseMatches } from "./MouseBindings.js";
// The list of everything which is loaded: sessions, the audio and transcripts they can all use, and folders of them.
// Files which are grouped are one row, which opens to show them.
// Dragging reorders them unless they're sorted by a column, and puts files in folders or takes them out. Everything except sessions and folders can also be dragged to the timeline

import { COLUMNS, getCellText } from "./FileColumns.js";
import { createNameBox, getPicture, isTyping } from "./Page.js";

const DRAG_START = 3; // Pixels before a click becomes a drag
const NARROWEST = 32; // How far columns can be resized, in pixels
const NARROWEST_NAME = 60;
const COLUMN_GAP = 8; // The style sheet uses the same numbers for these
const ROW_PADDING = 24;

export class FileList {
	// The header is where the names of the columns go, which are from FileColumns.js.
	// "getEntries" returns { id, name, fileName, type, contents, details, isMissing, isUnsaved, isShown, isOpen, depth, kind } for each row,
	// and whatever else the columns show. Rows with "isDownloading" have a bar for their "progress", from 0 to 1, or null if it isn't known.
	// Those with "isDecoding" have a spinner.
	// IDs are text. The type is "session", "file", "fileGroup" for files which are grouped, "groupFile" for a file inside one, or "folder".
	// The kind is "audio", "transcript" or "video", for the picture. Only rows which can open have "isOpen", and an arrow instead of a picture, and the depth is how many
	// rows it's inside. Those in a folder have its ID as their "folder". The details are for the tooltip, and so is the file name, which has its extension.
	// The actions are { open(ids), toggle(id), rename(id, name), startDrag(ids), endDrag(), move(ids, index, folder) }. The index is which row they go before,
	// or null for the end, and the folder is which one they go in, or null
	constructor(list, header, columns, getEntries, actions) {
		this.list = list;
		this.header = header;
		this.columns = columns;
		this.getEntries = getEntries;
		this.actions = actions;
		this.entries = [];
		this.selection = new Set(); // IDs
		this.anchor = null; // Where Shift selects from
		this.press = null;
		this.resize = null; // While a column is being resized
		this.dragged = null; // IDs, while they're being dragged
		this.drop = null; // Where they would go, as { index, folder }
		this.isRenaming = false;
		this.lastId = null; // The last one pressed, or reached with the keyboard
		this.box = document.createElement("li");
		this.box.className = "box";
		this.box.setAttribute("role", "presentation");
		this.addMouse();
		this.addReordering();
		this.addKeyboard();
		// They only fit side by side in a wide panel, so the header follows the rows
		list.addEventListener("scroll", () => {
			header.scrollLeft = list.scrollLeft;
		});
		header.addEventListener("scroll", () => {
			list.scrollLeft = header.scrollLeft; // Tab can scroll to a button
			header.scrollLeft = list.scrollLeft; // It might not reach as far
		});
		// Leaves room for the scrollbar below it. Reserving it with scrollbar-gutter stopped Chrome scrolling the header all the way, so the rows ended up left of it
		new ResizeObserver(() => {
			header.style.setProperty("--scrollbar", `${list.offsetWidth - list.clientWidth}px`);
		}).observe(list);
		columns.onChange(() => {
			this.showHeader();
			this.update();
		});
		this.showHeader();
	}

	get items() {
		return [...this.list.querySelectorAll("[role=option]")];
	}

	getId(element) {
		const item = element.closest("[role=option]");
		return item ? item.dataset.id : null;
	}

	isFolder(id) {
		return this.entries.some((entry) => entry.id === id && entry.type === "folder");
	}

	showHeader() {
		const { shown, sort } = this.columns;
		const focused = this.header.contains(document.activeElement) ? document.activeElement.dataset.id : null;
		this.showWidths(shown.map(({ width }) => width));
		this.header.replaceChildren(...shown.map(({ id, label }) => {
			const button = document.createElement("button");
			const direction = sort && sort.id === id ? (sort.isDown ? "descending" : "ascending") : null;
			button.dataset.id = id;
			button.className = direction || "";
			button.textContent = label;
			button.title = `Sort by ${label.toLowerCase()}`;
			button.setAttribute("aria-label", direction ? `${button.title}, ${direction}` : button.title);
			button.addEventListener("click", () => this.columns.sortBy(id));
			return button;
		}), ...shown.slice(1).map((column, i) => this.createEdge(i)));
		const button = [...this.header.children].find((button) => button.dataset.id === focused);
		if (button) button.focus();
	}

	/* Resizing columns. The name fills whatever room is left. While an edge is dragged the last column does instead, so
	   everything before the edge stays still and the edge follows the mouse */

	showWidths(widths, filler = 0) {
		const style = this.header.parentElement.style;
		const last = widths.length - 1;
		// The last can be wide from filling the room, which it gives back if the panel gets narrower
		const smallest = widths.map((width, i) => i === last ? Math.min(width, COLUMNS.find(({ id }) => id === this.columns.shown[i].id).width) : width);
		style.setProperty("--columns", widths.map((width, i) => `minmax(${smallest[i]}px, ${i === filler ? "1fr" : `${width}px`})`).join(" "));
		style.setProperty("--columns-width", `${this.getTotal(smallest)}px`);
	}

	getTotal(widths) {
		return widths.reduce((total, width) => total + width + COLUMN_GAP, ROW_PADDING - COLUMN_GAP);
	}

	// What's on screen, including the room the filler has
	measureWidths() {
		return getComputedStyle(this.header).gridTemplateColumns.split(" ").map(parseFloat);
	}

	fits(widths) {
		return this.getTotal(widths) <= this.list.clientWidth + 0.5;
	}

	// Between a column and the next. The last has nothing after it, so it only changes along with the one before
	createEdge(index) {
		const edge = document.createElement("span");
		edge.className = "edge";
		edge.style.gridColumn = `${index + 1} / ${index + 2}`;
		edge.title = "Drag to resize, double click to fit";
		edge.addEventListener("pointerdown", (e) => {
			if (e.button !== 0) return;
			e.preventDefault();
			edge.setPointerCapture(e.pointerId);
			this.resize = { index, x: uiX(e), widths: this.measureWidths(), moved: false };
		});
		edge.addEventListener("pointermove", (e) => {
			if (!this.resize) return;
			if (!this.resize.moved && Math.abs(uiX(e) - this.resize.x) < DRAG_START) return;
			this.resize.moved = true;
			this.resizeTo(uiX(e) - this.resize.x);
		});
		edge.addEventListener("pointerup", () => this.finishResize());
		edge.addEventListener("pointercancel", () => this.cancelResize());
		edge.addEventListener("dblclick", () => this.fitColumn(index));
		return edge;
	}

	resizeTo(distance) {
		const { index, widths: before } = this.resize;
		const last = before.length - 1;
		const widths = [...before];
		if (this.fits(before)) {
			// The room comes from the last one, so nothing is pushed off the side
			widths[last] = Math.min(before[last], NARROWEST);
			distance = Math.min(distance, before[last] - widths[last]);
		}
		widths[index] = Math.max(index === 0 ? NARROWEST_NAME : NARROWEST, before[index] + distance);
		this.showWidths(widths, last);
	}

	finishResize() {
		const resize = this.resize;
		this.resize = null;
		if (resize && resize.moved) this.keepWidths();
	}

	// Keeps what's on screen. If there's room for everything, the name can still shrink as usual when the panel does
	keepWidths() {
		const widths = this.measureWidths();
		const [name] = COLUMNS;
		if (this.fits(widths)) widths[0] = Math.min(name.width, widths[0]);
		this.columns.setWidths(Object.fromEntries(this.columns.shown.map(({ id }, i) => [id, Math.floor(widths[i])])));
	}

	cancelResize() {
		if (!this.resize) return;
		this.resize = null;
		this.showWidths(this.columns.shown.map(({ width }) => width));
	}

	// Makes a column just wide enough for its longest text, or as wide as there's room for
	fitColumn(index) {
		const range = document.createRange();
		const measure = (element) => {
			range.selectNodeContents(element);
			return uiBounds(range); // Includes any text which is cut off
		};
		const button = this.header.children[index];
		let width = measure(button).width + (button.className ? 15 : 0); // The arrow for sorting
		for (const { children: cells } of this.items) {
			const text = measure(index === 0 ? cells[0].querySelector(".name") : cells[index]);
			if (text.width > 0) width = Math.max(width, text.right - uiBounds(cells[index]).left);
		}
		width = Math.max(index === 0 ? NARROWEST_NAME : NARROWEST, Math.ceil(width) + 1);
		const widths = this.measureWidths();
		if (index > 0) {
			if (this.fits(widths)) width = Math.min(width, Math.floor(widths[index] + widths[0] - this.columns.shown[0].width));
			this.columns.setWidths({ [this.columns.shown[index].id]: width });
			return;
		}
		this.resize = { index, widths };
		this.resizeTo(width - widths[0]);
		this.resize = null;
		this.keepWidths();
	}

	update() {
		if (this.dragged || this.isRenaming) return; // Sorting could rebuild the list, which would interrupt these. It updates afterwards
		this.entries = this.getEntries();
		const [, ...cells] = this.columns.shown;
		this.rebuild();
		this.items.forEach((item, i) => {
			const { name, fileName, contents, details, isUnsaved, isShown, isMissing, isOpen, isDownloading = false, progress, isDecoding = false } = this.entries[i];
			if (isOpen !== undefined) item.setAttribute("aria-expanded", isOpen);
			item.classList.toggle("missing", isMissing);
			item.classList.toggle("unsaved", isUnsaved);
			item.classList.toggle("shown", isShown);
			item.classList.toggle("open", Boolean(isOpen));
			item.classList.toggle("downloading", isDownloading);
			item.classList.toggle("unknown", isDownloading && progress === null);
			item.classList.toggle("decoding", isDecoding);
			item.style.setProperty("--progress", isDownloading ? progress ?? 1 : 0);
			item.title = [fileName || name, contents, details].filter(Boolean).join("\n");
			cells.forEach((column, j) => {
				item.children[j + 1].textContent = getCellText(column, this.entries[i]);
			});
		});
	}

	rebuild() {
		const count = this.columns.shown.length;
		const key = JSON.stringify([count, this.entries.map(({ id, name, type, isOpen }) => [id, name, type, isOpen !== undefined])]);
		// Rebuilding the list would interrupt dragging from it, so only do it when it's different
		if (key === this.shownKey) return;
		this.shownKey = key;
		this.list.replaceChildren(...this.entries.map(function({ id, name, type, isOpen, depth = 0, kind }) {
			const item = document.createElement("li");
			item.id = `file-${id}`;
			item.dataset.id = id;
			item.setAttribute("role", "option");
			item.className = type;
			const label = document.createElement("span");
			label.className = "label";
			label.style.paddingLeft = `${depth * 16}px`;
			const picture = document.createElement("span"); // Rows which open have an arrow instead
			picture.className = isOpen === undefined ? `picture ${type === "session" ? "session" : getPicture(kind)}` : "arrow";
			label.append(picture);
			const text = document.createElement("span");
			text.className = "name";
			text.textContent = name;
			label.append(text);
			item.append(label);
			for (let i = 1; i < count; i++) {
				item.append(document.createElement("span")); // The other columns. update() fills these in
			}
			return item;
		}));
		this.select([...this.selection].filter((id) => this.entries.some((entry) => entry.id === id)));
	}

	// Puts a text box where a row's name is
	rename(id) {
		const item = this.items.find((item) => item.dataset.id === id);
		const name = item.querySelector(".name");
		const input = createNameBox(name.textContent, "Name", (text) => {
			this.isRenaming = false;
			input.remove();
			name.hidden = false;
			if (text) this.actions.rename(id, text);
			this.update();
		});
		this.isRenaming = true;
		item.draggable = false; // Or dragging across the text would drag the row
		name.hidden = true;
		name.after(input);
		input.focus();
		input.select();
	}

	select(ids) {
		const before = this.selection;
		this.selection = new Set(ids);
		if (this.selection.size !== before.size || ids.some((id) => !before.has(id))) this.actions.select();
		for (const item of this.items) {
			item.setAttribute("aria-selected", this.selection.has(item.dataset.id));
		}
	}

	selectAll() {
		this.select(this.entries.map((entry) => entry.id));
	}

	// Follows the usual rules: Ctrl adds or removes one, Shift selects everything between
	selectWith(id, extend, toggle) {
		if (extend && this.anchor !== null) {
			const ids = this.entries.map((entry) => entry.id);
			const ends = [Math.max(0, ids.indexOf(this.anchor)), ids.indexOf(id)].sort((a, b) => a - b);
			this.select([...(toggle ? this.selection : []), ...ids.slice(ends[0], ends[1] + 1)]);
			return;
		}
		this.anchor = id;
		if (toggle) {
			const isSelected = this.selection.has(id);
			this.select(isSelected ? [...this.selection].filter((other) => other !== id) : [...this.selection, id]);
		} else {
			this.select([id]);
		}
	}

	addMouse() {
		const list = this.list;
		list.addEventListener("pointerdown", (e) => {
			if (e.button !== 0 || isTyping(e.target)) return;
			const id = this.getId(e.target);
			const wasSelected = this.selection.has(id);
			// Like File Explorer: names and selected files can be dragged, anywhere else begins a box
			const canDrag = id !== null && (wasSelected || Boolean(e.target.closest(".label")));
			if (id !== null) e.target.closest("li").draggable = canDrag;
			const extend = mouseMatches("extendFiles", e);
			const toggle = mouseMatches("toggleFile", e);
			const isAdding = extend || toggle;
			this.isArrow = Boolean(e.target.closest(".arrow"));
			this.press = { id: id, extend, toggle, wasSelected: wasSelected, canBox: !canDrag, moved: false, x: uiX(e), y: uiY(e), startY: this.toListY(uiY(e)), startX: this.toListX(uiX(e)), kept: isAdding ? [...this.selection] : [] };
			if (id === null) {
				if (!isAdding) this.select([]);
			} else if (!wasSelected || extend) {
				this.selectWith(id, extend, toggle);
			}
			if (!canDrag) list.setPointerCapture(e.pointerId);
		});
		list.addEventListener("pointermove", (e) => {
			const press = this.press;
			if (!press || !press.canBox) return;
			press.x = uiX(e);
			press.y = uiY(e);
			if (!press.moved) {
				if (Math.hypot(this.toListX(press.x) - press.startX, this.toListY(press.y) - press.startY) < DRAG_START) return;
				press.moved = true;
				list.append(this.box);
				this.scrollNearEdges();
			}
			this.selectBox();
		});
		list.addEventListener("pointerup", (e) => {
			const press = this.press;
			this.finish();
			// Pressing a selected file might have been the start of dragging them all, so this waits until now
			if (press && press.wasSelected && !press.moved && !press.extend) this.selectWith(press.id, press.extend, press.toggle);
			// Folders and arrows open with one click, unless it was for selecting several things. The rest of a
			// recording only selects it, and double clicking opens it in a tab
			if (press && (this.isFolder(press.id) || this.isArrow) && !press.moved && !press.extend && !press.toggle) this.actions.toggle(press.id);
		});
		list.addEventListener("pointercancel", () => this.finish());
		// Capturing the pointer makes this event come from the list, so it uses where it was pressed instead
		list.addEventListener("dblclick", (e) => {
			if (isTyping(e.target)) return;
			if (this.lastId !== null && !this.isFolder(this.lastId) && !this.isArrow) this.actions.open([this.lastId]);
		});
		list.addEventListener("dragstart", (e) => {
			this.press = null;
			const dragged = this.entries.filter((entry) => this.selection.has(entry.id));
			this.dragged = dragged.map((entry) => entry.id);
			e.dataTransfer.effectAllowed = "copyMove";
			e.dataTransfer.setData("text/plain", dragged.map((entry) => entry.name).join("\n"));
			this.actions.startDrag(this.dragged);
		});
		// Moving them waits until now, because this event would be lost if the list was rebuilt any earlier
		list.addEventListener("dragend", () => {
			const { dragged, drop, isDropped } = this;
			this.dragged = null;
			this.showDrop(null);
			this.actions.endDrag();
			this.update();
			if (isDropped && drop) this.actions.move(dragged, drop.index, drop.folder);
		});
	}

	addReordering() {
		const list = this.list;
		list.addEventListener("dragover", (e) => {
			if (!this.dragged) return;
			e.preventDefault();
			const drop = this.findDrop(e);
			e.dataTransfer.dropEffect = drop ? "move" : "none";
			this.showDrop(drop);
		});
		list.addEventListener("dragleave", (e) => {
			if (!list.contains(e.relatedTarget)) this.showDrop(null);
		});
		list.addEventListener("drop", (e) => {
			if (!this.dragged) return;
			e.preventDefault();
			this.drop = this.findDrop(e);
			this.isDropped = true;
		});
	}

	// Where the dragged rows would go, or null if they can't go there. The middle of a folder puts them in it, and so does anywhere between the
	// rows inside. Rows which are sorted by a column can only change folder
	findDrop(e) {
		const y = this.toListY(uiY(e));
		const items = this.items;
		const row = items.findIndex((item) => item.offsetTop <= y && y < item.offsetTop + item.offsetHeight);
		const entry = this.entries[row];
		const canGoInside = this.entries.some(({ id, type }) => ["file", "fileGroup"].includes(type) && this.dragged.includes(id));
		const isSorted = Boolean(this.columns.sort);
		if (entry && canGoInside) {
			const part = (y - items[row].offsetTop) / items[row].offsetHeight;
			if (entry.type === "folder" && (isSorted || (part > 0.25 && part < 0.75))) return { index: null, folder: entry.id };
			if (entry.type === "folder" && part >= 0.75 && entry.isOpen) return { index: row + 1, folder: entry.id };
			if (isSorted && entry.folder) return { index: null, folder: entry.folder };
		}
		if (isSorted) return null;
		// How many rows have their middle above the mouse
		const index = items.filter((item) => item.offsetTop + item.offsetHeight / 2 < y).length;
		return { index: index, folder: entry && canGoInside && entry.folder || null };
	}

	// Draws a line where they would go, and highlights the folder they would be in
	showDrop(drop) {
		this.drop = drop;
		this.isDropped = false;
		const index = drop && drop.index;
		const items = this.items;
		items.forEach(function(item, i) {
			item.classList.toggle("dropInside", Boolean(drop) && drop.folder === item.dataset.id);
			item.classList.toggle("dropBefore", i === index);
			item.classList.toggle("dropAfter", i === items.length - 1 && index === items.length);
		});
	}

	toListX(x) {
		return x - uiBounds(this.list).left + this.list.scrollLeft;
	}

	toListY(y) {
		return y - uiBounds(this.list).top + this.list.scrollTop;
	}

	selectBox() {
		const press = this.press;
		// The box itself can't make the list longer or wider
		const last = this.items[this.items.length - 1];
		const limitX = (x) => Math.max(0, Math.min(Math.max(this.list.clientWidth, last ? last.offsetWidth : 0), x));
		const lowest = Math.max(this.list.clientHeight, last ? last.offsetTop + last.offsetHeight : 0);
		const [left, right] = [limitX(press.startX), limitX(this.toListX(press.x))].sort((a, b) => a - b);
		const [top, bottom] = [press.startY, Math.max(0, Math.min(lowest, this.toListY(press.y)))].sort((a, b) => a - b);
		Object.assign(this.box.style, { left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px` });
		const inside = this.items.filter((item) => item.offsetTop < bottom && item.offsetTop + item.offsetHeight > top);
		this.select([...press.kept, ...inside.map((item) => item.dataset.id)]);
	}

	scrollNearEdges() {
		requestAnimationFrame(() => {
			if (!this.press || !this.press.moved) return;
			const bounds = uiBounds(this.list);
			const past = Math.max(0, this.press.y - bounds.bottom) + Math.min(0, this.press.y - bounds.top);
			if (past !== 0) {
				this.list.scrollTop += past * 0.2;
				this.selectBox();
			}
			this.scrollNearEdges();
		});
	}

	finish() {
		this.press = null;
		this.box.remove();
	}

	// Escape puts the selection back
	cancel() {
		this.cancelResize();
		if (this.press && this.press.moved) this.select(this.press.kept);
		this.finish();
	}

	addKeyboard() {
		this.list.addEventListener("keydown", (e) => {
			if (isTyping(e.target)) return;
			const ids = this.entries.map((entry) => entry.id);
			if (ids.length === 0) return;
			if (e.key === "Enter") {
				this.actions.open(ids.filter((id) => this.selection.has(id)));
			} else if (["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) {
				const from = ids.indexOf(this.lastId);
				const index = { ArrowUp: from - 1, ArrowDown: from + 1, Home: 0, End: ids.length - 1 }[e.key];
				const id = ids[Math.max(0, Math.min(ids.length - 1, index))];
				this.selectWith(id, e.shiftKey, false);
				this.lastId = id;
				document.getElementById(`file-${id}`).scrollIntoView({ block: "nearest" });
				this.list.setAttribute("aria-activedescendant", `file-${id}`);
			} else {
				return;
			}
			e.preventDefault();
			e.stopPropagation();
		});
		this.list.addEventListener("pointerdown", (e) => {
			this.lastId = this.getId(e.target);
		});
	}
}
