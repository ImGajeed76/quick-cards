/**
 * Dev preview: mounts the shipping popup at the real popup size.
 *
 * The buttons only put the shared state into a given shape and let the real
 * components render it, so this page cannot drift from what users see.
 */

import "../src/styles/tailwind.css";
import { mount, unmount } from "svelte";
import App from "../src/popup/svelte/App.svelte";
import { boot } from "../src/popup/svelte/boot";
import { ui, anki, knowt, pdf, type Screen } from "../src/popup/svelte/state.svelte";
import { installChromeStub, makeCards } from "./chrome-stub";
import type { Flashcard } from "../src/lib/types";

interface Preset {
  label: string;
  /** Which sidebar group this belongs under. */
  group: string;
  /** Applied after the stub is installed and the app has mounted. */
  apply?: () => void;
  cards?: number;
  otherTabs?: boolean;
  notQuizlet?: boolean;
  cardData?: Flashcard[];
  title?: string;
}

const LONG_DEFINITION =
  "a compound noun describing the state of being responsible for something, " +
  "used here only because it is long enough to wrap several times and show " +
  "whether the row truncates, overflows, or pushes the layout sideways";

const PRESETS: Record<string, Preset> = {
  main: { label: "Main", group: "Screens" },
  preview: { label: "Preview open", group: "Screens", apply: () => (ui.preview = true) },
  merge: {
    label: "Merge",
    group: "Screens",
    otherTabs: true,
    apply: () => {
      ui.screen = "merge";
      ui.mergeSets = [
        {
          id: "current",
          tabId: 0,
          title: "German Basics",
          cards: 42,
          cardData: makeCards(42),
          checked: true,
          current: true,
        },
        {
          id: "other",
          tabId: 2,
          title: "French Basics",
          cards: 18,
          cardData: makeCards(18),
          checked: false,
          current: false,
        },
      ];
    },
  },
  mergeDedupOff: {
    label: "Merge, dedup off",
    group: "Screens",
    otherTabs: true,
    apply: () => {
      ui.screen = "merge";
      ui.dedupEnabled = false;
      ui.mergeSets = [
        {
          id: "current",
          tabId: 0,
          title: "German Basics",
          cards: 42,
          cardData: makeCards(42),
          checked: true,
          current: true,
        },
      ];
    },
  },
  export: { label: "Export", group: "Screens", apply: () => (ui.screen = "export") },
  privacy: {
    label: "Privacy",
    group: "Screens",
    apply: () => {
      ui.screen = "privacy";
      ui.analytics = true;
    },
  },
  privacyOff: {
    label: "Privacy, opted out",
    group: "Screens",
    apply: () => {
      ui.screen = "privacy";
      ui.analytics = false;
    },
  },

  anki: { label: "Anki", group: "Anki", apply: () => (ui.screen = "anki") },
  ankiPaceOff: {
    label: "Pace off",
    group: "Anki",
    apply: () => {
      ui.screen = "anki";
      anki.pace = false;
    },
  },
  ankiBusy: {
    label: "Downloading media",
    group: "Anki",
    apply: () => {
      ui.screen = "anki";
      anki.generating = true;
      anki.progressPhase = "download";
      anki.progressDone = 7;
      anki.progressTotal = 24;
    },
  },
  ankiBuild: {
    label: "Building deck",
    group: "Anki",
    apply: () => {
      ui.screen = "anki";
      anki.generating = true;
      anki.progressPhase = "build";
    },
  },
  ankiFailed: {
    label: "Media failed",
    group: "Anki",
    apply: () => {
      ui.screen = "anki";
      anki.failedUrls = [
        "https://quizlet.com/tts/v1/en/abc123.mp3",
        "https://quizlet.com/tts/v1/de/def456.mp3",
      ];
    },
  },

  knowt: { label: "Form", group: "Knowt", apply: () => (ui.screen = "knowt") },
  knowtAuth: {
    label: "Sign-in needed",
    group: "Knowt",
    apply: () => {
      ui.screen = "knowt";
      knowt.step = "needsAuth";
    },
  },
  knowtImporting: {
    label: "Importing",
    group: "Knowt",
    apply: () => {
      ui.screen = "knowt";
      knowt.step = "importing";
    },
  },
  knowtDone: {
    label: "Success",
    group: "Knowt",
    apply: () => {
      ui.screen = "knowt";
      knowt.step = "success";
    },
  },
  knowtError: {
    label: "Error",
    group: "Knowt",
    apply: () => {
      ui.screen = "knowt";
      knowt.step = "error";
      knowt.error = "Knowt rejected the set.";
    },
  },

  // The shapes that break layouts. AGENTS.md names these by name, and they are
  // the reason this preview exists rather than a screenshot of the happy path.
  oneCard: { label: "1 card", group: "Degenerate", cards: 1, apply: () => (ui.preview = true) },
  zeroCards: { label: "0 cards", group: "Degenerate", cards: 0 },
  manyCards: {
    label: "60 cards",
    group: "Degenerate",
    cards: 60,
    apply: () => (ui.preview = true),
  },
  longDefinition: {
    label: "Long definition",
    group: "Degenerate",
    cardData: [{ term: "die Verantwortung", definition: LONG_DEFINITION }],
    apply: () => (ui.preview = true),
  },
  noTitle: {
    label: "No set title",
    group: "Degenerate",
    title: "",
    apply: () => (ui.screen = "knowt"),
  },
  sameTermAndDef: {
    label: "Term = definition",
    group: "Degenerate",
    cardData: [{ term: "Regen", definition: "Regen" }],
    apply: () => (ui.preview = true),
  },
  empty: { label: "Not a Quizlet tab", group: "Degenerate", notQuizlet: true },
};

const target = document.getElementById("popup") as HTMLElement;
const bar = document.getElementById("states") as HTMLElement;
let app: Record<string, unknown> | null = null;

async function show(key: string): Promise<void> {
  const preset = PRESETS[key] ?? PRESETS.main;
  if (!preset) return;

  if (app) await unmount(app);
  installChromeStub({
    cards: preset.cards ?? 42,
    otherTabs: preset.otherTabs ?? false,
    notQuizlet: preset.notQuizlet ?? false,
    cardData: preset.cardData,
    title: preset.title,
  });

  // Reset anything a previous preset left behind, so presets do not bleed.
  ui.screen = "loading" as Screen;
  ui.preview = false;
  ui.mergeSets = [];
  ui.dedupEnabled = true;
  ui.analytics = true;
  anki.generating = false;
  anki.pace = true;
  anki.failedUrls = [];
  anki.failedCopied = false;
  anki.error = "";
  anki.progressPhase = "";
  pdf.busy = "";
  pdf.error = "";
  pdf.failedUrls = [];
  pdf.failedCopied = false;
  knowt.step = "form";
  knowt.error = "";

  app = mount(App, { target }) as Record<string, unknown>;
  await boot();
  preset.apply?.();

  for (const button of bar.querySelectorAll("button")) {
    button.dataset.active = String(button.dataset.key === key);
  }
  location.hash = key;
}

// A grouped sidebar, not a flat row: a wrapped bar of this many buttons stops
// being scannable, and a sidebar spends horizontal space, which this page has,
// rather than the vertical space the 600px frame needs.
const groups = new Map<string, [string, Preset][]>();
for (const entry of Object.entries(PRESETS)) {
  const list = groups.get(entry[1].group) ?? [];
  list.push(entry);
  groups.set(entry[1].group, list);
}

for (const [name, entries] of groups) {
  const heading = document.createElement("h2");
  heading.textContent = name;
  bar.appendChild(heading);
  for (const [key, preset] of entries) {
    const button = document.createElement("button");
    button.textContent = preset.label;
    button.dataset.key = key;
    button.addEventListener("click", () => void show(key));
    bar.appendChild(button);
  }
}

void show(location.hash.slice(1) || "main");
