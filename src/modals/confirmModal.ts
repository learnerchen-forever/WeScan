import { App, Modal } from "obsidian";

export interface ConfirmOptions {
	title: string;
	body: string;
	confirmText: string;
	cancelText: string;
}

/** Small yes/no dialog; resolves false when dismissed with Esc or the X button. */
export class ConfirmModal extends Modal {
	private settled = false;

	constructor(
		app: App,
		private options: ConfirmOptions,
		private resolve: (confirmed: boolean) => void,
	) {
		super(app);
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("wescan-confirm-modal");
		contentEl.createEl("h3", { text: this.options.title });
		contentEl.createEl("p", { text: this.options.body });
		const row = contentEl.createDiv({ cls: "wescan-modal-buttons" });
		const cancelBtn = row.createEl("button", { text: this.options.cancelText });
		cancelBtn.addEventListener("click", () => this.finish(false));
		const confirmBtn = row.createEl("button", {
			text: this.options.confirmText,
			cls: "mod-warning",
		});
		confirmBtn.addEventListener("click", () => this.finish(true));
	}

	onClose(): void {
		this.contentEl.empty();
		if (!this.settled) {
			this.settled = true;
			this.resolve(false);
		}
	}

	private finish(confirmed: boolean): void {
		if (!this.settled) {
			this.settled = true;
			this.resolve(confirmed);
		}
		this.close();
	}
}

export function confirmDialog(app: App, options: ConfirmOptions): Promise<boolean> {
	return new Promise<boolean>((resolve) => {
		new ConfirmModal(app, options, resolve).open();
	});
}
