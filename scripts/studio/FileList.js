// The list of everything which is loaded: sessions, the audio they can all use, and folders of recordings from presets.
// Dragging reorders them, and audio can also be dragged to the timeline

const DRAG_START = 3; // Pixels before a click becomes a drag

export class FileList {
	// "getEntries" returns { id, name, type, contents, details, isMissing, clips, isUnsaved, isShown, isOpen } for each row.
	// IDs are text. The type is "session", "audio", "folder", or "part" for what's inside a folder. The details are for the tooltip.
	// The actions are { open(ids), toggle(id), startDrag(ids), endDrag(), move(ids, index) }. The index is which row they go before
	constructor(list, getEntries, actions) {
		this.list = list;
		this.getEntries = getEntries;
		this.actions = actions;
		this.entries = [];
		this.selection = new Set(); // IDs
		this.anchor = null; // Where Shift selects from
		this.press = null;
		this.dragged = null; // IDs, while they're being dragged
		this.dropIndex = null;
		this.lastId = null; // The last one pressed, or reached with the keyboard
		this.box = document.createElement("li");
		this.box.className = "box";
		this.box.setAttribute("role", "presentation");
		this.addMouse();
		this.addReordering();
		this.addKeyboard();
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

	update() {
		this.entries = this.getEntries();
		this.rebuild();
		this.items.forEach((item, i) => {
			const { name, type, contents, details, isUnsaved, isShown, isMissing, isOpen, clips } = this.entries[i];
			item.classList.toggle("missing", isMissing);
			item.classList.toggle("unsaved", isUnsaved);
			item.classList.toggle("shown", isShown);
			item.classList.toggle("open", Boolean(isOpen));
			item.title = details ? `${name}\n${details}` : name;
			if (type !== "session") item.children[1].textContent = contents;
			item.lastChild.textContent = clips || "";
		});
	}

	rebuild() {
		const key = JSON.stringify(this.entries.map(({ id, name, type }) => [id, name, type]));
		// Rebuilding the list would interrupt dragging from it, so only do it when it's different
		if (key === this.shownKey) return;
		this.shownKey = key;
		this.list.replaceChildren(...this.entries.map(function({ id, name, type }) {
			const item = document.createElement("li");
			item.id = `file-${id}`;
			item.dataset.id = id;
			item.setAttribute("role", "option");
			item.className = type;
			const label = document.createElement("span");
			label.className = "label";
			const picture = document.createElement("span");
			picture.className = type === "folder" ? "arrow" : `picture ${type === "session" ? "session" : "waveform"}`;
			label.append(picture);
			const text = document.createElement("span");
			text.className = "name";
			text.textContent = name;
			label.append(text);
			item.append(label);
			if (type === "session") {
				label.classList.add("wide"); // There's nothing to say about them, so there's more room for the name
			} else {
				const contents = document.createElement("span");
				contents.className = "contents";
				item.append(contents);
			}
			item.append(document.createElement("span")); // How many clips there are. update() fills these in
			return item;
		}));
		this.select([...this.selection].filter((id) => this.entries.some((entry) => entry.id === id)));
	}

	select(ids) {
		this.selection = new Set(ids);
		for (const item of this.items) {
			item.setAttribute("aria-selected", this.selection.has(item.dataset.id));
		}
	}

	selectAll() {
		this.select(this.entries.map((entry) => entry.id));
	}

	// Follows the usual rules: Ctrl adds or removes one, Shift selects everything between
	selectWith(id, e) {
		if (e.shiftKey && this.anchor !== null) {
			const ids = this.entries.map((entry) => entry.id);
			const ends = [Math.max(0, ids.indexOf(this.anchor)), ids.indexOf(id)].sort((a, b) => a - b);
			this.select([...(e.ctrlKey || e.metaKey ? this.selection : []), ...ids.slice(ends[0], ends[1] + 1)]);
			return;
		}
		this.anchor = id;
		if (e.ctrlKey || e.metaKey) {
			const isSelected = this.selection.has(id);
			this.select(isSelected ? [...this.selection].filter((other) => other !== id) : [...this.selection, id]);
		} else {
			this.select([id]);
		}
	}

	addMouse() {
		const list = this.list;
		list.addEventListener("pointerdown", (e) => {
			if (e.button !== 0) return;
			const id = this.getId(e.target);
			const wasSelected = this.selection.has(id);
			// Like File Explorer: names and selected files can be dragged, anywhere else begins a box
			const canDrag = id !== null && (wasSelected || Boolean(e.target.closest(".label")));
			if (id !== null) e.target.closest("li").draggable = canDrag;
			const isAdding = e.shiftKey || e.ctrlKey || e.metaKey;
			this.press = { id: id, wasSelected: wasSelected, canBox: !canDrag, moved: false, x: e.clientX, y: e.clientY, startY: this.toListY(e.clientY), startX: e.clientX, kept: isAdding ? [...this.selection] : [] };
			if (id === null) {
				if (!isAdding) this.select([]);
			} else if (!wasSelected || e.shiftKey) {
				this.selectWith(id, e);
			}
			if (!canDrag) list.setPointerCapture(e.pointerId);
		});
		list.addEventListener("pointermove", (e) => {
			const press = this.press;
			if (!press || !press.canBox) return;
			press.x = e.clientX;
			press.y = e.clientY;
			if (!press.moved) {
				if (Math.hypot(press.x - press.startX, this.toListY(press.y) - press.startY) < DRAG_START) return;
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
			if (press && press.wasSelected && !press.moved && !e.shiftKey) this.selectWith(press.id, e);
			// Folders open with one click, unless it was for selecting several things
			if (press && this.isFolder(press.id) && !press.moved && !e.shiftKey && !e.ctrlKey && !e.metaKey) this.actions.toggle(press.id);
		});
		list.addEventListener("pointercancel", () => this.finish());
		// Capturing the pointer makes this event come from the list, so it uses where it was pressed instead
		list.addEventListener("dblclick", () => {
			if (this.lastId !== null && !this.isFolder(this.lastId)) this.actions.open([this.lastId]);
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
			const { dragged, dropIndex, isDropped } = this;
			this.dragged = null;
			this.showDropIndex(null);
			this.actions.endDrag();
			if (isDropped) this.actions.move(dragged, dropIndex);
		});
	}

	addReordering() {
		const list = this.list;
		list.addEventListener("dragover", (e) => {
			if (!this.dragged) return;
			e.preventDefault();
			e.dataTransfer.dropEffect = "move";
			this.showDropIndex(this.findDropIndex(e));
		});
		list.addEventListener("dragleave", (e) => {
			if (!list.contains(e.relatedTarget)) this.showDropIndex(null);
		});
		list.addEventListener("drop", (e) => {
			if (!this.dragged) return;
			e.preventDefault();
			this.dropIndex = this.findDropIndex(e);
			this.isDropped = true;
		});
	}

	// How many rows have their middle above the mouse
	findDropIndex(e) {
		const y = this.toListY(e.clientY);
		return this.items.filter((item) => item.offsetTop + item.offsetHeight / 2 < y).length;
	}

	// Draws a line where they would go
	showDropIndex(index) {
		this.dropIndex = index;
		this.isDropped = false;
		const items = this.items;
		items.forEach(function(item, i) {
			item.classList.toggle("dropBefore", i === index);
			item.classList.toggle("dropAfter", i === items.length - 1 && index === items.length);
		});
	}

	toListY(y) {
		return y - this.list.getBoundingClientRect().top + this.list.scrollTop;
	}

	selectBox() {
		const press = this.press;
		const bounds = this.list.getBoundingClientRect();
		const limitX = (x) => Math.max(0, Math.min(bounds.width, x - bounds.left));
		// The box itself can't make the list longer
		const last = this.items[this.items.length - 1];
		const lowest = Math.max(this.list.clientHeight, last ? last.offsetTop + last.offsetHeight : 0);
		const [left, right] = [limitX(press.startX), limitX(press.x)].sort((a, b) => a - b);
		const [top, bottom] = [press.startY, Math.max(0, Math.min(lowest, this.toListY(press.y)))].sort((a, b) => a - b);
		Object.assign(this.box.style, { left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px` });
		const inside = this.items.filter((item) => item.offsetTop < bottom && item.offsetTop + item.offsetHeight > top);
		this.select([...press.kept, ...inside.map((item) => item.dataset.id)]);
	}

	scrollNearEdges() {
		requestAnimationFrame(() => {
			if (!this.press || !this.press.moved) return;
			const bounds = this.list.getBoundingClientRect();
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
		if (this.press && this.press.moved) this.select(this.press.kept);
		this.finish();
	}

	addKeyboard() {
		this.list.addEventListener("keydown", (e) => {
			const ids = this.entries.map((entry) => entry.id);
			if (ids.length === 0) return;
			if (e.key === "Enter") {
				this.actions.open(ids.filter((id) => this.selection.has(id)));
			} else if (["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) {
				const from = ids.indexOf(this.lastId);
				const index = { ArrowUp: from - 1, ArrowDown: from + 1, Home: 0, End: ids.length - 1 }[e.key];
				const id = ids[Math.max(0, Math.min(ids.length - 1, index))];
				this.selectWith(id, { shiftKey: e.shiftKey });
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
