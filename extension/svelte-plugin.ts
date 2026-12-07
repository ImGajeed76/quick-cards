import { compile, compileModule } from "svelte/compiler";
import type { BunPlugin } from "bun";

// compileModule does not understand TypeScript, so types are stripped first.
const tsTranspiler = new Bun.Transpiler({ loader: "ts" });

/**
 * Teaches Bun how to load .svelte files, for both the build and `bun test`.
 *
 * The compiled output contains no eval or Function constructor, which is what
 * lets the popup satisfy the manifest's `script-src 'self'`.
 */
export const sveltePlugin: BunPlugin = {
  name: "svelte",
  setup(build) {
    // Rune modules. Svelte 5 only allows $state and friends inside .svelte and
    // .svelte.js/ts files, and reaching them requires compileModule: without
    // this, $state survives the bundle as an undefined call and the app dies at
    // load with "rune_outside_svelte".
    build.onLoad({ filter: /\.svelte\.(ts|js)$/ }, async (args) => {
      const source = await Bun.file(args.path).text();
      const js = args.path.endsWith(".ts") ? tsTranspiler.transformSync(source) : source;
      const compiled = compileModule(js, { filename: args.path, generate: "client" });
      return { contents: compiled.js.code, loader: "js" };
    });

    build.onLoad({ filter: /\.svelte$/ }, async (args) => {
      const source = await Bun.file(args.path).text();

      // Component <style> would need extracting and injecting, and injected
      // styles answer to style-src rather than script-src. The popup is styled
      // with Tailwind classes, so refuse rather than silently drop the styles.
      if (source.includes("<style")) {
        throw new Error(
          `${args.path} contains a <style> block. Popup components are styled with Tailwind utility classes only.`,
        );
      }

      const { js, warnings } = compile(source, {
        filename: args.path,
        generate: "client",
      });
      for (const warning of warnings) {
        console.warn(`   svelte: ${warning.filename ?? args.path}: ${warning.message}`);
      }
      return { contents: js.code, loader: "js" };
    });
  },
};
