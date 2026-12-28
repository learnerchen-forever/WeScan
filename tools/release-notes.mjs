#!/usr/bin/env node
/**
 * tools/release-notes.mjs — release notes from CHANGELOG.md.
 *
 * CHANGELOG.md is the single source of truth for what changed in a version:
 * the release workflow turns the matching `## <version>` section into
 * `.release-notes.md`, which becomes the body of the GitHub Release. If the
 * section is missing or empty the script fails, so a release can never be
 * published without saying what changed.
 *
 * Usage:
 *   node tools/release-notes.mjs [version] [--out <file>]
 *
 * Without a version the one in manifest.json is used. Without --out the notes
 * are written to .release-notes.md in the repository root.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function escapeRegExp(text) {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Body of the `## <version>` section in CHANGELOG.md, or null when absent or empty. */
export function extractReleaseNotes(changelog, version) {
	const lines = String(changelog ?? "").split(/\r?\n/);
	const heading = new RegExp(`^##\\s+\\[?v?${escapeRegExp(version)}\\]?(?:\\s|$)`);
	const start = lines.findIndex((line) => heading.test(line.trim()));
	if (start < 0) return null;
	const body = [];
	for (let i = start + 1; i < lines.length; i++) {
		if (/^##\s+/.test(lines[i])) break;
		body.push(lines[i]);
	}
	const text = body.join("\n").trim();
	return text.length > 0 ? text : null;
}

export function releaseNotesFor(version, root = ROOT) {
	const changelog = readFileSync(path.join(root, "CHANGELOG.md"), "utf8");
	return extractReleaseNotes(changelog, version);
}

function main() {
	const args = process.argv.slice(2);
	let out = path.join(ROOT, ".release-notes.md");
	let version = "";
	for (let i = 0; i < args.length; i++) {
		if (args[i] === "--out") {
			const value = args[++i];
			if (!value) {
				console.error("--out needs a file path");
				process.exit(2);
			}
			out = path.resolve(value);
		} else if (args[i].startsWith("--")) {
			console.error(`Unknown option: ${args[i]}`);
			process.exit(2);
		} else {
			version = args[i];
		}
	}
	const manifest = JSON.parse(readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
	if (!version) version = manifest.version;
	const notes = releaseNotesFor(version);
	if (!notes) {
		console.error(
			`::error::CHANGELOG.md has no non-empty "## ${version}" section. Add release notes before releasing.`,
		);
		process.exit(1);
	}
	writeFileSync(out, `${notes}\n`, "utf8");
	console.log(
		`Release notes for ${version}: ${notes.split(/\r?\n/).length} line(s) -> ${path.relative(ROOT, out)}`,
	);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
	main();
}
