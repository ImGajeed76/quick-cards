import js from "@eslint/js";
import ts from "typescript-eslint";
import globals from "globals";
import { NETWORK_GLOBALS, NETWORK_SYNTAX } from "../eslint.network.js";

export default ts.config(
  js.configs.recommended,
  ...ts.configs.strict,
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
  // Keeps the network and cookie surfaces from spreading. Without these the
  // egress allowlist is a convention a future edit can quietly step around.
  {
    // .ts only: naming .svelte here would apply the TypeScript parser to
    // component files and break them. Components hold no network calls; those
    // live in actions.ts and lib/.
    files: ["src/**/*.ts"],
    rules: {
      "no-restricted-globals": [
        "error",
        {
          name: "fetch",
          message:
            "Use egressFetch from @qcards/core. Every destination is listed with a reason and a credentials policy in packages/qcards/src/egress.ts.",
        },
        ...NETWORK_GLOBALS,
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: "MemberExpression[object.name='chrome'][property.name='cookies']",
          message:
            "chrome.cookies may only be read in src/lib/knowt-api.ts, which is the one place that needs the user's Knowt session.",
        },
        ...NETWORK_SYNTAX,
      ],
    },
  },
  {
    // The single sanctioned cookie reader. NETWORK_SYNTAX remains enforced so
    // knowt-api.ts cannot bypass egressFetch via XMLHttpRequest or sendBeacon.
    files: ["src/lib/knowt-api.ts"],
    rules: { "no-restricted-syntax": ["error", ...NETWORK_SYNTAX] },
  },
  {
    // Tests stub the network rather than reaching it, which means assigning
    // globalThis.fetch. That is the opposite of the escape the rule guards.
    files: ["src/**/*.test.ts"],
    rules: { "no-restricted-globals": "off", "no-restricted-syntax": "off" },
  },
  {
    ignores: ["dist/", "build/", "node_modules/"],
  },
);
