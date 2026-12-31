import assert from "node:assert/strict";
import { VocabMasteryStore } from "../src/service/mastery";
import {
	buildVocabGroupsFromItems,
	cardDefinitions,
	cardExamples,
	groupVocabEntries,
	parseVocabEntry,
	splitLabels,
	VOCAB_CONCISE,
	VOCAB_DETAILED,
	VOCAB_PLAIN,
} from "../src/service/vocab";
import type { VocabularyItem } from "../src/types";

const conciseValue = JSON.stringify({
	name: "insignificant",
	audio: [{ name: "美", phonics: ".ɪnsɪɡ'nɪfɪkənt" }],
	def: [
		{ pos: "adj.", def: "微不足道的；无足轻重的" },
		{ pos: "adj.", def: "无意义的；无价值的" },
	],
	example: [{ sentence: "an insignificant difference", translate: "微不足道的差别" }],
});

const detailedValue = JSON.stringify([
	{
		"pos-g": ["adj."],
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
							},
						],
					},
				],
			},
		],
	},
]);

const items: VocabularyItem[] = [
	{
		id: "v1",
		key: "insignificant",
		value: conciseValue,
		dictionary_type: 0,
		labels: "CET6;IELTS;NONE",
		create_time: 100,
	},
	{
		id: "v2",
		key: "insignificant",
		value: detailedValue,
		dictionary_type: 1,
		labels: "IELTS;",
		create_time: 200,
	},
	{ id: "v3", key: "plain", value: "just text", create_time: 300 },
];

// basic parsing
const concise = parseVocabEntry(items[0]);
assert.equal(concise.kind, VOCAB_CONCISE);
assert.equal(concise.content.phons[0], "美 /.ɪnsɪɡ'nɪfɪkənt/");
assert.deepEqual(splitLabels("CET6;IELTS;NONE"), ["CET6", "IELTS"]);
const detailed = parseVocabEntry(items[1]);
assert.equal(detailed.kind, VOCAB_DETAILED);
assert.equal(detailed.content.phons[0], "br /ɪnˈsɪɡnɪfɪkənt/");
const plain = parseVocabEntry(items[2]);
assert.equal(plain.kind, VOCAB_PLAIN);
assert.equal(plain.content.brief, "just text");

// grouping merges the concise/detailed entries of the same word
const groups = groupVocabEntries([concise, detailed, plain]);
assert.equal(groups.length, 2);
const group = groups[0];
assert.equal(group.key, "insignificant");
assert.equal(group.entries.length, 2);
assert.equal(group.phonetic, "美 /.ɪnsɪɡ'nɪfɪkənt/");
assert.deepEqual(group.labels, ["CET6", "IELTS"]);
assert.equal(group.mastered, false);
assert.equal(group.review, false);

// card back: deduplicated definitions and examples (max 4)
const defs = cardDefinitions(group);
assert.deepEqual(
	defs.map((def) => def.text),
	["adj. 微不足道的；无足轻重的", "adj. 无意义的；无价值的", "adj. not important — 微不足道的"],
);
const examples = cardExamples(group);
assert.equal(examples.length, 1, "duplicate example across dictionaries is collapsed");
assert.equal(examples[0].en, "an insignificant difference");

// mastery marks feed the group status and the review/unmastered scopes
const store = new VocabMasteryStore();
store.set("insignificant", "review", 1000);
assert.equal(store.status("insignificant")?.review, true);
const reviewGroups = buildVocabGroupsFromItems(items, (key) => store.status(key));
assert.equal(reviewGroups[0].review, true);
assert.equal(reviewGroups[0].mastered, false);

store.set("insignificant", "mastered", 2000);
const masteredGroups = buildVocabGroupsFromItems(items, (key) => store.status(key));
assert.equal(masteredGroups[0].mastered, true);
assert.equal(masteredGroups[0].review, false);

// clear removes the mark; invalid entries are ignored on load
assert.equal(store.set("insignificant", "clear"), true);
assert.equal(store.status("insignificant"), undefined);
store.load({ good: { mastered: true, review: false, updatedAt: 5 }, bad: { mastered: "yes" }, nope: null });
assert.deepEqual(store.toJSON(), { good: { mastered: true, review: false, updatedAt: 5 } });

process.stdout.write("PASS vocab.test\n");
