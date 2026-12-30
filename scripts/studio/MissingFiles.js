// The window which lists missing files, so they can be located

export class MissingFiles {
	// "getFiles" returns { audio, name, clips } for each missing file. The actions are
	// { locate(audio), search(), searchRemembered() }
	constructor(dialog, getFiles, actions) {
		this.dialog = dialog;
		this.getFiles = getFiles;
		this.actions = actions;
		this.locked = []; // Remembered folders which the browser has to ask about before they can be read
		this.message = dialog.querySelector(".message");
		this.list = dialog.querySelector("ul");
		this.searchButton = dialog.querySelector(".search");
		this.searchButton.addEventListener("click", () => actions.search());
		this.rememberedButton = dialog.querySelector(".remembered");
		this.rememberedButton.addEventListener("click", () => actions.searchRemembered());
		dialog.querySelector(".close").addEventListener("click", () => dialog.close());
	}

	// Shows what's missing now, or closes if nothing is. "isNearby" is whether it knows which folder to suggest
	show(message, isNearby = false) {
		const files = this.getFiles();
		if (files.length === 0) {
			this.dialog.close();
			return;
		}
		this.message.textContent = message;
		this.searchButton.textContent = isNearby ? "Look in the same folder..." : "Look in a folder...";
		const [first, ...others] = this.locked;
		const canAsk = this.locked.length > 0 && !isNearby;
		this.rememberedButton.hidden = this.locked.length === 0;
		if (first) {
			this.rememberedButton.textContent = others.length === 0 ? `Look in ${first.name}` : "Look in remembered folders";
			this.rememberedButton.title = this.locked.map((folder) => folder.name).join(", ");
		}
		this.rememberedButton.classList.toggle("primary", canAsk);
		this.searchButton.classList.toggle("primary", !canAsk);
		this.list.replaceChildren(...files.map(({ audio, name, clips }) => {
			const item = document.createElement("li");
			const label = document.createElement("span");
			label.className = "name";
			label.textContent = name;
			label.title = name;
			const uses = document.createElement("span");
			uses.className = "uses";
			uses.textContent = `${clips} clip${clips === 1 ? "" : "s"}`;
			const button = document.createElement("button");
			button.textContent = "Locate...";
			button.setAttribute("aria-label", `Locate ${name}`);
			button.addEventListener("click", () => this.actions.locate(audio));
			item.append(label, uses, button);
			return item;
		}));
		if (!this.dialog.open) this.dialog.showModal();
		(canAsk ? this.rememberedButton : this.searchButton).focus();
	}
}
