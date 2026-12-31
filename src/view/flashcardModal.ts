import { Modal, setIcon } from "obsidian";
import { t, type I18nKey } from "../i18n";
import { ICON_CARDS } from "../icons";
import type { MasteryKind } from "../service/mastery";
import { cardDefinitions, cardExamples, type VocabGroupView } from "../service/vocab";
import type WeScanPlugin from "../main";

type FlashcardScope = "all" | "review" | "unmastered";

const SCOPES: readonly FlashcardScope[] = ["all", "review", "unmastered"];
const SCOPE_LABEL_KEY: Record<FlashcardScope, I18nKey> = {
	all: "flash.scope.all",
	review: "flash.scope.review",
	unmastered: "flash.scope.unmastered",
};

/**
 * Word cards over the local vocabulary imported into the vault. Mirrors
 * PenSync's flashcard overlay: scope chips (all / needs review / not mastered),
 * tap to flip, definitions and examples on the back, and review/mastery marks.
 */
export class FlashcardModal extends Modal {
	private filter: FlashcardScope = "all";
	private index = 0;
	private flipped = false;

	constructor(private readonly plugin: WeScanPlugin) {
		super(plugin.app);
	}

	onOpen(): void {
		this.modalEl.addClass("wescan-flash-modal");
		this.contentEl.addClass("wescan-flash-content");
		this.scope.register([], "ArrowLeft", () => {
			this.go(-1);
			return false;
		});
		this.scope.register([], "ArrowRight", () => {
			this.go(1);
			return false;
		});
		this.render();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private buildDeck(): VocabGroupView[] {
		const groups = this.plugin.buildFlashcardGroups();
		if (this.filter === "review") return groups.filter((group) => group.review);
		if (this.filter === "unmastered") return groups.filter((group) => !group.mastered);
		return groups;
	}

	private currentPos(total: number): number {
		if (total <= 0) return -1;
		if (this.index < 0) return 0;
		if (this.index >= total) return total - 1;
		return this.index;
	}

	private clampIndex(total: number): void {
		if (total <= 0) {
			this.index = 0;
			this.flipped = false;
		} else if (this.index >= total) {
			this.index = total - 1;
			this.flipped = false;
		} else if (this.index < 0) {
			this.index = 0;
		}
	}

	private go(delta: number): void {
		const total = this.buildDeck().length;
		if (total === 0) return;
		const pos = this.currentPos(total);
		this.index = (pos + delta + total) % total;
		this.flipped = false;
		this.render();
	}

	private mark(kind: MasteryKind): void {
		const deck = this.buildDeck();
		const pos = this.currentPos(deck.length);
		const group = pos >= 0 ? deck[pos] : undefined;
		if (!group) return;
		this.plugin.setVocabMastery(group.key, kind);
		this.flipped = false;
		if (this.filter === "all") {
			this.index = deck.length > 0 ? (pos + 1) % deck.length : 0;
		} else {
			const after = this.buildDeck();
			this.index = after.length === 0 ? 0 : Math.min(pos, after.length - 1);
		}
		this.render();
	}

	private render(): void {
		this.contentEl.empty();
		const deck = this.buildDeck();
		this.clampIndex(deck.length);
		const pos = this.currentPos(deck.length);
		const total = deck.length;

		const header = this.contentEl.createDiv({ cls: "wescan-flash-header" });
		const titles = header.createDiv({ cls: "wescan-flash-titles" });
		titles.createDiv({ cls: "wescan-flash-title", text: t("flash.title") });
		titles.createDiv({
			cls: "wescan-flash-sub",
			text: t("flash.subtitle", {
				scope: t(SCOPE_LABEL_KEY[this.filter]),
				current: pos < 0 ? 0 : pos + 1,
				total,
			}),
		});

		this.renderScopes();

		if (total === 0 || pos < 0) {
			this.renderEmpty();
			return;
		}

		this.renderCard(deck[pos]);
		this.renderActions();
	}

	private renderScopes(): void {
		const row = this.contentEl.createDiv({ cls: "wescan-flash-scopes" });
		for (const value of SCOPES) {
			const active = this.filter === value;
			const btn = row.createEl("button", {
				cls: `wescan-flash-chip${active ? " is-active" : ""}`,
				text: t(SCOPE_LABEL_KEY[value]),
			});
			btn.type = "button";
			btn.addEventListener("click", () => {
				if (this.filter === value) return;
				this.filter = value;
				this.index = 0;
				this.flipped = false;
				this.render();
			});
		}
	}

	private renderEmpty(): void {
		const empty = this.contentEl.createDiv({ cls: "wescan-flash-empty" });
		const icon = empty.createDiv({ cls: "wescan-flash-empty-icon" });
		setIcon(icon, ICON_CARDS);
		empty.createDiv({
			cls: "wescan-flash-empty-title",
			text: t(this.filter === "all" ? "flash.empty.all" : "flash.empty.filtered"),
		});
		empty.createDiv({
			cls: "wescan-flash-empty-hint",
			text: t(this.filter === "all" ? "flash.empty.allHint" : "flash.empty.filteredHint"),
		});
		if (this.filter !== "all" && this.plugin.buildFlashcardGroups().length > 0) {
			const btn = empty.createEl("button", {
				cls: "wescan-flash-view-all",
				text: t("flash.viewAll"),
			});
			btn.type = "button";
			btn.addEventListener("click", () => {
				this.filter = "all";
				this.index = 0;
				this.flipped = false;
				this.render();
			});
		}
	}

	private renderCard(group: VocabGroupView): void {
		const card = this.contentEl.createEl("button", {
			cls: `wescan-flash-card${this.flipped ? " is-flipped" : ""}`,
		});
		card.type = "button";
		card.addEventListener("click", () => {
			this.flipped = !this.flipped;
			this.render();
		});

		if (!this.flipped) {
			const front = card.createDiv({ cls: "wescan-flash-front" });
			front.createDiv({ cls: "wescan-flash-word", text: group.key });
			if (group.phonetic.length > 0) {
				front.createDiv({ cls: "wescan-flash-phonetic", text: group.phonetic });
			}
			this.renderLabels(front, group);
			this.renderStatus(front, group);
			front.createDiv({ cls: "wescan-flash-hint", text: t("flash.tapReveal") });
			return;
		}

		const back = card.createDiv({ cls: "wescan-flash-back" });
		const top = back.createDiv({ cls: "wescan-flash-back-head" });
		top.createSpan({ cls: "wescan-flash-back-word", text: group.key });
		if (group.phonetic.length > 0) {
			top.createSpan({ cls: "wescan-flash-back-phonetic", text: group.phonetic });
		}
		this.renderLabels(back, group);
		back.createDiv({ cls: "wescan-flash-divider" });

		const scroll = back.createDiv({ cls: "wescan-flash-scroll" });
		const defs = cardDefinitions(group);
		if (defs.length > 0) {
			scroll.createDiv({ cls: "wescan-flash-section", text: t("flash.definitions") });
			const list = scroll.createDiv({ cls: "wescan-flash-defs" });
			for (const def of defs) {
				const row = list.createDiv({ cls: "wescan-flash-def" });
				row.createSpan({ cls: "wescan-flash-bullet", text: "•" });
				row.createSpan({ cls: "wescan-flash-def-text", text: def.text });
			}
		}
		const examples = cardExamples(group);
		if (examples.length > 0) {
			scroll.createDiv({ cls: "wescan-flash-section", text: t("flash.examples") });
			for (const ex of examples) {
				const item = scroll.createDiv({ cls: "wescan-flash-example" });
				if (ex.en.length > 0) item.createDiv({ cls: "wescan-flash-example-en", text: ex.en });
				if (ex.cn.length > 0) item.createDiv({ cls: "wescan-flash-example-cn", text: ex.cn });
			}
		}
		back.createDiv({ cls: "wescan-flash-hint", text: t("flash.tapBack") });
	}

	private renderLabels(parent: HTMLElement, group: VocabGroupView): void {
		if (group.labels.length === 0) return;
		const row = parent.createDiv({ cls: "wescan-flash-labels" });
		for (const label of group.labels.slice(0, 4)) {
			row.createSpan({ cls: "wescan-flash-tag", text: label });
		}
	}

	private renderStatus(parent: HTMLElement, group: VocabGroupView): void {
		const row = parent.createDiv({ cls: "wescan-flash-status" });
		if (group.mastered) {
			row.createSpan({ cls: "wescan-flash-tag is-accent", text: t("flash.status.mastered") });
		} else if (group.review) {
			row.createSpan({ cls: "wescan-flash-tag is-warn", text: t("flash.status.review") });
		} else {
			row.createSpan({ cls: "wescan-flash-tag", text: t("flash.status.unmarked") });
		}
	}

	private renderActions(): void {
		const footer = this.contentEl.createDiv({ cls: "wescan-flash-actions" });
		const marks = footer.createDiv({ cls: "wescan-flash-marks" });
		const reviewBtn = marks.createEl("button", {
			cls: "wescan-flash-action is-review",
			text: t("flash.action.review"),
		});
		reviewBtn.type = "button";
		reviewBtn.addEventListener("click", () => this.mark("review"));
		const masteredBtn = marks.createEl("button", {
			cls: "wescan-flash-action is-mastered",
			text: t("flash.action.mastered"),
		});
		masteredBtn.type = "button";
		masteredBtn.addEventListener("click", () => this.mark("mastered"));

		const nav = footer.createDiv({ cls: "wescan-flash-nav" });
		const prevBtn = nav.createEl("button", { cls: "wescan-flash-nav-btn", text: t("flash.prev") });
		prevBtn.type = "button";
		prevBtn.addEventListener("click", () => this.go(-1));
		const nextBtn = nav.createEl("button", { cls: "wescan-flash-nav-btn", text: t("flash.next") });
		nextBtn.type = "button";
		nextBtn.addEventListener("click", () => this.go(1));
	}
}
