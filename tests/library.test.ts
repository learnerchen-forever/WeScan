import assert from "node:assert/strict";
import { LibraryStore, libraryDisplayTitle } from "../src/service/library";
import type { LibraryItem } from "../src/types";

function item(id: string, type: 0 | 1 | 2, path: string, title = "old title"): LibraryItem {
	return { id, type, title, importedAt: 1, path };
}

const store = new LibraryStore();
store.load([
	item("ex-1", 0, "WeScan/Excerpts/20261227_162504.md"),
	item("vo-1", 1, "WeScan/Vocabulary/serendipity.md"),
	item("rec-1", 2, "WeScan/Recordings/rec.mp3"),
]);

// Renaming an imported excerpt updates the path but keeps the pen id.
assert.equal(store.renamePath("WeScan/Excerpts/20261227_162504.md", "Reading/On attention.md"), true);
const excerpt = store.find("ex-1", 0);
assert.equal(excerpt?.path, "Reading/On attention.md");
assert.equal(excerpt?.id, "ex-1", "pen id stays stable for matching the device entry");
assert.equal(excerpt ? libraryDisplayTitle(excerpt) : "", "On attention");
assert.equal(store.renamePath("WeScan/Excerpts/20261227_162504.md", "x.md"), false);

// Renaming/moving a folder follows every file inside it.
assert.equal(store.renamePath("WeScan/Vocabulary", "Words"), true);
assert.equal(store.find("vo-1", 1)?.path, "Words/serendipity.md");
const vo = store.find("vo-1", 1);
assert.equal(vo ? libraryDisplayTitle(vo) : "", "serendipity");

// Display title strips only the final extension and falls back to the stored title.
assert.equal(libraryDisplayTitle(item("a", 2, "Audio/take.1.mp3")), "take.1");
assert.equal(libraryDisplayTitle({ ...item("a", 2, ""), path: "" }), "old title");

// findByPath tracks the new location.
assert.equal(store.findByPath("Reading/On attention.md")?.id, "ex-1");

process.stdout.write("PASS library.test\n");
