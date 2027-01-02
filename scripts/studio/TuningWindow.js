// Chooses the tuning of a session, which the rows of the piano roll follow. See Tunings.js

import { addCloseButton, getElement, pickFiles, showMessage } from "./Page.js";
import { getRoots, HIGHEST_A4, isSameScale, LOWEST_A4, parseScala, simplify, STANDARD, TUNINGS } from "./Tunings.js";

export class TuningWindow {
	constructor(studio) {
		this.studio = studio;
		this.dialog = getElement("tuningWindow");
		this.scale = getElement("tuningScale");
		this.root = getElement("tuningRoot");
		this.a4 = getElement("tuningA4");
		this.message = this.dialog.querySelector(".message");
		this.scales = [];
		getRoots().forEach((name, i) => this.root.add(new Option(name, i)));
		this.scale.addEventListener("change", () => this.update());
		this.a4.addEventListener("input", () => this.showMessage(""));
		getElement("importTuning").addEventListener("click", () => this.import());
		this.dialog.querySelector("form").addEventListener("submit", (e) => {
			e.preventDefault();
			this.apply();
		});
		addCloseButton(this.dialog);
	}

	// Recordings have no session to store it in
	get available() {
		const { tabs } = this.studio;
		return tabs.hasSession && !tabs.isFile;
	}

	show() {
		if (!this.available) return;
		const tuning = this.studio.project.state.tuning || STANDARD;
		this.scales = [...TUNINGS];
		this.choose(tuning);
		this.root.value = tuning.root;
		this.a4.value = tuning.a4;
		this.showMessage("");
		this.dialog.showModal();
	}

	// Selects a scale, and adds it to the list if it was imported
	choose(scale) {
		if (!this.scales.some((other) => isSameScale(other, scale))) this.scales.push(scale);
		this.scale.replaceChildren(...this.scales.map(({ name }, i) => new Option(name, i)));
		this.scale.value = this.scales.findIndex((other) => isSameScale(other, scale));
		this.update();
	}

	// Equal semitones are the same whichever note is first
	update() {
		this.root.disabled = isSameScale(this.scales[this.scale.value], STANDARD);
	}

	showMessage(text, tone) {
		showMessage(this.message, text, tone);
	}

	async import() {
		const [file] = await pickFiles("tuningFile");
		try {
			// They're older than UTF-8
			const text = new TextDecoder("windows-1252").decode(await file.arrayBuffer());
			this.choose(parseScala(text, file.name.replace(/\.scl$/i, "")));
			this.showMessage("");
		} catch (error) {
			this.showMessage(`Couldn't import ${file.name}: ${error.message}`, "error");
		}
	}

	apply() {
		const a4 = Number(this.a4.value.trim().replace(/\s*hz$/i, "") || NaN);
		if (!(a4 >= LOWEST_A4 && a4 <= HIGHEST_A4)) {
			this.showMessage(`A4 has to be from ${LOWEST_A4} to ${HIGHEST_A4} Hz`, "warning");
			this.a4.focus();
			this.a4.select();
			return;
		}
		const { project, pianoRoll } = this.studio;
		const scale = this.scales[this.scale.value];
		const tuning = simplify({ ...scale, root: Number(this.root.value), a4: a4 });
		if (JSON.stringify(tuning) !== JSON.stringify(project.state.tuning)) {
			project.change((state) => {
				if (tuning) state.tuning = tuning;
				else delete state.tuning;
			});
			pianoRoll.setRowHeight(pianoRoll.rowHeight); // It could be taller than the new one allows
		}
		this.dialog.close();
		this.studio.setStatus(`The piano roll's tuning is ${scale.name}`);
	}
}
