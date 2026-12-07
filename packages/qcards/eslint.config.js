import js from "@eslint/js";
import ts from "typescript-eslint";
import globals from "globals";
import { NETWORK_GLOBALS, NETWORK_SYNTAX } from "../../eslint.network.js";

// This package had no lint config at all, which mattered because `egress.ts`
// lives here: the guard that keeps every other file away from raw `fetch` did
// not cover the package the guard itself is written in.
export default ts.config(
  // Generated base64 font data: nothing to lint, and 250 KB of string
  // literal is a waste of the parser.
  { ignores: ["**/node_modules/**", "fonts/dejavu.ts"] },
  js.configs.recommended,
  ...ts.configs.recommended,
  {
    files: ["src/**/*.ts"],
    languageOptions: {
      globals: { ...globals.browser },
    },
    rules: {
      "no-restricted-globals": [
        "error",
        {
          name: "fetch",
          message:
            "Use egressFetch, or fetchSetMedia for media. Every destination is listed with a reason and a credentials policy in egress.ts.",
        },
        ...NETWORK_GLOBALS,
      ],
      "no-restricted-syntax": ["error", ...NETWORK_SYNTAX],
    },
  },
  {
    // The one file allowed to reach the platform directly. It IS the allowlist.
    files: ["src/egress.ts"],
    rules: { "no-restricted-globals": "off", "no-restricted-syntax": "off" },
  },
  {
    // Tests stub the network rather than using it.
    files: ["src/**/*.test.ts"],
    rules: { "no-restricted-globals": "off", "no-restricted-syntax": "off" },
  },
);
