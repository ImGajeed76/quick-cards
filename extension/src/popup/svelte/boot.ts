import type { DownloadProgress } from "@qcards/core";
import { anki, ui, type MergeSetEntry } from "./state.svelte";
import { loadSettings } from "./actions";
import { setIdFromQuizletPath } from "../../lib/quizlet-parse";
import type { FlashcardSet } from "../../lib/types";

let progressListenerAttached = false;

/** Extract a set ID from a Quizlet URL, or null for any non-Quizlet host. */
export function setIdFromUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    if (parsed.hostname !== "quizlet.com" && !parsed.hostname.endsWith(".quizlet.com")) {
      return null;
    }
    return setIdFromQuizletPath(parsed.pathname);
  } catch {
    // Not a parseable URL, so not a set page.
    return null;
  }
}

/**
 * Find the active Quizlet tab, ask the content script for its cards, and fall
 * to the error screen when either step gives nothing back.
 */
export async function boot(): Promise<void> {
  try {
    // Inside the try: a rejection here would otherwise leave the popup on the
    // loading spinner with no way to reach the error screen.
    await loadSettings();

    // Register once so dev preview preset reloads do not accumulate listeners.
    if (!progressListenerAttached) {
      progressListenerAttached = true;
      chrome.runtime.onMessage.addListener((msg: unknown) => {
        const m = msg as { action?: string; progress?: DownloadProgress } | undefined;
        if (m?.action === "ankiProgress" && m.progress) {
          anki.progressPhase = m.progress.phase;
          anki.progressDone = m.progress.done;
          anki.progressTotal = m.progress.total;
        }
      });
    }

    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const activeSetId = tab?.url ? setIdFromUrl(tab.url) : null;
    if (!tab?.url || activeSetId === null) {
      ui.screen = "error";
      return;
    }

    const activeTabId = tab.id as number;
    const response = (await chrome.tabs.sendMessage(activeTabId, {
      action: "getCards",
    })) as (Partial<FlashcardSet> & { setId?: string | null }) | undefined;

    if (
      !response?.cards?.length ||
      response.setId !== activeSetId ||
      !(await tabStillOnSet(activeTabId, activeSetId))
    ) {
      ui.screen = "error";
      return;
    }

    const set: FlashcardSet = {
      title: response.title || "Quizlet Set",
      description: response.description || "",
      cards: response.cards,
      ...(response.wordLang !== undefined ? { wordLang: response.wordLang } : {}),
      ...(response.defLang !== undefined ? { defLang: response.defLang } : {}),
      ...(response.thumbnailUrl !== undefined ? { thumbnailUrl: response.thumbnailUrl } : {}),
    };
    const candidates = await discoverOtherTabs(activeTabId);

    // Opening from the on-page banner means the user already chose to export,
    // so skip Main. Unless other set tabs are open, where Main is the only
    // place the merge option is offered.
    const fromBanner = await consumeBannerFlag();

    // Final check after all awaits (getCards, merge discovery, and storage) so
    // no departed tab is published to UI state.
    const [activeStillLive, ...candidatesStillLive] = await Promise.all([
      tabStillOnSet(activeTabId, activeSetId),
      ...candidates.map((c) => tabStillOnSet(c.tabId, c.id)),
    ]);
    if (!activeStillLive) {
      ui.otherSets = [];
      ui.screen = "error";
      return;
    }

    const liveOthers = candidates.filter((_, idx) => candidatesStillLive[idx]);
    ui.originalSet = set;
    ui.exportSet = set;
    ui.otherSets = liveOthers;
    if (fromBanner && liveOthers.length === 0) {
      ui.exportSource = "main";
      ui.screen = "export";
    } else {
      ui.screen = "main";
    }
  } catch {
    // No content script on the page, or no extension context at all (the dev
    // preview). Either way there is nothing to export.
    ui.screen = "error";
  }
}

/**
 * Whether the popup was opened by the on-page banner's button, clearing the
 * flag so the next manual open behaves normally.
 */
async function consumeBannerFlag(): Promise<boolean> {
  try {
    const flags = await chrome.storage.local.get("openExportView");
    if (!flags.openExportView) return false;
    await chrome.storage.local.remove("openExportView");
    return true;
  } catch {
    // No storage access (the dev preview). Treat as a normal open.
    return false;
  }
}

/** Re-check a tab's live URL after async hops so departed tabs are never offered. */
async function tabStillOnSet(tabId: number, expectedSetId: string): Promise<boolean> {
  try {
    const latest = await chrome.tabs.get(tabId);
    return Boolean(latest?.url && setIdFromUrl(latest.url) === expectedSetId);
  } catch {
    // Tab was closed or is no longer inspectable.
    return false;
  }
}

/** Find other open Quizlet set tabs so the merge option can appear. */
async function discoverOtherTabs(currentTabId: number): Promise<MergeSetEntry[]> {
  try {
    const tabs = await chrome.tabs.query({
      url: "*://*.quizlet.com/*",
      currentWindow: true,
    });
    const currentSetId = setIdFromUrl(tabs.find((t) => t.id === currentTabId)?.url ?? "");

    // Prefer live tabs over discarded ones when the same set is open in multiple tabs,
    // so a discarded tab's missing content script does not shadow a live duplicate.
    const orderedTabs = [...tabs].sort(
      (a, b) => Number(Boolean(a.discarded)) - Number(Boolean(b.discarded)),
    );

    const others: MergeSetEntry[] = [];
    // The same set can be open in several tabs. It is one merge candidate, and
    // the merge list is keyed by set ID, which a duplicate key would break.
    const seen = new Set<string>();
    for (const tab of orderedTabs) {
      if (tab.id === currentTabId || !tab.url) continue;
      const setId = setIdFromUrl(tab.url);
      if (!setId || setId === currentSetId || seen.has(setId)) continue;

      // Prefer the tab's content script so the API call runs same-origin with
      // that tab's Cloudflare session; fall back to the background cache/fetch
      // for discarded tabs without a live content script.
      try {
        const tabId = tab.id as number;
        let set: (Partial<FlashcardSet> & { setId?: string | null }) | undefined;
        let skipTab = false;
        try {
          const live = (await chrome.tabs.sendMessage(tabId, {
            action: "getCards",
          })) as (Partial<FlashcardSet> & { setId?: string | null }) | undefined;
          if (live && "setId" in live && live.setId !== setId) {
            // The tab navigated to a different set or non-set page between
            // chrome.tabs.query and sendMessage; do not offer the departed set.
            skipTab = true;
          } else if (live?.setId === setId) {
            set = live;
          }
        } catch {
          // Tab is discarded, has no content script yet, or navigated away.
        }
        if (skipTab) continue;
        if (!set?.cards?.length) {
          if (!(await tabStillOnSet(tabId, setId))) continue;
          const res = (await chrome.runtime.sendMessage({ action: "fetchSet", setId })) as
            { ok?: boolean; set?: FlashcardSet } | undefined;
          if (res?.ok) set = res.set;
        }
        if (set?.cards?.length) {
          if (!(await tabStillOnSet(tabId, setId))) continue;
          seen.add(setId);
          others.push({
            id: setId,
            tabId,
            title: set.title || "Quizlet Set",
            cards: set.cards.length,
            cardData: set.cards,
            checked: false,
            current: false,
          });
        }
      } catch {
        // This tab's set could not be fetched. The others still can.
      }
    }
    return others;
  } catch {
    // tabs API unavailable, or no other set tabs. Merge simply is not offered.
    return [];
  }
}
