import type {
	ExcerptItem,
	HistoryItem,
	RecordingItem,
	ResourceType,
	VocabularyItem,
} from "../types";

export type HistoryPayload = ExcerptItem | VocabularyItem | RecordingItem;

const RESOURCE_TYPES: ResourceType[] = [0, 1, 2];

function isResourceType(value: unknown): value is ResourceType {
	return typeof value === "number" && RESOURCE_TYPES.includes(value as ResourceType);
}

function isHistoryItem(value: unknown): value is HistoryItem {
	if (!value || typeof value !== "object") return false;
	const v = value as Record<string, unknown>;
	return (
		typeof v.id === "string" &&
		isResourceType(v.type) &&
		typeof v.title === "string" &&
		!!v.item &&
		typeof v.item === "object" &&
		typeof v.firstSeenAt === "number" &&
		typeof v.lastSeenAt === "number"
	);
}

function clonePayload(item: HistoryPayload): HistoryPayload {
	return { ...item };
}

function samePayload(a: HistoryPayload, b: HistoryPayload): boolean {
	return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Local record of every pen item WeScan has listed. The pen only exposes its
 * pending queue, so once an item leaves that queue (synced elsewhere, or
 * deleted here) this store is the only way to keep managing it. Pure data
 * structure: no Obsidian runtime needed.
 */
export class HistoryStore {
	items: HistoryItem[] = [];

	constructor(private readonly maxItems = 2000) {}

	load(raw: unknown): void {
		if (!Array.isArray(raw)) {
			this.items = [];
			return;
		}
		this.items = raw
			.filter(isHistoryItem)
			.map((it) => ({ ...it, item: clonePayload(it.item) }));
		this.enforceLimit();
	}

	toJSON(): HistoryItem[] {
		return this.items;
	}

	find(id: string, type: ResourceType): HistoryItem | undefined {
		return this.items.find((it) => it.id === id && it.type === type);
	}

	count(): number {
		return this.items.length;
	}

	/**
	 * Record an item as seen in the pen's pending queue. Returns true when the
	 * stored data changed in a way worth persisting (new item, new payload,
	 * or a previously deleted item reappearing).
	 */
	recordSeen(type: ResourceType, item: HistoryPayload, title: string, now: number): boolean {
		const existing = this.find(item.id, type);
		if (!existing) {
			this.items.push({
				id: item.id,
				type,
				title,
				item: clonePayload(item),
				firstSeenAt: now,
				lastSeenAt: now,
			});
			this.enforceLimit();
			return true;
		}
		let changed = false;
		if (!samePayload(existing.item, item)) {
			existing.item = clonePayload(item);
			changed = true;
		}
		if (existing.title !== title) {
			existing.title = title;
			changed = true;
		}
		if (existing.deletedFromPenAt !== undefined) {
			delete existing.deletedFromPenAt;
			changed = true;
		}
		existing.lastSeenAt = now;
		return changed;
	}

	/** Mark an item as removed from the pen by WeScan. */
	markDeletedFromPen(id: string, type: ResourceType, now: number): boolean {
		const existing = this.find(id, type);
		if (!existing || existing.deletedFromPenAt !== undefined) return false;
		existing.deletedFromPenAt = now;
		return true;
	}

	sortedByLastSeenDesc(): HistoryItem[] {
		return [...this.items].sort((a, b) => b.lastSeenAt - a.lastSeenAt);
	}

	private enforceLimit(): void {
		if (this.items.length <= this.maxItems) return;
		// Drop the entries that have not been seen for the longest time.
		const keep = [...this.items]
			.sort((a, b) => b.lastSeenAt - a.lastSeenAt)
			.slice(0, this.maxItems);
		this.items = keep;
	}
}
