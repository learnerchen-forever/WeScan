import { formatLocalTime } from "./importer";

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
