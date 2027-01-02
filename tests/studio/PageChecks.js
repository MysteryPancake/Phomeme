// Checks of the basics, using the real page with the mouse and keyboard. The other checks run parts of the editor by themselves, so
// they can't tell if the page puts them together wrong. This should have everything which would make the editor useless if it broke

const PIXELS = 100; // For every second
const HEIGHT = 100; // Of each track
const BODY = 60; // Pixels down a track, which is below the names of clips
const NAME = 5;
const BELOW = HEIGHT * 2 + 40; // Past the last track

// Opens the editor in a hidden frame. It has settings of its own, so it always starts with the defaults and never changes the user's
async function openPage() {
	const root = new URL("../../", import.meta.url).href;
	const html = await (await fetch(`${root}index.html`)).text();
	const frame = document.createElement("iframe");
	frame.style.cssText = "position: fixed; left: -3000px; top: 0; width: 1600px; height: 900px; border: 0";
	const setup = `<base href="${root}"><script>
		window.problems = [];
		window.addEventListener("error", (e) => window.problems.push(e.message));
		window.addEventListener("unhandledrejection", (e) => window.problems.push(String(e.reason)));
		const settings = new Map();
		Object.defineProperty(window, "localStorage", { value: {
			getItem: (key) => settings.has(key) ? settings.get(key) : null,
			setItem: (key, value) => settings.set(key, String(value)),
			removeItem: (key) => settings.delete(key)
		} });
	</script>`;
	frame.srcdoc = html.replace("<head>", () => `<head>${setup}`);
	await new Promise((resolve) => {
		frame.addEventListener("load", resolve, { once: true });
		document.body.append(frame);
	});
	// This is the same copy which the page is running
	const { studio } = await frame.contentWindow.eval(`import("${root}scripts/studio/Studio.js")`);
	return { frame, page: frame.contentWindow, studio };
}

export async function checkPage(check) {
	let opened;
	try {
		opened = await openPage();
	} catch (error) {
		check("The page opens", false, error);
		return;
	}
	try {
		await checkBasics(check, opened);
	} catch (error) {
		check("The checks of the page finish", false, error.stack);
	} finally {
		opened.frame.remove();
	}
}

async function checkBasics(check, { page, studio }) {
	const { addClip, addGroup, addTrack, clipEnd } = await import("../../scripts/studio/Clips.js");
	const { project, view, input } = studio;
	const { lanes, ruler } = view;
	// The browser only captures a real mouse
	for (const element of [lanes, ruler, studio.pianoRoll.pianoNotes]) element.setPointerCapture = () => {};

	// Every check also fails if the page had an error while doing it
	const expect = (name, found, wanted) => {
		const problems = page.problems.splice(0);
		check(name, found === wanted && problems.length === 0, [found === wanted ? found : `${found} instead of ${wanted}`, ...problems].join(", "));
	};
	const send = (type, x, y, keys = {}, target = lanes) => {
		const box = target.getBoundingClientRect();
		const Event = type === "dblclick" ? page.MouseEvent : page.PointerEvent;
		target.dispatchEvent(new Event(type, { bubbles: true, cancelable: true, button: 0, pointerId: 1, clientX: box.left + x, clientY: box.top + y, ...keys }));
	};
	const hold = ([fromX, fromY], [toX, toY], keys) => {
		send("pointermove", fromX, fromY, keys);
		send("pointerdown", fromX, fromY, keys);
		for (const part of [0.5, 1]) send("pointermove", fromX + (toX - fromX) * part, fromY + (toY - fromY) * part, keys);
	};
	const drag = (from, to, keys) => {
		hold(from, to, keys);
		send("pointerup", ...to, keys);
	};
	// Otherwise it could grab the end of what was selected before
	const dragNew = (from, to) => {
		studio.clearRange();
		drag(from, to);
	};
	const click = (x, y, keys) => drag([x, y], [x, y], keys);
	const press = (key, keys = {}) => {
		for (const type of ["keydown", "keyup"]) page.document.body.dispatchEvent(new page.KeyboardEvent(type, { bubbles: true, cancelable: true, key: key, code: key, ...keys }));
	};
	const ctrl = { ctrlKey: true };
	const round = (time) => Number(time.toFixed(3));
	const showRange = () => view.range && view.isRangeActive ? `${round(view.range.start)}-${round(view.range.end)} on ${view.range.top}-${view.range.bottom}` : "nothing";
	const showClips = () => project.state.tracks.map(({ id }) => project.state.clips.filter(({ track }) => track === id).sort((a, b) => a.start - b.start).map((clip) => `${round(clip.start)}-${round(clipEnd(clip))}`).join(" ")).join(" / ");
	const showSelected = () => studio.selected.map((clip) => round(clip.start)).join(" ");

	// Two tracks, with a 4 second clip at 2 seconds on the first
	const reset = (hasClip = true) => {
		studio.editing.setTool("select");
		project.change((state) => {
			Object.assign(state, { clips: [], tracks: [] });
			for (let i = 0; i < 2; i++) addTrack(state).height = HEIGHT;
			if (hasClip) addClip(state, addGroup(state, "Voice", { audio: audio.id }, 4), state.tracks[0].id, 2);
		});
		Object.assign(input, { canSnap: false, snapsTo: { clips: false, words: false, phonemes: false } });
		studio.clearRange();
		studio.select(new Set());
		studio.playback.seek(0);
		view.setView(0, 1 / PIXELS);
		view.draw();
	};
	expect("Startup creates no sessions or tabs", !studio.tabs.hasSession && !studio.tabs.sessions.length && !studio.tabs.open.length, true);
	expect("Files starts empty", page.document.querySelectorAll("#files [role=option]").length, 0);
	expect("Playback and the timeline wait for a session", page.document.getElementById("play").disabled && !lanes.clientWidth && !studio.pianoRoll.pianoNotes.clientWidth, true);
	const getHints = () => [...page.document.querySelectorAll(".hint")].filter((hint) => hint.getClientRects().length > 0).map((hint) => hint.textContent);
	expect("Blank panels say what to do", ["Drop files here, or right click to import", "Click + to start a session"].every((hint) => getHints().includes(hint)), true);
	page.document.getElementById("newProject").click();
	expect("The plus button creates the first session", studio.tabs.current.name, "Untitled Session");
	expect("A new session starts with one track and playback enabled", project.state.tracks.length === 1 && !page.document.getElementById("play").disabled, true);
	const audio = studio.library.addAudio("Voice.wav", null, new AudioBuffer({ length: 32000, sampleRate: 8000 }));

	const menuItem = (label) => [...page.document.querySelectorAll(".menu button")].find((button) => button.firstChild.textContent === label);
	const openMenu = (id) => page.document.getElementById(id).click();
	const rightClick = (target, x = 5, y = 5) => {
		for (const type of ["pointerdown", "pointerup", "contextmenu"]) send(type, x, y, { button: 2 }, target);
		return [...page.document.querySelectorAll(".menu button")].map((button) => button.firstChild.textContent);
	};
	const dismissMenu = () => page.document.activeElement.dispatchEvent(new page.KeyboardEvent("keydown", { bubbles: true, key: "Escape" }));
	const rect = (selector) => page.document.querySelector(selector).getBoundingClientRect();
	expect("Files and Timeline have no message once there's a session", getHints().some((hint) => hint.startsWith("Click +") || hint.startsWith("Drop files")), false);
	const status = page.document.getElementById("status");
	const statusHeight = status.offsetHeight;
	studio.setStatus("Too long ".repeat(100), "error");
	const errorColor = page.getComputedStyle(status).color;
	expect("Long errors stay on one line, with the rest in a tooltip", status.offsetHeight === statusHeight && status.title === status.textContent, true);
	studio.setStatus("Careful", "warning");
	expect("Warnings and errors have different colours", page.getComputedStyle(status).color !== errorColor && status.className === "warning", true);
	studio.setStatus("Ready");
	expect("The next message clears the colour", status.className, "");
	expect("File rows reach the edge when there is no scrollbar", rect("#files [role=option]").right, rect("#files").right);
	expect("Files and session headers line up", rect("#fileColumns").bottom, rect("#projects").bottom);
	openMenu("editMenu");
	menuItem("Preferences...").click();
	expect("Audio preferences have no divider above an empty footer", page.getComputedStyle(page.document.getElementById("audioSettings")).borderBottomWidth, "0px");
	page.document.getElementById("preferences").close();
	openMenu("timelineMenu");
	expect("Timeline has snapping and playback options", Boolean(menuItem("Snap to grid") && menuItem("Follow playhead")), true);
	menuItem("Add track").click();
	expect("Timeline adds a track", project.state.tracks.length, 2);
	openMenu("editMenu");
	menuItem("Undo").click();
	expect("Edit undoes adding a track", project.state.tracks.length, 1);
	openMenu("viewMenu");
	expect("View keeps note options without duplicating Window's Piano toggle", Boolean(!menuItem("Piano roll") && !menuItem("Piano") && menuItem("Auto-Fit") && !menuItem("Spectrogram")), true);
	openMenu("viewMenu");

	// Piano shares the visible time range even when docked away from Timeline.
	const { docking, pianoRoll } = studio;
	const pianoHeader = () => pianoRoll.pianoRoll.closest(".dock").querySelector(".tabs");
	const pianoHeight = pianoRoll.pianoRoll.clientHeight;
	expect("Piano starts without a header", pianoHeader().hidden, true);
	openMenu("windowMenu");
	menuItem("Show piano header").click();
	expect("Window makes the Piano tab available for dragging", !pianoHeader().hidden && pianoRoll.pianoRoll.clientHeight < pianoHeight, true);
	openMenu("windowMenu");
	menuItem("Hide piano header").click();
	expect("Window hides the header again", pianoHeader().hidden, true);
	openMenu("windowMenu");
	menuItem("Show piano header").click();
	rightClick(pianoHeader().firstChild);
	menuItem("Hide header").click();
	expect("Hiding the Piano header gives the space to the roll", pianoHeader().hidden && pianoRoll.pianoRoll.clientHeight === pianoHeight, true);
	openMenu("windowMenu");
	menuItem("Show piano header").click();
	expect("Window restores the Piano header", pianoHeader().hidden, false);
	rightClick(pianoHeader());
	menuItem("Hide header").click();
	openMenu("windowMenu");
	menuItem("Piano").click();
	expect("Window closes Piano", docking.isOpen("piano"), false);
	openMenu("windowMenu");
	expect("The header option stays in Window while Piano is closed", Boolean(menuItem("Show piano header")), true);
	openMenu("windowMenu");
	press("P", { shiftKey: true });
	expect("Piano remembers its hidden header when reopened", pianoHeader().hidden, true);
	expect("Shift+P reopens Piano below Timeline", pianoRoll.pianoNotes.clientWidth, lanes.clientWidth);
	docking.move("piano", { group: docking.findGroup("clip"), index: 1 });
	expect("Stacking panels restores their shared tabs", pianoHeader().hidden, false);
	view.draw();
	const middle = () => round(pianoRoll.view.toTime(pianoRoll.pianoNotes.clientWidth / 2));
	expect("Piano fits the narrower tab group", pianoRoll.pianoNotes.clientWidth > 0 && pianoRoll.pianoNotes.clientWidth < lanes.clientWidth, true);
	expect("The middle of Piano matches the middle of Timeline", middle(), round(view.toTime(lanes.clientWidth / 2)));
	const couldSnap = input.canSnap;
	input.canSnap = false;
	for (const type of ["pointerdown", "pointerup"]) send(type, pianoRoll.pianoNotes.clientWidth / 2, 40, {}, pianoRoll.pianoNotes);
	expect("Clicking the docked piano seeks to the same time", round(view.playhead), middle());
	input.canSnap = couldSnap;
	studio.playback.seek(0);
	docking.move("piano", { group: docking.findGroup("timeline"), index: 1 });
	view.draw();
	expect("Piano works with Timeline behind it", lanes.clientWidth === 0 && pianoRoll.pianoNotes.clientWidth > 0 && middle() === round(view.toTime(view.width / 2)), true);
	docking.setHeaderHidden("piano", false);
	docking.reset();
	expect("Reset layout hides the Piano header", pianoHeader().hidden, true);
	view.draw();

	openMenu("windowMenu");
	menuItem("Phonemes").click();
	expect("Window opens Phonemes", page.document.querySelector("#phonemePanel li")?.getClientRects().length, 1);
	docking.close("phonemes");
	view.draw();

	// Selecting time
	dragNew([100, BODY], [300, BODY]);
	expect("Dragging selects time in a new session", view.isRangeActive, true);
	reset(false);
	dragNew([100, BODY], [300, BODY]);
	expect("Dragging over an empty track selects that time", showRange(), "1-3 on 0-0");
	expect("The playhead moves to the start of it", round(view.playhead), 1);
	const chooseScale = (percent) => {
		openMenu("viewMenu");
		menuItem("UI scale").click();
		menuItem(`${percent}%`).click();
	};
	for (const percent of [75, 125, 200]) {
		chooseScale(percent);
		reset(false);
		const scale = percent / 100;
		expect(`The toolbar scales to ${percent}%`, page.document.getElementById("viewMenu").getBoundingClientRect().height, 40 * scale);
		expect(`The level meter stays beside snapping at ${percent}%`, Math.abs(rect("#meter").top - rect("#snapSize").top - 4 * scale) < 1, true);
		expect(`Track headers line up with lanes at ${percent}%`, Math.abs(rect(".track + .track").top - rect("#lanes").top - HEIGHT * scale) < 1, true);
		if (percent === 200) {
			openMenu("editMenu");
			const menu = menuItem("Preferences...").closest(".menu");
			expect("Edit fits the window at 200%", menu.getBoundingClientRect().bottom <= page.innerHeight, true);
			openMenu("editMenu");
		}
		dragNew([20 * scale, BODY * scale], [100 * scale, BODY * scale]);
		expect(`Dragging selects the same time at ${percent}%`, showRange(), "0.2-1 on 0-0");
	}
	chooseScale(100);
	reset();
	dragNew([300, BODY], [500, BODY]);
	openMenu("editMenu");
	menuItem("Ripple editing").click();
	menuItem("Ripple delete").click();
	expect("Ripple delete closes the gap between the two remaining pieces", showClips(), "2-3 3-4 / ");
	reset();
	const emptyMenu = rightClick(lanes, 800, BODY);
	expect("Empty lanes offer creation before paste", emptyMenu[0] === "Add sentence..." && !menuItem("Trim"), true);
	dismissMenu();
	studio.playback.seek(3);
	const clipMenu = rightClick(lanes, 400, BODY);
	expect("A plain clip has no sentence commands and ends with deletion", !menuItem("Sentence") && clipMenu.slice(-2).join() === "Delete,Ripple delete", true);
	menuItem("Trim").click();
	menuItem("Trim start to playhead").click();
	expect("Trim acts on the right-clicked clip", showClips(), "3-6 / ");
	reset();
	dragNew([300, BODY], [500, BODY]);
	const rangeMenu = rightClick(lanes, 400, BODY);
	expect("A range offers its own deletion commands", rangeMenu.slice(-3).join(), "Delete range,Delete whole clips,Ripple delete range");
	menuItem("Delete range").click();
	expect("Deleting from the range menu keeps both ends", showClips(), "2-3 5-6 / ");
	reset(false);
	const emptyRoll = rightClick(studio.pianoRoll.pianoNotes);
	expect("Empty piano roll space offers display settings without note edits", emptyRoll.includes("Auto-Fit") && !menuItem("Delete"), true);
	dismissMenu();
	expect("The keys put height reset first", rightClick(studio.pianoRoll.pianoKeys)[0], "Reset key height");
	dismissMenu();
	reset();
	dragNew([700, BODY], [900, BODY]);
	expect("Dragging beside a clip selects time", showRange(), "7-9 on 0-0");
	dragNew([900, BODY], [700, BODY]);
	expect("It can be dragged backwards", showRange(), "7-9 on 0-0");
	dragNew([700, BODY], [900, HEIGHT + BODY]);
	expect("It can be dragged over several tracks", showRange(), "7-9 on 0-1");
	dragNew([300, BODY], [500, BODY]);
	expect("Dragging inside a clip selects time", `${showRange()}, ${showClips()}`, "3-5 on 0-0, 2-6 / ");
	dragNew([100, BODY], [500, BODY]);
	expect("Dragging from empty space into a clip selects time", showRange(), "1-5 on 0-0");
	dragNew([100, BELOW], [300, HEIGHT + BODY]);
	expect("Dragging from below the tracks selects time", view.isRangeActive && round(view.range.end), 3);
	dragNew([700, BODY], [900, BODY]);
	drag([900, BODY], [800, BODY]);
	expect("Dragging the end of the selected time changes it", showRange(), "7-8 on 0-0");
	click(1000, BODY);
	expect("Clicking clears the selected time and moves the playhead", `${showRange()} ${round(view.playhead)}`, "nothing 10");
	hold([700, BODY], [900, BODY]);
	const during = showRange();
	press("Escape");
	expect("Escape cancels selecting time", `${during}, ${showRange()}, ${input.isDragging}`, "7-9 on 0-0, nothing, false");
	for (const tool of ["split", "slip", "ripple", "drift", "glide"]) {
		reset();
		studio.editing.setTool(tool);
		drag([700, BODY], [900, BODY]);
		expect(`Empty space can be selected with the ${tool} tool`, showRange(), "7-9 on 0-0");
	}
	reset();
	Object.assign(input, { canSnap: false, snapsTo: { clips: true, words: true, phonemes: true } });
	drag([103, BODY], [203, BODY]);
	expect("The selected time snaps to clips", showRange(), "1.03-2 on 0-0");

	// Selecting and changing clips
	reset();
	click(400, NAME);
	expect("Clicking a clip's name selects it", showSelected(), "2");
	click(900, BODY);
	expect("Clicking empty space selects nothing", showSelected(), "");
	drag([400, NAME], [500, NAME]);
	expect("Dragging a clip's name moves it", showClips(), "3-7 / ");
	press("z", ctrl);
	expect("Ctrl+Z puts it back", showClips(), "2-6 / ");
	press("y", ctrl);
	expect("Ctrl+Y moves it again", showClips(), "3-7 / ");
	reset();
	drag([400, NAME], [400, HEIGHT + NAME]);
	expect("Clips can be dragged to other tracks", showClips(), " / 2-6");
	reset();
	drag([600, BODY], [500, BODY]);
	drag([200, BODY], [300, BODY]);
	expect("Dragging the edges of a clip trims it", showClips(), "3-5 / ");
	reset();
	hold([400, NAME], [500, NAME]);
	press("Escape");
	expect("Escape cancels moving a clip", showClips(), "2-6 / ");

	// Commands
	press("a", ctrl);
	expect("Ctrl+A selects every clip", showSelected(), "2");
	press("Delete");
	expect("Delete removes the selected clip", showClips(), " / ");
	reset();
	drag([300, BODY], [400, BODY]);
	press("Delete");
	expect("Delete cuts out the selected time", showClips(), "2-3 4-6 / ");
	reset();
	click(400, NAME);
	press("c", ctrl);
	click(800, BODY);
	press("v", ctrl);
	expect("Copying and pasting a clip puts it at the playhead", showClips(), "2-6 8-12 / ");
	reset();
	studio.editing.setTool("split");
	click(400, BODY);
	expect("The split tool splits a clip", showClips(), "2-4 4-6 / ");

	// The playhead
	reset();
	send("pointerdown", 300, 5, {}, ruler);
	send("pointermove", 500, 5, {}, ruler);
	send("pointerup", 500, 5, {}, ruler);
	expect("Dragging on the ruler moves the playhead", `${round(view.playhead)} ${input.isDragging}`, "5 false");

	// Images
	reset(false);
	const canvas = new OffscreenCanvas(64, 32);
	const context = canvas.getContext("2d");
	context.fillStyle = "#ff0000";
	context.fillRect(0, 0, 64, 32);
	const transfer = new page.DataTransfer();
	transfer.items.add(new page.File([await canvas.convertToBlob()], "Photo.png", { type: "image/png" }));
	const box = lanes.getBoundingClientRect();
	lanes.dispatchEvent(new page.DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer, clientX: box.left + 200, clientY: box.top + BODY }));
	const waitFor = async (test) => {
		for (let i = 0; i < 100 && !test(); i++) await new Promise((resolve) => setTimeout(resolve, 30));
	};
	await waitFor(() => project.state.clips.length > 0);
	expect("Dropping an image on a track adds a clip", showClips(), "2-7 / ");
	const [photo] = project.state.clips;
	const getPixel = (time) => {
		view.draw();
		return [...lanes.getContext("2d").getImageData(Math.round(view.toX(time) * lanes.width / lanes.clientWidth), Math.round(BODY * lanes.width / lanes.clientWidth), 1, 1).data].join();
	};
	studio.select(new Set());
	await waitFor(() => getPixel(3.1) === "255,0,0,255");
	expect("The image is drawn once, at the start of its clip", [2.1, 3.1, 6.3].map((time) => getPixel(time) === "255,0,0,255").join(), "true,true,false");
	const { scroll, zoom } = view;
	view.setView(5, zoom, null, true);
	expect("It stays in view while its clip does", [5.1, 6.3].map((time) => getPixel(time) === "255,0,0,255").join(), "true,true");
	view.setView(scroll, zoom);
	view.draw();
	studio.playback.seek(4);
	const getCell = () => studio.videoPanel.cells.get(project.state.tracks[0].id);
	await waitFor(() => getCell()?.shown);
	expect("The Video panel shows the image", getCell()?.shown ? [...getCell().context.getImageData(10, 10, 1, 1).data].join() : "nothing", "255,0,0,255");
	drag([700, BODY], [1000, BODY]);
	expect("Dragging its end makes it longer", showClips(), "2-10 / ");
	studio.playback.seek(9);
	expect("The image is still there", Boolean(getCell().shown) && !getCell().element.hidden, true);
	studio.playback.seek(11);
	expect("It's gone after the clip ends", getCell().element.hidden, true);
	const list = page.document.getElementById("files");
	const fileMenu = rightClick([...list.children].find((row) => row.textContent.includes("Photo")));
	expect("A file offers placement and organisation without general import actions", fileMenu.includes("Add at playhead") && !menuItem("New folder") && !menuItem("Import..."), true);
	dismissMenu();
	expect("Empty Files space has the general actions", rightClick(list).join(), "Import...,Add preset...,New folder,Select all");
	dismissMenu();

	// Recordings without any sound
	const { singlePicture } = studio;
	const getSingle = () => [...singlePicture.cells.values()][0];
	expect("Sessions have no picture over the timeline", singlePicture.element.hidden, true);
	studio.tabs.openFile(studio.library.get(project.state.groups.find(({ id }) => id === photo.group).files.image));
	await waitFor(() => getSingle()?.shown);
	expect("Opening an image shows it", getSingle()?.shown ? [...getSingle().context.getImageData(10, 10, 1, 1).data].join() : "nothing", "255,0,0,255");
	studio.playback.goToEnd();
	expect("It's still there at the end", Boolean(getSingle().shown) && !getSingle().element.hidden, true);
	drag([view.toX(1), BODY], [view.toX(3), BODY]);
	expect("Time can be selected through it", showRange(), "1-3 on 0-0");
	const shades = await (await fetch(new URL("shades.mp4", import.meta.url))).blob();
	await studio.files.import([new page.File([shades], "Shades.mp4", { type: "video/mp4" })]);
	const video = studio.library.listed.find(({ kind }) => kind === "video");
	studio.tabs.openFile(video, true);
	// Each of its pictures is 0.1 seconds, except in browsers which can't decode ahead
	const isShowing = (time) => {
		const cell = getSingle();
		if (!cell || cell.isWaiting) return false;
		return cell.shown ? Math.abs(cell.shown.time / 1e6 - time) < 0.01 : !cell.video.hidden && Math.abs(cell.video.currentTime - time) < 0.11;
	};
	studio.playback.seek(1.25);
	await waitFor(() => isShowing(1.2));
	expect("Opening a video without sound shows it at the playhead", isShowing(1.2), true);
	studio.playback.goToEnd();
	await waitFor(() => isShowing(3.9));
	expect("Its last picture stays at the end", isShowing(3.9), true);

	// A recording by itself
	studio.tabs.openFile(audio, true);
	expect("Sound has no picture over its waveform", singlePicture.element.hidden, true);
	expect("Single view hides Piano without closing it", docking.isOpen("piano") && !pianoRoll.pianoNotes.clientWidth, true);
	openMenu("viewMenu");
	expect("Single View has spectrogram options", Boolean(menuItem("Spectrogram") && menuItem("Spectrogram scale") && !menuItem("Piano roll")), true);
	openMenu("viewMenu");
	drag([view.toX(1), BODY], [view.toX(3), BODY]);
	expect("Dragging selects time in a recording", showRange(), "1-3 on 0-0");
	const transcript = studio.library.addTranscript("Voice.json", [
		{ name: "words", labels: [{ start: 0, end: 1, label: "go" }] },
		{ name: "phones", labels: [{ start: 0, end: 0.5, label: "g" }, { start: 0.5, end: 1, label: "ow" }] }
	]);
	studio.tabs.openFile(transcript, true);
	view.draw();
	const labelMenu = (tier) => {
		const box = view.getLabelBox(project.state.clips[0], tier, 0);
		return rightClick(lanes, box.x + box.width / 2, box.y + box.height / 2);
	};
	const wordMenu = labelMenu(0);
	expect("A word puts rename first and both deletion options last", [wordMenu[0], ...wordMenu.slice(-2)].join(), 'Rename "go",Delete word,Delete word only (keep phonemes)');
	dismissMenu();
	const phoneMenu = labelMenu(1);
	expect("A phoneme offers its own split and deletion actions", phoneMenu.includes("Split phoneme") && phoneMenu.at(-1) === "Delete phoneme" && !menuItem("Delete word"), true);
	dismissMenu();
}
