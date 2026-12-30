// Runs on the browser's audio thread, and sends what the microphone hears to Recorder.js.
// It's loaded by the browser as its own script, so it can't share code with anything else

const CHUNK = 512; // Samples to collect before sending them

class RecorderWorklet extends AudioWorkletProcessor {
	constructor() {
		super();
		this.clear();
	}

	clear() {
		this.channels = [new Float32Array(CHUNK), new Float32Array(CHUNK)];
		this.filled = 0;
	}

	process(inputs) {
		const [left, right = left] = inputs[0];
		for (let i = 0; i < 128; i++) {
			if (this.filled === 0) this.frame = currentFrame + i;
			// There's no input until the microphone starts, which counts as silence so the timing stays right
			this.channels[0][this.filled] = left ? left[i] : 0;
			this.channels[1][this.filled] = right ? right[i] : 0;
			this.filled++;
			if (this.filled === CHUNK) {
				this.port.postMessage({ frame: this.frame, channels: this.channels }, this.channels.map((channel) => channel.buffer));
				this.clear();
			}
		}
		return true;
	}
}

registerProcessor("recorder", RecorderWorklet);
