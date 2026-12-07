import { execSync } from "child_process";
import { rmSync, cpSync, mkdirSync } from "fs";
import { sveltePlugin } from "./svelte-plugin";

const isWatch = process.argv.includes("--watch");

const TARGETS = ["chrome", "firefox"] as const;
type Target = (typeof TARGETS)[number];

const STAGING = "dist/.staging";

async function build(): Promise<void> {
  console.log("Building QuickCards extension...\n");

  // Clean previous output so stale per-target files cannot survive a rename.
  rmSync("dist", { recursive: true, force: true });
  mkdirSync(STAGING, { recursive: true });

  // 1. Build TypeScript once into staging.
  console.log("1. Building TypeScript...");
  const buildConfigs = [
    { entry: "src/popup/svelte/main.ts", out: "popup.js" },
    { entry: "src/content/content.ts", out: "content.js" },
    { entry: "src/background/background.ts", out: "background.js" },
  ];

  for (const config of buildConfigs) {
    const result = await Bun.build({
      entrypoints: [config.entry],
      outdir: STAGING,
      naming: config.out,
      minify: !isWatch,
      sourcemap: isWatch ? "inline" : "none",
      target: "browser",
      // Only the popup has components, but the plugin is inert for entries
      // that import no .svelte files.
      plugins: [sveltePlugin],
    });

    if (!result.success) {
      console.error(`   Failed to build ${config.entry}`);
      result.logs.forEach((log) => console.error(log));
      process.exit(1);
    }

    const file = Bun.file(`${STAGING}/${config.out}`);
    const size = file.size;
    const sizeStr = size > 1024 ? `${(size / 1024).toFixed(1)}KB` : `${size}B`;
    console.log(`   -> ${config.out} (${sizeStr})`);
  }

  // 1b. Strip external code references from staged bundles.
  // jsPDF bakes a https://cdnjs.cloudflare.com/.../pdfobject.min.js URL into
  // its `output("pdfobjectnewwindow")` helper, which we never invoke. Chrome
  // MV3 review still flags any reference to externally hosted code, even on
  // dead paths (CWS rejected v1.6.0 over exactly this string). Strip the URL
  // and matching subresource integrity attribute so the dead code becomes
  // benign even by static scan. Applied to staging so both Chrome and
  // Firefox per-target dirs inherit the strip.
  console.log("\n   Stripping external code references...");
  const REMOTE_CODE_PATTERNS: Array<[RegExp, string]> = [
    [/https:\/\/cdnjs\.cloudflare\.com\/[^"']*/g, ""],
    [/\sintegrity="sha\d+-[^"]*"/g, ""],
  ];
  for (const config of buildConfigs) {
    const path = `${STAGING}/${config.out}`;
    let content = await Bun.file(path).text();
    let edits = 0;
    for (const [pattern, replacement] of REMOTE_CODE_PATTERNS) {
      content = content.replace(pattern, () => {
        edits++;
        return replacement;
      });
    }
    if (edits > 0) {
      await Bun.write(path, content);
      console.log(`   -> ${config.out}: stripped ${edits} reference(s)`);
    }
  }

  // 2. Build CSS once.
  console.log("\n2. Building CSS...");
  execSync(`bunx @tailwindcss/cli -i src/styles/tailwind.css -o ${STAGING}/styles.css --minify`, {
    stdio: "inherit",
  });

  // 3. Stage shared static files (everything except manifest).
  console.log("\n3. Staging static files...");
  const popupHtml = await Bun.file("src/popup/popup.html").text();
  await Bun.write(`${STAGING}/popup.html`, popupHtml);

  const icons = ["icon16.png", "icon48.png", "icon128.png"];
  for (const icon of icons) {
    const iconData = await Bun.file(`public/icons/${icon}`).arrayBuffer();
    await Bun.write(`${STAGING}/icons/${icon}`, iconData);
  }

  // sql.js WASM. Bun's "browser" target resolves sql.js to its browser build,
  // which requests `sql-wasm-browser.wasm` at runtime.
  const sqlWasm = await Bun.file("node_modules/sql.js/dist/sql-wasm-browser.wasm").arrayBuffer();
  await Bun.write(`${STAGING}/sql-wasm-browser.wasm`, sqlWasm);

  // DejaVu Sans is embedded in the PDF generator bundle; include its license
  // notice in every target package as required by the Bitstream/DejaVu license.
  const dejavuLicense = await Bun.file("../packages/qcards/fonts/DejaVu-LICENSE.txt").text();
  await Bun.write(`${STAGING}/DejaVu-LICENSE.txt`, dejavuLicense);

  // 4. Materialize each target: copy staging, write target-specific manifest.
  console.log("\n4. Writing per-target outputs...");
  const baseManifest = await Bun.file("public/manifest.json").json();

  for (const target of TARGETS) {
    const outDir = `dist/${target}`;
    cpSync(STAGING, outDir, { recursive: true });

    const manifest = transformManifest(baseManifest, target);
    await Bun.write(`${outDir}/manifest.json`, JSON.stringify(manifest, null, 2) + "\n");
    console.log(`   -> ${outDir}/`);
  }

  rmSync(STAGING, { recursive: true, force: true });

  console.log("\nBuild complete!");
}

function transformManifest(base: Record<string, unknown>, target: Target): Record<string, unknown> {
  const manifest = structuredClone(base);

  if (target === "firefox") {
    const m = manifest as Record<string, unknown>;

    // Firefox MV3 still gates `background.service_worker` behind a pref. Use
    // event-page `scripts` instead, which Firefox loads natively. Chrome
    // ignores this branch via the per-target manifest.
    m.background = { scripts: ["background.js"] };

    // AMO requires a stable ID, and since November 2025 a declaration of what
    // the extension collects.
    //
    // `required: ["none"]` because converting a set is entirely local: nothing
    // has to leave the device for the extension to do its job.
    //
    // Both optional entries are things the user turns on. `websiteContent` is
    // the Knowt import, which is the one path that sends card text to a third
    // party, and is requested at first use rather than at install so the
    // majority who never use it are never asked. `technicalAndInteraction` is
    // the usage counter, which Firefox does not permit to be required.
    m.browser_specific_settings = {
      gecko: {
        id: "quickcards@oseifert.ch",
        strict_min_version: "140.0",
        data_collection_permissions: {
          required: ["none"],
          optional: ["technicalAndInteraction", "websiteContent"],
        },
      },
    };
  }

  return manifest;
}

build().catch((err) => {
  console.error(err);
  process.exit(1);
});
