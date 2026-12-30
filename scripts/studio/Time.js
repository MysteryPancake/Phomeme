export function formatTime(seconds) {
	if (Math.round(seconds * 1000) < 0) return `-${formatTime(-seconds)}`;
	const milliseconds = Math.round(seconds * 1000);
	const minutes = Math.floor(milliseconds / 60000);
	return `${minutes}:${(milliseconds % 60000 / 1000).toFixed(3).padStart(6, "0")}`;
}

// Accepts seconds, or minutes and hours separated by colons. A minus is for clips which begin before 0. Returns null if it isn't a time
export function parseTime(text) {
	if (text.trim().startsWith("-")) {
		const time = parseTime(text.trim().slice(1));
		return time === null ? null : -time;
	}
	const parts = text.trim().split(":");
	if (parts.length > 3 || !parts.every((part) => /^(\d+\.?\d*|\.\d+)$/.test(part))) return null;
	return parts.reduce((total, part) => total * 60 + parseFloat(part), 0);
}
