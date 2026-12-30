import assert from "node:assert/strict";
import { compactText, vocabularyPreview } from "../src/service/format";

assert.equal(compactText("  a\n\n b  ", 10), "a b");
assert.equal(compactText("abcdef", 3), "abc…");

// Concise dictionary payload: first definitions with part of speech.
const concise = vocabularyPreview({
	id: "v1",
	key: "insignificant",
	value: JSON.stringify({
		def: [
			{ pos: "adj.", def: "微不足道的；无足轻重的" },
			{ pos: "web", def: "无意义的；无价值的" },
			{ pos: "adj.", def: "第三条不展示" },
		],
	}),
});
assert.equal(concise, "adj. 微不足道的；无足轻重的；web 无意义的；无价值的");

// Detailed dictionary payload: first Chinese definition from nested senses.
const detailed = vocabularyPreview({
	id: "v2",
	key: "attain",
	value: JSON.stringify([
		{
			"pos-g": ["verb"],
			entry: [
				{
					"sn-gs": [
						{
							"sn-g": [
								{
									def: [{ en: "to succeed in getting something", cn: "获得；达到" }],
								},
							],
						},
					],
				},
			],
		},
	]),
});
assert.equal(detailed, "获得；达到");

// Plain text and malformed JSON fall back to the raw value.
assert.equal(vocabularyPreview({ id: "v3", value: "  plain text  " }), "plain text");
assert.equal(vocabularyPreview({ id: "v4", value: "[not json" }), "[not json");
assert.equal(vocabularyPreview({ id: "v5", value: "" }), "");

process.stdout.write("PASS format.test\n");
