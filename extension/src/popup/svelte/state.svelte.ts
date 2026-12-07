import type { Flashcard, FlashcardSet } from "../../lib/types";

export type Screen =
  "loading" | "error" | "main" | "export" | "merge" | "anki" | "knowt" | "privacy";

export interface MergeSetEntry {
  id: string;
  tabId: number;
  title: string;
  cards: number;
  cardData: Flashcard[];
  checked: boolean;
  current: boolean;
}

/**
 * Popup state, shared across screens.
 *
 * One reactive object rather than props threaded through seven screens: the
 * popup is a single short-lived surface where every screen reads the same set.
 */
export const ui = $state({
  screen: "loading" as Screen,
  /** The current tab's set. Never mutated. */
  originalSet: null as FlashcardSet | null,
  /** What export actually writes. May be a merge of several tabs. */
  exportSet: null as FlashcardSet | null,
  /** Which screen opened Export, so Back returns there instead of always
   *  dropping to Main and discarding a merge the user just built. */
  exportSource: "main" as "main" | "merge",
  /** Other Quizlet tabs open right now, offered as merge candidates. */
  otherSets: [] as MergeSetEntry[],
  /** The merge screen's working list: the current set plus otherSets. */
  mergeSets: [] as MergeSetEntry[],
  dedupEnabled: true,
  preview: false,
  copied: false,
  exportCopied: false,
  /** Separator choices, persisted to chrome.storage.sync. Either a preset name
   *  or a custom string the user typed. */
  termSep: "Tab",
  cardSep: "Newline",
  /** Mirrors the stored opt-out for display. `analytics.ts` holds the value
   *  that actually gates sending. */
  analytics: true,
});

/**
 * The Anki export screen. Separate from `ui` because it is a self-contained
 * picker: nothing else reads it.
 *
 * `today` is local midnight so day arithmetic is not skewed by the time of day.
 */
export const anki = $state({
  days: 14,
  today: startOfToday(),
  selected: addDays(startOfToday(), 14),
  viewYear: addDays(startOfToday(), 14).getFullYear(),
  viewMonth: addDays(startOfToday(), 14).getMonth(),
  /** Bundle a deadline-tuned preset. Off means Anki keeps its own defaults. */
  pace: true,
  generating: false,
  progressPhase: "" as "" | "download" | "build",
  progressDone: 0,
  progressTotal: 0,
  /** Media that could not be downloaded. Surfaced rather than hidden. */
  failedUrls: [] as string[],
  failedCopied: false,
  error: "",
});

/** PDF export status on the Export screen. Separate from `ui` like `anki`. */
export const pdf = $state({
  busy: "" as "" | "pdf-list" | "pdf-cards",
  error: "",
  failedUrls: [] as string[],
  failedCopied: false,
});

/** The Knowt import flow. Its own group for the same reason as `anki`. */
export const knowt = $state({
  step: "form" as "form" | "needsAuth" | "importing" | "success" | "error",
  title: "",
  description: "",
  error: "",
  createdUrl: "",
  failedImages: 0,
  importing: false,
});

export function startOfToday(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

export function addDays(from: Date, days: number): Date {
  const d = new Date(from);
  d.setDate(from.getDate() + days);
  return d;
}

export const cardCount = (): number => ui.originalSet?.cards.length ?? 0;
export const exportCount = (): number => ui.exportSet?.cards.length ?? 0;

// Re-exported so the screens keep one import for state and its helpers. The
// implementation is shared: the website and the content script need it too.
export { plural } from "@qcards/core";
