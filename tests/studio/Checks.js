// Runs the automatic checks for the new editor, and lists the results. Add new checks to the file for their area, and its list at the end

import { clipChecks } from "./ClipChecks.js";
import { timelineChecks } from "./TimelineChecks.js";
import { pianoChecks } from "./PianoChecks.js";
import { soundChecks } from "./SoundChecks.js";
import { labelChecks } from "./LabelChecks.js";
import { fileChecks } from "./FileChecks.js";
import { sessionChecks } from "./SessionChecks.js";
import { pictureChecks } from "./PictureChecks.js";
import { controlChecks } from "./ControlChecks.js";
import { check, results } from "./Helpers.js";
import { checkMixing } from "./MixingChecks.js";
import { checkPage } from "./PageChecks.js";

// In order, one at a time. If one of them breaks, that's a failure, but the rest still run
const everything = [
	...clipChecks,
	...timelineChecks,
	...pianoChecks,
	...soundChecks,
	...labelChecks,
	...fileChecks,
	...sessionChecks,
	...pictureChecks,
	...controlChecks,
	checkMixing, checkPage
];
for (const run of everything) {
	try {
		await run(check);
	} catch (error) {
		console.error(error);
		check(`${run.name} finishes`, false, error);
	}
}
document.getElementById("checksSummary").textContent = `${results.filter((result) => result.passed).length} of ${results.length} checks passed`;
document.getElementById("checks").append(...results.map(function(result) {
	const item = document.createElement("li");
	item.className = result.passed ? "passed" : "failed";
	const verdict = document.createElement("b");
	verdict.textContent = result.passed ? "Pass" : "Fail";
	item.append(verdict, `${result.name}. ${result.detail}`);
	return item;
}));
