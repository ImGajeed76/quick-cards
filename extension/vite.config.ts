import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

// Dev preview only. The shipped extension is built by build.ts with Bun and
// svelte-plugin.ts; vite never touches it. This exists so `bun run dev` can
// render the real popup components with hot reload.
export default defineConfig({
  plugins: [tailwindcss(), svelte()],
  root: "dev",
  server: {
    port: 3000,
    open: true,
  },
});
