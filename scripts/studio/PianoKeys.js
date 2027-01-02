// Plays a sine wave while the mouse holds a key beside the piano roll. Dragging over the other keys plays those instead. PianoRoll.js draws them

import { uiBounds, uiX, uiY } from "./UiScale.js";
import { toFrequency } from "./Notes.js";

const VOLUME = 0.2; // Sine waves sound much louder than voices with the same peaks
const FADE = 0.008; // Seconds to cover most of a fade, so starting and stopping don't pop
const FADED = 0.1; // Seconds until nothing is left
const PITCH_GLIDE = 0.002; // The same, between keys

export class PianoKeys {
	constructor(roll) {
		this.roll = roll;
		this.studio = roll.studio;
		this.held = null; // The row of the key which is down
		this.playing = null; // { oscillator, fade }
		const { pianoKeys } = roll;
		pianoKeys.addEventListener("pointerdown", (e) => this.press(e));
		pianoKeys.addEventListener("pointermove", (e) => this.move(e));
		// This also happens when the mouse is let go anywhere, or the browser cancels it
		pianoKeys.addEventListener("lostpointercapture", () => this.release());
	}

	get isPlaying() {
		return this.playing !== null;
	}

	getPoint(e) {
		const { left, top } = uiBounds(this.roll.pianoKeys);
		return { x: uiX(e) - left, y: uiY(e) - top };
	}

	press(e) {
		if (e.button !== 0 || this.isPlaying) return;
		const { x, y } = this.getPoint(e);
		const key = this.roll.findKey(x, y);
		if (!key) return;
		this.roll.pianoKeys.setPointerCapture(e.pointerId);
		this.start(key);
	}

	// Past the edges it stays on the closest key
	move(e) {
		const { pianoKeys } = this.roll;
		const { x, y } = this.getPoint(e);
		if (!this.isPlaying) {
			pianoKeys.style.cursor = this.roll.findKey(x, y) ? "pointer" : "";
			return;
		}
		const { left, length } = this.roll.getKeyArea(pianoKeys.clientWidth);
		const key = this.roll.findKey(Math.max(left, Math.min(left + length - 1, x)), Math.max(0, Math.min(pianoKeys.clientHeight - 1, y)));
		if (!key || key.index === this.held) return;
		this.hold(key);
		const { context } = this.studio;
		this.playing.oscillator.frequency.setTargetAtTime(toFrequency(key.number), context.currentTime, PITCH_GLIDE);
	}

	hold(key) {
		this.held = key ? key.index : null;
		this.studio.view.queueDraw();
	}

	start(key) {
		const { context, engine, meters } = this.studio;
		context.resume();
		const oscillator = new OscillatorNode(context, { frequency: toFrequency(key.number) });
		const fade = new GainNode(context, { gain: 0 });
		oscillator.connect(fade).connect(engine.output);
		fade.gain.setTargetAtTime(VOLUME, context.currentTime, FADE);
		oscillator.start();
		this.playing = { oscillator, fade };
		this.hold(key);
		meters.start();
	}

	release() {
		if (!this.isPlaying) return;
		const { oscillator, fade } = this.playing;
		this.playing = null;
		this.hold(null);
		const now = this.studio.context.currentTime;
		fade.gain.cancelScheduledValues(now);
		fade.gain.setTargetAtTime(0, now, FADE);
		oscillator.onended = () => fade.disconnect();
		oscillator.stop(now + FADED);
	}
}
