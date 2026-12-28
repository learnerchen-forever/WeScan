import esbuild from "esbuild";
import process from "process";
import { builtinModules } from "node:module";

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

const ctx = await esbuild.context({
  bundle: true,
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
