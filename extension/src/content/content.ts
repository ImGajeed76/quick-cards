import type { FlashcardSet } from "../lib/types";
import type { CachedSet } from "../lib/cache";
import {
  DEFAULT_MEDIA_BUDGET,
  fetchSetMedia,
  formatCards,
  plural,
  readResponseBytes,
  resolveCardSep,
  resolveTermSep,
} from "@qcards/core";
import { bytesToBase64, isQuizletMediaUrl } from "../lib/media-codec";
import { fetchSetWithCache, type SetCache } from "../lib/quizlet-fetch";
import { parseNextDataSet, setIdFromQuizletPath } from "../lib/quizlet-parse";

// ── Quizlet page detection ──────────────────────────────

function getSetIdFromUrl(): string | null {
  return setIdFromQuizletPath(window.location.pathname);
}

// ── Data loading ────────────────────────────────────────

let cachedSetId: string | null = null;
let dataPromise: Promise<FlashcardSet | null> | null = null;

/**
 * Extension-origin IndexedDB cache proxied through the background worker.
 * API fetches stay here in the content script so they run same-origin with
 * the Quizlet tab (and its Cloudflare cookies), while cached sets stay off
 * quizlet.com's storage.
 */
const backgroundSetCache: SetCache = {
  async get(setId: string): Promise<CachedSet | undefined> {
    try {
      const res = (await chrome.runtime.sendMessage({ action: "getCachedSet", setId })) as
        { ok?: boolean; entry?: CachedSet | null } | undefined;
      return res?.ok && res.entry ? res.entry : undefined;
    } catch {
      return undefined;
    }
  },
  async put(entry: CachedSet): Promise<void> {
    try {
      await chrome.runtime.sendMessage({ action: "putCachedSet", entry });
    } catch {
      // Cache writes are best-effort; export still succeeds without persistence.
    }
  },
};

function scrapeNextData(setId: string): FlashcardSet | null {
  const raw = document.getElementById("__NEXT_DATA__")?.textContent;
  return raw ? parseNextDataSet(raw, setId) : null;
}

async function loadSet(setId: string): Promise<FlashcardSet | null> {
  const fromApi = await fetchSetWithCache(setId, backgroundSetCache);
  if (fromApi && fromApi.cards.length > 0) return fromApi;
  return scrapeNextData(setId);
}

function getData(setId: string | null = getSetIdFromUrl()): Promise<FlashcardSet | null> {
  if (!setId) return Promise.resolve(null);
  if (cachedSetId !== setId || !dataPromise) {
    cachedSetId = setId;
    const pending = loadSet(setId).then(
      (result) => {
        if (!result && dataPromise === pending) {
          cachedSetId = null;
          dataPromise = null;
        }
        return result;
      },
      () => {
        if (dataPromise === pending) {
          cachedSetId = null;
          dataPromise = null;
        }
        return null;
      },
    );
    dataPromise = pending;
  }
  return dataPromise;
}

async function fetchQuizletMediaInTab(
  url: string,
  rawMaxFileBytes: unknown,
): Promise<string | null> {
  if (!isQuizletMediaUrl(url)) return null;
  const maxFileBytes =
    typeof rawMaxFileBytes === "number" && Number.isFinite(rawMaxFileBytes) && rawMaxFileBytes > 0
      ? Math.min(Math.floor(rawMaxFileBytes), DEFAULT_MEDIA_BUDGET.maxFileBytes)
      : DEFAULT_MEDIA_BUDGET.maxFileBytes;

  try {
    const res = await fetchSetMedia(url, {
      provenance: "quizlet-page",
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return null;
    const contentType = res.headers.get("content-type")?.toLowerCase() ?? "";
    if (contentType.startsWith("text/html")) return null;
    const bytes = await readResponseBytes(res, maxFileBytes);
    if (!bytes) return null;
    return bytesToBase64(bytes);
  } catch {
    return null;
  }
}

// ── Message listener (for popup and background) ─────────

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.action === "getCards") {
    const setId = getSetIdFromUrl();
    getData(setId)
      .then((data) => {
        if (data) {
          sendResponse({ ...data, setId });
        } else {
          sendResponse({ cards: [], setId });
        }
      })
      .catch(() => {
        sendResponse({ cards: [], setId });
      });
    return true;
  }

  if (message.action === "fetchMedia") {
    const url = typeof message.url === "string" ? message.url : "";
    fetchQuizletMediaInTab(url, message.maxFileBytes)
      .then((base64) => {
        if (base64 !== null) {
          sendResponse({ ok: true, base64 });
        } else {
          sendResponse({ ok: false });
        }
      })
      .catch(() => {
        sendResponse({ ok: false });
      });
    return true;
  }

  return false;
});

// ── Theme tokens (inline, since Tailwind isn't available on Quizlet) ─

const T = {
  card: "oklch(0.21 0.006 285.885)",
  foreground: "oklch(0.985 0 0)",
  muted: "oklch(0.705 0.015 286.067)",
  border: "oklch(1 0 0 / 10%)",
  primary: "oklch(0.541 0.281 293.009)",
  primaryForeground: "oklch(0.969 0.016 293.756)",
  primaryMuted: "oklch(0.541 0.281 293.009 / 0.2)",
  primaryHover: "oklch(0.541 0.281 293.009 / 0.9)",
  accent: "oklch(0.274 0.006 286.033)",
};

// Lucide "ellipsis" icon (inline SVG — can't use createIcons in content script)
const ELLIPSIS_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg>`;

// ── Floating banner (auto-inject on set pages) ──────────

function injectBanner(data: FlashcardSet): void {
  if (document.getElementById("quickcards-banner")) return;
  const cardCount = data.cards.length;

  const banner = document.createElement("div");
  banner.id = "quickcards-banner";
  banner.setAttribute(
    "style",
    `
    position: fixed;
    bottom: 24px;
    right: 24px;
    z-index: 999999;
    display: inline-flex;
    align-items: center;
    gap: 12px;
    padding: 8px 16px;
    border-radius: 8px;
    border: 1px solid ${T.border};
    background: ${T.card};
    color: ${T.foreground};
    box-shadow: 0 4px 12px rgba(0,0,0,0.3);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    font-size: 14px;
    opacity: 0;
    transform: translateY(8px);
    transition: opacity 0.3s ease, transform 0.3s ease;
  `,
  );

  banner.innerHTML = `
    <span style="color: ${T.muted};">
      <strong style="color: ${T.foreground}; font-weight: 600; font-variant-numeric: tabular-nums;">${cardCount}</strong> ${plural(cardCount)}
    </span>
    <div style="width: 1px; height: 16px; background: ${T.border};"></div>
    <button id="quickcards-copy" style="
      display: inline-flex;
      align-items: center;
      justify-content: center;
      height: 32px;
      width: 72px;
      border-radius: 6px;
      border: none;
      background: ${T.primary};
      color: ${T.primaryForeground};
      font-size: 14px;
      font-weight: 500;
      cursor: pointer;
      transition: background 0.2s, color 0.2s;
    ">Copy</button>
    <button id="quickcards-more" style="
      display: inline-flex;
      align-items: center;
      justify-content: center;
      height: 32px;
      width: 32px;
      border-radius: 6px;
      border: none;
      background: transparent;
      color: ${T.muted};
      cursor: pointer;
      transition: background 0.15s, color 0.15s;
    ">${ELLIPSIS_SVG}</button>
  `;

  document.body.appendChild(banner);

  // Animate in
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      banner.style.opacity = "1";
      banner.style.transform = "translateY(0)";
    });
  });

  // ── Copy button ───────────────────────────────────────

  const copyBtn = document.getElementById("quickcards-copy") as HTMLButtonElement;

  copyBtn.addEventListener("mouseenter", () => {
    if (!copyBtn.hasAttribute("disabled")) {
      copyBtn.style.background = T.primaryHover;
    }
  });
  copyBtn.addEventListener("mouseleave", () => {
    if (!copyBtn.hasAttribute("disabled")) {
      copyBtn.style.background = T.primary;
    }
  });

  copyBtn.addEventListener("click", async () => {
    if (copyBtn.hasAttribute("disabled")) return;
    if (!data.cards.length) return;

    // The shared formatter, not a local join: it collapses newlines inside a
    // term or definition, which would otherwise split one card into two records
    // in the pasted text. It also honours the separators saved in the popup.
    let termSep = "Tab";
    let cardSep = "Newline";
    try {
      const saved = (await chrome.storage.sync.get({
        termSeparator: termSep,
        cardSeparator: cardSep,
      })) as { termSeparator: string; cardSeparator: string };
      termSep = saved.termSeparator;
      cardSep = saved.cardSeparator;
    } catch {
      // No storage access. The defaults above are what the popup ships with.
    }
    await navigator.clipboard.writeText(
      formatCards(data, resolveTermSep(termSep), resolveCardSep(cardSep)),
    );

    copyBtn.textContent = "Copied";
    copyBtn.style.background = T.primaryMuted;
    copyBtn.style.color = T.primary;
    copyBtn.setAttribute("disabled", "");

    setTimeout(() => {
      copyBtn.textContent = "Copy";
      copyBtn.style.background = T.primary;
      copyBtn.style.color = T.primaryForeground;
      copyBtn.removeAttribute("disabled");
    }, 1500);
  });

  // ── "..." (more) button ───────────────────────────────

  const moreBtn = document.getElementById("quickcards-more") as HTMLButtonElement;

  moreBtn.addEventListener("mouseenter", () => {
    moreBtn.style.background = T.accent;
    moreBtn.style.color = T.foreground;
  });
  moreBtn.addEventListener("mouseleave", () => {
    moreBtn.style.background = "transparent";
    moreBtn.style.color = T.muted;
  });

  moreBtn.addEventListener("click", () => {
    // Slide banner out
    banner.style.opacity = "0";
    banner.style.transform = "translateY(8px)";
    setTimeout(() => banner.remove(), 300);

    // Tell background to open the popup in export view
    chrome.runtime.sendMessage({ action: "openExportView" });
  });
}

// ── Init ─────────────────────────────────────────────────

const initialSetId = getSetIdFromUrl();
if (initialSetId) {
  getData(initialSetId).then((data) => {
    if (data && data.cards.length > 0) {
      injectBanner(data);
    }
  });
}
