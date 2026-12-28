import assert from "node:assert/strict";
import { HistoryStore } from "../src/service/history";

const excerpt = {
	id: "a5a22646-fd62-4913-8a29-fb0d27395e85",
	title: "20261227_162504",
	size: 87,
	hash: "0ddfdfe9ad2b446e4aadc8fbd8c23b90",
	content: "omen. Her Ladyships",
	create_time: 1798359904,
	update_time: 0,
};
const recording = {
	id: "7bb51ede-3976-4629-8984-e81feea6c067",
	name: "EverSCANPro_20261227_162858.mp3",
	hash: "7520241e5160f084361d5f8a95b63ca9",
	size: 25344,
	format: 2,
};

const store = new HistoryStore();
assert.equal(store.recordSeen(0, excerpt, "20261227_162504", 1000), true, "new item is persisted");
assert.equal(store.recordSeen(0, excerpt, "20261227_162504", 2000), false, "unchanged payload is not persisted again");
assert.equal(store.count(), 1);
assert.equal(store.find(excerpt.id, 0)?.firstSeenAt, 1000, "firstSeenAt stays");
assert.equal(store.find(excerpt.id, 0)?.lastSeenAt, 2000, "lastSeenAt follows the latest listing");

// same id under another type is a distinct record
assert.equal(store.recordSeen(2, recording, "EverSCANPro_20261227_162858", 2500), true);
assert.equal(store.count(), 2);

// changed payload (same id) updates in place
const updated = { ...excerpt, content: "updated ocr text" };
assert.equal(store.recordSeen(0, updated, "20261227_162504", 3000), true);
assert.equal(store.count(), 2);
assert.equal((store.find(excerpt.id, 0)?.item as typeof excerpt).content, "updated ocr text");
assert.equal(store.find(excerpt.id, 0)?.firstSeenAt, 1000);

// title changes are persisted too
assert.equal(store.recordSeen(0, updated, "renamed title", 3100), true);
assert.equal(store.find(excerpt.id, 0)?.title, "renamed title");

// deleting from the pen flags the record; seeing it again clears the flag
assert.equal(store.markDeletedFromPen(excerpt.id, 0, 4000), true);
assert.equal(store.find(excerpt.id, 0)?.deletedFromPenAt, 4000);
assert.equal(store.markDeletedFromPen(excerpt.id, 0, 4500), false, "already flagged");
assert.equal(store.markDeletedFromPen("unknown", 0, 4500), false);
assert.equal(store.recordSeen(0, updated, "renamed title", 5000), true, "reappearing clears the flag");
assert.equal(store.find(excerpt.id, 0)?.deletedFromPenAt, undefined);

// order: most recently seen first
assert.deepEqual(
	store.sortedByLastSeenDesc().map((it) => it.id),
	[excerpt.id, recording.id],
);

// round-trip through JSON
const restored = new HistoryStore();
restored.load(JSON.parse(JSON.stringify(store.toJSON())));
assert.equal(restored.count(), 2);
assert.equal(restored.find(excerpt.id, 0)?.lastSeenAt, 5000);

// malformed entries are dropped
const dirty = new HistoryStore();
dirty.load([null, "x", { id: 1 }, { id: "ok", type: 0, title: "t", item: {}, firstSeenAt: 1, lastSeenAt: 2 }]);
assert.equal(dirty.count(), 1);
dirty.load(undefined);
assert.equal(dirty.count(), 0);

// eviction keeps the most recently seen entries
const small = new HistoryStore(2);
small.recordSeen(0, { id: "a", content: "1" }, "a", 10);
small.recordSeen(0, { id: "b", content: "2" }, "b", 20);
small.recordSeen(0, { id: "c", content: "3" }, "c", 30);
assert.equal(small.count(), 2);
assert.equal(small.find("a", 0), undefined, "oldest dropped");
assert.equal(small.find("b", 0)?.id, "b");
assert.equal(small.find("c", 0)?.id, "c");

process.stdout.write("PASS history.test\n");
