// Bundles each tests/*.test.ts with esbuild and runs them in-process.
// Local build machines without a working npm use the same ESBUILD_BINARY_PATH
// workaround the main build uses.
import esbuild from "esbuild";
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const testDir = join(root, "tests");
const outDir = join(root, "tests", ".out");
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const files = readdirSync(testDir)
	.filter((f) => f.endsWith(".test.ts"))
	.sort();

let failed = 0;
for (const file of files) {
	const outfile = join(outDir, file.replace(/\.ts$/, ".cjs"));
	try {
		const result = await esbuild.build({
			entryPoints: [join(testDir, file)],
			outfile,
			bundle: true,
			platform: "node",
			format: "cjs",
			target: "ES2020",
			loader: { ".json": "json" },
			// Obsidian code uses window.* timers; the test harness runs in Node.
			banner: { js: "globalThis.window = globalThis.window || globalThis;" },
			write: false,
			logLevel: "silent",
		});
		for (const output of result.outputFiles ?? []) writeFileSync(outfile, output.contents);
	} catch (err) {
		console.error(`BUILD FAIL ${file}\n${err}`);
		failed += 1;
		continue;
	}
	try {
		const mod = await import(pathToFileURL(outfile).href);
		// Async test files export their completion promise as `done`.
		if (mod && mod.done && typeof mod.done.then === "function") await mod.done;
	} catch (err) {
		console.error(`FAIL ${file}\n${err}`);
		failed += 1;
	}
}

if (failed > 0) {
	console.error(`\n${failed} test file(s) failed`);
	process.exit(1);
}
console.log(`\nAll ${files.length} test file(s) passed.`);
process.exit(0);
