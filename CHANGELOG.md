# Changelog

## 0.1.0

First public release.

- **Data manager view** with three tabs: **On pen** (the live pending queue), **History** (items WeScan has seen before that are no longer in the queue, kept with their cached text) and **Imported** (read-only list of files written into the vault).
- **Deleting only ever affects the pen, and only imported items can be deleted.** Delete from pen works from the pending queue and from history (by saved id) and never deletes files already in the vault. Delete buttons appear only on items already imported into Obsidian, and an item deleted from the pen before it was imported can no longer be imported. Imported files are left to Obsidian itself.
- **Verified deletes and honest refresh**: deletions are sent in batches and followed by polling the pen's pending counts until the items disappear; a timeout is reported as a failure and never marked deleted. If a refresh cannot reach the pen, the stale pending list is cleared instead of still being shown as current.
- **History cache**: every listing of the pen is remembered locally (id, type, title, metadata, excerpt/vocabulary text), so items stay viewable, importable from cache and deletable from the pen after they leave the pending queue.
- **Automatic discovery**: tries the saved address first, then sweeps TCP port 12345 on local networks and verifies candidates with a real handshake; the working address is saved.
- **Imports**: excerpts and vocabulary as Markdown with YAML frontmatter; recordings downloaded and verified by size + MD5; duplicate names get ` (2)`, ` (3)` suffixes.
- **Readable vocabulary notes**: the pen's two structured dictionary payloads (concise and detailed) are rendered into Pronunciation / Definitions / Examples / Phrases / Idioms / Derivatives sections; the detailed payload is also kept in a collapsed "Raw data" callout; plain-text values are written verbatim.
- **Live note**: insert text scanned on the pen at the cursor of the active note; entry points in the command palette, ribbon, editor context menu and the note's "…" menu; optional duplicate-chunk skipping and one-chunk-per-line.
- **Settings**: pen address, port, **Find pen** button (network discovery that fills the current address into the address box), manual connection test (no scanning) showing device info and pending counts, import folder, live-note options.
- **Bilingual UI** (English / 简体中文) following Obsidian's interface language.
- Desktop only (`isDesktopOnly`).
