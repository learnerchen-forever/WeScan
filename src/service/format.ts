import { formatLocalTime } from "./importer";
import type { VocabularyItem } from "../types";

/** Human readable byte size, e.g. "25.3 KB". */
export function formatBytes(bytes?: number): string {
	if (bytes === undefined || bytes === null || !Number.isFinite(bytes)) return "";
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Unix seconds (pen timestamps) → local "YYYY-MM-DD HH:mm:ss". */
export function formatEpochSeconds(epochSeconds?: number): string {
	if (!epochSeconds || !Number.isFinite(epochSeconds)) return "";
	return formatLocalTime(epochSeconds);
}

/** Milliseconds timestamp → local "YYYY-MM-DD HH:mm:ss". */
export function formatEpochMs(epochMs?: number): string {
	if (!epochMs || !Number.isFinite(epochMs)) return "";
	return formatLocalTime(Math.floor(epochMs / 1000));
}

/** First line(s) of OCR text, collapsed to a single line for list previews. */
export function compactText(text: string | undefined, maxLen = 100): string {
	const flat = (text ?? "").replace(/\s+/g, " ").trim();
	if (flat.length <= maxLen) return flat;
	return `${flat.slice(0, maxLen)}…`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** First definition in a detailed entry's nested `sn-gs` → `sn-g` → `def` tree. */
function firstDetailedDefinition(snGs: unknown): string {
	if (!Array.isArray(snGs)) return "";
	let fallback = "";
	for (const group of snGs) {
		if (!isRecord(group)) continue;
		const senses = group["sn-g"];
		if (!Array.isArray(senses)) continue;
		for (const sense of senses) {
			if (!isRecord(sense)) continue;
			const defs = sense.def;
			if (!Array.isArray(defs)) continue;
			for (const def of defs) {
				if (!isRecord(def)) continue;
				const cn = typeof def.cn === "string" ? def.cn.trim() : "";
				if (cn) return cn;
				const en = typeof def.en === "string" ? def.en.trim() : "";
				if (en && !fallback) fallback = en;
			}
		}
	}
	return fallback;
}

/**
 * Short human-readable definition for a vocabulary item, used in list rows.
 * Structured dictionary payloads (concise or detailed JSON) are reduced to
 * their first definition(s) instead of showing raw JSON; plain text is shown
 * as-is.
 */
export function vocabularyPreview(item: VocabularyItem, maxLen = 80): string {
	const raw = (item.value ?? "").trim();
	if (!raw) return "";
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return compactText(raw, maxLen);
	}

	const parts: string[] = [];
	if (isRecord(parsed) && Array.isArray(parsed.def)) {
		for (const def of parsed.def) {
			if (!isRecord(def)) continue;
			const text = typeof def.def === "string" ? def.def.trim() : "";
			if (!text) continue;
			const pos = typeof def.pos === "string" ? def.pos.trim() : "";
			parts.push(pos ? `${pos} ${text}` : text);
			if (parts.length >= 2) break;
		}
	} else if (Array.isArray(parsed)) {
		for (const group of parsed) {
			if (!isRecord(group) || !Array.isArray(group.entry)) continue;
			for (const entry of group.entry) {
				if (!isRecord(entry)) continue;
				const found = firstDetailedDefinition(entry["sn-gs"]);
				if (found) {
					parts.push(found);
					break;
				}
			}
			if (parts.length > 0) break;
		}
	}
	if (parts.length === 0) return "";
	return compactText(parts.join("；"), maxLen);
}
