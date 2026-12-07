import {
  formatCards,
  toCsv,
  resolveTermSep,
  resolveCardSep,
  buildFailedMediaLog,
} from "@qcards/core";
import {
  track,
  bucketDays,
  bucketSets,
  isAnalyticsEnabled,
  setAnalyticsEnabled,
} from "../../lib/analytics";
import { requestDataCollectionConsent } from "../../lib/firefox-consent";
import type { Flashcard, FlashcardSet } from "../../lib/types";
import { dedupCards } from "./dedup";
import { anki, knowt, pdf, ui, type MergeSetEntry } from "./state.svelte";

/** The given set as the user's separator choices render it. */
function formatted(set: FlashcardSet | null): string {
  if (!set) return "";
  return formatCards(set, resolveTermSep(ui.termSep), resolveCardSep(ui.cardSep));
}

/**
 * A plain deep copy, free of the Proxies `$state` wraps objects in. Firefox's
 * runtime.sendMessage refuses to structured-clone a Proxy, so every set that
 * crosses the popup/background boundary has to go through this first.
 */
function plainSet(set: FlashcardSet): FlashcardSet {
  return JSON.parse(JSON.stringify(set)) as FlashcardSet;
}

/** Blob URLs crash the popup, so the background worker performs downloads. */
function downloadFile(content: string, filename: string, mimeType: string): void {
  chrome.runtime.sendMessage({ action: "downloadFile", content, filename, mimeType });
}

function baseName(): string {
  return ui.exportSet?.title || "flashcards";
}

function resetPdfStatus(): void {
  pdf.error = "";
  pdf.failedUrls = [];
  pdf.failedCopied = false;
}

export function saveSeparators(): void {
  try {
    chrome.storage.sync.set({ termSeparator: ui.termSep, cardSeparator: ui.cardSep });
  } catch {
    // Not in an extension context (the dev preview). Nothing to persist to.
  }
}

/** Restore the separator and pacing choices saved by a previous session. */
export async function loadSettings(): Promise<void> {
  try {
    const saved = (await chrome.storage.sync.get({
      termSeparator: ui.termSep,
      cardSeparator: ui.cardSep,
      ankiPace: anki.pace,
    })) as { termSeparator: string; cardSeparator: string; ankiPace: boolean };
    ui.termSep = saved.termSeparator;
    ui.cardSep = saved.cardSeparator;
    anki.pace = saved.ankiPace;
  } catch {
    // Not in an extension context (the dev preview). Defaults stand.
  }
  // Read through the analytics module rather than the same storage key twice,
  // so the toggle and the thing it gates cannot disagree.
  ui.analytics = await isAnalyticsEnabled();
}

export function openPrivacy(): void {
  ui.screen = "privacy";
}

let analyticsSaveSeq = 0;

export async function saveAnalytics(): Promise<void> {
  const seq = ++analyticsSaveSeq;
  const effective = await setAnalyticsEnabled(ui.analytics);
  if (seq === analyticsSaveSeq) ui.analytics = effective;
}

export function openExport(): void {
  ui.exportSet = ui.originalSet;
  ui.exportSource = "main";
  resetPdfStatus();
  ui.screen = "export";
}

export function closeExport(): void {
  resetPdfStatus();
  ui.screen = ui.exportSource === "merge" ? "merge" : "main";
}

async function copyText(flag: "copied" | "exportCopied", set: FlashcardSet | null): Promise<void> {
  if (ui[flag] || !set) return;
  await navigator.clipboard.writeText(formatted(set));
  track("Export", { format: "copy" });
  ui[flag] = true;
  setTimeout(() => (ui[flag] = false), 1500);
}

// Main copies what Main shows. Those differ after a merge: the export set holds
// the merged cards while Main still lists the current tab's.
export const copyFromMain = (): Promise<void> => copyText("copied", ui.originalSet);
export const copyFromExport = (): Promise<void> => copyText("exportCopied", ui.exportSet);

export async function download(
  kind: "txt" | "csv" | "json" | "pdf-list" | "pdf-cards",
): Promise<void> {
  const set = ui.exportSet;
  if (!set) return;

  if (kind === "txt") {
    downloadFile(formatted(set), `${baseName()}.txt`, "text/plain");
    track("Export", { format: kind });
    return;
  }
  if (kind === "csv") {
    downloadFile(toCsv(set), `${baseName()}.csv`, "text/csv");
    track("Export", { format: kind });
    return;
  }
  if (kind === "json") {
    downloadFile(JSON.stringify(set, null, 2), `${baseName()}.json`, "application/json");
    track("Export", { format: kind });
    return;
  }

  if (pdf.busy) return;
  pdf.busy = kind;
  resetPdfStatus();

  try {
    const res = (await chrome.runtime.sendMessage({
      action: "generatePDF",
      type: kind === "pdf-list" ? "list" : "cards",
      set: plainSet(set),
    })) as { ok?: boolean; canceled?: boolean; error?: string; failedUrls?: string[] } | undefined;

    if (res?.ok) {
      if (!res.canceled) {
        track("Export", { format: kind });
        pdf.failedUrls = Array.isArray(res.failedUrls) ? res.failedUrls : [];
      }
    } else {
      pdf.error = res?.error || "Could not generate PDF.";
    }
  } catch (err) {
    pdf.error = err instanceof Error ? err.message : String(err);
  } finally {
    pdf.busy = "";
  }
}

export function saveAnkiPace(): void {
  try {
    chrome.storage.sync.set({ ankiPace: anki.pace });
  } catch {
    // Not in an extension context (the dev preview).
  }
}

export function openAnki(): void {
  anki.error = "";
  ui.screen = "anki";
}

/**
 * Leaving the Anki screen also clears the failure banner, which replaces the
 * Download button. Without this a run with failed media leaves the screen with
 * no way to retry short of reopening the popup.
 */
export function closeAnki(): void {
  ui.screen = "export";
  anki.failedUrls = [];
  anki.failedCopied = false;
  anki.error = "";
}

export async function downloadAnki(): Promise<void> {
  if (!ui.exportSet || anki.generating) return;
  const withPreset = anki.pace;

  anki.generating = true;
  anki.progressPhase = "";
  anki.progressDone = 0;
  anki.progressTotal = 0;
  // Clear failure state from a previous run so the plain Download button is
  // showing while this one is in flight.
  anki.failedUrls = [];
  anki.failedCopied = false;
  anki.error = "";

  try {
    const res = (await chrome.runtime.sendMessage({
      action: "generateAnki",
      set: plainSet(ui.exportSet),
      days: anki.days,
      withPreset,
    })) as { ok?: boolean; canceled?: boolean; error?: string; failedUrls?: string[] } | undefined;

    if (res?.ok) {
      if (!res.canceled) {
        track("Export", { format: withPreset ? "anki" : "anki-no-preset" });
        if (withPreset) track("Anki days", { range: bucketDays(anki.days) });
        anki.failedUrls = Array.isArray(res.failedUrls) ? res.failedUrls : [];
      }
    } else {
      anki.error = res?.error || "Could not generate Anki deck.";
      console.error("[QuickCards] Anki generation failed:", res?.error);
    }
  } catch (err) {
    anki.error = err instanceof Error ? err.message : String(err);
    console.error("[QuickCards] Anki generation error:", err);
  } finally {
    anki.generating = false;
    anki.progressPhase = "";
    anki.progressDone = 0;
    anki.progressTotal = 0;
  }
}

async function copyMediaLog(urls: string[], setCopied: (value: boolean) => void): Promise<void> {
  if (urls.length === 0) return;
  const setTitle = ui.exportSet?.title || ui.originalSet?.title || "Untitled set";
  let version = "unknown";
  try {
    version = chrome.runtime.getManifest().version;
  } catch {
    // Not in an extension context (the dev preview).
  }
  const log = buildFailedMediaLog({
    setTitle,
    source: `extension v${version}`,
    urls,
    generatedAt: new Date(),
  });

  try {
    await navigator.clipboard.writeText(log);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  } catch (err) {
    // Clipboard access can be refused (permissions, or no secure context).
    // Leave the button in its un-copied state rather than claim success.
    console.error("[QuickCards] copyFailedLog failed:", err);
  }
}

export async function copyFailedLog(): Promise<void> {
  if (anki.failedCopied) return;
  await copyMediaLog(anki.failedUrls, (v) => (anki.failedCopied = v));
}

export async function copyPdfFailedLog(): Promise<void> {
  if (pdf.failedCopied) return;
  await copyMediaLog(pdf.failedUrls, (v) => (pdf.failedCopied = v));
}

export function openKnowt(): void {
  if (!ui.exportSet) return;
  knowt.title = ui.exportSet.title || "";
  knowt.description = ui.exportSet.description || "";
  knowt.error = "";
  knowt.createdUrl = "";
  knowt.failedImages = 0;
  knowt.step = "form";
  ui.screen = "knowt";
}

export async function runKnowtImport(): Promise<void> {
  if (!ui.exportSet || knowt.importing) return;
  const title = knowt.title.trim();
  if (!title) return;

  // Ask Firefox for `websiteContent` consent while the click is still the
  // active user gesture. Fails closed if refused or errored.
  if (!(await requestDataCollectionConsent("websiteContent"))) {
    knowt.error = "Firefox needs permission to send your cards to Knowt.";
    knowt.step = "error";
    return;
  }

  knowt.importing = true;
  knowt.failedImages = 0;
  knowt.step = "importing";

  try {
    const res = (await chrome.runtime.sendMessage({
      action: "importToKnowt",
      set: plainSet({
        ...ui.exportSet,
        title,
        description: knowt.description.trim(),
      }),
    })) as
      | { ok?: boolean; url?: string; failedImages?: number; needsAuth?: boolean; error?: string }
      | undefined;

    if (res?.ok) {
      knowt.createdUrl = res.url ?? "";
      knowt.failedImages = typeof res.failedImages === "number" ? res.failedImages : 0;
      knowt.step = "success";
      track("Export", { format: "knowt" });
      track("Knowt import result", { outcome: "success" });
    } else if (res?.needsAuth) {
      knowt.step = "needsAuth";
      track("Knowt import result", { outcome: "needsAuth" });
    } else {
      knowt.error = res?.error || "Something went wrong.";
      knowt.step = "error";
      track("Knowt import result", { outcome: "error" });
    }
  } catch (err) {
    knowt.error = err instanceof Error ? err.message : String(err);
    knowt.step = "error";
    track("Knowt import result", { outcome: "error" });
  } finally {
    knowt.importing = false;
  }
}

export function openKnowtLogin(): void {
  chrome.tabs.create({ url: "https://knowt.com/login" });
}

export function openKnowtSet(): void {
  if (knowt.createdUrl) chrome.tabs.create({ url: knowt.createdUrl });
}

/** Done means done: the set is on Knowt and there is nothing left to do here. */
export function closePopup(): void {
  window.close();
}

export function knowtTryAgain(): void {
  knowt.step = "form";
  knowt.error = "";
}

export function openMerge(): void {
  ui.mergeSets = [
    {
      id: "current",
      tabId: 0,
      title: ui.originalSet?.title || "Current set",
      cards: ui.originalSet?.cards.length ?? 0,
      cardData: ui.originalSet?.cards ?? [],
      checked: true,
      current: true,
    },
    ...ui.otherSets.map((s) => ({ ...s, checked: false })),
  ];
  ui.screen = "merge";
}

export function mergeAndExport(): void {
  const selected = ui.mergeSets.filter((s: MergeSetEntry) => s.checked);
  if (selected.length < 2) return;

  const allCards: Flashcard[] = [];
  const titles: string[] = [];
  for (const entry of selected) {
    allCards.push(...entry.cardData);
    titles.push(entry.title);
  }
  if (allCards.length === 0) return;

  const cards = ui.dedupEnabled ? dedupCards(allCards) : allCards;

  ui.exportSet = plainSet({
    title: titles.join(" + "),
    description: `Merged from ${titles.length} sets`,
    cards,
  });

  resetPdfStatus();
  ui.exportSource = "merge";
  ui.screen = "export";
  track("Merge", { sets: bucketSets(selected.length), dedup: ui.dedupEnabled });
}
