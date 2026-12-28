import { ItemView, Notice, TFile, WorkspaceLeaf } from "obsidian";
import { t, I18nKey } from "../i18n";
import { ICON_LIBRARY } from "../icons";
import { confirmDialog } from "../modals/confirmModal";
import { compactText, formatBytes, formatEpochMs, formatEpochSeconds } from "../service/format";
import type {
	ExcerptItem,
	HistoryItem,
	LibraryItem,
	RecordingItem,
	ResourceType,
	VocabularyItem,
} from "../types";
import type WeScanPlugin from "../main";
import type { PendingItem, PenSnapshot } from "../main";

export const VIEW_TYPE_WESCAN_MANAGER = "wescan-manager";

const TYPE_BADGE_KEY: readonly I18nKey[] = [
	"view.typeBadge.excerpt",
	"view.typeBadge.vocabulary",
	"view.typeBadge.recording",
];

type TabKey = "pending" | "history" | "synced";

/** One row of either the pending queue or the local history. */
interface Entry {
	key: string;
	type: ResourceType;
	id: string;
	title: string;
	subtitle: string;
	item: PendingItem;
	/** Set for rows that come from the local history cache. */
	history?: HistoryItem;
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
 * Workspace view listing what is on the pen (pending), what WeScan has seen
 * before (history cache) and what is already in the vault (imported files).
 * Browsing and importing never touch pen state; deleting only removes data
 * from the pen and never deletes files in the vault.
 */
export class ManagerView extends ItemView {
	private tab: TabKey = "pending";
	private snapshot: PenSnapshot | null = null;
	private loading = false;
	private busy = false;
	private statusText = "";
	private errorText = "";
	private selected = new Set<string>();
	private refreshToken = 0;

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
		return ICON_LIBRARY;
	}

	async onOpen(): Promise<void> {
		this.contentEl.empty();
		this.contentEl.addClass("wescan-view");
		this.headerEl = this.contentEl.createDiv({ cls: "wescan-header" });
		this.mainEl = this.contentEl.createDiv({ cls: "wescan-main" });
		this.statusEl = this.contentEl.createDiv({ cls: "wescan-status" });
		this.renderAll();
		await this.refresh();
	}

	async onClose(): Promise<void> {
		this.refreshToken += 1;
		this.contentEl.empty();
	}

	// -- data -----------------------------------------------------------------

	async refresh(): Promise<void> {
		if (this.loading || this.busy) return;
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
			this.pruneSelection();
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
				this.pruneSelection();
				this.renderAll();
			}
		}
	}

	private buildPendingEntries(): Entry[] {
		const snapshot = this.snapshot;
		if (!snapshot) return [];
		const entries: Entry[] = [];

		for (const item of snapshot.excerpts) {
			const text = compactText(item.content, 120);
			const parts = [
				text,
				formatEpochSeconds(item.create_time),
				formatBytes(item.size ?? Buffer.byteLength(item.content ?? "", "utf8")),
			].filter((p) => p.length > 0);
			entries.push({
				key: `pending:0:${item.id}`,
				type: 0,
				id: item.id,
				item,
				title: this.plugin.displayTitle(0, item),
				subtitle: parts.join(" · "),
			});
		}
		for (const item of snapshot.vocabulary) {
			const parts = [
				compactText(typeof item.value === "string" ? item.value : "", 120),
				formatEpochSeconds(item.create_time),
			].filter((p) => p.length > 0);
			entries.push({
				key: `pending:1:${item.id}`,
				type: 1,
				id: item.id,
				item,
				title: this.plugin.displayTitle(1, item),
				subtitle: parts.join(" · "),
			});
		}
		for (const item of snapshot.recordings) {
			const parts = [formatBytes(item.size), item.name ?? ""].filter((p) => p.length > 0);
			entries.push({
				key: `pending:2:${item.id}`,
				type: 2,
				id: item.id,
				item,
				title: this.plugin.displayTitle(2, item),
				subtitle: parts.join(" · "),
			});
		}
		return entries;
	}

	private historySubtitle(record: HistoryItem): string {
		const parts: string[] = [];
		if (record.type === 0) {
			const excerpt = record.item as ExcerptItem;
			const text = compactText(excerpt.content, 100);
			if (text) parts.push(text);
			if (typeof excerpt.size === "number") parts.push(formatBytes(excerpt.size));
		} else if (record.type === 1) {
			const vocab = record.item as VocabularyItem;
			const value = compactText(typeof vocab.value === "string" ? vocab.value : "", 100);
			if (value) parts.push(value);
		} else {
			const recording = record.item as RecordingItem;
			if (recording.name) parts.push(recording.name);
			if (typeof recording.size === "number") parts.push(formatBytes(recording.size));
		}
		parts.push(t("view.lastSeen", { time: formatEpochMs(record.lastSeenAt) }));
		return parts.join(" · ");
	}

	/** History rows: everything WeScan has seen that is not in the queue right now. */
	private buildHistoryEntries(pending: Entry[]): Entry[] {
		const pendingIds = new Set(pending.map((e) => `${e.type}:${e.id}`));
		const entries: Entry[] = [];
		for (const record of this.plugin.history.sortedByLastSeenDesc()) {
			if (pendingIds.has(`${record.type}:${record.id}`)) continue;
			entries.push({
				key: `history:${record.type}:${record.id}`,
				type: record.type,
				id: record.id,
				title: record.title || t("view.untitled"),
				subtitle: this.historySubtitle(record),
				item: record.item,
				history: record,
			});
		}
		return entries;
	}

	private pruneSelection(): void {
		const pending = this.buildPendingEntries();
		const valid = new Set<string>();
		for (const entry of pending) valid.add(entry.key);
		for (const entry of this.buildHistoryEntries(pending)) valid.add(entry.key);
		for (const key of [...this.selected]) {
			if (!valid.has(key)) this.selected.delete(key);
		}
	}

	// -- action rules -----------------------------------------------------------

	/** The vault already holds an imported copy of this item. */
	private isImported(entry: Entry): boolean {
		return Boolean(this.plugin.library.find(entry.id, entry.type));
	}

	private isDeletedFromPen(entry: Entry): boolean {
		return entry.history?.deletedFromPenAt !== undefined;
	}

	/**
	 * Only items already imported into the vault may be deleted from the pen:
	 * deleting the only copy of the user's data must never be possible here.
	 */
	private isDeletableFromPen(entry: Entry): boolean {
		return !this.isDeletedFromPen(entry) && this.isImported(entry);
	}

	/** An item deleted from the pen before it was imported has no local copy left. */
	private isImportableFromHistory(entry: Entry): boolean {
		return !this.isDeletedFromPen(entry) && !this.isImported(entry);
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
		if (snapshot) {
			const addr = `${snapshot.address.host}:${snapshot.address.port}`;
			const info = snapshot.info ?? {};
			const hasInfo = Boolean(info.device_model || info.firmware_version);
			label.createSpan({ cls: "wescan-dot wescan-dot-ok" });
			label.createSpan({
				text: hasInfo
					? t("view.penLabel", {
							host: addr,
							model: info.device_model ?? "?",
							fw: info.firmware_version ?? "?",
						})
					: t("view.penLabelNoInfo", { host: addr }),
			});
		} else if (!this.loading) {
			label.createSpan({ cls: "wescan-dot" });
			label.createSpan({ text: t("view.disconnected") });
		} else {
			label.createSpan({ cls: "wescan-dot wescan-dot-busy" });
			label.createSpan({ text: t("view.connecting") });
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

		const pending = this.buildPendingEntries();
		const history = this.buildHistoryEntries(pending);
		const libraryItems = this.plugin.library.sortedByImportDesc();

		const tabs = main.createDiv({ cls: "wescan-tabs" });
		this.renderTab(tabs, "pending", t("view.tab.pending", { n: pending.length }));
		this.renderTab(tabs, "history", t("view.tab.history", { n: history.length }));
		this.renderTab(tabs, "synced", t("view.tab.synced", { n: libraryItems.length }));

		// A failed refresh only affects the live queue; local tabs stay usable.
		if (this.errorText && this.tab === "pending") {
			const banner = main.createDiv({ cls: "wescan-banner wescan-banner-error" });
			banner.createSpan({ text: this.errorText });
			const retry = banner.createEl("button", { cls: "wescan-btn", text: t("view.retry") });
			retry.addEventListener("click", () => {
				void this.refresh();
			});
		}

		if (this.tab === "pending") this.renderPendingPanel(main, pending);
		else if (this.tab === "history") this.renderHistoryPanel(main, history);
		else this.renderSyncedPanel(main, libraryItems);

		main.createDiv({ cls: "wescan-footer", text: t("view.footer") });
	}

	private renderTab(parent: HTMLElement, tab: TabKey, label: string): void {
		const btn = parent.createEl("button", {
			cls: `wescan-tab${this.tab === tab ? " is-active" : ""}`,
			text: label,
		});
		btn.disabled = this.busy;
		btn.addEventListener("click", () => {
			if (this.tab === tab) return;
			this.tab = tab;
			this.renderMain();
		});
	}

	private createSelectAllButton(toolbar: HTMLElement, entries: Entry[], allSelected: boolean): void {
		const selectAllBtn = toolbar.createEl("button", {
			cls: "wescan-btn",
			text: allSelected ? t("view.selectNone") : t("view.selectAll"),
		});
		selectAllBtn.disabled = this.busy || entries.length === 0;
		selectAllBtn.addEventListener("click", () => {
			if (allSelected) for (const entry of entries) this.selected.delete(entry.key);
			else for (const entry of entries) this.selected.add(entry.key);
			this.renderMain();
		});
	}

	private createCheckbox(row: HTMLElement, entry: Entry): void {
		const checkbox = row.createEl("input", { type: "checkbox", cls: "wescan-check" });
		checkbox.checked = this.selected.has(entry.key);
		checkbox.disabled = this.busy;
		checkbox.addEventListener("change", () => {
			if (checkbox.checked) this.selected.add(entry.key);
			else this.selected.delete(entry.key);
			this.renderMain();
		});
	}

	private createRowMain(row: HTMLElement, entry: Entry): void {
		const main = row.createDiv({ cls: "wescan-row-main" });
		const titleLine = main.createDiv({ cls: "wescan-row-title" });
		titleLine.createSpan({
			cls: `wescan-badge wescan-type-${entry.type}`,
			text: t(TYPE_BADGE_KEY[entry.type]),
		});
		titleLine.createSpan({ cls: "wescan-row-name", text: entry.title });
		if (this.plugin.library.find(entry.id, entry.type)) {
			titleLine.createSpan({ cls: "wescan-badge wescan-badge-ok", text: t("view.badgeImported") });
		}
		if (entry.history?.deletedFromPenAt !== undefined) {
			titleLine.createSpan({ cls: "wescan-badge wescan-badge-muted", text: t("view.badgeDeletedFromPen") });
		}
		if (entry.subtitle) main.createDiv({ cls: "wescan-row-meta", text: entry.subtitle });
	}

	private renderPendingPanel(parent: HTMLElement, entries: Entry[]): void {
		const panel = parent.createDiv({ cls: "wescan-panel" });

		if (this.loading && !this.snapshot) {
			panel.createDiv({ cls: "wescan-empty", text: t("view.loadingData") });
			return;
		}

		const selectedEntries = entries.filter((e) => this.selected.has(e.key));
		const allSelected = entries.length > 0 && selectedEntries.length === entries.length;
		const deletableSelected = selectedEntries.filter((e) => this.isDeletableFromPen(e));

		const toolbar = panel.createDiv({ cls: "wescan-toolbar" });
		this.createSelectAllButton(toolbar, entries, allSelected);

		const importSelectedBtn = toolbar.createEl("button", {
			cls: "wescan-btn mod-cta",
			text: t("view.importSelected", { n: selectedEntries.length }),
		});
		importSelectedBtn.disabled = this.busy || selectedEntries.length === 0;
		importSelectedBtn.addEventListener("click", () => {
			void this.importEntries(selectedEntries);
		});

		const importAllBtn = toolbar.createEl("button", {
			cls: "wescan-btn",
			text: t("view.importAll", { n: entries.length }),
		});
		importAllBtn.disabled = this.busy || entries.length === 0;
		importAllBtn.addEventListener("click", () => {
			void this.importEntries(entries);
		});

		const deleteBtn = toolbar.createEl("button", {
			cls: "wescan-btn mod-warning",
			text: t("view.deleteSelectedPen", { n: deletableSelected.length }),
			title: t("view.deleteNeedsImport"),
		});
		deleteBtn.disabled = this.busy || deletableSelected.length === 0;
		deleteBtn.addEventListener("click", () => {
			void this.deletePenEntries(deletableSelected);
		});

		if (entries.length === 0) {
			panel.createDiv({ cls: "wescan-empty", text: t("view.empty.pending") });
			return;
		}

		const list = panel.createDiv({ cls: "wescan-list" });
		for (const entry of entries) this.renderPendingRow(list, entry);
	}

	private renderPendingRow(list: HTMLElement, entry: Entry): void {
		const row = list.createDiv({ cls: "wescan-row" });
		this.createCheckbox(row, entry);
		this.createRowMain(row, entry);

		const actions = row.createDiv({ cls: "wescan-row-actions" });
		const importBtn = actions.createEl("button", { cls: "wescan-btn", text: t("view.import") });
		importBtn.disabled = this.busy;
		importBtn.addEventListener("click", () => {
			void this.importEntries([entry]);
		});
		if (this.isDeletableFromPen(entry)) {
			const deleteBtn = actions.createEl("button", {
				cls: "wescan-btn mod-warning",
				text: t("view.deleteFromPen"),
			});
			deleteBtn.disabled = this.busy;
			deleteBtn.addEventListener("click", () => {
				void this.deletePenEntries([entry]);
			});
		}
	}

	private renderHistoryPanel(parent: HTMLElement, entries: Entry[]): void {
		const panel = parent.createDiv({ cls: "wescan-panel" });
		const selectedEntries = entries.filter((e) => this.selected.has(e.key));
		const allSelected = entries.length > 0 && selectedEntries.length === entries.length;
		const importableSelected = selectedEntries.filter((e) => this.isImportableFromHistory(e));
		const deletableSelected = selectedEntries.filter((e) => this.isDeletableFromPen(e));

		const toolbar = panel.createDiv({ cls: "wescan-toolbar" });
		this.createSelectAllButton(toolbar, entries, allSelected);

		const importSelectedBtn = toolbar.createEl("button", {
			cls: "wescan-btn mod-cta",
			text: t("view.importSelected", { n: importableSelected.length }),
		});
		importSelectedBtn.disabled = this.busy || importableSelected.length === 0;
		importSelectedBtn.addEventListener("click", () => {
			void this.importEntries(importableSelected);
		});

		const deleteBtn = toolbar.createEl("button", {
			cls: "wescan-btn mod-warning",
			text: t("view.deleteSelectedPen", { n: deletableSelected.length }),
			title: t("view.deleteNeedsImport"),
		});
		deleteBtn.disabled = this.busy || deletableSelected.length === 0;
		deleteBtn.addEventListener("click", () => {
			void this.deletePenEntries(deletableSelected);
		});

		if (entries.length === 0) {
			panel.createDiv({ cls: "wescan-empty", text: t("view.empty.history") });
			return;
		}

		const list = panel.createDiv({ cls: "wescan-list" });
		for (const entry of entries) this.renderHistoryRow(list, entry);
	}

	private renderHistoryRow(list: HTMLElement, entry: Entry): void {
		const row = list.createDiv({ cls: "wescan-row" });
		this.createCheckbox(row, entry);
		this.createRowMain(row, entry);

		const actions = row.createDiv({ cls: "wescan-row-actions" });
		const lib = this.plugin.library.find(entry.id, entry.type);
		if (lib) {
			const openBtn = actions.createEl("button", { cls: "wescan-btn", text: t("view.open") });
			openBtn.disabled = this.busy;
			openBtn.addEventListener("click", () => {
				void this.openLocal(lib);
			});
		} else if (this.isImportableFromHistory(entry)) {
			const importBtn = actions.createEl("button", { cls: "wescan-btn", text: t("view.import") });
			importBtn.disabled = this.busy;
			importBtn.addEventListener("click", () => {
				void this.importEntries([entry]);
			});
		} else {
			actions.createSpan({ cls: "wescan-row-note", text: t("view.notImportable") });
		}
		if (this.isDeletableFromPen(entry)) {
			const deleteBtn = actions.createEl("button", {
				cls: "wescan-btn mod-warning",
				text: t("view.deleteFromPen"),
			});
			deleteBtn.disabled = this.busy;
			deleteBtn.addEventListener("click", () => {
				void this.deletePenEntries([entry]);
			});
		}
	}

	/** Imported files: a read-only list. WeScan never deletes vault files. */
	private renderSyncedPanel(parent: HTMLElement, items: LibraryItem[]): void {
		const panel = parent.createDiv({ cls: "wescan-panel" });

		if (items.length === 0) {
			panel.createDiv({ cls: "wescan-empty", text: t("view.empty.synced") });
			return;
		}

		const list = panel.createDiv({ cls: "wescan-list" });
		for (const item of items) {
			const row = list.createDiv({ cls: "wescan-row" });

			const main = row.createDiv({ cls: "wescan-row-main" });
			const titleLine = main.createDiv({ cls: "wescan-row-title" });
			titleLine.createSpan({
				cls: `wescan-badge wescan-type-${item.type}`,
				text: t(TYPE_BADGE_KEY[item.type]),
			});
			titleLine.createSpan({ cls: "wescan-row-name", text: item.title || t("view.untitled") });
			const metaParts = [
				t("view.importedAt", { time: formatEpochMs(item.importedAt) }),
				item.path,
			].filter((p) => p.length > 0);
			main.createDiv({ cls: "wescan-row-meta", text: metaParts.join(" · ") });

			const actions = row.createDiv({ cls: "wescan-row-actions" });
			const openBtn = actions.createEl("button", { cls: "wescan-btn", text: t("view.open") });
			openBtn.disabled = this.busy;
			openBtn.addEventListener("click", () => {
				void this.openLocal(item);
			});
		}
	}

	// -- actions ----------------------------------------------------------------

	private async openLocal(item: LibraryItem): Promise<void> {
		const file = this.app.vault.getAbstractFileByPath(item.path);
		if (file && !("children" in file)) {
			await this.app.workspace.getLeaf(false).openFile(file as TFile);
			return;
		}
		new Notice(t("notice.recordRemoved", { path: item.path }), 6000);
	}

	private async importEntries(entries: Entry[]): Promise<void> {
		// Items deleted from the pen without ever being imported have no local copy.
		const importable = entries.filter((e) => !this.isDeletedFromPen(e));
		if (importable.length === 0) {
			if (entries.length > 0) new Notice(t("view.notImportable"), 6000);
			else new Notice(t("notice.importNothing"));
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
			const tasks = importable.map((e) => ({ type: e.type, item: e.item }));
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
			this.pruneSelection();
			this.renderAll();
		}
	}

	private async deletePenEntries(entries: Entry[]): Promise<void> {
		const deletable = entries.filter((e) => this.isDeletableFromPen(e));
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
			await this.plugin.deleteFromPen(deletable.map((e) => ({ id: e.id, type: e.type })));
			new Notice(t("notice.deletedFromPen", { count: deletable.length }), 6000);
			for (const entry of deletable) this.selected.delete(entry.key);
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
