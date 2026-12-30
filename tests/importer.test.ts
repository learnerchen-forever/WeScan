import assert from "node:assert/strict";
import {
	buildExcerptMarkdown,
	buildVocabularyMarkdown,
	excerptBaseName,
	formatLocalTime,
	formatTimeForFilename,
	importFolder,
	normalizeVaultPath,
	recordingFileName,
	sanitizeFilename,
	uniqueVaultPath,
	uniqueVaultPathAsync,
	vocabularyBaseName,
} from "../src/service/importer";

// normalizeVaultPath: slashes, empty segments, "." and ".."
assert.equal(normalizeVaultPath(" WeScan//Sub/ "), "WeScan/Sub");
assert.equal(normalizeVaultPath("../evil/./x"), "evil/x");
assert.equal(normalizeVaultPath(""), "");

// importFolder resolves the base dir and subfolder per type
assert.equal(importFolder("WeScan", 0), "WeScan/Excerpts");
assert.equal(importFolder("Inbox/Scan/", 1), "Inbox/Scan/Vocabulary");
assert.equal(importFolder("", 2), "WeScan/Recordings");
assert.equal(importFolder("../", 2), "WeScan/Recordings");

// sanitizeFilename strips unsafe characters and trailing dots
assert.equal(sanitizeFilename('a/b:c*d?"e<f>g|h#i^j[k]l', "fallback"), "a b c d e f g h i j k l");
assert.equal(sanitizeFilename("  ..name..  ", "fallback"), "name");
assert.equal(sanitizeFilename("", "fallback"), "fallback");
assert.equal(sanitizeFilename("a".repeat(200), "fallback").length, 80);

// uniqueVaultPath: (2), (3) ...
const taken = new Set(["WeScan/Excerpts/test.md", "WeScan/Excerpts/test (2).md"]);
assert.equal(
	uniqueVaultPath("WeScan/Excerpts", "test", ".md", (p) => taken.has(p)),
	"WeScan/Excerpts/test (3).md",
);
assert.equal(
	uniqueVaultPath("WeScan/Excerpts", "fresh", ".md", (p) => taken.has(p)),
	"WeScan/Excerpts/fresh.md",
);

// async variant used by the importer's vault-adapter existence check
export const done = (async () => {
	const asyncPath = await uniqueVaultPathAsync("WeScan/Excerpts", "test", ".md", async (p) =>
		taken.has(p),
	);
	assert.equal(asyncPath, "WeScan/Excerpts/test (3).md");
	process.stdout.write("PASS importer.test\n");
})();

// time formatting
const epoch = 1798359904;
assert.match(formatLocalTime(epoch), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
assert.match(formatTimeForFilename(epoch), /^\d{8}_\d{6}$/);
assert.equal(formatLocalTime(undefined), "");
assert.equal(formatLocalTime(0), "");

// excerpt markdown: YAML frontmatter + verbatim content (spaces preserved)
const excerpt = {
	id: "a5a22646-fd62-4913-8a29-fb0d27395e85",
	title: "20261227_162504",
	size: 87,
	hash: "0ddfdfe9ad2b446e4aadc8fbd8c23b90",
	content: "omen. Her Ladyships he'ey en. Her Ladyship wa dcs poor viriar spellf ea afiaid we may  ",
	create_time: epoch,
	update_time: 0,
};
const md = buildExcerptMarkdown(excerpt);
assert.match(md, /^---\n/);
assert.match(md, /wescan_id: "a5a22646-fd62-4913-8a29-fb0d27395e85"/);
assert.match(md, /wescan_type: excerpt/);
assert.match(md, /size: 87/);
assert.ok(md.includes(excerpt.content), "content verbatim including trailing spaces");
assert.ok(md.indexOf(excerpt.content) > md.lastIndexOf("\n---\n"), "content lives after frontmatter");
assert.ok(md.endsWith("\n"));
assert.equal(excerptBaseName(excerpt), "20261227_162504");

// vocabulary markdown: heading from key, body from value, extras kept in a json block
const vocab = {
	id: "v-1",
	key: "serendipity",
	value: "意外发现珍奇事物的能力",
	create_time: epoch,
	update_time: 0,
	language: 1,
};
const vmd = buildVocabularyMarkdown(vocab, { extras: "Extra fields" });
assert.match(vmd, /wescan_type: vocabulary/);
assert.match(vmd, /# serendipity/);
assert.ok(vmd.includes("意外发现珍奇事物的能力"));
assert.match(vmd, /## Extra fields/);
assert.match(vmd, /"language": 1/);
assert.equal(vocabularyBaseName(vocab), "serendipity");
assert.equal(vocabularyBaseName({ id: "x", create_time: epoch }), formatTimeForFilename(epoch));

// vocabulary markdown: real concise dictionary payload (dictionary_type 0)
const conciseValue = JSON.stringify({
	name: "insignificant",
	audio: [
		{ name: "美", phonics: ".ɪnsɪɡ'nɪfɪkənt" },
		{ name: "英", phonics: ".ɪnsɪɡ'nɪfɪkənt" },
	],
	def: [
		{ def: "微不足道的；无足轻重的", pos: "adj." },
		{ def: "无意义的；无价值的", pos: "web" },
	],
	example: [{ sentence: "an insignificant difference", translate: "微不足道的差别" }],
});
const conciseMd = buildVocabularyMarkdown(
	{ ...vocab, key: "insignificant", value: conciseValue, dictionary_type: 0 },
	{ definitions: "释义", pronunciation: "发音", examples: "例句", extras: "其他字段" },
);
assert.ok(conciseMd.includes("**发音**: 美 /.ɪnsɪɡ'nɪfɪkənt/ · 英 /.ɪnsɪɡ'nɪfɪkənt/"));
assert.ok(conciseMd.includes("## 释义"));
assert.ok(conciseMd.includes("- **adj.** 微不足道的；无足轻重的"));
assert.ok(conciseMd.includes("## 例句"));
assert.ok(conciseMd.includes("- an insignificant difference"));
assert.ok(conciseMd.includes("  - 微不足道的差别"));
assert.ok(conciseMd.includes("## 其他字段"));
assert.ok(conciseMd.includes('"dictionary_type": 0'));
assert.ok(!conciseMd.includes("Raw data") && !conciseMd.includes("原始数据"), "concise payload needs no raw dump");

// vocabulary markdown: real detailed dictionary payload (dictionary_type 1)
const detailedValue = JSON.stringify([
	{
		"pos-g": ["adj."],
		h: ["in·sig·nifi·cant"],
		"pron-gs": [{ geo: "br", phon: "ɪnˈsɪɡnɪfɪkənt" }],
		entry: [
			{
				"pos-g": "adj.",
				"sn-gs": [
					{
						"sn-g": [
							{
								def: [{ en: "not important", cn: "微不足道的" }],
								"x-gs": [{ en: "an insignificant difference", cn: "微不足道的差别" }],
								"xr-gs": ["[OPP] significant"],
							},
						],
					},
				],
				"pv-gs": [
					{
						pv: ["bog down"],
						"sn-gs": [{ "sn-g": [{ def: [{ en: "to sink into mud", cn: "陷入烂泥" }] }] }],
					},
				],
				"idm-gs": [
					{
						"idm-g": {
							idm: ["break the mold"],
							"sn-gs": [{ "sn-g": [{ def: [{ en: "to change expectations", cn: "打破模式" }] }] }],
						},
					},
				],
				"dr-gs": [
					{
						dr: ["in·sig·nifi·cance"],
						"pos-g": ["noun"],
						"pron-gs": [{ phon: "ˌɪnsɪɡˈnɪfɪkəns" }],
					},
				],
			},
		],
	},
]);
const detailedMd = buildVocabularyMarkdown(
	{ ...vocab, key: "insignificant", value: detailedValue, dictionary_type: 1 },
	{ definitions: "释义", phrases: "短语", idioms: "习语", derivatives: "派生词", raw: "原始数据" },
);
assert.ok(detailedMd.includes("## 释义"));
assert.ok(detailedMd.includes("### **adj.** · /ɪnˈsɪɡnɪfɪkənt/"));
assert.ok(detailedMd.includes("- not important — 微不足道的"));
assert.ok(detailedMd.includes("  - an insignificant difference — 微不足道的差别"));
assert.ok(detailedMd.includes("  - *[OPP] significant*"));
assert.ok(detailedMd.includes("## 短语"));
assert.ok(detailedMd.includes("- **bog down**"));
assert.ok(detailedMd.includes("  - to sink into mud — 陷入烂泥"));
assert.ok(detailedMd.includes("## 习语"));
assert.ok(detailedMd.includes("- **break the mold**"));
assert.ok(detailedMd.includes("## 派生词"));
assert.ok(detailedMd.includes("- **in·sig·nifi·cance** · *noun* · /ˌɪnsɪɡˈnɪfɪkəns/"));
assert.ok(detailedMd.includes("> [!note]- 原始数据"));
assert.ok(detailedMd.includes("> ```json"));

// malformed JSON is kept verbatim instead of being misparsed
const brokenMd = buildVocabularyMarkdown({ ...vocab, value: "{not json" }, { extras: "Extra fields" });
assert.ok(brokenMd.includes("{not json"));
assert.ok(!brokenMd.includes("> [!note]"));

// recording file name keeps the original extension, defaults to .mp3
assert.deepEqual(recordingFileName({ id: "r1", name: "EverSCANPro_20261227_162858.mp3" }), {
	base: "EverSCANPro_20261227_162858",
	ext: ".mp3",
});
assert.deepEqual(recordingFileName({ id: "r1" }), { base: "r1", ext: ".mp3" });
assert.deepEqual(recordingFileName({ id: "r1", name: "dir/rec.MP3" }), { base: "rec", ext: ".mp3" });
assert.deepEqual(recordingFileName({ id: "r1", name: "noext" }), { base: "noext", ext: ".mp3" });
