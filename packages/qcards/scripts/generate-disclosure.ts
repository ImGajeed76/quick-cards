/**
 * Regenerates the network-destination disclosure from the egress allowlist.
 *
 *   bun run scripts/generate-disclosure.ts           rewrite the block
 *   bun run scripts/generate-disclosure.ts --check   fail if it is stale
 *
 * The --check mode is what makes the disclosure trustworthy: the documentation
 * cannot drift from the code, because a stale block fails the gate.
 *
 * Only the store markdown is generated. The website renders the same list by
 * importing DESTINATIONS directly, so there is nothing there to keep in step.
 */

import { fileURLToPath } from "node:url";
import { DESTINATIONS } from "../src/egress";

const TARGET = fileURLToPath(
  new URL("../../../extension/store/permission-justifications.md", import.meta.url),
);

const BEGIN = "<!-- BEGIN GENERATED: network destinations -->";
const END = "<!-- END GENERATED: network destinations -->";

function render(): string {
  const lines = [
    BEGIN,
    "",
    "<!-- Generated from packages/qcards/src/egress.ts. Do not edit by hand: run",
    "     `bun run scripts/generate-disclosure.ts` in packages/qcards. -->",
    "",
    "Every host the product itself contacts, and why. `egressFetch` refuses",
    "anything not on this list, so it cannot grow without a visible change here.",
    "",
    "Images and audio are the exception, and are covered separately below,",
    "because a flashcard set can reference a file anywhere.",
    "",
    "| Host | Used by | Sends your cookies | Why |",
    "| ---- | ------- | ------------------ | --- |",
  ];

  for (const d of DESTINATIONS) {
    const surfaces = d.surfaces.join(", ");
    const credentials =
      d.credentials === "include"
        ? d.surfaces.includes("website") && d.surfaces.includes("extension")
          ? "extension only (website sends no cookies)"
          : "yes, your own session"
        : "no";
    const why = d.buildTimeOnly ? `${d.why} (build time only)` : d.why;
    lines.push(`| \`${d.host}\` | ${surfaces} | ${credentials} | ${why} |`);
  }

  lines.push(
    "",
    "### Turning analytics off",
    "",
    "The extension's popup has a Privacy screen, reachable from its main screen",
    "and from the screen shown on any non-Quizlet tab. One toggle controls the",
    "usage events, and turning it off applies to the next action rather than the",
    "next session. Nothing else on the list is affected: those requests are what",
    "the user asked for.",
    "",
    "On Firefox the events are declared as optional `technicalAndInteraction`",
    "consent, so they stay off until you grant permission (during install or",
    "from the Privacy screen). You can revoke it anytime in about:addons.",
    "That refusal wins: the extension checks it before sending, and its own",
    "toggle cannot override it.",
    "",
    "The Knowt import is declared separately, as `websiteContent`, because it is",
    "the one action that sends the text of your cards to somebody else's server.",
    "It is optional rather than required: converting a set never needs it, so",
    "Firefox asks the first time you use it and not at install.",
    "",
    "### Media referenced by a set",
    "",
    "A set can point its images and audio at any host, so this is the one path",
    "the list above does not bound. The two surfaces handle it differently:",
    "",
    "- **Extension.** Fetches HTTPS media from wherever the set points. Your",
    "  Quizlet session cookies are sent only to Quizlet hosts; media on other",
    "  domains is fetched without cookies. Restricting extension media to a fixed",
    "  list would silently drop media whenever Quizlet moved a CDN, and the user",
    "  could not do anything about it until the next release.",
    "- **Website.** Fetches from Quizlet hosts above without cookies. Anything",
    "  else is blocked and named, and loads only if you choose to allow that",
    "  host.",
    "",
    END,
  );
  return lines.join("\n");
}

/**
 * Prettier pads markdown table columns, so raw generator output never matches
 * the formatted file and --check would report drift on every run. Formatting
 * here means the comparison is about content, not column widths.
 */
async function formatMarkdown(text: string): Promise<string> {
  const proc = Bun.spawn(["bunx", "prettier", "--parser", "markdown"], {
    stdin: new TextEncoder().encode(text),
    stdout: "pipe",
    stderr: "pipe",
  });
  const out = await new Response(proc.stdout).text();
  if ((await proc.exited) !== 0) {
    throw new Error(`prettier failed: ${await new Response(proc.stderr).text()}`);
  }
  return out;
}

const current = await Bun.file(TARGET).text();
const block = render();

const begin = current.indexOf(BEGIN);
const end = current.indexOf(END);

let updated: string;
if (begin === -1 || end === -1) {
  updated = `${current.trimEnd()}\n\n---\n\n## Network destinations\n\n${block}\n`;
} else {
  updated = current.slice(0, begin) + block + current.slice(end + END.length);
}

updated = await formatMarkdown(updated);

if (process.argv.includes("--check")) {
  if (updated !== current) {
    console.error(
      "permission-justifications.md is out of date with the egress allowlist.\n" +
        "Run: bun run scripts/generate-disclosure.ts (in packages/qcards)",
    );
    process.exit(1);
  }
  console.log("disclosure is up to date");
} else {
  await Bun.write(TARGET, updated);
  console.log(`wrote ${DESTINATIONS.length} destinations to permission-justifications.md`);
}
