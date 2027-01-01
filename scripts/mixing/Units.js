// Money and units which can be typed beside a number, such as "$5" and "10km". Guesser.js reads the number itself

// The "*" is where an "s" goes, unless there's only one. Otherwise it's [one, many]. Capitals matter here, but other ways to write them are
// added below if they don't already mean something else
const UNITS = {
	km: "kilometer*", m: "meter*", cm: "centimeter*", mm: "millimeter*", nm: "nanometer*", mi: "mile*", yd: "yard*", ft: ["foot", "feet"], in: ["inch", "inches"],
	kg: "kilogram*", g: "gram*", mg: "milligram*", lb: "pound*", lbs: "pound*", oz: "ounce*",
	l: "liter*", L: "liter*", ml: "milliliter*", gal: "gallon*", ha: "hectare*",
	h: "hour*", hr: "hour*", hrs: "hour*", min: "minute*", mins: "minute*", sec: "second*", secs: "second*", ms: "millisecond*",
	"km/h": "kilometer* per hour", kmh: "kilometer* per hour", kph: "kilometer* per hour", "m/s": "meter* per second", mph: "mile* per hour",
	KB: "kilobyte*", MB: "megabyte*", GB: "gigabyte*", TB: "terabyte*", Mb: "megabit*", Gb: "gigabit*", Mbps: "megabit* per second", Gbps: "gigabit* per second",
	Hz: "hertz", kHz: "kilohertz", MHz: "megahertz", GHz: "gigahertz", dB: "decibel*",
	V: "volt*", W: "watt*", kW: "kilowatt*", MW: "megawatt*", kWh: "kilowatt hour*", mA: "milliamp*", mAh: "milliamp hour*",
	"\u00b0": "degree*", "\u00b0C": "degree* celsius", "\u00b0F": "degree* fahrenheit", "\u00ba": "degree*", "\u00baC": "degree* celsius", "\u00baF": "degree* fahrenheit",
	"\u00a2": "cent*"
};
for (const unit of ["km", "m", "cm", "mm", "mi", "ft", "in"]) {
	const add = (name) => Array.isArray(UNITS[unit]) ? UNITS[unit].map((word) => `${name} ${word}`) : `${name} ${UNITS[unit]}`;
	for (const ending of ["2", "\u00b2"]) UNITS[unit + ending] = add("square");
	for (const ending of ["3", "\u00b3"]) UNITS[unit + ending] = add("cubic");
}
// These mean something else after a space: "5 in a row", and the phonemes L, V and W
const ATTACHED = ["in", "L", "V", "W"];

const CURRENCIES = {
	$: { whole: "dollar*", part: "cent*" },
	"\u00a3": { whole: "pound*", part: ["penny", "pence"] },
	"\u20ac": { whole: "euro*", part: "cent*" },
	"\u00a5": { whole: "yen", part: null }
};
const SCALES = { thousand: "thousand", k: "thousand", K: "thousand", million: "million", m: "million", M: "million", mn: "million", billion: "billion", b: "billion", B: "billion", bn: "billion", trillion: "trillion", tn: "trillion" };

// Every way to write something, such as "km", "KM" and "Km". One letter only counts as it is, as "5M" and "5G" aren't meters and grams
function addSpellings(names) {
	const spellings = new Map(Object.entries(names));
	for (const [name, value] of Object.entries(names)) {
		if (name.replace(/[^A-Za-z]/g, "").length < 2) continue;
		for (const other of [name.toLowerCase(), name.toUpperCase(), name[0].toUpperCase() + name.slice(1).toLowerCase()]) {
			if (!spellings.has(other)) spellings.set(other, value);
		}
	}
	return spellings;
}

const unitNames = addSpellings(UNITS);
const scaleNames = addSpellings(SCALES);

// The longest are first, so "km/h" isn't read as "km"
function matchAny(names) {
	return `(?:${[...names].sort((a, b) => b.length - a.length).join("|")})`;
}

const SYMBOL = "[$\u00a3\u20ac\u00a5]";
const SPACE = "[^\\S\\r\\n]*";
const DONE = "(?![\\p{L}\\p{N}])";
const scale = `(?:${SPACE}(${matchAny(scaleNames.keys())})${DONE})?`;
// "_" stands for a comma between thousands
const AMOUNT = new RegExp([
	`(${SYMBOL})${SPACE}(\\d[\\d_]*|(?=\\.\\d))(?:\\.(\\d+))?${scale}`,
	`(\\d[\\d_]*)(?:\\.(\\d+))?${scale}${SPACE}(${SYMBOL})(?!${SPACE}[\\d.])`,
	`(\\d[\\d_]*)(?:\\.(\\d+))?${SPACE}(${matchAny(unitNames.keys())})${DONE}`
].join("|"), "uy");

// What's left after splitting at spaces, dashes and slashes, except inside amounts such as "$5 million", "10 km" and "10km/h"
const NUMBER = "\\d(?:[\\d,]*\\d)?(?:\\.\\d+)?";
const spaced = matchAny([...unitNames.keys()].filter((name) => !ATTACHED.some((other) => other.toLowerCase() === name.toLowerCase() && name !== "l")));
const PIECES = new RegExp(`[^\\s\\p{L}\\p{N}\\-\\u2013\\u2014/.$\\u00a3\\u20ac\\u00a5]*(?:${[
	`${SYMBOL}${SPACE}${NUMBER}${scale}`,
	`${NUMBER}${scale}${SPACE}${SYMBOL}(?!${SPACE}[\\d.])`,
	`${NUMBER}(?:${SPACE}${spaced}|${matchAny(unitNames.keys())})`
].join("|")})${DONE}[^\\s\\-\\u2013\\u2014/]*|[^\\s\\-\\u2013\\u2014/]+`, "gu");

export function splitPieces(text) {
	return [...text.matchAll(PIECES)].map(([piece]) => piece);
}

// The symbols which getWordKey removes, but change what's said
export function getSymbols(text) {
	return text.replace(/[^$\u00a3\u20ac\u00a5\u00a2\u00b0%]/g, "");
}

function countUnit(unit, isOne) {
	const [one, many] = Array.isArray(unit) ? unit : [unit.replace("*", ""), unit.replace("*", "s")];
	return (isOne ? one : many).split(" ");
}

// Reads money or a unit which starts at a place in the text, as { words, length }. Null if there isn't one. "read" turns digits and
// decimals into words
export function readAmount(text, place, read) {
	AMOUNT.lastIndex = place;
	const match = AMOUNT.exec(text);
	if (!match) return null;
	const length = match[0].length;
	const [, before, digitsAfter, decimalsAfter, scaleAfter, digitsBefore, decimalsBefore, scaleBefore, after, unitDigits, unitDecimals, unit] = match;
	if (unit) return { words: [...read(unitDigits, unitDecimals), ...countUnit(unitNames.get(unit), unitDigits === "1" && !unitDecimals)], length };
	const { whole, part } = CURRENCIES[before || after];
	const digits = (before ? digitsAfter : digitsBefore) || "0";
	const decimals = before ? decimalsAfter : decimalsBefore;
	const size = scaleNames.get(before ? scaleAfter : scaleBefore);
	if (size) return { words: [...read(digits, decimals), size, ...countUnit(whole, false)], length };
	if (!part || !decimals || decimals.length !== 2) return { words: [...read(digits, decimals), ...countUnit(whole, digits === "1" && !decimals)], length };
	// Such as "$5.99", "$5.00" and "$0.99"
	const cents = Number(decimals);
	const words = cents > 0 ? [...read(String(cents)), ...countUnit(part, cents === 1)] : [];
	if (cents > 0 && /^0+$/.test(digits)) return { words, length };
	return { words: [...read(digits), ...countUnit(whole, digits === "1"), ...(cents > 0 ? ["and", ...words] : [])], length };
}
