// The columns of the Files panel: what they can be, which are shown, and which one sorts the rows. The browser remembers
// the user's choices, not the project

import { formatTime } from "./Time.js";
import { loadSetting, saveSetting } from "./Storage.js";

export function formatSize(bytes) {
	if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
	if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
	return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function describeChannels(channels) {
	return ["", "Mono", "Stereo"][channels] || `${channels} channels`;
}

// "get" returns what to sort a row by, which is null or empty if there's nothing to show. "format" turns that into text.
// The width is in pixels, until the user changes it. The name is always shown, and also has whatever room is left
export const COLUMNS = [
	{ id: "name", label: "Name", width: 120, get: (row) => row.name },
	{ id: "format", label: "Format", width: 88, get: (row) => row.format },
	{ id: "contents", label: "Contents", width: 98, get: (row) => row.contents },
	{ id: "clips", label: "Clips", width: 44, get: (row) => row.clips, format: (clips) => clips || "" },
	{ id: "duration", label: "Duration", width: 70, get: (row) => row.duration, format: formatTime },
	{ id: "channels", label: "Channels", width: 70, get: (row) => row.channels, format: describeChannels },
	{ id: "size", label: "Size", width: 64, get: (row) => row.size, format: formatSize }
];

function isEmpty(value) {
	return value === null || value === undefined || value === "";
}

export function getCellText({ get, format = String }, row) {
	const value = get(row);
	return isEmpty(value) ? "" : format(value);
}

// Groups are { order, rows }, where the first row is the one which sorts and the others are inside it. The sort is
// { id, isDown }, or null for the order the user dragged them into. Rows with nothing in the column are always last
export function sortGroups(groups, sort) {
	const ordered = [...groups].sort((a, b) => a.order - b.order);
	if (!sort) return ordered;
	const { get } = COLUMNS.find((column) => column.id === sort.id);
	return ordered.sort(function(a, b) {
		const [first, second] = [get(a.rows[0]), get(b.rows[0])];
		if (isEmpty(first) || isEmpty(second)) return isEmpty(first) - isEmpty(second);
		const difference = typeof first === "string" ? first.localeCompare(second, undefined, { numeric: true, sensitivity: "base" }) : first - second;
		return sort.isDown ? -difference : difference;
	});
}

export class FileColumns {
	constructor(storage, storageKey) {
		this.storage = storage;
		this.storageKey = storageKey;
		this.shownIds = ["name", "format"];
		this.sort = null; // As for sortGroups
		this.widths = {}; // Only those the user changed, by ID
		this.listeners = [];
		const { shown, sort, widths } = loadSetting(storageKey, storage) || {};
		if (Array.isArray(shown)) this.shownIds = COLUMNS.map(({ id }) => id).filter((id) => id === "name" || shown.includes(id));
		if (sort && this.shownIds.includes(sort.id)) this.sort = { id: sort.id, isDown: Boolean(sort.isDown) };
		for (const { id } of COLUMNS) {
			if (widths && Number.isFinite(widths[id]) && widths[id] > 0) this.widths[id] = widths[id];
		}
	}

	get shown() {
		return COLUMNS.filter(({ id }) => this.shownIds.includes(id)).map((column) => ({ ...column, width: this.widths[column.id] || column.width }));
	}

	onChange(listener) {
		this.listeners.push(listener);
	}

	change(shownIds, sort) {
		this.shownIds = shownIds;
		this.sort = sort;
		this.finishChange();
	}

	// Hidden columns keep theirs
	setWidths(widths) {
		Object.assign(this.widths, widths);
		this.finishChange();
	}

	resetWidths() {
		this.widths = {};
		this.finishChange();
	}

	finishChange() {
		saveSetting(this.storageKey, { shown: this.shownIds, sort: this.sort, widths: this.widths }, this.storage);
		for (const listener of this.listeners) {
			listener();
		}
	}

	// Hiding the column which sorts also stops sorting, or there would be no sign of why they're in that order
	toggle(id) {
		if (this.shownIds.includes(id)) {
			this.change(this.shownIds.filter((other) => other !== id), this.sort && this.sort.id === id ? null : this.sort);
		} else {
			this.change([...this.shownIds, id], this.sort);
		}
	}

	// Upwards, then downwards, then back to the user's own order
	sortBy(id) {
		const isSame = this.sort && this.sort.id === id;
		this.change(this.shownIds, isSame && this.sort.isDown ? null : { id: id, isDown: Boolean(isSame) });
	}

	getMenuItems() {
		return [
			...COLUMNS.map(({ id, label }) => ({ label: label, checked: this.shownIds.includes(id), disabled: id === "name", action: () => this.toggle(id) })),
			null,
			{ label: "Stop sorting", disabled: !this.sort, action: () => this.change(this.shownIds, null) },
			{ label: "Reset column widths", disabled: Object.keys(this.widths).length === 0, action: () => this.resetWidths() }
		];
	}
}
