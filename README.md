**English** | [简体中文](README_zh.md)

# WeScan

**Import excerpts, vocabulary, recordings, and quick capture from compatible smart pens into Obsidian.**

WeScan connects to compatible devices over your local Wi-Fi or phone hotspot, shows you everything waiting on the device, and lets you pick what goes into your vault. It can also mirror the device's live-note mode with quick capture: the text you scan is typed straight into the note you are editing, at the cursor.

WeScan is designed to work across brands and device types. Scanning translation pens (扫译笔), scanning pens (扫描笔), and reading pens (点读笔) from different vendors and models are all in scope. Today the only verified device is the EverSCAN pen — see [Supported devices](#supported-devices).

> This is a community plugin. It is not affiliated with, endorsed by, or connected to Evernote / 印象笔记, EverSCAN, or any device manufacturer. Product names are the property of their respective owners.

---

## Requirements

- **Obsidian 1.6.6 or newer on desktop** (Windows, macOS, Linux). The plugin is desktop-only: it uses raw TCP sockets and Obsidian's desktop vault API, which are not available on mobile.
- **A compatible device on the same network as the computer.** In practice that means both are joined to the same Wi-Fi or the same phone hotspot. Today the supported device is the EverSCAN pen.
- **Currently verified firmware:** EverSCAN pen **YX-C02**, firmware **YX2.0.44**. The protocol was reverse-engineered from the official mobile app and verified on that device; other models, vendors and device types are not supported yet.

---

## Supported devices

WeScan is being expanded to cover more kinds of devices and more vendors. Support is added one protocol at a time, and each device family is tested on real hardware before it is listed as supported.

| Device family | Status |
|---------------|--------|
| Scanning translation pen (扫译笔) — EverSCAN YX-C02, firmware YX2.0.44 | **Supported** |
| Other scanning translation pens (扫译笔), scanning pens (扫描笔), and reading pens (点读笔) from other vendors and models | Planned — not supported yet |

---

## Installation

### From the community plugin store

Once WeScan is listed: **Settings → Community plugins → Browse → search "WeScan" → Install → Enable**.

### Manual installation

1. Download `main.js`, `manifest.json` and `styles.css` from the latest release.
2. Create the folder `<your vault>/.obsidian/plugins/wescan/`.
3. Copy the three files into it.
4. Reload Obsidian, then enable **WeScan** under **Settings → Community plugins**.

---

## Getting started

1. Turn on your compatible device and make sure it is on the same Wi-Fi / hotspot as your computer.
2. Open **WeScan** from the ribbon (the new smart-pen icon on the left) or from the command palette: **WeScan: Open data manager**.
3. WeScan looks for the device by itself (see [How the plugin finds the device](#how-the-plugin-finds-the-device)). Once connected, the header shows the address and model; data is grouped by type (Excerpts / Vocabulary / Recordings), and each type is split into On device and Local.
4. Import single items or click Import all on the device side. Already imported items are never imported twice.
5. Imported words can be reviewed as cards from **Data manager → Vocabulary → Local** with **Flashcards (n)**, or from the command palette: **WeScan: Open flashcard review**.

If your network does not allow automatic discovery, enter the device's address once in **Settings → WeScan → Device address** and use **Test** there.

---

## Features

### Data manager

A dedicated view, opened from the ribbon or the command palette. Data is organized in two levels:

- Top level: data type — **Excerpts / Vocabulary / Recordings**. The badge shows how many items of that type are waiting on the device.
- Below the type: source — **On device (n)** and **Local (n)**. If WeScan has cached items that were seen before, are no longer on the device and have not been imported, an extra **Cached (n)** segment appears.

| Source | What it lists | What you can do |
|--------|---------------|-----------------|
| **On device** | Items of this type in the device's pending-sync queue; imported ones carry an "Imported" badge. | Import one item, Import all (only items not imported yet), open an imported file, Delete from device (imported items only — per item or in bulk via "Delete imported from device"). |
| **Local** | Files of this type already imported into the vault, with their current path and size. | Open in Obsidian. The Vocabulary tab also offers **Flashcards (n)**. Read-only: WeScan never deletes files in your vault. |
| **Cached** (only when there is something to import) | Items WeScan listed before that are no longer on the device and not yet imported (for example, synced away by the official app). | Import from the local cache (recordings are still downloaded from the device). |

- **Browsing and importing never change the device's sync state.** The list is fetched with read-only requests; no "sync complete" acknowledgement is sent for anything you import, so the device keeps its own state untouched. (This also means an item stays on the device until you delete it there.)
- **Import brings files into the vault, and never imports twice.** Excerpts and vocabulary become Markdown notes, recordings become audio files. File names are cleaned of characters that are invalid on the file system or in Obsidian links, and a name that already exists is never overwritten — a different item with the same name gets a ` (2)`, ` (3)`, … suffix. Items already imported are skipped, so no duplicate copies are created.
- **Renaming or moving a note in Obsidian never breaks the link to the device item.** Every imported excerpt / vocabulary note carries `wescan_id` (the device item's id). When you rename or move a note in Obsidian, WeScan updates its stored path immediately and the Local list shows the new file name. If the note was renamed while Obsidian was closed, the next time WeScan opens or you click Open it finds the note again by `wescan_id` in the frontmatter. Device items always match by id, so the "Imported" badge, Open, and Delete from device keep working after a rename. Keep `wescan_id` in the frontmatter — it is what makes relinking possible.
- **Deleting only ever affects the device, and only imported items can be deleted.** Delete from device permanently removes the selected items from the device. A confirmation dialog lists how many excerpts, vocabulary entries and recordings will be removed. It cannot be undone, and **it never deletes files already imported into Obsidian** — clean those up in Obsidian itself if you want to. To never destroy the only copy of your data, the Delete button only appears on items already imported into the vault, and the bulk clean-up only counts imported items; import anything else first. Deletions are sent in batches and then confirmed by polling the device's pending counts (up to about 8 seconds); if the device does not confirm, WeScan reports the failure and refreshes to show what is still on the device.
- **WeScan still caches items it has seen.** Every time WeScan lists the device, it remembers each item's id, metadata and text. After an item leaves the pending queue it does not disappear: imported ones live under Local, while unimported ones still show under Cached and can be imported from the cache. An item deleted from the device before it was imported can no longer be imported. Recordings keep only their metadata and are downloaded from the device when imported. The cache keeps at most 2000 items (oldest-seen are dropped first).

### Where imported files go

Everything is written under **Settings → WeScan → Import folder** (default: `WeScan`):

| Kind | Path | Format |
|------|------|--------|
| Excerpt | `WeScan/Excerpts/<title>.md` | YAML frontmatter (`wescan_id`, `wescan_type: excerpt`, `created`, `title`, `size`, `hash`), then the recognized text verbatim, exactly as the device stored it. The file name is the excerpt title (usually a timestamp such as `20261227_162504`). |
| Vocabulary | `WeScan/Vocabulary/<key>.md` | YAML frontmatter (`wescan_id`, `wescan_type: vocabulary`, `created`, `updated`), then a `# key` heading. The device stores each entry as structured JSON — either a concise entry (pronunciation, definitions, examples) or a detailed Oxford-style entry (senses, examples, phrases, idioms, derivatives) — and WeScan renders it into readable Markdown sections: Pronunciation, Definitions, Examples, Phrases, Idioms, Derivatives. Detailed entries keep the untouched payload in a collapsed "Raw data" callout, and other device fields go into a fenced JSON block under "Extra fields". Plain-text values are written verbatim. The file name is the headword. |
| Recording | `WeScan/Recordings/<original name>.<ext>` | The audio file exactly as recorded (for example `EverSCANPro_20261227_162858.mp3`). The download is verified against the size and MD5 checksum the device reports before it is placed in the vault; a mismatch aborts the import and leaves nothing behind. |

The folder is checked against both Obsidian's index and the vault adapter, so a name clash with any existing file (even one Obsidian has not indexed yet) still produces a suffixed name.

### Flashcard review

Imported vocabulary can be reviewed as word cards, matching PenSync's flashcard review:

- **Where to start it:** the command palette (**WeScan: Open flashcard review**), or **Flashcards (n)** at the top of **Data manager → Vocabulary → Local**.
- **Scopes:** switch between **All / Needs review / Not mastered** at the top.
- **Flipping:** click the card to toggle between the front (word, phonetic, exam labels, review status) and the back (definitions, examples); the left and right arrow keys move to the previous / next card.
- **Marking:** each card can be marked **Needs review** or **Mastered**; marks are saved per word and kept for next time.
- **Data source:** cards use the vocabulary notes already imported into the vault (the device's dictionary payload is stored with the import), so they work regardless of whether the item is still in the device's pending queue.

### Quick capture

Quick capture turns the device into a text input for the note you are editing.

- **Where to start it:** the command palette (**WeScan: Quick capture to current note (start/stop)**), the ribbon (the WeScan quick-capture icon), the note's right-click menu (**Quick capture to current note (WeScan)**), or the note's **"…" / more options** menu. The same entry stops it again.
- **How to use it:** open the note, put the cursor where the text should go, start quick capture, then on the device switch to its live-note mode and start scanning. Each chunk the device sends is inserted at the cursor as it arrives, so you can keep typing or moving the cursor in between.
- **What it does not do:** it adds no heading, no frontmatter and no timestamp — only the scanned text. Text lands in the editor buffer, so it is saved when Obsidian saves the note.
- **When it stops:** when the device leaves live-note mode, when you toggle it off, or automatically if the device stops answering the connection's heartbeat (checked every 4 seconds; two misses in a row end the session). The status bar shows a quick-capture indicator while it is listening; click it to stop.
- **Options** (Settings → WeScan → Quick capture):
  - **Skip repeated chunks** — the device occasionally pushes the same scanned line twice in a row; identical consecutive chunks are ignored. On by default.
  - **Line break per chunk** — the device splits text at scanned line boundaries without sending newlines; this appends a newline after every chunk. On by default.

### Connection and automatic disconnect

- Data sync, imports and deleting from the device share one device connection; every operation resets the activity time.
- **After 5 minutes with no device activity, WeScan disconnects automatically** to save device battery and shows "Disconnected from the device after 5 minutes of inactivity to save battery."
- **Closing the WeScan data-manager view disconnects immediately**; unloading the plugin closes the connection too.
- A quick-capture session keeps its own heartbeat connection for listening. Starting quick capture releases the data-manager connection first; stopping or ending quick capture closes its connection.

### Settings

| Setting | Description |
|---------|-------------|
| **Device address** | The last known address of the device, with the port in the small box beside it (default `12345`; only change it if your device was configured differently). Commands try it first, then scan the local network. Filled in automatically after a successful discovery or test. Leave empty to always discover. |
| **Connection check** | **Find device** scans the local network, fills the address found above and shows the result — use it after the device's IP changes. **Test** connects to exactly the address above (no network scan) and reports the model plus how many excerpts, vocabulary entries and recordings are waiting, or the failure reason. |
| **Import folder** | Vault folder for imported files, split into `Excerpts`, `Vocabulary` and `Recordings` subfolders (created as needed). |
| **Skip repeated chunks / Line break per chunk** | Quick-capture behaviour, see above. |

---

## How the plugin finds the device

Every command that needs the device asks the active device driver to discover it. The steps below describe the current EverSCAN driver; other device families will bring their own discovery methods.

1. **Try the saved address** (Device address + Port from Settings) with a handshake. If the device answers, discovery is done.
2. **Otherwise, scan the local network.** WeScan takes every non-loopback IPv4 interface of the computer that has a private or link-local address, sweeps TCP port `12345` across the local `/24` of each interface (never more than 254 hosts per interface), and probes each host that accepts the connection with a real handshake and device-info request. The first host that proves to be an EverSCAN device wins.
3. The working address is saved back to Settings, so the next command connects immediately.

The device speaks a plain TCP protocol on port 12345; it does not advertise itself via mDNS, and the official app learns the address over Bluetooth, which a desktop Obsidian plugin cannot use. Discovery therefore relies on the saved address and the local port sweep. The sweep only sends connection attempts to port 12345 on your own subnets — no other ports, no traffic outside the local network. If automatic discovery fails (for example because the Wi-Fi isolates clients or the device is on another subnet), type the device's address in Settings and use **Test**. You can find the address in your router's client list or your phone's hotspot device list.

---

## Privacy and network use

- **Local network only.** WeScan talks only to your device on your local network. The current EverSCAN driver opens TCP connections to the device's address on port 12345 (and to candidate hosts on port 12345 during discovery) on your own local subnets. It contacts no other host.
- **No telemetry, no analytics, no ads, no auto-update.** Nothing leaves your machine except the traffic to your device.
- **What is stored locally:** your settings, a small library index of imported files (device item id, type, title, current path, size, hash, timestamps, plus the dictionary payload of imported vocabulary), the history cache (id, type, title, metadata, and the excerpt/vocabulary text WeScan has listed) and flashcard mastery marks in the plugin's `data.json` inside your vault's `.obsidian/plugins/wescan/` folder. Imported files themselves live only in the vault.
- **No credentials** are stored: the device protocol uses derived authentication keys that are part of the protocol itself.

---

## Limitations

- **Desktop only** and requires the device to be reachable over TCP from the computer. A phone-only workflow is not supported.
- **Device coverage:** only the EverSCAN protocol is implemented today, verified on YX-C02 firmware YX2.0.44. Other vendors, models and device types — scanning pens, reading pens and other scanning translation pens — are not supported yet. Recording downloads rely on the device closing the connection after the last chunk; other implementations could behave differently.
- **Vocabulary notes are rendered from the device's JSON payloads.** WeScan understands both dictionary formats the device sends (concise and detailed, distinguished by `dictionary_type`). The detailed format has extra subfields (grammar patterns, verb patterns, labels) that are left in the collapsed "Raw data" callout rather than laid out as prose; `labels` and other metadata stay in the "Extra fields" block.
- **Flashcard review only covers imported vocabulary.** Words that have not been imported yet (on the device or only in the cache) need to be imported into the vault before they appear in the deck.
- **Quick capture** inserts plain text at the cursor. It does not interpret markdown, remove duplicates beyond consecutive identical chunks, or reflow the device's line breaks beyond the "line break per chunk" option.
- **Cached history only covers what WeScan has seen.** The device's protocol has no request that lists items already marked as synced, so data the official app synced before WeScan ever listed it cannot be shown. Anything WeScan has listed at least once stays manageable: imported items under Local, unimported off-device items under Cached.
- **One connection at a time is assumed.** If the official mobile app is connected to the device at the same time, disconnect one of them before using WeScan.

---

## Troubleshooting

| Symptom | Things to check |
|---------|-----------------|
| "No device found" | The device is on and awake; device and computer are on the same Wi-Fi or hotspot; the network does not isolate clients (guest Wi-Fi and some hotspots do); the computer's firewall allows Obsidian to make outgoing connections. Enter the address manually and try **Test**. |
| Test times out | Wrong address, or the device is on a different subnet. The address changes when the device reconnects to a different network. |
| Quick capture starts but nothing appears | The note with the cursor must be the active editor; on the device, live-note mode must actually be started after WeScan shows "listening". |
| Recording import fails checksum | The download was interrupted or the device's record is stale. Refresh and try again; the download is discarded. |
| A file was renamed to `name (2).md` | A file with that name already existed. WeScan never overwrites; delete or rename the old file if you want the plain name. |
| A renamed excerpt will not open | Check that `wescan_id` is still in the note's frontmatter; WeScan uses it to match the note with the device item, so do not delete or rewrite it. |

---

## Contributing

Building from source, running tests and the release process are documented in [CONTRIBUTING.md](CONTRIBUTING.md). Captures, protocol notes and test devices for new device families are welcome.

---

## License

[MIT](LICENSE) © learnerchen-forever

Author: [Learner Chen](https://www.3thinking.cn/#/learner-forever)
