import type { App } from "obsidian";
import type {
	ExcerptItem,
	LibraryItem,
	RecordingItem,
	ResourceType,
	VocabularyItem,
} from "../types";
import type { I18nKey } from "../i18n";
import { LibraryStore } from "./library";
import type { DownloadResult } from "./penClient";

export const IMPORT_SUBFOLDERS: Record<ResourceType, string> = {
	0: "Excerpts",
	1: "Vocabulary",
	2: "Recordings",
};

export interface ImporterHost {
	app: App;
	settings: { importDir: string };
	library: LibraryStore;
	saveLibrary(): Promise<void>;
	t(key: I18nKey, params?: Record<string, string | number>): string;
}

export interface ImportOutcome {
	kind: "excerpt" | "vocabulary" | "recording";
	id: string;
	/** Vault-relative path of the created file. */
	path: string;
	renamed: boolean;
	libraryItem: LibraryItem;
}

// -- pure helpers (no Obsidian runtime needed; unit-testable) ----------------

export function normalizeVaultPath(input: string): string {
	return input
		.replace(/\\/g, "/")
		.split("/")
		.map((seg) => seg.trim())
		.filter((seg) => seg.length > 0 && seg !== "." && seg !== "..")
		.join("/");
}

/** Vault folder holding imported files, e.g. "WeScan/Excerpts". */
export function importFolder(importDir: string, type: ResourceType): string {
	const root = normalizeVaultPath(importDir) || "WeScan";
	return normalizeVaultPath(`${root}/${IMPORT_SUBFOLDERS[type]}`);
}

/** Strip characters that break filenames or Obsidian wiki links. */
export function sanitizeFilename(name: string, fallback: string): string {
	// eslint-disable-next-line no-control-regex -- control characters are exactly what a filename sanitiser must strip
	let s = (name ?? "").replace(/[\u0000-\u001f\u007f]/g, " ");
	s = s.replace(/[\\/:*?"<>|#^[\]]/g, " ");
	s = s.replace(/\s+/g, " ").trim();
	s = s.replace(/^\.+/, "").replace(/[. ]+$/g, "");
	if (s.length > 80) s = s.slice(0, 80).trim();
	return s || fallback;
}

export function pad2(n: number): string {
	return n < 10 ? `0${n}` : String(n);
}

/** Local time "YYYY-MM-DD HH:mm:ss" from Unix seconds. */
export function formatLocalTime(epochSeconds?: number): string {
	if (!epochSeconds || !Number.isFinite(epochSeconds)) return "";
	const d = new Date(epochSeconds * 1000);
	return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

/** Compact "YYYYMMDD_HHmmss" used in filenames. */
export function formatTimeForFilename(epochSeconds?: number): string {
	if (!epochSeconds || !Number.isFinite(epochSeconds)) return "";
	const d = new Date(epochSeconds * 1000);
	return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}_${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`;
}

function* vaultPathCandidates(
	folder: string,
	base: string,
	ext: string,
	maxTries: number,
): Generator<string> {
	yield normalizeVaultPath(`${folder}/${base}${ext}`);
	for (let n = 2; n <= maxTries; n++) {
		yield normalizeVaultPath(`${folder}/${base} (${n})${ext}`);
	}
	yield normalizeVaultPath(`${folder}/${base} (${Date.now()})${ext}`);
}

/**
 * Return the first free vault path `folder/base.ext`, `folder/base (2).ext`, …
 */
export function uniqueVaultPath(
	folder: string,
	base: string,
	ext: string,
	isTaken: (vaultPath: string) => boolean,
	maxTries = 999,
): string {
	for (const candidate of vaultPathCandidates(folder, base, ext, maxTries)) {
		if (!isTaken(candidate)) return candidate;
	}
	return normalizeVaultPath(`${folder}/${base} (${Date.now()})${ext}`);
}

/** Async variant of {@link uniqueVaultPath} for vault-adapter existence checks. */
export async function uniqueVaultPathAsync(
	folder: string,
	base: string,
	ext: string,
	isTaken: (vaultPath: string) => boolean | Promise<boolean>,
	maxTries = 999,
): Promise<string> {
	for (const candidate of vaultPathCandidates(folder, base, ext, maxTries)) {
		if (!(await isTaken(candidate))) return candidate;
	}
	/* c8 ignore next -- the generator always yields a final fallback */
	return normalizeVaultPath(`${folder}/${base} (${Date.now()})${ext}`);
}

function yamlString(value: string): string {
	return JSON.stringify(value);
}

/** Markdown note for an excerpt. `content` is written verbatim (OCR output). */
export function buildExcerptMarkdown(item: ExcerptItem): string {
	const lines: string[] = ["---", `wescan_id: ${yamlString(item.id)}`, "wescan_type: excerpt"];
	const created = formatLocalTime(item.create_time);
	if (created) lines.push(`created: ${yamlString(created)}`);
	if (item.title) lines.push(`title: ${yamlString(item.title)}`);
	if (typeof item.size === "number") lines.push(`size: ${item.size}`);
	if (item.hash) lines.push(`hash: ${yamlString(item.hash)}`);
	lines.push("---", "");
	lines.push(item.content ?? "");
	lines.push("");
	return lines.join("\n");
}

const VOCABULARY_KNOWN_KEYS = new Set(["id", "key", "value", "create_time", "update_time"]);

export interface VocabularyHeadings {
	pronunciation: string;
	definitions: string;
	examples: string;
	phrases: string;
	idioms: string;
	derivatives: string;
	raw: string;
	extras: string;
}

export const DEFAULT_VOCABULARY_HEADINGS: VocabularyHeadings = {
	pronunciation: "Pronunciation",
	definitions: "Definitions",
	examples: "Examples",
	phrases: "Phrases",
	idioms: "Idioms",
	derivatives: "Derivatives",
	raw: "Raw data",
	extras: "Extra fields",
};

type JsonObject = Record<string, unknown>;

function asObject(value: unknown): JsonObject | null {
	return value !== null && typeof value === "object" && !Array.isArray(value)
		? (value as JsonObject)
		: null;
}

function asObjects(value: unknown): JsonObject[] {
	if (!Array.isArray(value)) return [];
	const out: JsonObject[] = [];
	for (const entry of value) {
		const obj = asObject(entry);
		if (obj) out.push(obj);
	}
	return out;
}

function asStrings(value: unknown): string[] {
	if (typeof value === "string") {
		const trimmed = value.trim();
		return trimmed ? [trimmed] : [];
	}
	if (Array.isArray(value)) return value.flatMap(asStrings);
	return [];
}

function firstString(value: unknown): string {
	return asStrings(value)[0] ?? "";
}

function uniqueStrings(values: string[]): string[] {
	return Array.from(new Set(values.filter((s) => s.length > 0)));
}

/**
 * Concise dictionary entry (dictionary_type 0): a JSON object with
 * name / audio / def / example.
 */
function renderConciseVocabulary(value: JsonObject, h: VocabularyHeadings): string[] {
	const lines: string[] = [];
	const audio = asObjects(value.audio)
		.map((a) => ({ name: firstString(a.name), phonics: firstString(a.phonics) }))
		.filter((a) => a.phonics.length > 0);
	if (audio.length > 0) {
		const parts = audio.map((a) => `${a.name ? `${a.name} ` : ""}/${a.phonics}/`);
		lines.push(`**${h.pronunciation}**: ${parts.join(" · ")}`, "");
	}
	const definitions = asObjects(value.def);
	if (definitions.length > 0) {
		lines.push(`## ${h.definitions}`, "");
		for (const d of definitions) {
			const pos = firstString(d.pos);
			const text = firstString(d.def);
			if (!text) continue;
			lines.push(`- ${pos ? `**${pos}** ` : ""}${text}`);
		}
		lines.push("");
	}
	const examples = asObjects(value.example);
	if (examples.length > 0) {
		lines.push(`## ${h.examples}`, "");
		for (const ex of examples) {
			const sentence = firstString(ex.sentence);
			const translation = firstString(ex.translate);
			if (!sentence) continue;
			lines.push(`- ${sentence}`);
			if (translation) lines.push(`  - ${translation}`);
		}
		lines.push("");
	}
	return lines;
}

/** Definitions + examples of an `sn-gs` container, nested under `indent`. */
function renderSenses(snGs: unknown, indent: string): string[] {
	const lines: string[] = [];
	for (const group of asObjects(snGs)) {
		for (const sense of asObjects(group["sn-g"])) {
			const marks = uniqueStrings([
				...asStrings(sense["gram-g"]),
				...asStrings(sense["label-g"]),
				...asStrings(sense.cf),
			]);
			const defs = asObjects(sense.def).filter((d) => firstString(d.en) || firstString(d.cn));
			const childIndent = defs.length > 0 ? `${indent}  ` : indent;
			let first = true;
			for (const d of defs) {
				const text = [firstString(d.en), firstString(d.cn)].filter(Boolean).join(" — ");
				const prefix = first && marks.length > 0 ? `*${marks.join(" ")}* ` : "";
				lines.push(`${indent}- ${prefix}${text}`);
				first = false;
			}
			for (const ref of asStrings(sense["xr-gs"])) {
				lines.push(`${childIndent}- *${ref}*`);
			}
			for (const ex of asObjects(sense["x-gs"])) {
				const en = firstString(ex.en);
				if (!en) continue;
				const cn = firstString(ex.cn);
				lines.push(`${childIndent}- ${en}${cn ? ` — ${cn}` : ""}`);
			}
		}
	}
	return lines;
}

/**
 * Detailed dictionary entry (dictionary_type 1): an array of headword groups
 * with nested sense/example structures. The untouched payload is kept in a
 * collapsed callout because the full schema has fields this renderer skips.
 */
function renderDetailedVocabulary(groups: JsonObject[], h: VocabularyHeadings): string[] {
	const definitionBlocks: string[] = [];
	const phraseLines: string[] = [];
	const idiomLines: string[] = [];
	const derivativeLines: string[] = [];

	for (const group of groups) {
		const pos = asStrings(group["pos-g"]).join(", ");
		const phons = uniqueStrings(asObjects(group["pron-gs"]).map((p) => firstString(p.phon)));
		const marks = uniqueStrings([...asStrings(group["gram-g"]), ...asStrings(group["label-g"])]);
		const block: string[] = [];
		const head = [pos ? `**${pos}**` : "", ...phons.map((p) => `/${p}/`)]
			.filter(Boolean)
			.join(" · ");
		if (head) block.push(`### ${head}`, "");
		if (marks.length > 0) block.push(`*${marks.join(" ")}*`, "");

		for (const entry of asObjects(group.entry)) {
			const entryPos = asStrings(entry["pos-g"]).join(", ");
			if (entryPos && entryPos !== pos) block.push(`**${entryPos}**`, "");
			block.push(...renderSenses(entry["sn-gs"], ""));

			for (const phrase of asObjects(entry["pv-gs"])) {
				const forms = asStrings(phrase.pv);
				if (forms.length === 0) continue;
				phraseLines.push(`- **${forms.join("**, **")}**`, ...renderSenses(phrase["sn-gs"], "  "));
			}
			for (const idiom of asObjects(entry["idm-gs"])) {
				const idm = asObject(idiom["idm-g"]);
				if (!idm) continue;
				const forms = asStrings(idm.idm);
				if (forms.length === 0) continue;
				idiomLines.push(`- **${forms.join("**, **")}**`, ...renderSenses(idm["sn-gs"], "  "));
			}
			for (const deriv of asObjects(entry["dr-gs"])) {
				const word = firstString(deriv.dr) || firstString(deriv["infl-g"]);
				if (!word) continue;
				const dpos = asStrings(deriv["pos-g"]).join(", ");
				const dphon = uniqueStrings(asObjects(deriv["pron-gs"]).map((p) => firstString(p.phon)));
				const bits = [`**${word}**`];
				if (dpos) bits.push(`*${dpos}*`);
				if (dphon.length > 0) bits.push(`/${dphon[0]}/`);
				derivativeLines.push(`- ${bits.join(" · ")}`);
			}
		}
		if (block.length > 0) definitionBlocks.push(block.join("\n").trimEnd());
	}

	const lines: string[] = [];
	if (definitionBlocks.length > 0) {
		lines.push(`## ${h.definitions}`, "", definitionBlocks.join("\n\n"), "");
	}
	if (phraseLines.length > 0) lines.push(`## ${h.phrases}`, "", ...phraseLines, "");
	if (idiomLines.length > 0) lines.push(`## ${h.idioms}`, "", ...idiomLines, "");
	if (derivativeLines.length > 0) lines.push(`## ${h.derivatives}`, "", ...derivativeLines, "");
	return lines;
}

function renderRawCallout(parsed: unknown, h: VocabularyHeadings): string[] {
	const json = JSON.stringify(parsed, null, 2) ?? "";
	const quoted = json.split("\n").map((line) => `> ${line}`);
	return [`> [!note]- ${h.raw}`, "> ```json", ...quoted, "> ```", ""];
}

/**
 * Markdown note for a vocabulary entry: `key` becomes the heading and `value`
 * is rendered as readable definitions when it is one of the pen's structured
 * dictionary payloads (JSON), or written verbatim when it is plain text.
 */
export function buildVocabularyMarkdown(
	item: VocabularyItem,
	headings: Partial<VocabularyHeadings> = {},
): string {
	const h: VocabularyHeadings = { ...DEFAULT_VOCABULARY_HEADINGS, ...headings };
	const lines: string[] = ["---", `wescan_id: ${yamlString(item.id)}`, "wescan_type: vocabulary"];
	const created = formatLocalTime(item.create_time);
	if (created) lines.push(`created: ${yamlString(created)}`);
	const updated = formatLocalTime(item.update_time);
	if (updated && updated !== created) lines.push(`updated: ${yamlString(updated)}`);
	lines.push("---", "");

	const key = (item.key ?? "").trim();
	const rawValue = (item.value ?? "").trim();
	if (key) lines.push(`# ${key}`, "");

	if (rawValue) {
		let parsed: unknown;
		try {
			parsed = JSON.parse(rawValue);
		} catch {
			parsed = undefined;
		}
		const obj = asObject(parsed);
		const detailedGroups = Array.isArray(parsed) ? asObjects(parsed) : [];
		if (obj && (Array.isArray(obj.def) || Array.isArray(obj.audio) || Array.isArray(obj.example))) {
			lines.push(...renderConciseVocabulary(obj, h));
		} else if (detailedGroups.length > 0) {
			lines.push(...renderDetailedVocabulary(detailedGroups, h));
			lines.push(...renderRawCallout(parsed, h));
		} else {
			lines.push(rawValue, "");
		}
	}

	const extras: Record<string, unknown> = {};
	for (const name of Object.keys(item)) {
		if (VOCABULARY_KNOWN_KEYS.has(name)) continue;
		const v = item[name];
		if (v === undefined || v === null || v === "" || v === false) continue;
		extras[name] = v;
	}
	if (Object.keys(extras).length > 0) {
		lines.push(`## ${h.extras}`, "", "```json", JSON.stringify(extras, null, 2), "```", "");
	}
	return `${lines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd()}\n`;
}

/** File stem for an excerpt. */
export function excerptBaseName(item: ExcerptItem): string {
	return sanitizeFilename(item.title || formatTimeForFilename(item.create_time) || item.id, item.id);
}

/** File stem for a vocabulary entry. */
export function vocabularyBaseName(item: VocabularyItem): string {
	return sanitizeFilename(item.key || formatTimeForFilename(item.create_time) || item.id, item.id);
}

/** Split "dir/name.ext" into its base name and extension, without `node:path`. */
function splitExtension(name: string): { base: string; ext: string } {
	const leaf = name.replace(/^.*[\\/]/, "");
	const dot = leaf.lastIndexOf(".");
	if (dot <= 0) return { base: leaf, ext: "" };
	return { base: leaf.slice(0, dot), ext: leaf.slice(dot) };
}

/** File stem and extension for a recording. */
export function recordingFileName(item: RecordingItem): { base: string; ext: string } {
	const original = item.name || `${item.id}.mp3`;
	const parsed = splitExtension(original);
	const ext = (parsed.ext || ".mp3").toLowerCase();
	const base = sanitizeFilename(parsed.base || item.id, item.id);
	return { base, ext };
}

// -- vault-bound importer ---------------------------------------------------

export class VaultImporter {
	constructor(private host: ImporterHost) {}

	private get vault(): App["vault"] {
		return this.host.app.vault;
	}

	/** True when the vault index or the adapter already knows this path. */
	private async pathTaken(vaultPath: string): Promise<boolean> {
		if (this.vault.getAbstractFileByPath(vaultPath)) return true;
		try {
			return await this.vault.adapter.exists(vaultPath);
		} catch {
			return false;
		}
	}

	private async ensureFolder(folder: string): Promise<void> {
		const segments = folder.split("/").filter((s) => s.length > 0);
		let current = "";
		for (const segment of segments) {
			current = current ? `${current}/${segment}` : segment;
			if (await this.vault.adapter.exists(current)) continue;
			try {
				await this.vault.createFolder(current);
			} catch (err) {
				// Another call may have created it in between; only rethrow if still missing.
				if (!(await this.vault.adapter.exists(current))) throw err;
			}
		}
	}

	private record(
		kind: ImportOutcome["kind"],
		item: { id: string; title: string; hash?: string; size?: number; createTime?: number },
		type: ResourceType,
		vaultPath: string,
		renamed: boolean,
		vocabulary?: VocabularyItem,
	): ImportOutcome {
		const libraryItem: LibraryItem = {
			id: item.id,
			type,
			title: item.title,
			hash: item.hash,
			size: item.size,
			createTime: item.createTime,
			importedAt: Date.now(),
			path: vaultPath,
			vocabulary,
		};
		this.host.library.upsert(libraryItem);
		return { kind, id: item.id, path: vaultPath, renamed, libraryItem };
	}

	async importExcerpt(item: ExcerptItem): Promise<ImportOutcome> {
		const folder = importFolder(this.host.settings.importDir, 0);
		await this.ensureFolder(folder);
		const base = excerptBaseName(item);
		const vaultPath = await uniqueVaultPathAsync(folder, base, ".md", (p) => this.pathTaken(p));
		const markdown = buildExcerptMarkdown(item);
		await this.vault.create(vaultPath, markdown);
		const outcome = this.record(
			"excerpt",
			{
				id: item.id,
				title: item.title || base,
				hash: item.hash,
				size: typeof item.size === "number" ? item.size : Buffer.byteLength(item.content ?? "", "utf8"),
				createTime: item.create_time,
			},
			0,
			vaultPath,
			vaultPath !== normalizeVaultPath(`${folder}/${base}.md`),
		);
		await this.host.saveLibrary();
		return outcome;
	}

	async importVocabulary(
		item: VocabularyItem,
		headings: Partial<VocabularyHeadings> = {},
	): Promise<ImportOutcome> {
		const folder = importFolder(this.host.settings.importDir, 1);
		await this.ensureFolder(folder);
		const base = vocabularyBaseName(item);
		const vaultPath = await uniqueVaultPathAsync(folder, base, ".md", (p) => this.pathTaken(p));
		const markdown = buildVocabularyMarkdown(item, headings);
		await this.vault.create(vaultPath, markdown);
		const outcome = this.record(
			"vocabulary",
			{
				id: item.id,
				title: item.key || base,
				hash: typeof item.hash === "string" ? item.hash : undefined,
				size: typeof item.size === "number" ? item.size : undefined,
				createTime: item.create_time,
			},
			1,
			vaultPath,
			vaultPath !== normalizeVaultPath(`${folder}/${base}.md`),
			item,
		);
		await this.host.saveLibrary();
		return outcome;
	}

	/**
	 * Download a recording into memory, verify size/md5, then create it in the
	 * vault. `download` is PenClient.download bound to the live connection.
	 */
	async importRecording(
		item: RecordingItem,
		download: (id: string, expectedSize?: number) => Promise<DownloadResult>,
	): Promise<ImportOutcome> {
		const folder = importFolder(this.host.settings.importDir, 2);
		await this.ensureFolder(folder);
		const { base, ext } = recordingFileName(item);
		const vaultPath = await uniqueVaultPathAsync(folder, base, ext, (p) => this.pathTaken(p));
		const result = await download(item.id, item.size);
		if (typeof item.size === "number" && result.bytes !== item.size) {
			throw new Error(
				this.host.t("import.sizeMismatch", { got: result.bytes, expected: item.size }),
			);
		}
		if (item.hash && result.md5.toLowerCase() !== item.hash.toLowerCase()) {
			throw new Error(this.host.t("import.md5Mismatch"));
		}
		await this.vault.createBinary(vaultPath, result.data);
		const outcome = this.record(
			"recording",
			{
				id: item.id,
				title: (item.name || base).replace(/\.[^.]+$/, ""),
				hash: item.hash,
				size: typeof item.size === "number" ? item.size : result.bytes,
				createTime: undefined,
			},
			2,
			vaultPath,
			vaultPath !== normalizeVaultPath(`${folder}/${base}${ext}`),
		);
		await this.host.saveLibrary();
		return outcome;
	}
}
