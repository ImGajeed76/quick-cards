import js from "@eslint/js";
import ts from "typescript-eslint";
import svelte from "eslint-plugin-svelte";
import svelteParser from "svelte-eslint-parser";
import globals from "globals";
import { NETWORK_GLOBALS, NETWORK_SYNTAX } from "../eslint.network.js";

export default ts.config(
  js.configs.recommended,
  ...ts.configs.strict,
  ...svelte.configs.recommended,
  {
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/explicit-function-return-type": ["error", { allowExpressions: true }],
      "no-undef": "off",
    },
  },
  {
    files: ["**/*.svelte", "**/*.svelte.ts"],
    languageOptions: {
      parser: svelteParser,
      parserOptions: {
        parser: ts.parser,
      },
    },
    rules: {
      // Svelte components have many inline event handlers and reactive functions
      "@typescript-eslint/explicit-function-return-type": "off",
    },
  },
  {
    files: ["src/lib/components/ui/**/*.svelte"],
    rules: {
      // shadcn-svelte primitives use a navigation pattern the rule misreads.
      "svelte/no-navigation-without-resolve": "off",
    },
  },
  // Same guard as the extension: the network surface stays in one place.
  // Load functions receive SvelteKit's fetch as a parameter, which is a local
  // binding and so is not caught by this rule.
  {
    // .svelte included: the export flow lives in routes/process/+page.svelte,
    // so a guard that skipped components skipped the page that matters most.
    // Safe here because the block above already gives .svelte its own parser.
    files: ["src/**/*.ts", "src/**/*.svelte"],
    rules: {
      "no-restricted-globals": [
        "error",
        {
          name: "fetch",
          message:
            "Use egressFetch from @qcards/core, or buildTimeFetch for prerender-only calls. Every destination is listed with a reason and a credentials policy in packages/qcards/src/egress.ts.",
        },
        ...NETWORK_GLOBALS,
      ],
      "no-restricted-syntax": ["error", ...NETWORK_SYNTAX],
    },
  },
  {
    ignores: [".svelte-kit/", "build/", "node_modules/"],
  },
);
