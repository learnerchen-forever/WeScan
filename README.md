**English** | [简体中文](README_zh.md)

# WeScan

**Import your EverSCAN smart pen into Obsidian — excerpts, vocabulary, recordings, and live notes as you write them.**

WeScan connects directly to an EverSCAN (印象笔记扫译笔) pen over your local Wi-Fi or phone hotspot, shows you everything waiting on the pen, and lets you pick what goes into your vault. It can also mirror the pen's live-note mode: the text you scan is typed straight into the note you are editing, at the cursor.

> This is a community plugin. It is not affiliated with, endorsed by, or connected to Evernote / 印象笔记 or the pen manufacturer. Product names are the property of their respective owners.

---

## Requirements

- **Obsidian 1.6.6 or newer on desktop** (Windows, macOS, Linux). The plugin is desktop-only: it uses raw TCP sockets and the local file system, which are not available on mobile.
- **An EverSCAN pen on the same network as the computer.** In practice that means both joined to the same Wi-Fi or the same phone hotspot.
- **Firmware tested:** EverSCAN pen **YX-C02**, firmware **YX2.0.44**. The protocol is reverse-engineered from the official mobile app and verified on that device; other models or firmwares may behave differently.

---

## Installation

### From the community plugin store

Once WeScan is listed: **Settings → Community plugins → Browse → search "WeScan" → Install → Enable**.

### Manual installation

1. Download `main.js`, `manifest.json` and `styles.css` from the latest release.
2. Create the folder `<your vault>/.obsidian/plugins/wescan/`.
3. Copy the three files into it.
4. Reload Obsidian, then enable **WeScan** under **Settings → Community plugins**.

### Build from source

```bash
npm install
npm run build     # type-check + production bundle (main.js)
npm run lint      # Obsidian community-plugin linter (eslint-plugin-obsidianmd)
npm test          # protocol, client and importer tests against a mock pen
```

### Automated build and release (GitHub Actions)

- **CI** (`.github/workflows/ci.yml`) runs on every push to `main` and on pull requests: installs dependencies, checks the release metadata (versions, `versions.json`, release notes), type-checks, runs the unit tests, builds the production bundle and verifies that the generated `main.js` parses.
- **Release** (`.github/workflows/release.yml`) runs when `manifest.json` or `CHANGELOG.md` is pushed to `main`. If the version in `manifest.json` has no tag yet, it updates `versions.json`, runs the same checks and build as CI, tags the commit, attests the build provenance and creates a GitHub Release with `main.js`, `manifest.json` and `styles.css`. The release body is the `## <version>` section of `CHANGELOG.md`.
- **Gitee mirror sync** (`.github/workflows/sync-gitee.yml` + `tools/sync-gitee.mjs`) runs after the Release workflow finishes (or manually via `workflow_dispatch` with a tag to backfill an older release): it mirrors branches, tags, the release notes and the three assets (`main.js`, `manifest.json`, `styles.css`) to `gitee.com/northern_bank/WeScan`. GitHub stays the single source of truth; the script only writes to Gitee and never deletes a Gitee branch or tag (the one exception is an attachment whose size changed, which is deleted and re-uploaded because the Gitee API has no "replace attachment" call). The workflow is separate from the release job, so a Gitee outage never affects a GitHub Release. The Gitee repository can be created with Gitee's "import/sync from GitHub" feature — that mirrors branches and tags, but not releases or assets; to put the Release notes and assets on Gitee too, just add a `GITEE_TOKEN` secret (Gitee personal access token with the `projects` scope) under *Settings → Secrets and variables → Actions* in the GitHub repository.

To release a new version:

1. Add a `## <version>` section at the top of `CHANGELOG.md` describing what changed (CI and the release workflow both fail without it).
2. Set `version` to the same number in `package.json` and `manifest.json` (and update `minAppVersion` if the minimum Obsidian version changed).
3. Push to `main`. The release workflow updates `versions.json` itself; there is no need to edit it by hand.

You can run the same checks locally: `npm run check:release` (versions, `versions.json`, release notes) and `npm run release:notes` (writes `.release-notes.md` to preview the release body).

---

## Getting started

1. Turn the pen on and make sure it is on the same Wi-Fi / hotspot as your computer.
2. Open **WeScan** from the ribbon (the book icon on the left) or from the command palette: **WeScan: Open data manager**.
3. WeScan looks for the pen by itself (see [How the plugin finds the pen](#how-the-plugin-finds-the-pen)). Once connected, the header shows the address, model and firmware, and the tabs list everything on the pen and everything already imported.
4. Tick what you want and import it, or import everything at once.

If your network does not allow automatic discovery, enter the pen's address once in **Settings → WeScan → Pen address** and use **Test connection** there.

---

## Features

### Data manager

A dedicated view, opened from the ribbon or the command palette. It has three tabs:

| Tab | What it lists | What you can do |
|------|---------------|-----------------|
| **On pen (n)** | Everything in the pen's pending-sync queue, grouped visually by type: excerpts, vocabulary, recordings. Items you have already imported carry an "imported" badge. | Import selected, Import all, Delete from pen (imported items only). Each row has an Import button; imported rows also get a Delete button. |
| **History (n)** | Items WeScan has listed before that are no longer in the pending queue — for example because the official app synced them, or because you deleted them from the pen here. WeScan keeps the item text (excerpt, vocabulary) cached locally so it stays viewable and importable. | Import from the local cache (recordings are still downloaded from the pen; items deleted before they were imported can no longer be imported), open an imported file, delete the item from the pen by its saved id (imported items only). |
| **Imported (n)** | The local library of files WeScan has brought into the vault, with import time and path. | Open in Obsidian. Read-only: WeScan never deletes files in your vault. |

- **Browsing and importing never change the pen's sync state.** The list is fetched with read-only requests; no "sync complete" acknowledgement is sent for anything you import, so the pen keeps its own state untouched. (This also means an item stays on the pen until you delete it there.)
- **Import brings files into the vault.** Excerpts and vocabulary become Markdown notes, recordings become audio files. File names are cleaned of characters that are invalid on the file system or in Obsidian links, and a name that already exists is never overwritten — the new file gets a ` (2)`, ` (3)`, … suffix.
- **Deleting only ever affects the pen, and only imported items can be deleted.** Delete from pen permanently removes the selected items from the pen. A confirmation dialog lists how many excerpts, vocabulary entries and recordings will be removed. It cannot be undone, and **it never deletes files already imported into Obsidian** — clean those up in Obsidian itself if you want to. To never destroy the only copy of your data, the Delete button only appears on items already imported into the vault, and bulk delete only acts on the imported items in the selection; import anything else first. This rule applies on both the On pen tab and the History tab (there it uses the saved id, so it still reaches items that are on the pen but no longer in its queue). Deletions are sent in batches and then confirmed by polling the pen's pending counts (up to about 8 seconds); if the pen does not confirm, WeScan reports the failure, does not mark the history records as deleted, and refreshes to show what is still on the pen.
- **History is a local cache of what WeScan has seen.** Every time WeScan lists the pen, it remembers each item's id, metadata and text. Once an item leaves the pending queue it moves to the History tab instead of disappearing. Items deleted from the pen here stay listed with a "deleted from pen" badge. Records that were never imported can still be imported from the cache, but an item deleted from the pen before it was imported can no longer be imported (no Import button is shown): it is gone from the pen and no complete copy exists locally. Recordings keep only their metadata and are downloaded from the pen when imported. History keeps at most 2000 items (oldest-seen are dropped first).

### Where imported files go

Everything is written under **Settings → WeScan → Import folder** (default: `WeScan`):

| Kind | Path | Format |
|------|------|--------|
| Excerpt | `WeScan/Excerpts/<title>.md` | YAML frontmatter (`wescan_id`, `wescan_type: excerpt`, `created`, `title`, `size`, `hash`), then the recognized text verbatim, exactly as the pen stored it. The file name is the excerpt title (usually a timestamp such as `20261227_162504`). |
| Vocabulary | `WeScan/Vocabulary/<key>.md` | YAML frontmatter (`wescan_id`, `wescan_type: vocabulary`, `created`, `updated`), then a `# key` heading. The pen stores each entry as structured JSON — either a concise entry (pronunciation, definitions, examples) or a detailed Oxford-style entry (senses, examples, phrases, idioms, derivatives) — and WeScan renders it into readable Markdown sections: Pronunciation, Definitions, Examples, Phrases, Idioms, Derivatives. Detailed entries keep the untouched payload in a collapsed "Raw data" callout, and other pen fields go into a fenced JSON block under "Extra fields". Plain-text values are written verbatim. The file name is the headword. |
| Recording | `WeScan/Recordings/<original name>.<ext>` | The audio file exactly as recorded (for example `EverSCANPro_20261227_162858.mp3`). The download is verified against the size and MD5 checksum the pen reports before it is placed in the vault; a mismatch aborts the import and leaves nothing behind. |

The folder is checked against both Obsidian's index and the disk, so a name clash with any existing file (even one Obsidian has not indexed yet) still produces a suffixed name.

### Live note

Live note turns the pen into a text input for the note you are editing.

- **Where to start it:** the command palette (**WeScan: Live note to current note (start/stop)**), the ribbon (the second WeScan icon), the note's right-click menu (**Live note to current note (WeScan)**), or the note's **"…" / more options** menu. The same entry stops it again.
- **How to use it:** open the note, put the cursor where the text should go, start live note, then on the pen switch to its live-note mode and start scanning. Each chunk the pen sends is inserted at the cursor as it arrives, so you can keep typing or moving the cursor in between.
- **What it does not do:** it adds no heading, no frontmatter and no timestamp — only the scanned text. Text lands in the editor buffer, so it is saved when Obsidian saves the note.
- **When it stops:** when the pen leaves live-note mode, when you toggle it off, or automatically if the pen stops answering the connection's heartbeat (checked every 4 seconds; two misses in a row end the session). The status bar shows a live indicator while it is listening; click it to stop.
- **Options** (Settings → WeScan → Live note):
  - **Skip repeated chunks** — the pen occasionally pushes the same scanned line twice in a row; identical consecutive chunks are ignored. On by default.
  - **One chunk per line** — the pen splits text at scanned line boundaries without sending newlines; this appends a newline after every chunk. On by default.

### Settings

| Setting | Description |
|---------|-------------|
| **Pen address** | The last known address of the pen. Commands try it first, then scan the local network. Filled in automatically after a successful discovery or test. |
| **Port** | Default `12345`. Only change this if your pen has been configured differently. |
| **Find pen** | Runs the same local-network discovery as the commands and writes the address it finds into **Pen address** (with a short result line). Use it after the pen's IP changes — for example when switching from a Windows hotspot to your normal Wi-Fi. |
| **Manual connection test** | Connects to exactly the address above — no network scan — and shows the model, firmware, serial number and how many excerpts, vocabulary entries and recordings are waiting. Failures show the reason. This is the quickest way to diagnose a networking problem. |
| **Import folder** | Vault folder for imported files. Subfolders (`Excerpts`, `Vocabulary`, `Recordings`) are created as needed. |
| **Skip repeated chunks / One chunk per line** | Live-note behaviour, see above. |

---

## How the plugin finds the pen

Every command that needs the pen runs the same discovery:

1. **Try the saved address** (Pen address + Port from Settings) with a handshake. If the pen answers, discovery is done.
2. **Otherwise, scan the local network.** WeScan takes every non-loopback IPv4 interface of the computer that has a private or link-local address, sweeps TCP port `12345` across the local `/24` of each interface (never more than 254 hosts per interface), and probes each host that accepts the connection with a real handshake and device-info request. The first host that proves to be an EverSCAN pen wins.
3. The working address is saved back to Settings, so the next command connects immediately.

The pen speaks a plain TCP protocol on port 12345; it does not advertise itself via mDNS, and the official app learns the address over Bluetooth, which a desktop Obsidian plugin cannot use. Discovery therefore relies on the saved address and the local port sweep. The sweep only sends connection attempts to port 12345 on your own subnets — no other ports, no traffic outside the local network. If automatic discovery fails (for example because the Wi-Fi isolates clients or the pen is on another subnet), type the pen's address in Settings and use **Test connection**. You can find the address in your router's client list or your phone's hotspot device list.

---

## Privacy and network use

- **Local network only.** The plugin opens TCP connections to the pen's address on port 12345 (and to candidate hosts on port 12345 during discovery) on your own local subnets. It contacts no other host.
- **No telemetry, no analytics, no ads, no auto-update.** Nothing leaves your machine except the traffic to your pen.
- **What is stored locally:** your settings, a small library index of imported files (pen item id, type, title, path, size, hash, timestamps) and the history cache (id, type, title, metadata, and the excerpt/vocabulary text WeScan has listed) in the plugin's `data.json` inside your vault's `.obsidian/plugins/wescan/` folder. Imported files themselves live only in the vault.
- **No credentials** are stored: the pen protocol uses derived authentication keys that are part of the protocol itself.

---

## Limitations

- **Desktop only** and requires the pen to be reachable over TCP from the computer. A phone-only workflow is not supported.
- **Protocol coverage:** verified on YX-C02 firmware YX2.0.44. Recording downloads rely on the pen closing the connection after the last chunk; other implementations could behave differently.
- **Vocabulary notes are rendered from the pen's JSON payloads.** WeScan understands both dictionary formats the pen sends (concise and detailed, distinguished by `dictionary_type`). The detailed format has extra subfields (grammar patterns, verb patterns, labels) that are left in the collapsed "Raw data" callout rather than laid out as prose; `labels` and other metadata stay in the "Extra fields" block.
- **Live note** inserts plain text at the cursor. It does not interpret markdown, remove duplicates beyond consecutive identical chunks, or reflow the pen's line breaks beyond the "one chunk per line" option.
- **History only covers what WeScan has seen.** The pen's protocol has no request that lists items already marked as synced, so data the official app synced before WeScan ever listed it cannot be shown. Anything WeScan has listed at least once stays manageable in the History tab. Deleting a history item that is no longer on the pen is a harmless no-op.
- **One connection at a time is assumed.** If the official mobile app is connected to the pen at the same time, disconnect one of them before using WeScan.

---

## Troubleshooting

| Symptom | Things to check |
|---------|-----------------|
| "No pen found" | Pen is on and awake; pen and computer are on the same Wi-Fi or hotspot; the network does not isolate clients (guest Wi-Fi and some hotspots do); the computer's firewall allows Obsidian to make outgoing connections. Enter the address manually and try **Test connection**. |
| Test connection times out | Wrong address, or the pen is on a different subnet. The address changes when the pen reconnects to a different network. |
| Live note starts but nothing appears | The note with the cursor must be the active editor; on the pen, live-note mode must actually be started after WeScan shows "listening". |
| Recording import fails checksum | The download was interrupted or the pen's record is stale. Refresh and try again; the partial file is discarded. |
| A file was renamed to `name (2).md` | A file with that name already existed. WeScan never overwrites; delete or rename the old file if you want the plain name. |

---

## Development

- `src/protocol/` — frame encoding/decoding, FNV-1a, MD5/HMAC.
- `src/service/` — pen client (TCP, heartbeat, downloads), discovery, importer, realtime session, library store.
- `src/view/`, `src/modals/`, `src/settingsTab.ts` — UI.
- `src/i18n.ts` — English and Chinese strings; the language follows Obsidian's UI language.
- `tests/` — protocol vectors, a mock pen server, client and importer tests.
- `tools/` — release metadata check (`check-release.mjs`), release-notes extraction (`release-notes.mjs`) and Gitee mirror sync (`sync-gitee.mjs`), used by CI and the workflows; `sync-gitee.mjs` supports `DRY_RUN=true` for a local trial run.

Commits and pull requests are welcome. Please run `npm run check:release`, `npm test` and `npm run build` before opening a PR (CI runs the same checks).

---

## License

[MIT](LICENSE) © learnerchen-forever

Author: [Learner Chen](https://www.3thinking.cn/#/learner-forever)
