# Changelog

## 0.1.4

- Removed direct file-system access: the plugin no longer imports `node:fs` or `node:path`. Recordings are downloaded into memory and written through `vault.createBinary()`, name-collision checks use the vault adapter, and recording filenames are parsed by a small pure helper.
- Addresses the Obsidian community review warning about direct filesystem access.

## 0.1.3

- Broadened the plugin's scope beyond a single brand: WeScan is intended to support scanning translation pens (扫译笔), scanning pens (扫描笔), and reading pens (点读笔) from different vendors and models. EverSCAN (YX-C02, firmware YX2.0.44) is still the only supported device.
- Updated the `manifest.json` and `package.json` descriptions to refer to supported smart pens in general.
- README (English and Chinese) now has a **Supported devices** section that separates current EverSCAN support from planned device families; contributing docs explain how new device protocols fit in.

## 0.1.2

- Simplified the `manifest.json` description to a single English sentence that follows the Obsidian community directory's description rules (action statement, under 250 characters, ends with a period, no special characters).

## 0.1.1

Redesigned data manager and settings.

- **Data manager** now browses in two levels: type first (**Excerpts / Vocabulary / Recordings**, each with a pending count), then source (**On pen / Local**). A **Cache** section only appears when items left the pen without being imported.
- **Cleaner rows**: a title, a one-line preview (vocabulary entries show a definition excerpt instead of raw JSON) and only the actions that apply — **Import** for new items, **Open** and **Delete from pen** for imported ones. Checkboxes, selection toolbar and the long help text are gone.
- **Import all** only imports items that are not imported yet, so it no longer creates duplicate ` (2)` files; **Delete imported from pen** counts only imported items.
- **Settings**: pen address and port share one row, **Find pen** and **Test connection** are grouped under **Connection check** with a single result line, descriptions are shorter, and the version sits at the bottom.
- Vocabulary previews are extracted by a small helper with its own unit test.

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
