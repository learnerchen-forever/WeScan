/**
 * Vocabulary parsing and presentation models, ported from PenSync so the
 * word-card deck renders the pen's concise (dictionary_type 0) and detailed
 * (dictionary_type 1) payloads the same way. Pure data code: no Obsidian API.
 */
import type { VocabularyItem } from "../types";

export const VOCAB_CONCISE = 0;
export const VOCAB_DETAILED = 1;
export const VOCAB_PLAIN = 2;

export interface VocabDef {
	pos: string;
	text: string;
}

export interface VocabExample {
	en: string;
	cn: string;
}

export interface VocabSense {
	/** Entry-level part of speech shown when it differs from the group's. */
	pos: string;
	marks: string[];
	defs: VocabDef[];
	refs: string[];
	examples: VocabExample[];
}

export interface VocabPhrase {
	forms: string[];
	senses: VocabSense[];
}

export interface VocabSection {
	pos: string;
	phons: string[];
	marks: string[];
	senses: VocabSense[];
	phrases: VocabPhrase[];
	idioms: VocabPhrase[];
	derivatives: string[];
}

export interface VocabContent {
	kind: number;
	word: string;
	phons: string[];
	brief: string;
	sections: VocabSection[];
	raw: string;
}

export interface VocabEntryView {
	id: string;
	key: string;
	kind: number;
	value: string;
	createTime: number;
	updateTime: number;
	dictionaryType: number;
	labels: string;
	mastered: boolean;
	review: boolean;
	content: VocabContent;
}

export interface VocabGroupView {
	key: string;
	entries: VocabEntryView[];
	phonetic: string;
	brief: string;
	labels: string[];
	savedCount: number;
	totalCount: number;
	/** Every entry in the group is marked as mastered. */
	mastered: boolean;
	/** At least one entry still needs review and the group is not mastered. */
	review: boolean;
	/** Latest timestamp (ms) among the group's entries. */
	sortTime: number;
}

function asRecord(value: unknown): Record<string, unknown> | null {
	if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
	return value as Record<string, unknown>;
}

function asRecords(value: unknown): Record<string, unknown>[] {
	if (!Array.isArray(value)) return [];
	const out: Record<string, unknown>[] = [];
	for (const item of value) {
		const rec = asRecord(item);
		if (rec) out.push(rec);
	}
	return out;
}

function asStrings(value: unknown): string[] {
	const out: string[] = [];
	if (typeof value === "string") {
		const text = value.trim();
		if (text.length > 0) out.push(text);
		return out;
	}
	if (Array.isArray(value)) {
		for (const item of value) {
			for (const sub of asStrings(item)) out.push(sub);
		}
	}
	return out;
}

function firstString(value: unknown): string {
	return asStrings(value)[0] ?? "";
}

function uniqueStrings(values: string[]): string[] {
	const out: string[] = [];
	for (const value of values) {
		if (value.length > 0 && !out.includes(value)) out.push(value);
	}
	return out;
}

function collectStrings(rec: Record<string, unknown>, keys: string[], target: string[]): void {
	for (const key of keys) {
		for (const value of asStrings(rec[key])) {
			if (value.length > 0 && !target.includes(value)) target.push(value);
		}
	}
}

function parsePronunciations(rec: Record<string, unknown>, key: string): string[] {
	const out: string[] = [];
	const fields = key.length > 0 ? [key] : ["phon", "phonics"];
	for (const field of fields) {
		for (const item of asRecords(rec[field])) {
			const phon = firstString(item.phon) || firstString(item.phonics);
			const geo = firstString(item.geo) || firstString(item.name);
			if (phon.length > 0) {
				const text = geo.length > 0 ? `${geo} /${phon}/` : `/${phon}/`;
				if (!out.includes(text)) out.push(text);
			}
		}
	}
	return out;
}

function parseExamples(rec: Record<string, unknown>, key: string): VocabExample[] {
	const out: VocabExample[] = [];
	for (const ex of asRecords(rec[key])) {
		const en = firstString(ex.en) || firstString(ex.sentence);
		const cn = firstString(ex.cn) || firstString(ex.translate);
		if (en.length > 0 || cn.length > 0) out.push({ en, cn });
	}
	return out;
}

function parseSenses(snGs: unknown, pos: string): VocabSense[] {
	const out: VocabSense[] = [];
	for (const group of asRecords(snGs)) {
		for (const sense of asRecords(group["sn-g"])) {
			const marks: string[] = [];
			collectStrings(sense, ["gram-g", "label-g", "cf"], marks);
			const defs: VocabDef[] = [];
			for (const def of asRecords(sense.def)) {
				const en = firstString(def.en);
				const cn = firstString(def.cn);
				const text = en.length > 0 && cn.length > 0 ? `${en} — ${cn}` : en || cn;
				if (text.length > 0) defs.push({ pos: "", text });
			}
			const refs = uniqueStrings(asStrings(sense["xr-gs"]));
			const examples = parseExamples(sense, "x-gs");
			if (defs.length > 0 || refs.length > 0 || examples.length > 0) {
				out.push({ pos, marks, defs, refs, examples });
			}
		}
	}
	return out;
}

function parsePhrases(value: unknown, idiomMode: boolean): VocabPhrase[] {
	const out: VocabPhrase[] = [];
	for (const group of asRecords(value)) {
		let holder: Record<string, unknown> | null = group;
		if (idiomMode) {
			holder = asRecord(group["idm-g"]);
			if (!holder) continue;
		}
		const forms = uniqueStrings(asStrings(holder[idiomMode ? "idm" : "pv"]));
		if (forms.length === 0) continue;
		out.push({ forms, senses: parseSenses(holder["sn-gs"], "") });
	}
	return out;
}

function parseConcise(obj: Record<string, unknown>, word: string, raw: string): VocabContent {
	const phons = parsePronunciations(obj, "audio");
	const defs: VocabDef[] = [];
	for (const def of asRecords(obj.def)) {
		const pos = firstString(def.pos);
		const text = firstString(def.def);
		if (text.length > 0) defs.push({ pos, text });
	}
	const examples = parseExamples(obj, "example");
	const senses: VocabSense[] = [];
	if (defs.length > 0 || examples.length > 0) {
		senses.push({ pos: "", marks: [], defs, refs: [], examples });
	}
	const sections: VocabSection[] = [];
	if (senses.length > 0 || phons.length > 0) {
		sections.push({
			pos: "",
			phons,
			marks: [],
			senses,
			phrases: [],
			idioms: [],
			derivatives: [],
		});
	}
	let brief = "";
	if (defs.length > 0) {
		const first = defs[0];
		brief = `${first.pos.length > 0 ? `${first.pos} ` : ""}${first.text}`;
	} else if (examples.length > 0) {
		brief = examples[0].en;
	}
	return { kind: VOCAB_CONCISE, word, phons, brief, sections, raw };
}

function parseDetailed(
	groups: Record<string, unknown>[],
	word: string,
	raw: string,
): VocabContent {
	const sections: VocabSection[] = [];
	const allPhons: string[] = [];
	let brief = "";

	for (const group of groups) {
		const pos = asStrings(group["pos-g"]).join(", ");
		const phons = parsePronunciations(group, "pron-gs");
		for (const phon of phons) {
			if (!allPhons.includes(phon)) allPhons.push(phon);
		}
		const marks: string[] = [];
		collectStrings(group, ["gram-g", "label-g"], marks);

		const senses: VocabSense[] = [];
		const phrases: VocabPhrase[] = [];
		const idioms: VocabPhrase[] = [];
		const derivatives: string[] = [];

		for (const entry of asRecords(group.entry)) {
			const entryPos = asStrings(entry["pos-g"]).join(", ");
			const sensePos = entryPos.length > 0 && entryPos !== pos ? entryPos : "";
			senses.push(...parseSenses(entry["sn-gs"], sensePos));
			phrases.push(...parsePhrases(entry["pv-gs"], false));
			idioms.push(...parsePhrases(entry["idm-gs"], true));
			for (const deriv of asRecords(entry["dr-gs"])) {
				const drWord = firstString(deriv.dr) || firstString(deriv["infl-g"]);
				if (drWord.length === 0) continue;
				const bits: string[] = [drWord];
				const dpos = asStrings(deriv["pos-g"]).join(", ");
				if (dpos.length > 0) bits.push(dpos);
				const dphons = parsePronunciations(deriv, "pron-gs");
				if (dphons.length > 0) bits.push(dphons[0]);
				const line = bits.join(" · ");
				if (!derivatives.includes(line)) derivatives.push(line);
			}
		}

		if (brief.length === 0 && senses.length > 0 && senses[0].defs.length > 0) {
			brief = senses[0].defs[0].text;
		}
		if (
			senses.length > 0 ||
			phrases.length > 0 ||
			idioms.length > 0 ||
			derivatives.length > 0 ||
			pos.length > 0 ||
			phons.length > 0
		) {
			sections.push({ pos, phons, marks, senses, phrases, idioms, derivatives });
		}
	}

	if (brief.length === 0) {
		for (const section of sections) {
			for (const sense of section.senses) {
				if (sense.defs.length > 0) {
					brief = sense.defs[0].text;
				} else if (sense.refs.length > 0) {
					brief = sense.refs[0];
				} else if (sense.examples.length > 0) {
					brief = sense.examples[0].en;
				}
				if (brief.length > 0) break;
			}
			if (brief.length > 0) break;
		}
	}
	return { kind: VOCAB_DETAILED, word, phons: allPhons, brief, sections, raw };
}

function parseContent(key: string, value: string): VocabContent {
	const raw = (value ?? "").trim();
	let parsed: unknown = null;
	if (raw.length > 0) {
		try {
			parsed = JSON.parse(raw);
		} catch {
			parsed = null;
		}
	}
	const obj = asRecord(parsed);
	if (
		obj &&
		(Array.isArray(obj.def) || Array.isArray(obj.audio) || Array.isArray(obj.example))
	) {
		return parseConcise(obj, key, raw);
	}
	const groups = asRecords(parsed);
	if (groups.length > 0) return parseDetailed(groups, key, raw);
	const brief = raw.length > 100 ? `${raw.slice(0, 100)}…` : raw;
	return { kind: VOCAB_PLAIN, word: key, phons: [], brief, sections: [], raw };
}

export function parseVocabEntry(
	item: VocabularyItem,
	status?: { mastered?: boolean; review?: boolean },
): VocabEntryView {
	const key = (item.key ?? "").trim();
	const value = typeof item.value === "string" ? item.value : "";
	const dtype = typeof item.dictionary_type === "number" ? item.dictionary_type : -1;
	const labels = typeof item.labels === "string" ? item.labels : "";
	const content = parseContent(key, value);
	return {
		id: item.id,
		key,
		kind: content.kind,
		value: value.trim(),
		createTime: typeof item.create_time === "number" ? item.create_time : 0,
		updateTime: typeof item.update_time === "number" ? item.update_time : 0,
		dictionaryType: dtype,
		labels,
		mastered: status?.mastered === true,
		review: status?.review === true,
		content,
	};
}

export function splitLabels(labels: string): string[] {
	const out: string[] = [];
	if (!labels) return out;
	for (const part of labels.split(";")) {
		const label = part.trim();
		if (label.length > 0 && label.toUpperCase() !== "NONE" && !out.includes(label)) {
			out.push(label);
		}
	}
	return out;
}

function buildGroup(key: string, entries: VocabEntryView[]): VocabGroupView {
	let phonetic = "";
	let brief = "";
	let savedCount = 0;
	let masteredCount = 0;
	let reviewCount = 0;
	let sortTime = 0;
	const labels: string[] = [];
	for (const entry of entries) {
		savedCount += 1;
		if (entry.mastered) masteredCount += 1;
		if (entry.review) reviewCount += 1;
		const time = entry.createTime * 1000;
		if (time > sortTime) sortTime = time;
		if (phonetic.length === 0 && entry.content.phons.length > 0) {
			phonetic = entry.content.phons[0];
		}
		if (brief.length === 0 && entry.content.brief.length > 0) {
			brief = entry.content.brief;
		}
		for (const label of splitLabels(entry.labels)) {
			if (!labels.includes(label)) labels.push(label);
		}
	}
	return {
		key: key.length > 0 ? key : "Untitled",
		entries,
		phonetic,
		brief,
		labels,
		savedCount,
		totalCount: entries.length,
		mastered: entries.length > 0 && masteredCount === entries.length,
		review: masteredCount < entries.length && reviewCount > 0,
		sortTime,
	};
}

export function groupVocabEntries(entries: VocabEntryView[]): VocabGroupView[] {
	const keys: string[] = [];
	const buckets: VocabEntryView[][] = [];
	for (const entry of entries) {
		const key = entry.key.length > 0 ? entry.key : entry.id;
		let index = keys.indexOf(key);
		if (index < 0) {
			keys.push(key);
			buckets.push([]);
			index = keys.length - 1;
		}
		buckets[index].push(entry);
	}
	return keys.map((key, index) => {
		const first = buckets[index][0];
		return buildGroup(first && first.key.length > 0 ? first.key : key, buckets[index]);
	});
}

export function buildVocabGroupsFromItems(
	items: VocabularyItem[],
	statusFor?: (key: string) => { mastered?: boolean; review?: boolean } | undefined,
): VocabGroupView[] {
	return groupVocabEntries(
		items.map((item) => {
			const key = (item.key ?? "").trim();
			return parseVocabEntry(item, statusFor?.(key));
		}),
	);
}

/** Definitions shown on the back of a card: deduplicated, with part of speech. */
export function cardDefinitions(group: VocabGroupView): VocabDef[] {
	const out: VocabDef[] = [];
	const seen: string[] = [];
	for (const entry of group.entries) {
		for (const section of entry.content.sections) {
			for (const sense of section.senses) {
				for (const def of sense.defs) {
					const pos = def.pos || sense.pos || section.pos;
					const text = `${pos.length > 0 && !def.text.startsWith(pos) ? `${pos} ` : ""}${def.text}`;
					if (!seen.includes(text)) {
						seen.push(text);
						out.push({ pos: "", text });
					}
				}
			}
		}
	}
	if (out.length === 0 && group.brief.length > 0) {
		out.push({ pos: "", text: group.brief });
	}
	return out;
}

/** Up to four example sentences for the back of a card. */
export function cardExamples(group: VocabGroupView): VocabExample[] {
	const out: VocabExample[] = [];
	const seen: string[] = [];
	for (const entry of group.entries) {
		for (const section of entry.content.sections) {
			for (const sense of section.senses) {
				for (const ex of sense.examples) {
					const key = `${ex.en}|${ex.cn}`;
					if ((ex.en.length > 0 || ex.cn.length > 0) && !seen.includes(key) && out.length < 4) {
						seen.push(key);
						out.push(ex);
					}
				}
			}
			if (out.length >= 4) break;
		}
		if (out.length >= 4) break;
	}
	return out;
}
