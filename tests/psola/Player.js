// Plays one piece of audio at a time

export class Player {
	constructor(onStop) {
		this.onStop = onStop;
		this.source = null;
	}

	getContext() {
		if (!this.context) this.context = new AudioContext();
		return this.context;
	}

	decode(data) {
		return this.getContext().decodeAudioData(data);
	}

	play(channels, sampleRate, name) {
		this.stop();
		if (channels[0].length === 0) return;
		const context = this.getContext();
		context.resume();
		const buffer = context.createBuffer(channels.length, channels[0].length, sampleRate);
		channels.forEach(function(samples, i) {
			buffer.copyToChannel(samples, i);
		});
		const source = context.createBufferSource();
		source.buffer = buffer;
		source.connect(context.destination);
		source.onended = () => {
			if (this.source === source) this.stop();
		};
		source.start();
		this.source = source;
		this.name = name;
		this.startTime = context.currentTime;
	}

	get seconds() {
		return this.context.currentTime - this.startTime;
	}

	stop() {
		if (!this.source) return;
		const source = this.source;
		this.source = null;
		source.stop();
		this.onStop();
	}
}
