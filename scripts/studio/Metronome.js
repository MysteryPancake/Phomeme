// Ticks on every beat while playing or recording. It isn't part of the project, so it isn't exported

import { getBeat } from "./Grid.js";

const LOOK_AHEAD = 2; // Seconds to schedule in advance. Less than the engine does, so it always knows what comes next
const LOUDEST = 0.5;

const createSine = (frequency, fade) => (time) => Math.sin(2 * Math.PI * frequency * time) * Math.exp(-time / fade);

// Each gets a frequency, and returns the sound at a time in seconds. The names are remembered by the browser, so don't change them
export const SOUNDS = [
	{ id: "beep", label: "Beep", length: 0.06, frequency: 1000, create: (frequency) => createSine(frequency, 0.02) },
	// Like a clock. Anything much higher or brighter sounds like an ice pick
	{ id: "tick", label: "Tick", length: 0.05, frequency: 800, create: function(frequency) {
		const [tone, body] = [createSine(frequency, 0.007), createSine(frequency * 0.45, 0.012)];
		let noise = 0;
		return function(time) {
			noise += (Math.random() * 2 - 1 - noise) * 0.2; // Takes the hiss out of it
			return (tone(time) + 0.6 * body(time) + 0.8 * noise * Math.exp(-time / 0.003)) * Math.min(1, time / 0.0008);
		};
	} },
	{ id: "wood", label: "Wood", length: 0.1, frequency: 800, create: function(frequency) {
		const [low, high] = [createSine(frequency, 0.018), createSine(frequency * 2.7, 0.006)];
		return (time) => low(time) + 0.5 * high(time);
	} }
];

// The first beat of a bar is higher
export function createSound(id, isFirst, rate) {
	const { length, frequency, create } = SOUNDS.find((sound) => sound.id === id);
	const getSample = create(isFirst ? frequency * 1.5 : frequency);
	// Reaching silence at the end stops it clicking
	const samples = Float32Array.from({ length: Math.round(length * rate) }, (value, i) => getSample(i / rate) * (1 - i / (length * rate)));
	const loudest = samples.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);
	return samples.map((sample) => sample / loudest * LOUDEST);
}

// Every beat from one time until just before another, as { time, isFirst }
export function getBeats(state, from, to) {
	const beat = getBeat(state);
	const beats = [];
	for (let i = Math.ceil((from - 1e-6) / beat); i * beat < to - 1e-6; i++) {
		beats.push({ time: i * beat, isFirst: i % state.beats === 0 });
	}
	return beats;
}

export class Metronome {
	// The output is the node to play through
	constructor(context, output, project, storage, storageKey) {
		this.context = context;
		this.output = output;
		this.previewEnd = 0;
		this.project = project;
		this.storage = storage;
		this.storageKey = storageKey;
		this.isOn = false;
		this.sound = "tick";
		this.buffers = new Map();
		this.getPasses = null; // Only while running
		this.ticks = [];
		try {
			const { isOn, sound } = JSON.parse(storage.getItem(storageKey)) || {};
			this.isOn = isOn === true;
			if (SOUNDS.some(({ id }) => id === sound)) this.sound = sound;
		} catch (error) {
			// Damaged, or the browser doesn't allow storage, so use the defaults
		}
		project.onChange(() => {
			if (this.getPasses && this.tempo !== this.getTempo()) this.restart();
		});
	}

	set(name, value) {
		this[name] = value;
		try {
			this.storage.setItem(this.storageKey, JSON.stringify({ isOn: this.isOn, sound: this.sound }));
		} catch (error) {
			// It still works until the page is closed
		}
		if (this.getPasses) this.restart();
	}

	getTempo() {
		const { bpm, beats, beatUnit } = this.project.state;
		return `${bpm} ${beats} ${beatUnit}`;
	}

	// Needs a function which returns each time through the project, as { from, startTime, endTime }. The first is a time in
	// the project, and the others are the context's. They have to follow on from each other
	start(getPasses) {
		this.stop();
		this.getPasses = getPasses;
		this.until = -Infinity; // Everything before this has been scheduled
		this.tempo = this.getTempo();
		this.schedule();
		this.timer = setInterval(() => this.schedule(), 250);
	}

	stop() {
		clearInterval(this.timer);
		this.cancelFrom(-Infinity);
		this.getPasses = null;
	}

	cancelFrom(time) {
		for (const tick of this.ticks) {
			if (tick.time >= time) tick.source.stop();
		}
		this.ticks = this.ticks.filter((tick) => tick.time < time);
	}

	// Carries on with a different tempo or sound
	restart() {
		this.until = Math.min(this.until, this.context.currentTime + 0.02);
		this.cancelFrom(this.until);
		this.tempo = this.getTempo();
		this.schedule();
	}

	schedule() {
		const now = this.context.currentTime;
		this.ticks = this.ticks.filter((tick) => tick.time > now - 1);
		const passes = this.getPasses();
		const until = Math.min(now + LOOK_AHEAD, passes[passes.length - 1].endTime);
		for (const { from, startTime, endTime } of this.isOn ? passes : []) {
			const toProject = (time) => from + time - startTime;
			for (const { time, isFirst } of getBeats(this.project.state, from, toProject(Math.min(endTime, until + 0.01)))) {
				const when = startTime + time - from;
				// It might be late if the computer was asleep
				if (when >= this.until && when < until && when > now - 0.05) this.tick(when, isFirst);
			}
		}
		this.until = Math.max(this.until, until);
	}

	tick(when, isFirst) {
		this.ticks.push({ time: when, source: this.playSound(when, isFirst) });
	}

	playSound(when, isFirst) {
		const key = `${this.sound} ${isFirst}`;
		if (!this.buffers.has(key)) {
			const samples = createSound(this.sound, isFirst, this.context.sampleRate);
			const buffer = this.context.createBuffer(1, samples.length, this.context.sampleRate);
			buffer.copyToChannel(samples, 0);
			this.buffers.set(key, buffer);
		}
		const source = this.context.createBufferSource();
		source.buffer = this.buffers.get(key);
		source.connect(this.output);
		source.start(Math.max(0, when));
		return source;
	}

	// So a sound can be heard when it's chosen
	preview() {
		this.context.resume();
		if (this.getPasses) return;
		this.tick(this.context.currentTime, true);
		this.previewEnd = this.context.currentTime + 0.3; // Long enough for the level meter to notice it
	}

	// For tapping a tempo. Unlike a preview, it's heard even while the metronome is running
	playTap(isFirst) {
		this.context.resume();
		this.playSound(this.context.currentTime, isFirst);
		this.previewEnd = this.context.currentTime + 0.3;
	}

	get isPreviewing() {
		return this.context.currentTime < this.previewEnd;
	}
}
