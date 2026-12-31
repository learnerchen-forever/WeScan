import { MarkdownView, Notice, Plugin, TFile, type Editor, type WorkspaceLeaf } from "obsidian";
import { t } from "./i18n";
import { ICON_CARDS, ICON_LIVE, ICON_WESCAN, registerIcons } from "./icons";
import {
	discoverPen,
	type DiscoveredPen,
	type DiscoverOptions,
	type PenAddress,
} from "./service/discovery";
import {
	normalizeVaultPath,
	VaultImporter,
	excerptBaseName,
	vocabularyBaseName,
	recordingFileName,
	type ImporterHost,
} from "./service/importer";
import { PenConnection } from "./service/connection";
import { HistoryStore } from "./service/history";
import { LibraryStore } from "./service/library";
import { VocabMasteryStore, type MasteryKind } from "./service/mastery";
import { DeleteNotConfirmedError, PenClient } from "./service/penClient";
import { RealtimeSession, type RealtimeEndReason } from "./service/realtime";
import { buildVocabGroupsFromItems, type VocabGroupView } from "./service/vocab";
import { WeScanSettingTab } from "./settingsTab";
import {
	DEFAULT_SETTINGS,
	type ExcerptItem,
	type HistoryItem,
	type LibraryItem,
	type PenDeviceInfo,
	type RecordingItem,
	type ResourceType,
	type SyncState,
	type VocabularyItem,
	type WeScanSettings,
} from "./types";
import { FlashcardModal } from "./view/flashcardModal";
import { ManagerView, VIEW_TYPE_WESCAN_MANAGER } from "./view/managerView";

export interface PenSnapshot {
	address: PenAddress;
	info: PenDeviceInfo;
	states: SyncState[];
	excerpts: ExcerptItem[];
	vocabulary: VocabularyItem[];
	recordings: RecordingItem[];
	fetchedAt: number;
}

export type PendingItem = ExcerptItem | VocabularyItem | RecordingItem;

export interface ImportTask {
	type: ResourceType;
	item: PendingItem;
}

export interface ImportSummary {
	excerpts: number;
	vocabulary: number;
	recordings: number;
	errors: string[];
}

export interface DeleteItem {
	id: string;
	type: ResourceType;
}

export interface TestConnectionResult {
	ok: boolean;
	info?: PenDeviceInfo;
	states?: SyncState[];
	error?: string;
}

interface PluginData {
	settings?: Partial<WeScanSettings>;
	library?: LibraryItem[];
	history?: HistoryItem[];
	vocabMastery?: unknown;
}

export default class WeScanPlugin extends Plugin implements ImporterHost {
	settings: WeScanSettings = { ...DEFAULT_SETTINGS };
	library = new LibraryStore();
	/** Every pen item WeScan has ever listed, with its payload cached. */
	history = new HistoryStore();
	/** Per-word flashcard marks (mastered / needs review). */
	mastery = new VocabMasteryStore();
	/** Shared device connection, closed after five idle minutes or view close. */
	connection = new PenConnection({
		onIdleDisconnect: () => this.handleIdleDisconnect(),
	});
	/** Exposed to VaultImporter so validation errors follow the UI language. */
	t: ImporterHost["t"] = (key, params) => t(key, params);
	importer!: VaultImporter;
	lastInfo: PenDeviceInfo | null = null;

	private statusBarEl!: HTMLElement;
	private decoratedViews = new WeakSet<MarkdownView>();

	private realtimeSession: RealtimeSession | null = null;
	private realtimeEditor: Editor | null = null;
	private realtimeInserted = 0;
	private realtimeLastChunk: string | null = null;
	private realtimeStarting = false;

	// -- lifecycle --------------------------------------------------------------

	async onload(): Promise<void> {
		await this.loadAll();
		registerIcons();
		this.importer = new VaultImporter(this);

		this.registerView(
			VIEW_TYPE_WESCAN_MANAGER,
			(leaf: WorkspaceLeaf) => new ManagerView(leaf, this),
		);
		this.addSettingTab(new WeScanSettingTab(this.app, this));
		this.setupStatusBar();
		this.registerCommands();
		this.registerRibbons();
		this.registerEditorIntegration();
		// Keep imported library entries linked to their notes after renames.
		this.registerEvent(
			this.app.vault.on("rename", (file, oldPath) => {
				void this.handleVaultRename(file.path, oldPath);
			}),
		);
		// Notes moved while Obsidian was closed are relinked once frontmatter
		// has been indexed.
		this.registerEvent(
			this.app.metadataCache.on("resolved", () => {
				void this.reconcileLibraryPaths();
			}),
		);

		this.app.workspace.onLayoutReady(() => {
			this.decorateMarkdownViews();
			void this.reconcileLibraryPaths();
		});
	}

	onunload(): void {
		if (this.realtimeSession) {
			const session = this.realtimeSession;
			this.realtimeSession = null;
			void session.stop();
		}
		void this.connection.close();
	}

	private async loadAll(): Promise<void> {
		const raw = (await this.loadData()) as PluginData | null;
		const saved = raw?.settings ?? {};
		this.settings = { ...DEFAULT_SETTINGS, ...saved };
		const port = Number(this.settings.penPort);
		this.settings.penPort = Number.isInteger(port) && port > 0 && port < 65536 ? port : 12345;
		const uid = Number(this.settings.uid);
		this.settings.uid = Number.isFinite(uid) ? uid : 1;
		this.settings.penHost = (this.settings.penHost ?? "").trim();
		this.settings.importDir = normalizeVaultPath(this.settings.importDir || "WeScan") || "WeScan";
		this.settings.realtimeDedupe = this.settings.realtimeDedupe !== false;
		this.settings.realtimeLineBreak = this.settings.realtimeLineBreak !== false;
		this.library.load(raw?.library);
		this.history.load(raw?.history);
		this.mastery.load(raw?.vocabMastery);
	}

	async saveAll(): Promise<void> {
		await this.saveData({
			settings: this.settings,
			library: this.library.toJSON(),
			history: this.history.toJSON(),
			vocabMastery: this.mastery.toJSON(),
		});
	}

	async saveLibrary(): Promise<void> {
		await this.saveAll();
	}

	async updateSettings(patch: Partial<WeScanSettings>): Promise<void> {
		Object.assign(this.settings, patch);
		if (typeof patch.importDir === "string") {
			this.settings.importDir = normalizeVaultPath(patch.importDir) || "WeScan";
		}
		if (typeof patch.penHost === "string") this.settings.penHost = patch.penHost.trim();
		await this.saveAll();
	}

	// -- registration -----------------------------------------------------------

	private registerCommands(): void {
		this.addCommand({
			id: "open-manager",
			name: t("cmd.openManager"),
			icon: ICON_WESCAN,
			callback: () => {
				void this.activateManagerView();
			},
		});
		this.addCommand({
			id: "open-flashcards",
			name: t("cmd.openFlashcards"),
			icon: ICON_CARDS,
			callback: () => {
				this.openFlashcards();
			},
		});
		this.addCommand({
			id: "toggle-realtime-note",
			name: t("cmd.toggleRealtime"),
			icon: ICON_LIVE,
			callback: () => {
				void this.toggleRealtime();
			},
		});
	}

	private registerRibbons(): void {
		this.addRibbonIcon(ICON_WESCAN, t("ribbon.manager"), () => {
			void this.activateManagerView();
		});
		this.addRibbonIcon(ICON_LIVE, t("ribbon.realtime"), () => {
			void this.toggleRealtime();
		});
	}

	private registerEditorIntegration(): void {
		// Right-click context menu inside the editor.
		this.registerEvent(
			this.app.workspace.on("editor-menu", (menu, editor, info) => {
				const view =
					info instanceof MarkdownView ? info : this.app.workspace.getActiveViewOfType(MarkdownView);
				menu.addItem((item) =>
					item
						.setTitle(t("menu.realtime"))
						.setIcon(ICON_LIVE)
						.onClick(() => {
							void this.toggleRealtime(editor ?? view?.editor ?? null);
						}),
				);
			}),
		);
		// The "…" more-options menu of every markdown view.
		this.registerEvent(this.app.workspace.on("file-open", () => this.decorateMarkdownViews()));
		this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.decorateMarkdownViews()));
		this.registerEvent(this.app.workspace.on("layout-change", () => this.decorateMarkdownViews()));
	}

	private decorateMarkdownViews(): void {
		for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
			const view = leaf.view;
			if (!(view instanceof MarkdownView)) continue;
			if (this.decoratedViews.has(view)) continue;
			this.decoratedViews.add(view);
			view.addAction(ICON_LIVE, t("menu.realtime"), () => {
				void this.toggleRealtime(view.editor);
			});
		}
	}

	// -- manager view -----------------------------------------------------------

	async activateManagerView(): Promise<void> {
		const { workspace } = this.app;
		let leaf = workspace.getLeavesOfType(VIEW_TYPE_WESCAN_MANAGER)[0];
		if (!leaf) {
			leaf = workspace.getLeaf("tab");
			await leaf.setViewState({ type: VIEW_TYPE_WESCAN_MANAGER, active: true });
		}
		// setActiveLeaf works back to Obsidian 0.16; revealLeaf needs 1.7.2 and
		// our minAppVersion is still 1.6.6.
		workspace.setActiveLeaf(leaf, { focus: true });
		const view = leaf.view;
		if (view instanceof ManagerView) {
			await view.refresh();
		}
	}

	// -- pen access -------------------------------------------------------------

	/**
	 * Find the pen: try the saved address, then sweep port 12345 on local
	 * networks and verify candidates with a real handshake.
	 */
	async locatePen(
		onStatus?: DiscoverOptions["onStatus"],
		timeoutMs?: number,
	): Promise<DiscoveredPen> {
		const result = await discoverPen({
			preferred: this.settings.penHost
				? { host: this.settings.penHost, port: this.settings.penPort }
				: undefined,
			port: this.settings.penPort,
			uid: this.settings.uid,
			timeoutMs,
			onStatus,
		});
		if (!result.pen) throw new Error(t("notice.penNotFound"));
		const pen = result.pen;
		this.lastInfo = pen.info;
		if (this.settings.penHost !== pen.host || this.settings.penPort !== pen.port) {
			this.settings.penHost = pen.host;
			this.settings.penPort = pen.port;
			await this.saveAll();
		}
		return pen;
	}

	/** Connect directly to a given address (no LAN scan). Used by Settings. */
	async testConnection(host: string, port: number): Promise<TestConnectionResult> {
		const client = new PenClient(host, port, this.settings.uid);
		try {
			await client.connect();
			let info: PenDeviceInfo = {};
			try {
				info = await client.deviceInfo();
			} catch {
				info = {};
			}
			const states = await client.checkSync();
			if (info && Object.keys(info).length > 0) this.lastInfo = info;
			this.settings.penHost = host;
			this.settings.penPort = port;
			await this.saveAll();
			return { ok: true, info, states };
		} catch (err) {
			return { ok: false, error: (err as Error).message };
		} finally {
			await client.close();
		}
	}

	/** Read the full pending queue from the pen. Read-only: no sync-state change. */
	async fetchPenSnapshot(onStatus?: DiscoverOptions["onStatus"]): Promise<PenSnapshot> {
		const pen = await this.locatePen(onStatus);
		const client = await this.connection.acquire(pen.host, pen.port, this.settings.uid);
		this.connection.touch();
		{
			let info = pen.info;
			try {
				const fresh = await client.deviceInfo();
				if (fresh && Object.keys(fresh).length > 0) {
					info = fresh;
					this.lastInfo = fresh;
				}
			} catch {
				// keep the info gathered during discovery
			}
			const states = await client.checkSync();
			const excerpts: ExcerptItem[] = [];
			const vocabulary: VocabularyItem[] = [];
			const recordings: RecordingItem[] = [];
			for (const state of states) {
				if (state.count <= 0) continue;
				if (state.type === 0) excerpts.push(...(await client.syncExcerpts()));
				else if (state.type === 1) vocabulary.push(...(await client.syncVocabulary()));
				else if (state.type === 2) recordings.push(...(await client.syncRecordings()));
			}
			const now = Date.now();
			let historyChanged = false;
			for (const item of excerpts) {
				historyChanged = this.history.recordSeen(0, item, this.displayTitle(0, item), now) || historyChanged;
			}
			for (const item of vocabulary) {
				historyChanged = this.history.recordSeen(1, item, this.displayTitle(1, item), now) || historyChanged;
			}
			for (const item of recordings) {
				historyChanged = this.history.recordSeen(2, item, this.displayTitle(2, item), now) || historyChanged;
			}
			if (historyChanged) await this.saveAll();
			this.connection.touch();
			return {
				address: { host: pen.host, port: pen.port },
				info,
				states,
				excerpts,
				vocabulary,
				recordings,
				fetchedAt: now,
			};
		}
	}

	/**
	 * Delete items from the pen (SYNC_COMPLETE with delete:true). The only
	 * operation in WeScan that changes data on the pen, and it is irreversible.
	 */
	async deleteFromPen(items: DeleteItem[]): Promise<void> {
		if (items.length === 0) return;
		// Only items already imported into the vault may leave the pen.
		if (items.some((item) => !this.library.find(item.id, item.type))) {
			throw new Error(t("view.deleteNeedsImport"));
		}
		const pen = await this.locatePen();
		const client = await this.connection.acquire(pen.host, pen.port, this.settings.uid);
		this.connection.touch();
		try {
			await client.deleteItems(items);
		} catch (err) {
			if (err instanceof DeleteNotConfirmedError) {
				throw new Error(
					t("notice.deleteTimeout", { n: err.remaining, seconds: err.seconds }),
				);
			}
			throw err;
		}
		// Only record the deletion after the pen's own listing confirmed it.
		const now = Date.now();
		let changed = false;
		for (const item of items) {
			changed = this.history.markDeletedFromPen(item.id, item.type, now) || changed;
		}
		if (changed) await this.saveAll();
		this.connection.touch();
	}

	/** Import selected items into the vault without touching pen sync state. */
	async importItems(
		tasks: ImportTask[],
		onProgress?: (current: number, total: number, title: string) => void,
	): Promise<ImportSummary> {
		const summary: ImportSummary = { excerpts: 0, vocabulary: 0, recordings: 0, errors: [] };
		let client: PenClient | null = null;
		let succeeded = 0;
		this.connection.touch();

		for (let i = 0; i < tasks.length; i++) {
			const task = tasks[i];
			onProgress?.(i + 1, tasks.length, this.displayTitle(task.type, task.item));
			try {
				if (task.type === 0) {
					await this.importer.importExcerpt(task.item);
					summary.excerpts += 1;
				} else if (task.type === 1) {
					await this.importer.importVocabulary(task.item as VocabularyItem, {
						pronunciation: t("import.vocabPronunciation"),
						definitions: t("import.vocabDefinitions"),
						examples: t("import.vocabExamples"),
						phrases: t("import.vocabPhrases"),
						idioms: t("import.vocabIdioms"),
						derivatives: t("import.vocabDerivatives"),
						raw: t("import.vocabRaw"),
						extras: t("import.extraFields"),
					});
					summary.vocabulary += 1;
				} else {
					if (!client) {
						const pen = await this.locatePen();
						client = await this.connection.acquire(pen.host, pen.port, this.settings.uid);
					}
					const activeClient = client;
					await this.importer.importRecording(task.item, (id, expectedSize) =>
						activeClient.download(id, expectedSize),
					);
					summary.recordings += 1;
				}
				this.connection.touch();
				succeeded += 1;
			} catch (err) {
				summary.errors.push(
					`${this.displayTitle(task.type, task.item)}: ${(err as Error).message}`,
				);
			}
		}

		if (succeeded === 0 && summary.errors.length > 0) {
			throw new Error(summary.errors[0]);
		}
		return summary;
	}

	/** Short, human-friendly title for any pending item. */
	displayTitle(type: ResourceType, item: PendingItem): string {
		if (type === 0) {
			const excerpt = item as ExcerptItem;
			const base = excerptBaseName(excerpt);
			return excerpt.title?.trim() || base || t("view.untitled");
		}
		if (type === 1) {
			const vocab = item as VocabularyItem;
			return (vocab.key ?? "").trim() || vocabularyBaseName(vocab) || t("view.untitled");
		}
		const recording = item as RecordingItem;
		return recordingFileName(recording).base || t("view.untitled");
	}

	// -- real-time note ---------------------------------------------------------

	get realtimeActive(): boolean {
		return this.realtimeSession !== null;
	}

	private setupStatusBar(): void {
		this.statusBarEl = this.addStatusBarItem();
		this.statusBarEl.addClass("wescan-statusbar");
		this.statusBarEl.hide();
		this.registerDomEvent(this.statusBarEl, "click", () => {
			if (this.realtimeSession) void this.stopRealtime();
		});
	}

	private setStatusBar(text: string | null): void {
		if (!text) {
			this.statusBarEl.hide();
			return;
		}
		this.statusBarEl.setText(text);
		this.statusBarEl.show();
	}

	/**
	 * Start listening for the device's live note (quick capture), or stop if already listening.
	 * `editorHint` lets the menu entry bind to the editor it was opened from.
	 */
	async toggleRealtime(editorHint?: Editor | null): Promise<void> {
		if (this.realtimeSession) {
			await this.stopRealtime();
			return;
		}
		if (this.realtimeStarting) return;

		const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
		const editor = editorHint ?? activeView?.editor ?? null;
		if (!editor) {
			new Notice(t("notice.realtimeNoEditor"), 6000);
			return;
		}

		this.realtimeStarting = true;
		this.setStatusBar(t("status.realtimeConnecting"));
		try {
			const pen = await this.locatePen();
			// Quick capture keeps its own heartbeat connection; release the
			// manager connection first so only one socket is open at a time.
			await this.connection.close();
			this.notifyManagerViews();
			const session = new RealtimeSession(async () => {
				const client = new PenClient(pen.host, pen.port, this.settings.uid);
				await client.connect();
				return client;
			});
			this.realtimeInserted = 0;
			this.realtimeLastChunk = null;
			this.realtimeEditor = editor;
			this.realtimeSession = session;

			session.on("content", (text: string) => this.insertRealtimeText(session, text));
			session.on("ended", (reason: RealtimeEndReason) => this.onRealtimeEnded(session, reason));

			await session.start();
			this.setStatusBar(t("status.realtimeOn"));
			new Notice(t("notice.realtimeStarted", { host: `${pen.host}:${pen.port}` }), 7000);
		} catch (err) {
			this.realtimeSession = null;
			this.realtimeEditor = null;
			this.setStatusBar(null);
			new Notice(t("notice.realtimeConnectFailed", { msg: (err as Error).message }), 8000);
		} finally {
			this.realtimeStarting = false;
		}
	}

	async stopRealtime(): Promise<void> {
		const session = this.realtimeSession;
		if (!session) return;
		this.setStatusBar(t("status.realtimeStopping"));
		await session.stop();
	}

	private insertRealtimeText(session: RealtimeSession, raw: string): void {
		if (this.realtimeSession !== session) return;
		const text = raw.replace(/\r\n/g, "\n").replace(/\n+$/g, "");
		if (text.length === 0) return;
		if (this.settings.realtimeDedupe && text === this.realtimeLastChunk) return;
		this.realtimeLastChunk = text;

		const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
		const editor = activeView?.editor ?? this.realtimeEditor;
		if (!editor) {
			new Notice(t("notice.realtimeNoTarget"), 5000);
			return;
		}
		const payload = this.settings.realtimeLineBreak ? `${text}\n` : text;
		try {
			editor.replaceSelection(payload);
			this.realtimeInserted += 1;
		} catch {
			new Notice(t("notice.realtimeNoTarget"), 5000);
		}
	}

	private onRealtimeEnded(session: RealtimeSession, reason: RealtimeEndReason): void {
		if (this.realtimeSession !== session) return;
		this.realtimeSession = null;
		this.realtimeEditor = null;
		this.setStatusBar(null);
		if (reason === "timeout") {
			new Notice(t("notice.realtimeTimeout"), 8000);
		} else if (reason === "closed") {
			new Notice(t("notice.realtimeClosed"), 8000);
		} else {
			new Notice(t("notice.realtimeStopped", { count: this.realtimeInserted }), 6000);
		}
	}

	// -- flashcards -------------------------------------------------------------

	/** Word groups from the local vocabulary (imported notes), in import order. */
	buildFlashcardGroups(): VocabGroupView[] {
		const items: VocabularyItem[] = [];
		for (const item of this.library.sortedByImportDesc()) {
			if (item.type !== 1) continue;
			const cached = this.history.find(item.id, 1)?.item;
			const payload =
				item.vocabulary ?? (cached && typeof cached === "object" ? (cached as VocabularyItem) : undefined);
			if (payload) items.push(payload);
		}
		return buildVocabGroupsFromItems(items, (key) => this.mastery.status(key));
	}

	setVocabMastery(key: string, kind: MasteryKind): void {
		if (!this.mastery.set(key, kind)) return;
		void this.saveAll();
	}

	openFlashcards(): void {
		new FlashcardModal(this).open();
	}

	// -- library linking after renames -----------------------------------------

	/** Rename/move done inside Obsidian: follow the new path, keep the pen id. */
	private async handleVaultRename(newPath: string, oldPath: string): Promise<void> {
		if (!this.library.renamePath(oldPath, newPath)) return;
		await this.saveAll();
		this.notifyManagerViews();
	}

	/**
	 * Match imported notes that moved while Obsidian/WeScan was closed by their
	 * frontmatter `wescan_id` / `wescan_type`, and update the stored paths.
	 */
	async reconcileLibraryPaths(): Promise<boolean> {
		const missing = this.library.items.filter(
			(item) => item.type !== 2 && !this.app.vault.getAbstractFileByPath(item.path),
		);
		if (missing.length === 0) return false;
		const wanted = new Map<string, LibraryItem[]>();
		for (const item of missing) {
			const key = `${item.type}:${item.id}`;
			const list = wanted.get(key) ?? [];
			list.push(item);
			wanted.set(key, list);
		}
		const resolved = new Set<string>();
		let changed = false;
		for (const file of this.app.vault.getMarkdownFiles()) {
			const cache = this.app.metadataCache.getFileCache(file);
			const raw: unknown = cache?.frontmatter;
			if (!raw || typeof raw !== "object") continue;
			const fm = raw as Record<string, unknown>;
			const idValue = fm["wescan_id"];
			const id =
				typeof idValue === "string"
					? idValue.trim()
					: typeof idValue === "number"
						? String(idValue)
						: "";
			if (id.length === 0) continue;
			const kind = fm["wescan_type"];
			const type: ResourceType | null =
				kind === "excerpt" ? 0 : kind === "vocabulary" ? 1 : null;
			if (type === null) continue;
			const key = `${type}:${id}`;
			const list = wanted.get(key);
			if (!list || resolved.has(key)) continue;
			for (const item of list) {
				if (this.app.vault.getAbstractFileByPath(item.path)) continue;
				item.path = file.path;
				changed = true;
			}
			resolved.add(key);
		}
		if (changed) {
			await this.saveAll();
			this.notifyManagerViews();
		}
		return changed;
	}

	async resolveLibraryFile(item: LibraryItem): Promise<TFile | null> {
		const existing = this.app.vault.getAbstractFileByPath(item.path);
		if (existing instanceof TFile) return existing;
		await this.reconcileLibraryPaths();
		const moved = this.app.vault.getAbstractFileByPath(item.path);
		return moved instanceof TFile ? moved : null;
	}

	private notifyManagerViews(): void {
		for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_WESCAN_MANAGER)) {
			if (leaf.view instanceof ManagerView) leaf.view.onPluginDataChanged();
		}
	}

	// -- connection lifecycle ---------------------------------------------------

	get penConnected(): boolean {
		return this.connection.connected;
	}

	get penAddressLabel(): string {
		return this.connection.addressLabel;
	}

	private handleIdleDisconnect(): void {
		new Notice(t("notice.idleDisconnected"), 6000);
		this.notifyManagerViews();
	}

	/** Close the shared device connection (manager view closed, unload, ...). */
	async disconnectPen(): Promise<void> {
		await this.connection.close();
		this.notifyManagerViews();
	}
}
