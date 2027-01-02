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
	for (const element of [lanes, ruler]) element.setPointerCapture = () => {};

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
	const audio = studio.library.addAudio("Voice.wav", null, new AudioBuffer({ length: 32000, sampleRate: 8000 }));

	expect("The page opens without errors", project.state.tracks.length > 0, true);

	// Selecting time
	dragNew([100, BODY], [300, BODY]);
	expect("Dragging selects time in a new session", view.isRangeActive, true);
	reset(false);
	dragNew([100, BODY], [300, BODY]);
	expect("Dragging over an empty track selects that time", showRange(), "1-3 on 0-0");
	expect("The playhead moves to the start of it", round(view.playhead), 1);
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

	// A recording by itself
	studio.tabs.openFile(audio, true);
	drag([view.toX(1), BODY], [view.toX(3), BODY]);
	expect("Dragging selects time in a recording", showRange(), "1-3 on 0-0");
}
