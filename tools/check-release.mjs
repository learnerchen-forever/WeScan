#!/usr/bin/env node
/**
 * tools/check-release.mjs — release metadata gate.
 *
 * Run by CI on every push and by the release workflow before anything is
 * tagged. It fails fast on the things a release depends on:
 *
 *   - package.json and manifest.json carry the same version;
 *   - versions.json maps plugin versions to minAppVersion strings, and if it
 *     already lists the current version it agrees with manifest.json;
 *   - CHANGELOG.md has a non-empty `## <version>` section, so the GitHub
 *     Release always has a body.
 *
 * versions.json may omit the current version: the release workflow adds it
 * before tagging. CI still catches a malformed file or a mismatched entry.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { extractReleaseNotes } from "./release-notes.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const errors = [];
function fail(message) {
	errors.push(message);
	console.error(`::error::${message}`);
}

function readJson(name) {
	const file = path.join(ROOT, name);
	if (!existsSync(file)) {
		fail(`${name} is missing`);
		return null;
	}
	try {
		return JSON.parse(readFileSync(file, "utf8"));
	} catch (err) {
		fail(`${name} is not valid JSON: ${err.message}`);
		return null;
	}
}

const manifest = readJson("manifest.json");
const pkg = readJson("package.json");
const versions = readJson("versions.json");

if (manifest) {
	if (typeof manifest.version !== "string" || manifest.version.trim() === "") {
		fail("manifest.json has no version string");
	}
	if (typeof manifest.minAppVersion !== "string" || manifest.minAppVersion.trim() === "") {
		fail("manifest.json has no minAppVersion string");
	}
}
if (manifest && pkg) {
	if (pkg.version !== manifest.version) {
		fail(`version mismatch: package.json=${pkg.version}, manifest.json=${manifest.version}`);
	}
}
if (versions !== null) {
	if (typeof versions !== "object" || versions === null || Array.isArray(versions)) {
		fail("versions.json must map plugin versions to minAppVersion strings");
	} else {
		for (const [version, minApp] of Object.entries(versions)) {
			if (typeof minApp !== "string" || !/^\d+(\.\d+){1,2}/.test(minApp)) {
				fail(`versions.json["${version}"] must be a minAppVersion string, got ${JSON.stringify(minApp)}`);
			}
		}
		if (
			manifest &&
			typeof manifest.version === "string" &&
			versions[manifest.version] !== undefined &&
			versions[manifest.version] !== manifest.minAppVersion
		) {
			fail(
				`versions.json maps ${manifest.version} to ${versions[manifest.version]}, but manifest.json declares minAppVersion ${manifest.minAppVersion}`,
			);
		}
	}
}

if (manifest && typeof manifest.version === "string") {
	const changelogFile = path.join(ROOT, "CHANGELOG.md");
	const changelog = existsSync(changelogFile) ? readFileSync(changelogFile, "utf8") : "";
	if (!extractReleaseNotes(changelog, manifest.version)) {
		fail(`CHANGELOG.md has no non-empty "## ${manifest.version}" section; add release notes for this version`);
	}
}

if (errors.length > 0) {
	console.error(`\n${errors.length} release check(s) failed.`);
	process.exit(1);
}

const pendingVersion =
	versions && manifest && versions[manifest.version] === undefined
		? " (the release workflow will add this version to versions.json)"
		: "";
console.log(
	`Release metadata OK: ${manifest.id} ${manifest.version}, minAppVersion ${manifest.minAppVersion}${pendingVersion}.`,
);
