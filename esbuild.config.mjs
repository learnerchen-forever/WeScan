import esbuild from "esbuild";
import process from "process";
import { builtinModules } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const prod = process.argv[2] === "production";

// Single-bundle build: Obsidian's community-plugin installer only downloads
// main.js, manifest.json and styles.css from a release, so there are no chunks.
// Node builtins are left external: the plugin runs in Obsidian's Electron
// renderer on desktop (isDesktopOnly), where `require("net")` etc. exist.
const external = [
	"obsidian",
	"electron",
	...builtinModules,
	...builtinModules.map((m) => `node:${m}`),
];

// Write the bundle from the Node side instead of letting esbuild's native
// binary open the file (keeps working on machines where that write is blocked).
const writeOutput = {
	name: "write-output",
	setup(build) {
		build.onEnd((result) => {
			if (result.errors.length > 0) return;
			for (const file of result.outputFiles ?? []) {
				mkdirSync(path.dirname(file.path), { recursive: true });
				writeFileSync(file.path, file.contents);
			}
		});
	},
};

const ctx = await esbuild.context({
	bundle: true,
	write: false,
	plugins: [writeOutput],
	platform: "node",
	target: "ES2020",
	format: "cjs",
	external,
	entryPoints: ["src/main.ts"],
	outfile: "main.js",
	sourcemap: prod ? false : "inline",
	minify: prod,
	treeShaking: true,
	logLevel: "info",
});

if (prod) {
	await ctx.rebuild();
	await ctx.dispose();
} else {
	await ctx.watch();
}
