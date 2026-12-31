/** Shared data types for the WeScan plugin. */

export interface PenDeviceInfo {
	sn?: string;
	certification?: string;
	device_model?: string;
	firmware_version?: string;
	bluetooth_mac_address?: string;
	[k: string]: unknown;
}

export interface SyncState {
	type: number;
	count: number;
	total_size: number;
}

export interface ExcerptItem {
	id: string;
	title?: string;
	size?: number;
	hash?: string;
	content?: string;
	create_time?: number;
	update_time?: number;
}

export interface VocabularyItem {
	id: string;
	key?: string;
	value?: string;
	create_time?: number;
	update_time?: number;
	[k: string]: unknown;
}

export interface RecordingItem {
	id: string;
	name?: string;
	hash?: string;
	size?: number;
	format?: number;
}

export type ResourceType = 0 | 1 | 2;

/** A triaged item the plugin has already written into the vault. */
export interface LibraryItem {
	id: string;
	type: ResourceType;
	/** Original title on the device; stays stable for matching the pen entry. */
	title: string;
	hash?: string;
	size?: number;
	createTime?: number;
	importedAt: number;
	/** Current vault-relative path; updated when the note is renamed in Obsidian. */
	path: string;
	/** Full vocabulary payload kept for word cards, even after the cache evicts it. */
	vocabulary?: VocabularyItem;
}

export interface LibraryData {
	items: LibraryItem[];
}

/**
 * A pen item WeScan has seen while listing the pen's pending queue. The payload
 * is cached locally so the item stays browsable (and excerpts/vocabulary
 * importable) after it leaves the queue. Recordings keep only their metadata —
 * the audio itself is still fetched from the pen.
 */
export interface HistoryItem {
	id: string;
	type: ResourceType;
	title: string;
	item: ExcerptItem | VocabularyItem | RecordingItem;
	firstSeenAt: number;
	lastSeenAt: number;
	/** Set when WeScan removed this item from the pen. */
	deletedFromPenAt?: number;
}

export interface WeScanSettings {
	/** Last known / manually entered pen address. */
	penHost: string;
	penPort: number;
	/** Root vault folder for imported files. */
	importDir: string;
	/** Skip a live-note chunk byte-identical to the previous one. */
	realtimeDedupe: boolean;
	/** Put each live-note chunk on its own line. */
	realtimeLineBreak: boolean;
	/** TCP uid used in request signatures (any value works). */
	uid: number;
}

export const DEFAULT_SETTINGS: WeScanSettings = {
	penHost: "",
	penPort: 12345,
	importDir: "WeScan",
	realtimeDedupe: true,
	realtimeLineBreak: true,
	uid: 1,
};
