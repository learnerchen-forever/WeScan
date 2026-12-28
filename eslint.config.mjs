// ESLint configuration for the Obsidian community plugin review process.
//
// This enables the recommended ruleset from `eslint-plugin-obsidianmd`, the
// official linter the Obsidian team uses to check community plugin
// submissions. The ruleset is intentionally left UNMODIFIED so that the
// reported violations reflect the real review criteria.
//
//   npm run lint          # report violations
//   npm run lint:fix      # apply autofixes
//
// Note: the recommended set is type-aware (it layers typescript-eslint's
// `recommended-type-checked` rules on top), so every linted TypeScript file
// must belong to a TypeScript project.

import { defineConfig } from "eslint/config";
import obsidianmd from "eslint-plugin-obsidianmd";

export default defineConfig([
  {
    ignores: [
      // Build output (mirrors .gitignore).
      "main.js",
      "dist/",
      "**/*.map",

      // Plugin data written by Obsidian at runtime, not source.
      "data.json",

      // Generated test bundle (written by tests/run.mjs) and the plain Node
      // test launcher, which is not part of any TypeScript project.
      "tests/.out/",
      "tests/run.mjs",

      // Agent workspace data (project memory, scratch files).
      ".workbuddy/",

      // Not part of the shipped plugin. Type-aware linting requires files to
      // belong to a TypeScript project; these are either plain build config
      // or fixtures that deliberately mock Obsidian itself.
      "tools/",
      "esbuild.config.mjs",
    ],
  },

  ...obsidianmd.configs.recommended,

  {
    // `WeScan` is this plugin's own name. The sentence-case rule ships with a
    // fixed brand list that cannot know it, so without this it insists on
    // "Wescan" and would have us misspell our own product. `brands` is the
    // rule's documented extension point for exactly this case; severity is
    // left at the recommended `warn` and no other rule is touched.
    rules: {
      "obsidianmd/ui/sentence-case": ["warn", { brands: ["WeScan"] }],
    },
  },

  {
    languageOptions: {
      parserOptions: {
        projectService: {
          // This config file is not in `tsconfig.json`, so it needs the
          // default project to be type-aware lintable.
          allowDefaultProject: ["eslint.config.mjs"],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
]);
