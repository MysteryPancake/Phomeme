// Shortcuts, commands, number boxes, docking and other controls

import { shiftFormants, shiftPitch, stretchClips, addClip, addGroup, addTrack, clipEnd, splitClips } from "../../scripts/studio/Clips.js";
import { changeDetection } from "../../scripts/studio/PitchDetection.js";
import { getCorners, moveFadeMiddles, moveFades } from "../../scripts/studio/Crossfades.js";
import { PianoRoll } from "../../scripts/studio/PianoRoll.js";
import { PitchLines } from "../../scripts/studio/PitchLines.js";
import { detectionDefaults } from "../../scripts/psola/Detection.js";
import { ShiftControls, MixControls, parsePan, parseVolume } from "../../scripts/studio/MixControls.js";
import { COMMANDS, isAvailable } from "../../scripts/studio/Commands.js";
import { getFileRows } from "../../scripts/studio/FileRows.js";
import { confirmWithEnter } from "../../scripts/studio/Controls.js";
import { Library } from "../../scripts/studio/Library.js";
import { createSession, createState, Project } from "../../scripts/studio/Project.js";
import { readKeys, Shortcuts } from "../../scripts/studio/Shortcuts.js";
import { MOUSE, watchMouseKeys, mouseMatches } from "../../scripts/studio/MouseBindings.js";
import { addNumberEditing, formatOffset } from "../../scripts/studio/NumberEditing.js";
import { formatTime, parseTime } from "../../scripts/studio/Time.js";
import { TimelineInput } from "../../scripts/studio/TimelineInput.js";
import { Docking } from "../../scripts/studio/Docking.js";
import { Spinners } from "../../scripts/studio/Spinners.js";
import { TimelineView } from "../../scripts/studio/TimelineView.js";
import { check, isClose, createExample, idsOf } from "./Helpers.js";

function checkTimes() {
	const times = ["4.5", "1:20.5", "1:00:00", ".5", "x", "", "1:2:3:4", "-1:02"].map(parseTime);
	check("Reads typed times", JSON.stringify(times) === JSON.stringify([4.5, 80.5, 3600, 0.5, null, null, null, -62]), times.join(", "));
	check("Shows times", formatTime(80.5) === "1:20.500" && formatTime(59.9999) === "1:00.000" && formatTime(-62.5) === "-1:02.500" && formatTime(-0.0001) === "0:00.000");
}

function checkTyping() {
	const pans = ["L30", "30 r", "-30", "0", "x", "LR5"].map(parsePan);
	check("Reads typed panning", JSON.stringify(pans) === JSON.stringify([-30, 30, -30, 0, null, null]), pans.join(", "));
	const volumes = ["-4.5", "+3 dB", "off", "loud"].map(parseVolume);
	check("Reads typed volumes", JSON.stringify(volumes) === JSON.stringify([-4.5, 3, -40, null]), volumes.join(", "));

	const project = new Project();
	project.change((state) => { addTrack(state); });
	const mix = new MixControls(project, (state, name, edit) => { state.tracks[0][name] = edit(state.tracks[0][name]); });
	const update = () => mix.show([project.state.tracks[0].volume], [project.state.tracks[0].pan]);
	project.onChange(update);
	update();
	document.body.append(mix.element);
	const { knob, number, needle } = mix.volume;
	knob.setPointerCapture = () => {};
	const point = (type, y, x = 0, target = knob) => target.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true }));
	point("pointerdown", 0);
	for (const y of [-40, -200, -800]) point("pointermove", y);
	point("pointerup", -800);
	check("Volume knobs keep turning past 12 dB, as one undo", project.state.tracks[0].volume === 200 && number.value === "+200 dB" && project.undoStack.length === 2, number.value);
	check("Knobs draw more than a whole turn", !/NaN/.test(mix.volume.fill.getAttribute("d") + needle.getAttribute("d")) && mix.volume.fill.getAttribute("d").split("A").length === 3);
	project.undo();
	check("Undo turns a knob back", number.value === "0 dB" && mix.volume.fill.getAttribute("d") === "");
	const drag = function(target, x, y) {
		target.setPointerCapture = () => {};
		point("pointerdown", 0, 0, target);
		point("pointermove", y, x, target);
		point("pointerup", y, x, target);
		target.blur(); // Numbers which didn't move count as clicked, so they're ready for typing
		const value = project.state.tracks[0].volume;
		mix.volume.reset();
		return value;
	};
	const dragged = [knob, number].map((target) => [drag(target, 0, -20), drag(target, 0, 20), drag(target, 50, 0)].join());
	check("Knobs and numbers go up and down with the mouse, and ignore sideways", dragged.every((values) => values === "5,-5,0"), dragged.join(" and "));
	mix.pan.set(-250);
	check("Panning still has ends", mix.pan.number.value === "L100");
	mix.pan.reset();
	const scroll = (target, deltaY, count = 1) => {
		for (let i = 0; i < count; i++) target.dispatchEvent(new WheelEvent("wheel", { deltaY: deltaY, bubbles: true, cancelable: true }));
		return project.state.tracks[0].pan;
	};
	const undos = project.undoStack.length;
	const turned = [scroll(mix.pan.knob, -100), scroll(mix.pan.number, -100), scroll(mix.pan.knob, 100, 3), scroll(mix.pan.knob, -100, 30), scroll(mix.pan.knob, 100)];
	window.dispatchEvent(new PointerEvent("pointerdown"));
	check("Scrolling up turns knobs right and down turns them left, without getting stuck at the ends", turned.join() === "10,20,-10,100,90", turned.join());
	check("Scrolling a knob and its number is one undo", project.undoStack.length === undos + 1);
	check("Resetting is first in a knob's menu", [mix.volume, mix.pan].map((knob) => knob.getMenuItems()[0].label).join() === "Reset volume,Reset panning");
	mix.show([0, 3], [0, 0]);
	check("Knobs are blank when clips have different values", number.value === "" && mix.volume.element.title === "Volume: Varies");
	mix.element.remove();
}

// Controls for several things which are different change them all by the same amount
function checkSeveral() {
	const state = createExample();
	splitClips(state, idsOf([state.clips[0]]), 5);
	const project = new Project(createSession(state));
	const get = (name, usual) => project.state.clips.map((clip) => clip[name] ?? usual);
	const describe = (values) => values.map((value) => Number(value.toFixed(3))).join();
	project.change((state) => state.clips.forEach((clip, i) => Object.assign(clip, { volume: [-3, -38][i], pitch: [1.5, 2][i], pan: 20 })));
	const mix = new MixControls(project, (state, name, edit) => { for (const clip of state.clips) clip[name] = edit(clip[name]); });
	const shift = new ShiftControls(project, (state, name, edit) => ({ pitch: shiftPitch, stretch: stretchClips, formants: shiftFormants })[name](state, idsOf(state.clips), edit));
	const update = () => {
		mix.show(get("volume"), get("pan"));
		shift.show(get("pitch", 1), get("stretch", 1), get("formants", 1));
	};
	project.onChange(update);
	update();
	document.body.append(mix.element, shift.pitch.element, shift.stretch.element);
	const point = (target, type, y) => {
		target.setPointerCapture = () => {};
		target.dispatchEvent(new PointerEvent(type, { clientY: y, bubbles: true }));
	};
	const { volume, pan } = mix;
	const undos = project.undoStack.length;
	point(volume.knob, "pointerdown", 0);
	point(volume.knob, "pointermove", -20);
	check("Turning a knob moves different values by the same amount, and shows how much", describe(get("volume")) === "2,-33" && volume.number.value === "+5 dB" && !volume.element.classList.contains("mixed"), `${describe(get("volume"))} ${volume.number.value}`);
	point(volume.knob, "pointermove", 20);
	const stopped = describe(get("volume"));
	point(volume.knob, "pointermove", 0);
	check("Each stops at the end by itself, and turning back brings back the difference", stopped === "-8,-40" && describe(get("volume")) === "-3,-38", stopped);
	point(volume.knob, "pointermove", 4000);
	const lowest = describe(get("volume"));
	point(volume.knob, "pointermove", 3980);
	check("Going past the end for all of them doesn't count", lowest === "-40,-40" && describe(get("volume")) === "-35,-40", `${lowest} ${describe(get("volume"))}`);
	point(volume.knob, "pointermove", 3840);
	point(volume.knob, "pointerup", 3840);
	check("Letting go is blank again, and is one undo", describe(get("volume")) === "0,-35" && volume.number.value === "" && project.undoStack.length === undos + 1, `${describe(get("volume"))} ${volume.number.value}`);
	volume.knob.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
	check("Arrow keys do the same", describe(get("volume")) === "0.5,-34.5", describe(get("volume")));
	volume.number.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, bubbles: true, cancelable: true }));
	window.dispatchEvent(new PointerEvent("pointerdown"));
	check("So does scrolling", describe(get("volume")) === "1.5,-33.5", describe(get("volume")));
	point(volume.knob, "pointerdown", 0);
	point(volume.knob, "pointermove", -20);
	volume.cancel();
	check("Cancelling puts them back", describe(get("volume")) === "1.5,-33.5" && volume.number.value === "");
	volume.number.dispatchEvent(new FocusEvent("focus")); // Browsers don't send these while the page is in the background
	volume.number.value = "-6";
	volume.number.blur();
	volume.number.dispatchEvent(new FocusEvent("blur"));
	check("Typing makes them the same", describe(get("volume")) === "-6,-6" && volume.number.value === "-6 dB", describe(get("volume")));
	point(pan.knob, "pointerdown", 0);
	point(pan.knob, "pointermove", -8);
	check("Values which are the same still show what they are", pan.number.value === "R30" && describe(get("pan")) === "30,30", pan.number.value);
	point(pan.knob, "pointerup", -8);
	const turn = (knob, pixels) => {
		for (const [type, y] of [["pointerdown", 0], ["pointermove", -pixels], ["pointerup", -pixels]]) point(knob.knob, type, y);
	};
	turn(shift.pitch, 120);
	check("Pitches keep their interval", describe(get("pitch")) === "3,4", describe(get("pitch")));
	project.change((state) => stretchClips(state, idsOf([state.clips[1]]), 1.5));
	turn(shift.stretch, 20);
	const [first, second] = project.state.clips;
	check("Stretches keep their difference, and clips stay touching", describe(get("stretch")) === "1.1,1.6" && isClose(clipEnd(first), second.start), describe(get("stretch")));
	for (const element of [mix.element, shift.pitch.element, shift.stretch.element]) element.remove();

	// Boxes without a knob
	const input = document.createElement("input");
	document.body.append(input);
	addNumberEditing(input, () => {}, { getScale: () => 1, step: 1, start() {}, move: (amount) => formatOffset(amount, "%"), end() {}, cancel() {} });
	point(input, "pointerdown", 0);
	point(input, "pointermove", -7);
	check("Blank boxes can show how much they've changed by", input.value === "+7%", input.value);
	point(input, "pointerup", -7);
	input.remove();

	const parts = changeDetection(changeDetection([], { minPitch: 100 }, 1, 2, 5), { minPitch: 980 }, 3, 4, 5);
	const raised = changeDetection(parts, { minPitch: (before) => Math.min(1000, before + 50) }, 1, 5, 5);
	check("Parts of a recording with different pitch detection keep their differences", raised.map((part) => part.settings.minPitch).join() === [detectionDefaults.minPitch, 150, detectionDefaults.minPitch + 50, 1000, detectionDefaults.minPitch + 50].join(), raised.map((part) => part.settings.minPitch).join());

	const faded = createState();
	const group = addGroup(faded, "Voice", { audio: "audio1" }, 10);
	addTrack(faded);
	for (const start of [0, 20, 40]) addClip(faded, group, faded.tracks[0].id, start);
	Object.assign(faded.clips[0], { fadeIn: 1, fadeInMiddle: 0.4 });
	Object.assign(faded.clips[1], { fadeIn: 3, fadeInMiddle: 0.9 });
	const moveCorners = (clips, seconds) => moveFades(faded, getCorners(faded, idsOf(clips), true), true, seconds);
	moveCorners(faded.clips.slice(0, 2), 0.5);
	const lengths = faded.clips.map((clip) => clip.fadeIn).join();
	moveCorners(faded.clips, -2);
	check("Fades of several clips move by the same amount", lengths === "1.5,3.5," && faded.clips.map((clip) => clip.fadeIn).join() === ",1.5,", lengths);
	Object.assign(faded.clips[0], { fadeIn: 1 });
	moveFadeMiddles(faded, new Map([[faded.clips[0].id, 0.4], [faded.clips[1].id, 0.9]]), true, 0.2);
	check("So do their middles", describe(faded.clips.slice(0, 2).map((clip) => clip.fadeInMiddle)) === "0.6,1");
}

function checkConfirming() {
	confirmWithEnter();
	const dialog = document.createElement("dialog");
	dialog.innerHTML = `<button class="other"></button><input type="checkbox"><form><input type="text"><button></button></form><button class="main primary"></button>`;
	document.body.append(dialog);
	const [other, box, text, main] = [".other", "[type=checkbox]", "[type=text]", ".main"].map((name) => dialog.querySelector(name));
	let confirmed = 0;
	main.addEventListener("click", () => confirmed++);
	const press = (element, key = "Enter", options = {}) => element.dispatchEvent(new KeyboardEvent("keydown", { key: key, bubbles: true, cancelable: true, ...options }));
	const confirms = (...args) => {
		const before = confirmed;
		press(...args);
		return confirmed > before;
	};
	const closed = confirms(document.body);
	dialog.showModal();
	other.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
	check("Enter confirms the open window, even after clicking something in it", !closed && confirms(document.body) && confirms(other) && confirms(box) && confirms(text));
	text.value = "link";
	const typed = confirms(text);
	const held = confirms(box, "Enter", { repeat: true });
	press(box, "Tab");
	const reached = confirms(other);
	check("Enter is left to text boxes with their own button, and buttons reached with Tab", !typed && !reached && confirms(box));
	main.disabled = true;
	check("Holding Enter or a disabled button doesn't confirm", !held && !confirms(box) && dialog.open);
	main.remove();
	press(box);
	check("Enter closes windows with nothing to confirm", !dialog.open);
	dialog.remove();
}

function checkShortcuts() {
	const read = (key, held = {}) => readKeys(Object.assign({ key: key }, held));
	const keys = [read(" "), read("z", { ctrlKey: true }), read("Z", { ctrlKey: true, shiftKey: true }), read("+", { shiftKey: true }), read("Delete", { shiftKey: true }), read("Shift", { shiftKey: true })];
	check("Reads keys", keys.join(" ") === "Space Ctrl+Z Ctrl+Shift+Z + Shift+Delete Shift", keys.join(" "));
	check("Modifiers can stand alone", read("Control", { ctrlKey: true }) === "Ctrl" && read("Alt", { altKey: true }) === "Alt" && read("Meta", { metaKey: true }) === "Ctrl");
	check("Modifier shortcuts use the same order either way", read("Control", { shiftKey: true }) === "Ctrl+Shift" && read("Shift", { ctrlKey: true }) === "Ctrl+Shift");
	check("Lock keys can be mapped", ["CapsLock", "NumLock", "ScrollLock"].every((key) => read(key) === key));

	const stored = new Map();
	const storage = { getItem: (key) => stored.has(key) ? stored.get(key) : null, setItem: (key, value) => stored.set(key, value) };
	const shortcuts = new Shortcuts(storage, "keys");
	shortcuts.set("fit", ["K"]);
	const moved = shortcuts.find("K") === "fit" && !shortcuts.get("split").includes("K");
	const reopened = new Shortcuts(storage, "keys");
	check("Shortcuts are remembered, and only do one thing", moved && reopened.find("K") === "fit" && !reopened.get("split").includes("K"));
	reopened.reset("split");
	check("Resetting a shortcut takes its keys back", reopened.find("K") === "split" && reopened.get("fit").length === 0);
	reopened.set("redo", ["Ctrl+Y"]);
	reopened.set("save", []);
	const removed = reopened.find("Ctrl+Shift+Z") === null && reopened.find("Ctrl+S") === null;
	reopened.resetAll();
	check("Shortcuts can be removed and reset", removed && reopened.find("Ctrl+S") === "save" && stored.get("keys") === "{}");
	reopened.set("splitPiece", ["Ctrl+K"]);
	reopened.set("stretchWord", ["K"]);
	const mouse = new Shortcuts(storage, "keys");
	watchMouseKeys(mouse, readKeys);
	const ctrl = { ctrlKey: true };
	check("Mouse bindings persist separately from keyboard commands", mouse.find("K") === "split" &&
		mouse.find("K", "stretchWord") === "stretchWord" && mouse.getFirst("splitPiece") === "Ctrl+K");
	document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "k", code: "KeyK", ctrlKey: true, bubbles: true }));
	check("A letter can be held with Ctrl for a drag", mouseMatches("splitPiece", ctrl) && !mouseMatches("splitPiece", {}));
	document.body.dispatchEvent(new KeyboardEvent("keyup", { key: "k", code: "KeyK", ctrlKey: true, bubbles: true }));
	check("Releasing the letter ends its drag binding", !mouseMatches("splitPiece", ctrl) && mouseMatches("fineDrag", ctrl));
	mouse.set("scrollAcross", ["Alt"]);
	check("A wheel binding only replaces a conflicting wheel action", mouseMatches("scrollAcross", { altKey: true }) &&
		!mouseMatches("scrollTracks", { altKey: true }) && mouseMatches("ignoreSnap", { altKey: true }));
	mouse.set("save", ["F8"]);
	mouse.resetAll(MOUSE);
	const wheel = (keys, deltas, overrides = {}, isCtrlHeld = Boolean(keys.ctrlKey)) => {
		const calls = [];
		const scroller = { scrollTop: 0 };
		const lanes = { getBoundingClientRect: () => ({ left: 100 }) };
		const view = { scroller, lanes, overview: {}, scroll: 0, zoom: 1, isSingle: false, setView: (scroll) => calls.push(`across ${scroll}`), scrollByPixels: (pixels) => calls.push(`across ${pixels}`), zoomAt: (x, amount) => calls.push(`zoom ${x} ${amount < 1 ? "in" : "out"}`), ...overrides };
		const e = { clientX: 150, deltaX: 0, deltaY: 0, ...keys, ...deltas, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
		Object.assign(Object.create(TimelineInput.prototype), { view, drag: null, rulerDrag: null, isCtrlHeld, actions: { scaleTracks: () => calls.push("heights") } }).turnWheel(e, scroller);
		if (scroller.scrollTop) calls.push(`down ${scroller.scrollTop}`);
		return calls.join() || (e.defaultPrevented ? "nothing" : "browser");
	};
	const [down, sideways] = [{ deltaY: 100 }, { deltaX: 100 }];
	check("The wheel zooms, Shift moves sideways and Ctrl moves up and down", wheel({}, down) === "zoom 50 out" && wheel({}, { deltaY: -100 }) === "zoom 50 in" && wheel({ shiftKey: true }, down) === "across 100" && wheel({ shiftKey: true }, sideways) === "across 100" && wheel(ctrl, down) === "down 100");
	const overList = { clientX: 20 };
	check("The track list scrolls, and Ctrl changes the height of tracks", wheel({}, { ...down, ...overList }) === "browser" && wheel(ctrl, { ...down, ...overList }) === "heights");
	check("Pinching a trackpad zooms, but small scrolls with Ctrl held don't", wheel(ctrl, { deltaY: -5 }, {}, false) === "zoom 50 in" && wheel(ctrl, { deltaY: 5 }) === "down 5");
	check("Trackpads move sideways without keys, and so does Ctrl in single view", wheel({}, sideways) === "across 100" && wheel(ctrl, down, { isSingle: true }) === "across 100");
	mouse.set("scrollTracks", [""]);
	mouse.set("wheelZoom", ["Ctrl"]);
	check("What the wheel does can be swapped", wheel({}, down) === "browser" && wheel(ctrl, down) === "zoom 50 out" && wheel(ctrl, { ...down, ...overList }) === "heights");
	mouse.resetAll(MOUSE);
	check("Resetting mouse shortcuts keeps keyboard changes", mouse.getFirst("save") === "F8" && mouse.getFirst("stretchWord") === "Shift");
	check("Shift stretches words and Ctrl separates labels", mouseMatches("stretchWord", { shiftKey: true }) && !mouseMatches("stretchWord", ctrl) &&
		mouseMatches("separateLabels", ctrl) && !mouseMatches("separateLabels", { shiftKey: true }));
	check("Reset restores combined boundary gestures", ["stretchWord", "separateLabels"].every((id) =>
		mouseMatches(id, { ctrlKey: true, shiftKey: true })));
	const shift = { shiftKey: true };
	check("Shift splits out words and the selected time, and Ctrl doesn't", ["splitWord", "splitPiece"].every((id) => mouseMatches(id, shift, true) && !mouseMatches(id, ctrl, true)) && !mouseMatches("splitWord", {}) && !mouseMatches("splitPiece", {}));
	mouse.set("splitWord", ["", "Ctrl"]);
	check("A key for splitting words is told apart from dragging alone", mouseMatches("splitWord", {}) && !mouseMatches("splitWord", {}, true) && mouseMatches("splitWord", ctrl, true) && mouse.getFirst("splitPiece") === "Shift");
	mouse.reset("splitWord");
	stored.set("keys", "{\"save\": 5, \"gone\": [\"Q\"]");
	check("Damaged shortcuts are ignored", new Shortcuts(storage, "keys").find("Ctrl+S") === "save");
}

async function checkCommands() {
	const ids = COMMANDS.map(({ id }) => id);
	const keys = COMMANDS.flatMap((command) => command.keys);
	check("Commands have different IDs and keys", new Set(ids).size === ids.length && new Set(keys).size === keys.length);
	const blocked = COMMANDS.filter((command) => ["Ctrl+N", "Ctrl+W", "Ctrl+T"].includes(command.keys[0])).map(({ id }) => id);
	check("Menus never show keys which browsers keep for themselves", blocked.length === 0, blocked.join());

	const isKnown = (value, options) => value === undefined || options.includes(value);
	const names = ["id", "group", "label", "name", "keys", "run", "canRun", "isChecked", "where", "usesFiles", "once", "hasButton", "dragging"];
	const wrong = COMMANDS.filter((command) => typeof command.run !== "function" || !Object.keys(command).every((name) => names.includes(name))
		|| !isKnown(command.where, ["session", "open", "anywhere"]) || !isKnown(command.dragging, ["edit", "wait", "never", "play", "zoom"]));
	check("Commands are described properly", wrong.length === 0, wrong.map(({ id }) => id).join());

	const list = (place) => COMMANDS.filter((command) => isAvailable(command, place)).map(({ id }) => id).join();
	const nothing = { hasSession: false, isFile: false, area: "clips" };
	check("Without a session, only commands which don't need one work", list(nothing) === "undo,redo,new,open,exportPreset,import,preferences" && list({ ...nothing, area: "files" }) === "undo,redo,delete,selectAll,group,ungroup,new,open,exportPreset,import,preferences");
	const file = list({ hasSession: true, isFile: true, area: "clips" }).split(",");
	check("Recordings can be played and copied, but not cut", ["playStop", "copy", "selectAll", "undo", "delete", "renameLabel", "join", "splitTool"].every((id) => file.includes(id)) && ["cut", "split", "record", "addTrack"].every((id) => !file.includes(id)));
	check("Everything works in a session", list({ hasSession: true, isFile: false, area: "clips" }) === ids.join());

	const page = new DOMParser().parseFromString(await (await fetch("../../index.html")).text(), "text/html");
	const absent = COMMANDS.filter(({ id, hasButton }) => hasButton && !page.querySelector(`button[id="${id}"]`)).map(({ id }) => id);
	check("Commands with a button have one on the page", absent.length === 0, absent.join());
}

function checkDocking() {
	const container = document.createElement("div");
	const parked = document.createElement("div");
	container.style.cssText = "display: flex; width: 1000px; height: 600px";
	parked.hidden = true;
	document.body.append(container, parked);
	const names = { files: "left", clip: "right", sentence: "right", video: "right", timeline: undefined };
	const panels = Object.fromEntries(Object.entries(names).map(([id, side]) => [id, { title: id, element: document.createElement("div"), side }]));
	const tabs = (size, ...ids) => ({ type: "tabs", panels: ids, active: ids[0], size });
	const usual = { type: "split", direction: "row", children: [tabs(250, "files"), tabs(undefined, "timeline"), { type: "split", direction: "column", size: 250, children: [tabs(400, "clip", "sentence"), tabs(200, "video")] }] };
	const key = "phomeme-check-layout";
	localStorage.removeItem(key);
	const docking = new Docking(container, parked, panels, "timeline", usual, key);
	const describe = (node = docking.layout) => node.type === "tabs" ? node.panels.join("+") : `${node.direction}(${node.children.map(describe).join(" ")})`;
	const whole = describe();
	const click = (...ids) => {
		for (const id of ids) docking.getMenuItems().find((item) => item && item.label === id).action();
		return describe();
	};
	const getTicks = () => docking.getMenuItems().filter((item) => item && item.checked).map(({ label }) => label).join();
	check("Panels behind another tab are still ticked in the Window menu", getTicks() === "files,clip,sentence,video" && !docking.isVisible("sentence"), getTicks());
	const getHeight = (id) => docking.elements.get(docking.findGroup(id)).offsetHeight;
	const usualHeight = getHeight("video");
	const closed = click("sentence");
	check("Unticking a panel behind another tab closes it", closed === "row(files timeline column(clip video))" && getTicks() === "files,clip,video", closed);
	check("Ticking it adds its tab back, in front", click("sentence") === whole && docking.isVisible("sentence"), describe());
	check("Tabs go back in their usual order", click("clip", "clip") === whole, describe());
	check("Video opens below the clip settings, as tall as usual", click("video", "video") === whole && Math.abs(getHeight("video") - usualHeight) < 5, `${describe()} ${getHeight("video")} ${usualHeight}`);
	check("It doesn't matter which of them is open", click("clip", "video", "video") === "row(files timeline column(sentence video))" && click("clip") === whole, describe());
	check("They open above the video if that's all there is", click("clip", "sentence", "sentence") === "row(files timeline column(sentence video))" && click("clip") === whole, describe());
	const alone = click("clip", "sentence", "video", "video");
	check("With none of them open, they use the side of the window", alone === "row(files timeline video)" && click("clip", "sentence") === whole, `${alone} ${describe()}`);
	docking.move("clip", { group: docking.findGroup("files"), index: 1 });
	check("Panels follow the ones they belong with if those were moved", click("sentence", "sentence") === "row(files+clip+sentence timeline video)", describe());
	localStorage.removeItem(key);
	container.remove();
	parked.remove();
}

function checkSpinners() {
	const box = document.createElement("div");
	const canvas = document.createElement("canvas");
	box.append(canvas);
	const spinners = new Spinners(canvas);
	spinners.show([{ key: "a", x: 10, y: 20 }, { key: "b", x: 30, y: 20, back: "#ffffff" }]);
	const [a, b] = spinners.element.children;
	spinners.show([{ key: "b", x: 50, y: 20, back: "#ffffff" }, { key: "c", x: 70, y: 20 }]);
	check("Spinners keep turning while they move, and go once they're not needed", !a.isConnected && a.parentElement === null && b.parentElement === spinners.element && b.style.left === "50px" && spinners.element.children.length === 2);
	spinners.show([], [{ key: "band", left: 10, right: 40 }]);
	const [band] = spinners.element.children;
	spinners.show([], [{ key: "band", left: 20, right: 40 }]);
	check("Bands stay while they move", spinners.element.children.length === 1 && band.isConnected === box.isConnected && band.parentElement === spinners.element && band.style.left === "20px" && band.style.width === "20px");
	spinners.show([]);
	check("There are none once everything is ready", spinners.element.children.length === 0);

	// Two clips of a sentence, one by itself and one on a muted track
	const state = createState();
	addTrack(state);
	addTrack(state);
	const group = addGroup(state, "Voice", { audio: "audio" }, 10);
	for (const [i, start] of [0, 1, 3].entries()) addClip(state, group, state.tracks[0].id, start, 1, i);
	addClip(state, group, state.tracks[1].id, 0, 1, 5);
	state.tracks[1].muted = true;
	state.clips.forEach((clip) => clip.duration = 1);
	state.clips[0].sentence = state.clips[1].sentence = 99;
	const file = { buffer: null, blob: {}, status: "ready" };
	const coming = new Set();
	const library = { get: () => file, isMissing: () => false, shifter: { getKey: (run) => run.key, isComing: (key) => coming.has(key) }, crossfades: { isKnown: (state, fade) => fade.isKnown }, pitchLines: { wanted: [] } };
	const view = Object.assign(Object.create(TimelineView.prototype), { project: { state }, library: library, recording: null, lanes: { clientWidth: 500 }, scroller: { clientHeight: 300 }, runs: new Map(), playable: new Set(), edges: new Map(), selection: new Set(), scroll: 0, zoom: 0.01, range: null, isSingle: false });
	const lanes = new Map(state.tracks.map((track, i) => [track.id, { track: track, y: i * 100, height: 99 }]));
	const find = () => view.getSpinners(lanes, 300);
	const decoding = find();
	const isInside = (places) => places.length === 4 && places.every(({ x, y, back }, i) => x === [50, 150, 350, 50][i] && !back && y % 100 > 40);
	check("Every clip has a spinner inside it while its recording is decoded, even in sentences", isInside(decoding), JSON.stringify(decoding));
	Object.assign(file, { status: "waiting", blob: null });
	const queued = find();
	file.status = "downloading";
	check("They have one from when their download is waiting", isInside(queued) && isInside(find()));
	Object.assign(file, { status: "ready", blob: {} });
	view.zoom = 0.06;
	const small = find();
	check("A sentence shares one if its clips are too small for their own", small.length === 1 && small[0].key.startsWith("sentence") && small[0].back === "#8a9199", JSON.stringify(small));
	view.zoom = 0.01;
	const canvas2d = Object.assign(document.createElement("canvas"), { width: 500 }).getContext("2d");
	Object.assign(view, { continued: new Set(), fittedText: new Map(), titles: new WeakMap(), textWidths: new Map(), drawRow() {} });
	const getColor = () => {
		view.drawClip(canvas2d, state.clips[2], lanes.get(state.tracks[0].id));
		return [...canvas2d.getImageData(350, 60, 1, 1).data.slice(0, 3)].join();
	};
	const grey = getColor();
	for (const status of ["failed", "missing"]) {
		file.status = status;
		check(`Recordings which are ${status} don't have one, and aren't grey`, find().length === 0 && getColor() !== grey);
	}
	Object.assign(file, { buffer: {}, status: "ready" });
	check("Clips which are ready don't have one, and have their track's colour", find().length === 0 && grey === "39,43,48" && getColor() === "23,64,60", `${grey} then ${getColor()}`);
	library.pitchLines.wanted = [{ file: file, start: 0.5, end: 0.8 }];
	const searching = find();
	library.pitchLines.wanted = [{ file: file, start: 5, end: 6 }];
	check("Clips have one on their name while their peaks are found, which sentences share", searching.length === 3 && searching.every(({ back }) => back) && find().length === 0, JSON.stringify(searching));
	library.pitchLines.wanted = [];
	const clip = state.clips[2];
	view.runs.set(clip.id, { key: "stretched" });
	coming.add("stretched");
	const stretching = find();
	const changedColor = getColor();
	view.playable.clear();
	const opening = find();
	const wave = view.getWave.call(Object.assign(Object.create(view), { library: { ...library, shifter: { ...library.shifter, find: () => null } } }), clip);
	check("Clips are grey and flat until their sound is made for the first time, as they're silent", opening.length === 1 && opening[0].x === 350 && !opening[0].back && getColor() === grey && changedColor !== grey && wave.buffer === null && wave.peaks === null, JSON.stringify(opening));
	coming.clear();
	check("They get their colour back once it's made", find().length === 0 && getColor() === changedColor);
	check("Clips have one on their name while they're stretched again", stretching.length === 1 && stretching[0].x === 390 && stretching[0].y < 17 && Boolean(stretching[0].back) && find().length === 0, JSON.stringify(stretching));
	view.edges.set(clip.id, { before: { isKnown: true }, after: { isKnown: false } });
	check("They have one until the peaks for their fades are known", find().length === 1);
	view.zoom = 0.1;
	check("Tiny clips have no room for one", find().length === 0);

	const lines = new PitchLines(null);
	const recording = { duration: 10, detection: [] };
	const describe = (gaps) => gaps.map(({ start, end }) => `${start}-${end}`).join();
	const unknown = describe(lines.getGaps(recording, -1, 20));
	for (const [start, end] of [[2, 3], [5, 6]]) lines.add(lines.getLine(recording), { start, end, times: [], pitches: [] });
	check("The piano roll knows which parts of a recording have no pitch yet", unknown === "0-10" && describe(lines.getGaps(recording, 1, 20)) === "1-2,3-5,6-10" && describe(lines.getGaps(recording, 2.2, 2.8)) === "" && describe(lines.getGaps(recording, 2.5, 5.5)) === "3-5", describe(lines.getGaps(recording, 1, 20)));
	const item = (id, left, right, offset) => ({ clip: { id, start: left / 100, offset, duration: (right - left) / 100 }, file: recording, left, right });
	const roll = Object.assign(Object.create(PianoRoll.prototype), { studio: {}, pianoRoll: { clientHeight: 300 }, view: { library: { pitchLines: lines }, toX: (time) => time * 100, toTime: (x) => x / 100 } });
	Object.defineProperty(roll, "focus", { value: null });
	const found = roll.getLoading([{ items: [item(1, 0, 400, 2), item(2, 400, 410, 8)] }, { items: [item(3, 0, 100, 2)] }, { items: [item(4, 0, 100, 8)], isGhost: true }]);
	check("It's grey where notes aren't known, with a spinner in the biggest gap if there's room", found.bands.map(({ left, right }) => `${Math.round(left)}-${Math.round(right)}`).join() === "100-300,400-410" && found.places.length === 1 && Math.round(found.places[0].x) === 200 && found.places[0].y === 75, JSON.stringify(found));

	const files = new Library(null);
	const audio = Object.assign(files.add("audio", "a.wav", { duration: 1 }), { isListed: true, decoding: Promise.resolve() });
	const isDecoding = () => getFileRows(files, new Map(), [])[0].rows[0].isDecoding;
	const during = isDecoding();
	audio.decoding = null;
	check("The Files panel shows what's being decoded", during && !isDecoding());
}

export const controlChecks = [
	checkSpinners, checkDocking, checkConfirming, checkShortcuts, checkCommands, checkTyping, checkSeveral, checkTimes
];
