/**
 * Read by svelte-check and by svelte-eslint-parser.
 *
 * No preprocessors on purpose: the components use `<script lang="ts">`, which
 * the Svelte 5 compiler strips directly, and they carry no <style> blocks, so
 * there is nothing for a preprocessor to do. Without this file the tooling
 * looks for a Vite config with @sveltejs/vite-plugin-svelte, which the
 * extension does not use: it builds with Bun.build plus svelte-plugin.ts.
 */
export default {};
