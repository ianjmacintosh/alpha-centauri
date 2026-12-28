import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";
import eslintConfigPrettier from "eslint-config-prettier/flat";
import { defineConfig, globalIgnores } from "eslint/config";

export default defineConfig([
  globalIgnores(["dist", "src/routeTree.gen.ts"]),
  {
    files: ["**/*.{ts,tsx}"],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    languageOptions: {
      ecmaVersion: 2022,
    },
  },
  // Frontend React code: browser globals, React rules, and no importing Worker code.
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/worker/**", "src/shared/**"],
    extends: [reactHooks.configs.flat.recommended, reactRefresh.configs.vite],
    languageOptions: {
      globals: globals.browser,
    },
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/worker/*", "**/worker/**"],
              message:
                "Frontend modules must not import server-only Worker code; put shared types/constants in src/shared/.",
            },
          ],
        },
      ],
    },
  },
  // Cloudflare Worker and Worker test code: serviceworker globals only (no window/document).
  {
    files: ["src/worker/**/*.ts", "src/shared/**/*.ts", "test/**/*.ts"],
    languageOptions: {
      globals: globals.serviceworker,
    },
  },
  // Node configs, scripts, and Playwright E2E tests.
  {
    files: ["*.config.{ts,js}", "vite.config.test.ts", "e2e/**/*.ts"],
    languageOptions: {
      globals: globals.node,
    },
  },
  eslintConfigPrettier,
]);
