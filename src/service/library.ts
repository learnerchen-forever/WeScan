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

	findByPath(path: string): LibraryItem | undefined {
		return this.items.find((it) => it.path === path);
	}

	/**
	 * Follow a rename/move done in Obsidian. Matches the file itself and
	 * anything inside a renamed folder; keeps the pen `id` untouched so the
	 * note and the device entry stay linked.
	 */
	renamePath(oldPath: string, newPath: string): boolean {
		let changed = false;
		const prefix = `${oldPath}/`;
		for (const item of this.items) {
			if (item.path === oldPath) {
				item.path = newPath;
				changed = true;
			} else if (item.path.startsWith(prefix)) {
				item.path = `${newPath}${item.path.slice(oldPath.length)}`;
				changed = true;
			}
		}
		return changed;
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

/** Current display name of a vault item, following renames of its path. */
export function libraryDisplayTitle(item: LibraryItem): string {
	const leaf = item.path.split("/").filter((part) => part.length > 0).pop() ?? "";
	const dot = leaf.lastIndexOf(".");
	const stem = dot > 0 ? leaf.slice(0, dot) : leaf;
	return stem || item.title || "";
}
