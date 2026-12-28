import type { LibraryItem, ResourceType } from "../types";

const RESOURCE_TYPES: ResourceType[] = [0, 1, 2];

function isLibraryItem(value: unknown): value is LibraryItem {
	if (!value || typeof value !== "object") return false;
	const v = value as Record<string, unknown>;
	return (
		typeof v.id === "string" &&
		typeof v.path === "string" &&
		typeof v.type === "number" &&
		RESOURCE_TYPES.includes(v.type as ResourceType)
	);
}

/** Local index of everything the plugin has already written into the vault. */
export class LibraryStore {
	items: LibraryItem[] = [];

	load(raw: unknown): void {
		if (!Array.isArray(raw)) {
			this.items = [];
			return;
		}
		this.items = raw.filter(isLibraryItem).map((it) => ({ ...it }));
	}

	toJSON(): LibraryItem[] {
		return this.items;
	}

	find(id: string, type: ResourceType): LibraryItem | undefined {
		return this.items.find((it) => it.id === id && it.type === type);
	}

	upsert(item: LibraryItem): void {
		const index = this.items.findIndex((it) => it.id === item.id && it.type === item.type);
		if (index >= 0) this.items[index] = item;
		else this.items.push(item);
	}

	remove(id: string, type: ResourceType): boolean {
		const before = this.items.length;
		this.items = this.items.filter((it) => !(it.id === id && it.type === type));
		return this.items.length !== before;
	}

	count(type?: ResourceType): number {
		if (type === undefined) return this.items.length;
		return this.items.filter((it) => it.type === type).length;
	}

	sortedByImportDesc(): LibraryItem[] {
		return [...this.items].sort((a, b) => (b.importedAt ?? 0) - (a.importedAt ?? 0));
	}
}
