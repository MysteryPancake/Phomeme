// Runs on the browser's audio thread, and sends the loudest samples being played to Engine.js. It hears every sample,
// where measuring from the page would miss some whenever the page is busy.
// It's loaded by the browser as its own script, so it can't share code with anything else

const BLOCKS = 4; // How many blocks of 128 samples to measure before sending

class MeterWorklet extends AudioWorkletProcessor {
	constructor() {
		super();
		this.levels = [0, 0];
		this.count = 0;
		this.isStopped = false;
		this.port.onmessage = () => { this.isStopped = true; };
	}

	process(inputs) {
		// There are no channels while nothing is playing
		inputs[0].forEach((samples, i) => {
			for (const sample of samples) {
				this.levels[i] = Math.max(this.levels[i], Math.abs(sample));
			}
		});
		this.count++;
		if (this.count === BLOCKS) {
			if (this.levels[0] || this.levels[1]) this.port.postMessage({ time: currentTime, levels: this.levels });
			this.levels = [0, 0];
			this.count = 0;
		}
		return !this.isStopped;
	}
}

registerProcessor("meter", MeterWorklet);
