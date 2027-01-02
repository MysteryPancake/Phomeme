// Runs a GrainLoop on the browser's audio thread for NotePreview.js, so it follows the mouse quickly and never stutters while the page is busy

import { GrainLoop } from "../psola/GrainLoop.js";

class GrainWorklet extends AudioWorkletProcessor {
	// The options are the voice for GrainLoop.js
	constructor({ processorOptions }) {
		super();
		this.loop = new GrainLoop(sampleRate, processorOptions);
		this.isStopped = false;
		this.port.onmessage = ({ data }) => {
			if (data === "stop") this.isStopped = true;
			else this.loop.moveTo(data.position, data.pitch);
		};
	}

	process(inputs, [outputs]) {
		this.loop.read(outputs);
		return !this.isStopped;
	}
}

registerProcessor("grains", GrainWorklet);
