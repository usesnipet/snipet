// @ts-check
import js from "@eslint/js";
import eslintPluginPrettierRecommended from "eslint-plugin-prettier/recommended";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

/** Core code never imports enterprise code: only src/ee itself and src/edition, which picks the edition, may. */
const eeBoundary = {
  regex: "^(#src/|(\\.\\./)+)ee(/|$)",
  message: "only src/ee and src/edition may import from src/ee (see src/ee/LICENSE).",
};

export default defineConfig([
  globalIgnores(["**/dist", "**/coverage", "**/*.js", "**/*.mjs"]),

  {
    files: ["**/*.{ts,tsx}"],
    extends: [js.configs.recommended, tseslint.configs.recommended],
  },

  {
    files: ["apps/api/src/**/*.ts"],
    ignores: ["apps/api/src/ee/**", "apps/api/src/edition/**", "apps/api/src/core/**"],
    rules: { "no-restricted-imports": ["error", { patterns: [eeBoundary] }] },
  },

  // Node side: type-checked rules and prettier.
  {
    files: ["apps/api/src/core/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@nestjs/*", "typeorm", "express", "@snipet/server-common"],
              message: "core must not depend on frameworks or server-common.",
            },
            {
              regex: "^(#src/|(\\.\\./)+)(modules|infra|drivers|common|env)(/|\\.|$)",
              message: "core must not import from outside src/core.",
            },
            eeBoundary,
          ],
        },
      ],
    },
  },
  {
    files: ["apps/api/**/*.ts", "packages/shared/**/*.ts", "packages/server-common/**/*.ts"],
    extends: [tseslint.configs.recommendedTypeChecked, eslintPluginPrettierRecommended],
    languageOptions: {
      globals: globals.node,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-floating-promises": "warn",
      "@typescript-eslint/no-unsafe-argument": "warn",
      "@typescript-eslint/no-unused-vars": ["error", { ignoreRestSiblings: true, argsIgnorePattern: "^_" }],
    },
  },
  {
    files: ["apps/api/**/*.ts", "packages/server-common/**/*.ts"],
    languageOptions: { globals: globals.jest },
  },

  {
    files: ["apps/web/**/*.{ts,tsx}"],
    extends: [reactHooks.configs.flat.recommended, reactRefresh.configs.vite],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ["packages/client/**/*.ts"],
    extends: [reactHooks.configs.flat.recommended],
    languageOptions: { globals: globals.browser },
  },
]);
