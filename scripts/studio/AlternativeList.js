// A list of different ways to say something, in the Sentence panel and the window for typing a sentence. Pointing at one plays it

export const LISTEN_DELAY = 80; // Milliseconds over one before it plays, so moving past others is silent

// Shows what an alternative is made of, see describeOption in Mixing.js
function createOptionText({ before, pieces, after }) {
	const element = document.createElement("span");
	element.className = "alternative";
	pieces.forEach((text, i) => {
		const piece = document.createElement("b");
		piece.textContent = text;
		element.append(i > 0 ? " | " : before ? `${before} ` : "", piece);
	});
	if (after) element.append(` ${after}`);
	return element;
}

export class AlternativeList {
	// "onPoint" gets the option under the mouse, or null once there isn't one. "onChoose" gets the position of the one which was clicked
	constructor(mixing, element, { onPoint, onChoose }) {
		Object.assign(this, { mixing, element, onPoint });
		this.options = [];
		this.pointed = null; // The option under the mouse
		const find = (e) => {
			const item = e.target.closest("button");
			return item ? [...element.children].indexOf(item) : -1;
		};
		// The list can appear or change under a mouse which isn't moving, and that shouldn't interrupt anything
		let place = "";
		element.addEventListener("pointermove", (e) => {
			const moved = `${e.clientX} ${e.clientY}`;
			const option = this.options[find(e)] || null;
			if (moved === place || option === this.pointed) return;
			place = moved;
			this.pointed = option;
			if (option) onPoint(option);
		});
		element.addEventListener("pointerleave", () => this.leave());
		element.addEventListener("click", (e) => {
			if (find(e) >= 0) onChoose(find(e));
		});
	}

	leave() {
		if (!this.pointed) return;
		this.pointed = null;
		this.onPoint(null);
	}

	show(options) {
		this.pointed = null;
		this.options = options;
		this.element.hidden = options.length === 0;
		this.element.replaceChildren(...options.map((option, i) => {
			const description = this.mixing.describeOption(option);
			const button = document.createElement("button");
			button.type = "button";
			button.tabIndex = -1; // The window uses the arrow keys instead, from its text box
			button.id = `${this.element.id}${i}`;
			button.setAttribute("role", "option");
			button.title = `${description.pieces.join(" | ")} (${description.names.join(", ")})`;
			const length = document.createElement("span");
			length.className = "length";
			length.textContent = description.length;
			button.append(createOptionText(description), length);
			return button;
		}));
	}

	// Highlights the one in this position, or none
	mark(index) {
		[...this.element.children].forEach((item, i) => item.setAttribute("aria-selected", i === index));
	}
}
