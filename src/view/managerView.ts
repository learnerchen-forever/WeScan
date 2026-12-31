import { ItemView, Notice, WorkspaceLeaf } from "obsidian";
import { t, I18nKey } from "../i18n";
import { ICON_WESCAN } from "../icons";
import { confirmDialog } from "../modals/confirmModal";
import { compactText, formatBytes, formatEpochMs, vocabularyPreview } from "../service/format";
import { libraryDisplayTitle } from "../service/library";
import type {
	ExcerptItem,
	LibraryItem,
	RecordingItem,
	ResourceType,
	VocabularyItem,
} from "../types";
import type WeScanPlugin from "../main";
import type { PendingItem, PenSnapshot } from "../main";

export const VIEW_TYPE_WESCAN_MANAGER = "wescan-manager";

const TYPE_ORDER: readonly ResourceType[] = [0, 1, 2];
const TYPE_LABEL_KEY: readonly I18nKey[] = [
	"view.type.excerpt",
	"view.type.vocabulary",
	"view.type.recording",
];

/** Source segment inside one data type: on the pen, cached off-pen, or local files. */
type SourceKey = "pen" | "cache" | "local";

/** One row of the on-pen or cached list. */
interface Entry {
	key: string;
	type: ResourceType;
	id: string;
	title: string;
	preview: string;
	meta: string;
	item: PendingItem;
}

interface TypeCounts {
	excerpts: number;
	vocabulary: number;
	recordings: number;
}

function countTypes(entries: Entry[]): TypeCounts {
	const counts: TypeCounts = { excerpts: 0, vocabulary: 0, recordings: 0 };
	for (const entry of entries) {
		if (entry.type === 0) counts.excerpts += 1;
		else if (entry.type === 1) counts.vocabulary += 1;
		else counts.recordings += 1;
	}
	return counts;
}

/**
 * Data manager organized the same way as the pen's own companion app:
 * first by data type (excerpts / vocabulary / recordings), then by source
 * (on the pen / local vault / cached off-pen items).
 *
 * Browsing and importing never touch pen sync state, and WeScan never deletes
 * files in the vault. Only items already imported into the vault can be
 * deleted from the pen.
 */
export class ManagerView extends ItemView {
	private type: ResourceType = 0;
	private source: SourceKey = "pen";
	private snapshot: PenSnapshot | null = null;
	private loading = false;
	private busy = false;
	private statusText = "";
	private errorText = "";
	private refreshToken = 0;
	private closed = false;

	private headerEl!: HTMLElement;
	private mainEl!: HTMLElement;
	private statusEl!: HTMLElement;

	constructor(
		leaf: WorkspaceLeaf,
		private plugin: WeScanPlugin,
	) {
		super(leaf);
	}

	getViewType(): string {
		return VIEW_TYPE_WESCAN_MANAGER;
	}

	getDisplayText(): string {
		return t("view.title");
	}

	getIcon(): string {
		return ICON_WESCAN;
	}

	async onOpen(): Promise<void> {
		this.closed = false;
		this.contentEl.empty();
		this.contentEl.addClass("wescan-view");
		this.headerEl = this.contentEl.createDiv({ cls: "wescan-header" });
		this.mainEl = this.contentEl.createDiv({ cls: "wescan-main" });
		this.statusEl = this.contentEl.createDiv({ cls: "wescan-status" });
		this.renderAll();
		await this.refresh();
	}

	async onClose(): Promise<void> {
		this.closed = true;
		this.refreshToken += 1;
		this.contentEl.empty();
		// Closing the WeScan view releases the device connection right away.
		void this.plugin.disconnectPen();
	}

	/** Called by the plugin when library paths, mastery or connection state changes. */
	onPluginDataChanged(): void {
		if (this.closed) return;
		this.renderAll();
	}

	// -- data -----------------------------------------------------------------

	async refresh(): Promise<void> {
		if (this.loading || this.busy) return;
		await this.plugin.reconcileLibraryPaths();
		if (this.closed) return;
		const token = ++this.refreshToken;
		this.loading = true;
		this.errorText = "";
		this.statusText = t("view.connecting");
		this.renderAll();

		try {
			const snapshot = await this.plugin.fetchPenSnapshot((kind, detail) => {
				if (token !== this.refreshToken) return;
				if (kind === "scanning" && detail) {
					this.setStatus(t("view.scanning", { done: detail.done, total: detail.total }));
				} else if (kind === "verifying-candidate") {
					this.setStatus(t("view.verifying"));
				} else if (kind === "verifying-saved") {
					this.setStatus(t("view.connecting"));
				}
			});
			if (token !== this.refreshToken) return;
			this.snapshot = snapshot;
		} catch (err) {
			if (token !== this.refreshToken) return;
			// Never keep presenting the previous pen listing as current: if the
			// refresh failed the view must say so instead of showing stale rows.
			this.snapshot = null;
			this.errorText = t("view.loadFailed", { msg: (err as Error).message });
		} finally {
			if (token === this.refreshToken) {
				this.loading = false;
				this.statusText = "";
				this.renderAll();
			}
		}
	}

	private pendingItems(type: ResourceType): PendingItem[] {
		const snapshot = this.snapshot;
		if (!snapshot) return [];
		if (type === 0) return snapshot.excerpts;
		if (type === 1) return snapshot.vocabulary;
		return snapshot.recordings;
	}

	private pendingCount(type: ResourceType): number | null {
		if (!this.snapshot) return null;
		return this.pendingItems(type).length;
	}

	private localItems(type: ResourceType): LibraryItem[] {
		return this.plugin.library.sortedByImportDesc().filter((item) => item.type === type);
	}

	private describeItem(type: ResourceType, item: PendingItem): { title: string; preview: string; meta: string } {
		const title = this.plugin.displayTitle(type, item);
		if (type === 0) {
			const excerpt = item as ExcerptItem;
			return { title, preview: compactText(excerpt.content, 120), meta: "" };
		}
		if (type === 1) {
			const vocab = item as VocabularyItem;
			return { title, preview: vocabularyPreview(vocab, 90), meta: "" };
		}
		const recording = item as RecordingItem;
		return { title, preview: "", meta: formatBytes(recording.size) };
	}

	private buildPenEntries(type: ResourceType): Entry[] {
		const entries: Entry[] = [];
		for (const item of this.pendingItems(type)) {
			const info = this.describeItem(type, item);
			entries.push({
				key: `pen:${type}:${item.id}`,
				type,
				id: item.id,
				title: info.title,
				preview: info.preview,
				meta: info.meta,
				item,
			});
		}
		return entries;
	}

	/**
	 * Items WeScan has cached before that are no longer on the pen and have not
	 * been imported (for example, synced away by the official app). Only shows
	 * up when such items exist, so the common view stays two-segment simple.
	 */
	private buildCacheEntries(type: ResourceType): Entry[] {
		const pendingIds = new Set(this.pendingItems(type).map((item) => item.id));
		const entries: Entry[] = [];
		for (const record of this.plugin.history.sortedByLastSeenDesc()) {
			if (record.type !== type) continue;
			if (record.deletedFromPenAt !== undefined) continue;
			if (pendingIds.has(record.id)) continue;
			if (this.plugin.library.find(record.id, type)) continue;
			const info = this.describeItem(type, record.item);
			const seen = t("view.lastSeen", { time: formatEpochMs(record.lastSeenAt) });
			entries.push({
				key: `cache:${type}:${record.id}`,
				type,
				id: record.id,
				title: record.title || t("view.untitled"),
				preview: info.preview,
				meta: [info.meta, seen].filter((part) => part.length > 0).join(" · "),
				item: record.item,
			});
		}
		return entries;
	}

	// -- action rules -----------------------------------------------------------

	/** The vault already holds an imported copy of this item. */
	private isImported(entry: Entry): boolean {
		return Boolean(this.plugin.library.find(entry.id, entry.type));
	}

	// -- rendering --------------------------------------------------------------

	private renderAll(): void {
		this.renderHeader();
		this.renderMain();
		this.renderStatus();
	}

	private renderHeader(): void {
		const el = this.headerEl;
		el.empty();

		const left = el.createDiv({ cls: "wescan-header-main" });
		const title = left.createDiv({ cls: "wescan-heading" });
		title.createSpan({ cls: "wescan-title", text: t("view.title") });

		const snapshot = this.snapshot;
		const label = left.createDiv({ cls: "wescan-conn" });
		if (snapshot && this.plugin.penConnected) {
			const addr = `${snapshot.address.host}:${snapshot.address.port}`;
			const info = snapshot.info ?? {};
			const model = (info.device_model ?? "").trim();
			label.createSpan({ cls: "wescan-dot wescan-dot-ok" });
			label.createSpan({
				text: model
					? t("view.penConnected", { host: addr, model })
					: t("view.penConnectedNoModel", { host: addr }),
			});
			const details = [info.device_model, info.firmware_version ? `fw ${info.firmware_version}` : ""]
				.filter((part) => Boolean(part))
				.join(" · ");
			if (details) label.title = details;
		} else if (this.loading) {
			label.createSpan({ cls: "wescan-dot wescan-dot-busy" });
			label.createSpan({ text: t("view.connecting") });
		} else {
			label.createSpan({ cls: "wescan-dot" });
			label.createSpan({ text: t("view.disconnected") });
		}

		const refreshBtn = el.createEl("button", { cls: "wescan-btn wescan-refresh", text: t("view.refresh") });
		refreshBtn.disabled = this.loading || this.busy;
		refreshBtn.addEventListener("click", () => {
			void this.refresh();
		});
	}

	private renderStatus(): void {
		const el = this.statusEl;
		el.empty();
		if (this.statusText) {
			el.show();
			el.createSpan({ cls: "wescan-spinner" });
			el.createSpan({ text: this.statusText });
		} else {
			el.hide();
		}
	}

	private setStatus(text: string): void {
		this.statusText = text;
		this.renderStatus();
	}

	private renderMain(): void {
		const main = this.mainEl;
		main.empty();

		const penEntries = this.buildPenEntries(this.type);
		const cacheEntries = this.buildCacheEntries(this.type);
		const localItems = this.localItems(this.type);
		// After the last cached item is imported, its segment disappears: show local files.
		if (this.source === "cache" && cacheEntries.length === 0) this.source = "local";

		this.renderTypeTabs(main);

		if (this.errorText && this.source === "pen") {
			const banner = main.createDiv({ cls: "wescan-banner wescan-banner-error" });
			banner.createSpan({ text: this.errorText });
			const retry = banner.createEl("button", { cls: "wescan-btn", text: t("view.retry") });
			retry.addEventListener("click", () => {
				void this.refresh();
			});
		}

		const sourceBar = main.createDiv({ cls: "wescan-source" });
		this.renderSourceButton(sourceBar, "pen", t("view.source.pen", { n: penEntries.length }));
		this.renderSourceButton(sourceBar, "local", t("view.source.local", { n: localItems.length }));
		if (cacheEntries.length > 0) {
			this.renderSourceButton(sourceBar, "cache", t("view.source.cache", { n: cacheEntries.length }));
		}

		if (this.source === "pen") this.renderPenPanel(main, penEntries);
		else if (this.source === "cache") this.renderCachePanel(main, cacheEntries);
		else this.renderLocalPanel(main, localItems);
	}

	private renderTypeTabs(parent: HTMLElement): void {
		const tabs = parent.createDiv({ cls: "wescan-tabs" });
		for (const type of TYPE_ORDER) {
			const btn = tabs.createEl("button", {
				cls: `wescan-tab${this.type === type ? " is-active" : ""}`,
			});
			btn.disabled = this.busy;
			btn.createSpan({ text: t(TYPE_LABEL_KEY[type]) });
			const count = this.pendingCount(type);
			if (count !== null) {
				btn.createSpan({ cls: "wescan-tab-count", text: String(count) });
			}
			btn.addEventListener("click", () => {
				if (this.type === type) return;
				this.type = type;
				if (this.source === "cache") this.source = "pen";
				this.renderMain();
			});
		}
	}

	private renderSourceButton(parent: HTMLElement, source: SourceKey, label: string): void {
		const btn = parent.createEl("button", {
			cls: `wescan-source-btn${this.source === source ? " is-active" : ""}`,
			text: label,
		});
		btn.disabled = this.busy;
		btn.addEventListener("click", () => {
			if (this.source === source) return;
			this.source = source;
			this.renderMain();
		});
	}

	private createActionButton(
		parent: HTMLElement,
		label: string,
		modClass: string,
		handler: () => void,
	): HTMLButtonElement {
		const cls = modClass ? `wescan-btn ${modClass}` : "wescan-btn";
		const button = parent.createEl("button", { cls, text: label });
		button.disabled = this.busy;
		button.addEventListener("click", handler);
		return button;
	}

	private createRowMain(row: HTMLElement, entry: Entry, showImportedBadge: boolean): void {
		const main = row.createDiv({ cls: "wescan-row-main" });
		const titleLine = main.createDiv({ cls: "wescan-row-title" });
		titleLine.createSpan({ cls: "wescan-row-name", text: entry.title });
		if (showImportedBadge && this.isImported(entry)) {
			titleLine.createSpan({ cls: "wescan-badge wescan-badge-ok", text: t("view.badgeImported") });
		}
		if (entry.preview) main.createDiv({ cls: "wescan-row-preview", text: entry.preview });
		if (entry.meta) main.createDiv({ cls: "wescan-row-meta", text: entry.meta });
	}

	private renderPenPanel(parent: HTMLElement, entries: Entry[]): void {
		const panel = parent.createDiv({ cls: "wescan-panel" });

		if (this.errorText && !this.snapshot) return;
		if (this.loading && !this.snapshot) {
			panel.createDiv({ cls: "wescan-empty", text: t("view.loadingData") });
			return;
		}
		if (entries.length === 0) {
			panel.createDiv({ cls: "wescan-empty", text: t("view.empty.pen") });
			return;
		}

		const unimported = entries.filter((entry) => !this.isImported(entry));
		const imported = entries.filter((entry) => this.isImported(entry));
		const toolbar = panel.createDiv({ cls: "wescan-toolbar" });
		if (unimported.length > 0) {
			this.createActionButton(toolbar, t("view.importAll", { n: unimported.length }), "mod-cta", () => {
				void this.importEntries(unimported);
			});
		}
		if (imported.length > 0) {
			this.createActionButton(
				toolbar,
				t("view.deleteAllImported", { n: imported.length }),
				"mod-warning",
				() => {
					void this.deletePenEntries(imported);
				},
			);
		}

		const list = panel.createDiv({ cls: "wescan-list" });
		for (const entry of entries) this.renderPenRow(list, entry);
	}

	private renderPenRow(list: HTMLElement, entry: Entry): void {
		const row = list.createDiv({ cls: "wescan-row" });
		this.createRowMain(row, entry, true);

		const actions = row.createDiv({ cls: "wescan-row-actions" });
		const imported = this.isImported(entry);
		const lib = this.plugin.library.find(entry.id, entry.type);
		if (imported && lib) {
			this.createActionButton(actions, t("view.open"), "", () => {
				void this.openLocal(lib);
			});
			this.createActionButton(actions, t("view.deleteFromPen"), "mod-warning", () => {
				void this.deletePenEntries([entry]);
			});
		} else {
			this.createActionButton(actions, t("view.import"), "mod-cta", () => {
				void this.importEntries([entry]);
			});
		}
	}

	private renderCachePanel(parent: HTMLElement, entries: Entry[]): void {
		const panel = parent.createDiv({ cls: "wescan-panel" });
		const unimported = entries.filter((entry) => !this.isImported(entry));
		const toolbar = panel.createDiv({ cls: "wescan-toolbar" });
		if (unimported.length > 0) {
			this.createActionButton(toolbar, t("view.importAll", { n: unimported.length }), "mod-cta", () => {
				void this.importEntries(unimported);
			});
		}

		const list = panel.createDiv({ cls: "wescan-list" });
		for (const entry of entries) this.renderCacheRow(list, entry);
	}

	private renderCacheRow(list: HTMLElement, entry: Entry): void {
		const row = list.createDiv({ cls: "wescan-row" });
		this.createRowMain(row, entry, false);

		const actions = row.createDiv({ cls: "wescan-row-actions" });
		const lib = this.plugin.library.find(entry.id, entry.type);
		if (lib) {
			this.createActionButton(actions, t("view.open"), "", () => {
				void this.openLocal(lib);
			});
		} else {
			this.createActionButton(actions, t("view.import"), "mod-cta", () => {
				void this.importEntries([entry]);
			});
		}
	}

	/** Local vault files: read-only. WeScan never deletes vault files. */
	private renderLocalPanel(parent: HTMLElement, items: LibraryItem[]): void {
		const panel = parent.createDiv({ cls: "wescan-panel" });
		if (items.length === 0) {
			panel.createDiv({ cls: "wescan-empty", text: t("view.empty.local") });
			return;
		}

		if (this.type === 1) {
			const cardCount = this.plugin.buildFlashcardGroups().length;
			if (cardCount > 0) {
				const toolbar = panel.createDiv({ cls: "wescan-toolbar" });
				this.createActionButton(toolbar, t("view.flashcards", { n: cardCount }), "mod-cta", () => {
					this.plugin.openFlashcards();
				});
			}
		}

		const list = panel.createDiv({ cls: "wescan-list" });
		for (const item of items) {
			const row = list.createDiv({ cls: "wescan-row" });
			const main = row.createDiv({ cls: "wescan-row-main" });
			main.createDiv({ cls: "wescan-row-title" }).createSpan({
				cls: "wescan-row-name",
				// Follows renames inside Obsidian: the note's current file name.
				text: libraryDisplayTitle(item) || t("view.untitled"),
			});
			const meta = [formatBytes(item.size), item.path].filter((part) => part.length > 0).join(" · ");
			main.createDiv({ cls: "wescan-row-meta", text: meta });

			const actions = row.createDiv({ cls: "wescan-row-actions" });
			this.createActionButton(actions, t("view.open"), "", () => {
				void this.openLocal(item);
			});
		}
	}

	// -- actions ----------------------------------------------------------------

	private async openLocal(item: LibraryItem): Promise<void> {
		const file = await this.plugin.resolveLibraryFile(item);
		if (file) {
			await this.app.workspace.getLeaf(false).openFile(file);
			return;
		}
		new Notice(t("notice.recordRemoved", { path: item.path }), 6000);
	}

	private async importEntries(entries: Entry[]): Promise<void> {
		// Already imported rows are never imported again: duplicates would just
		// create "(2)" copies in the vault.
		const importable = entries.filter((entry) => !this.isImported(entry));
		if (importable.length === 0) {
			new Notice(t("notice.importNothing"), 4000);
			return;
		}
		if (this.busy) {
			new Notice(t("notice.busy"));
			return;
		}
		this.busy = true;
		this.errorText = "";
		this.setStatus(
			t("view.busyImporting", { current: 1, total: importable.length, title: importable[0].title }),
		);
		this.renderAll();

		try {
			const tasks = importable.map((entry) => ({ type: entry.type, item: entry.item }));
			const summary = await this.plugin.importItems(tasks, (current, total, title) => {
				this.setStatus(t("view.busyImporting", { current, total, title }));
			});
			const details = t("view.importedDetails", {
				excerpts: summary.excerpts,
				vocabulary: summary.vocabulary,
				recordings: summary.recordings,
			});
			new Notice(t("notice.importSummary", { details }), 6000);
			if (summary.errors.length > 0) {
				new Notice(t("notice.importFailed", { msg: summary.errors.slice(0, 2).join("; ") }), 9000);
			}
		} catch (err) {
			new Notice(t("notice.importFailed", { msg: (err as Error).message }), 9000);
		} finally {
			this.busy = false;
			this.statusText = "";
			this.renderAll();
		}
	}

	private async deletePenEntries(entries: Entry[]): Promise<void> {
		// Only items already imported into the vault may leave the pen.
		const deletable = entries.filter((entry) => this.isImported(entry));
		if (deletable.length === 0) {
			new Notice(t("view.deleteNeedsImport"), 7000);
			return;
		}
		if (this.busy) {
			new Notice(t("notice.busy"));
			return;
		}
		const counts = countTypes(deletable);
		const confirmed = await confirmDialog(this.app, {
			title: t("view.confirmDeletePenTitle"),
			body: t("view.confirmDeletePenBody", {
				n: deletable.length,
				excerpts: counts.excerpts,
				vocabulary: counts.vocabulary,
				recordings: counts.recordings,
			}),
			confirmText: t("view.confirmDelete"),
			cancelText: t("view.cancel"),
		});
		if (!confirmed) return;

		this.busy = true;
		this.setStatus(t("view.busyDeleting"));
		this.renderAll();
		try {
			await this.plugin.deleteFromPen(deletable.map((entry) => ({ id: entry.id, type: entry.type })));
			new Notice(t("notice.deletedFromPen", { count: deletable.length }), 6000);
		} catch (err) {
			new Notice(t("notice.deleteFailed", { msg: (err as Error).message }), 9000);
		} finally {
			this.busy = false;
			this.statusText = "";
			this.renderAll();
		}
		await this.refresh();
	}
}
