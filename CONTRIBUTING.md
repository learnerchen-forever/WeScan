# Contributing to WeScan

[简体中文](CONTRIBUTING_zh.md)

## Build from source

```bash
npm install
npm run build     # Obsidian linter + type-check + production bundle (main.js)
npm run lint      # run the Obsidian community-plugin linter on its own (eslint-plugin-obsidianmd)
npm test          # protocol, client and importer tests against a mock pen
```

## Project layout

- `src/protocol/` — frame encoding/decoding, FNV-1a, MD5/HMAC.
- `src/service/` — device client (TCP, heartbeat, downloads), connection lifecycle and idle disconnect, discovery, importer, vocabulary parser, flashcard mastery, quick-capture session, library store.
- `src/view/`, `src/modals/`, `src/settingsTab.ts` — data manager view, flashcard review, quick capture entry points and settings UI.
- `src/i18n.ts` — English and Chinese strings; the language follows Obsidian's UI language.
- `tests/` — protocol vectors, a mock pen server, client and importer tests.
- `tools/` — release metadata check (`check-release.mjs`), release-notes extraction (`release-notes.mjs`) and Gitee mirror sync (`sync-gitee.mjs`), used by CI and the workflows; `sync-gitee.mjs` supports `DRY_RUN=true` for a local trial run.

## Adding device support

WeScan currently implements one device protocol: EverSCAN. Support for other pen families — scanning translation pens (扫译笔), scanning pens (扫描笔), and reading pens (点读笔) from other vendors and models — is planned and should be added as a separate driver with its own protocol module, mock device and tests, without changing EverSCAN behaviour. Before starting work, open an issue with the device model, firmware and what you can capture (protocol traces, a test device, or both).

## Before you push

Commits and pull requests are welcome. Before pushing or opening a PR, run:

```bash
npm run check:release   # versions, versions.json, release notes
npm run lint            # eslint-plugin-obsidianmd
npm test
npm run build           # Obsidian linter + type-check + production bundle
```

`npm run build` runs the `eslint-plugin-obsidianmd` check first, then type-checks and bundles, so every build is validated against the community rules. CI and the release workflow run the same checks.

## Automated build and release (GitHub Actions)

- **CI** (`.github/workflows/ci.yml`) runs on every push to `main` and on pull requests: installs dependencies, checks the release metadata (versions, `versions.json`, release notes), type-checks, runs the unit tests, builds the production bundle and verifies that the generated `main.js` parses.
- **Release** (`.github/workflows/release.yml`) runs when `manifest.json` or `CHANGELOG.md` is pushed to `main`. If the version in `manifest.json` has no tag yet, it updates `versions.json`, runs the same checks and build as CI, tags the commit, attests the build provenance and creates a GitHub Release with `main.js`, `manifest.json` and `styles.css`. The release body is the `## <version>` section of `CHANGELOG.md`.
- **Gitee mirror sync** (`.github/workflows/sync-gitee.yml` + `tools/sync-gitee.mjs`) runs after the Release workflow finishes (or manually via `workflow_dispatch` with a tag to backfill an older release): it mirrors branches, tags, the release notes and the three assets (`main.js`, `manifest.json`, `styles.css`) to `gitee.com/northern_bank/WeScan`. GitHub stays the single source of truth; the script only writes to Gitee and never deletes a Gitee branch or tag (the one exception is an attachment whose size changed, which is deleted and re-uploaded because the Gitee API has no "replace attachment" call). The workflow is separate from the release job, so a Gitee outage never affects a GitHub Release. The Gitee repository can be created with Gitee's "import/sync from GitHub" feature — that mirrors branches and tags, but not releases or assets; to put the Release notes and assets on Gitee too, just add a `GITEE_TOKEN` secret (Gitee personal access token with the `projects` scope) under *Settings → Secrets and variables → Actions* in the GitHub repository.

To release a new version:

1. Add a `## <version>` section at the top of `CHANGELOG.md` describing what changed (CI and the release workflow both fail without it).
2. Set `version` to the same number in `package.json` and `manifest.json` (and update `minAppVersion` if the minimum Obsidian version changed).
3. Push to `main`. The release workflow updates `versions.json` itself; there is no need to edit it by hand.

You can run the same checks locally: `npm run check:release` (versions, `versions.json`, release notes) and `npm run release:notes` (writes `.release-notes.md` to preview the release body).
