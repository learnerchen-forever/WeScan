/** Per-word mastery marks used by the flashcard deck (keyed by word). */

export type MasteryKind = "mastered" | "review" | "clear";

export interface VocabMasteryState {
	mastered: boolean;
	review: boolean;
	updatedAt: number;
}

export type VocabMasteryMap = Record<string, VocabMasteryState>;

function isState(value: unknown): value is VocabMasteryState {
	if (!value || typeof value !== "object") return false;
	const v = value as Record<string, unknown>;
	return typeof v.mastered === "boolean" && typeof v.review === "boolean";
}

/** Persisted mastery marks. Pure data structure, no Obsidian runtime needed. */
export class VocabMasteryStore {
	private map: VocabMasteryMap = {};

	load(raw: unknown): void {
		this.map = {};
		if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
		for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
			if (key.trim().length === 0 || !isState(value)) continue;
			this.map[key] = {
				mastered: value.mastered,
				review: value.review,
				updatedAt: typeof value.updatedAt === "number" ? value.updatedAt : 0,
			};
		}
	}

	toJSON(): VocabMasteryMap {
		return this.map;
	}

	status(key: string): VocabMasteryState | undefined {
		return this.map[key];
	}

	set(key: string, kind: MasteryKind, now: number = Date.now()): boolean {
		const word = key.trim();
		if (word.length === 0) return false;
		if (kind === "clear") {
			if (!(word in this.map)) return false;
			delete this.map[word];
			return true;
		}
		this.map[word] = {
			mastered: kind === "mastered",
			review: kind === "review",
			updatedAt: now,
		};
		return true;
	}
}
