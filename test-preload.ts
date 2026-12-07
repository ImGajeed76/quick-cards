// Registers the Svelte loader for `bun test`, so rune modules (.svelte.ts) can
// be imported by tests. Without it the popup's state and actions are
// unreachable from a test and only the pure helpers around them get covered,
// which is how seven behaviour regressions reached a review unnoticed.
//
// Wired through the root bunfig.toml, because `bun test` runs from the repo
// root and has to cover every workspace.
import { sveltePlugin } from "./extension/svelte-plugin";

Bun.plugin(sveltePlugin);
