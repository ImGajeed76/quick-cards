// Background service worker for QuickCards
// Handles all file downloads and PDF generation.
// Downloads MUST happen here. Blob URLs created in the popup crash the browser
// because the popup's lifecycle is too short / unstable for chrome.downloads;
// data: URLs (the previous workaround) are blocked by Firefox's downloads API.
// Blob URLs created here in the background page work in both Chrome and Firefox.

import { generateFlashcardsPDF } from "@qcards/core/pdf-flashcards";
import { generateListPDF } from "@qcards/core/pdf-list";
import { buildAnkiPackage } from "@qcards/core/anki";
import { sanitizeFilename, downloadPdfImages } from "@qcards/core";
import { downloadMedia } from "../lib/anki-media";
import * as templates from "../lib/anki-templates";
import { importToKnowt } from "../lib/knowt-api";
import { hasDataCollectionConsent } from "../lib/firefox-consent";
import type { FlashcardSet } from "../lib/types";
import { getCachedSet, putCachedSet, type CachedSet } from "../lib/cache";
import { bytesToBase64 } from "../lib/media-codec";
import { fetchSetWithCache, type SetCache } from "../lib/quizlet-fetch";
import { cleanupStaleMediaCorsRules } from "../lib/tab-media";
import initSqlJs, { type SqlJsStatic } from "sql.js";

void cleanupStaleMediaCorsRules();

const localSetCache: SetCache = {
  get: getCachedSet,
  put: putCachedSet,
};

// ── Message handler ─────────────────────────────────────

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function isDownloadCanceled(err: unknown): boolean {
  return errorMessage(err).toLowerCase().includes("cancel");
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.action === "generatePDF") {
    handlePDFGeneration(message.type, message.set)
      .then(({ failedUrls, canceled }) => sendResponse({ ok: true, failedUrls, canceled }))
      .catch((err) => sendResponse({ ok: false, error: errorMessage(err) }));
    return true; // keep channel open for async response
  }

  if (message.action === "downloadFile") {
    handleFileDownload(message.content, message.filename, message.mimeType)
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: errorMessage(err) }));
    return true;
  }

  if (message.action === "openExportView") {
    // Set flag so popup opens directly on the export screen, then open it.
    chrome.storage.local.set({ openExportView: true });
    chrome.action.openPopup().catch(() => {
      // openPopup() may not be available in all Chrome versions (< 127).
      // The flag is still set, so next manual popup open will go to export.
    });
    return false;
  }

  if (message.action === "generateAnki") {
    handleAnkiGeneration(message.set, message.days, message.withPreset !== false)
      .then(({ failedUrls, canceled }) => sendResponse({ ok: true, failedUrls, canceled }))
      .catch((err) => sendResponse({ ok: false, error: errorMessage(err) }));
    return true;
  }

  if (message.action === "importToKnowt") {
    hasDataCollectionConsent("websiteContent")
      .then((allowed) => {
        if (!allowed) {
          sendResponse({
            ok: false,
            error: "Firefox needs permission to send your cards to Knowt.",
          });
          return;
        }
        return importToKnowt(message.set).then((res) => sendResponse(res));
      })
      .catch((err) => sendResponse({ ok: false, error: errorMessage(err) }));
    return true;
  }

  if (message.action === "fetchSet") {
    const setId: string = message.setId;
    fetchSetWithCache(setId, localSetCache)
      .then((set) => {
        if (set) sendResponse({ ok: true, set });
        else sendResponse({ ok: false, error: "set not found" });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: errorMessage(err) });
      });
    return true;
  }

  if (message.action === "getCachedSet") {
    const setId = typeof message.setId === "string" ? message.setId : "";
    if (!setId) {
      sendResponse({ ok: true, entry: null });
      return false;
    }
    getCachedSet(setId)
      .then((entry) => sendResponse({ ok: true, entry: entry ?? null }))
      .catch(() => sendResponse({ ok: true, entry: null }));
    return true;
  }

  if (message.action === "putCachedSet") {
    const entry = message.entry as Partial<CachedSet> | undefined;
    if (
      !entry ||
      typeof entry.setId !== "string" ||
      typeof entry.lastModified !== "number" ||
      !Array.isArray(entry.data?.cards)
    ) {
      sendResponse({ ok: false });
      return false;
    }
    putCachedSet(entry as CachedSet)
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }
});

// ── File download (TXT, CSV, JSON) ──────────────────────

async function handleFileDownload(
  content: string,
  filename: string,
  mimeType: string,
): Promise<void> {
  await downloadBlob(new Blob([content], { type: mimeType }), filename);
}

// ── PDF generation + download ───────────────────────────

async function handlePDFGeneration(
  type: "list" | "cards",
  set: FlashcardSet,
): Promise<{ failedUrls: string[]; canceled: boolean }> {
  // Same downloader the Anki export uses, so a set exported twice reads its
  // images from the IndexedDB cache the second time.
  const { images, failedUrls } = await downloadPdfImages(set, downloadMedia);
  const renderFailed: string[] = [];
  const onImageError = (url: string): void => {
    renderFailed.push(url);
  };

  const doc =
    type === "list"
      ? generateListPDF(set, { images, onImageError })
      : generateFlashcardsPDF(set, { images, onImageError });
  const filename =
    type === "list"
      ? `${set.title || "vocabulary"}-list.pdf`
      : `${set.title || "flashcards"}-cards.pdf`;

  const outcome = await downloadBlob(doc.output("blob"), filename);
  return {
    failedUrls: [...new Set([...failedUrls, ...renderFailed])],
    canceled: outcome === "canceled",
  };
}

// ── Anki export ─────────────────────────────────────────

// sql.js is lazy-loaded on first Anki export and cached for subsequent calls.
let sqlPromise: Promise<SqlJsStatic> | null = null;
function getSQL(): Promise<SqlJsStatic> {
  if (!sqlPromise) {
    sqlPromise = initSqlJs({
      locateFile: (file: string) => chrome.runtime.getURL(file),
    });
  }
  return sqlPromise;
}

async function handleAnkiGeneration(
  set: FlashcardSet,
  days: number,
  withPreset: boolean,
): Promise<{ failedUrls: string[]; canceled: boolean }> {
  const SQL = await getSQL();
  const { bytes, failedUrls } = await buildAnkiPackage({
    set,
    days,
    SQL,
    withPreset,
    templates,
    downloadMedia,
    onProgress: (progress) => {
      // Best-effort broadcast to whichever popup window is open. Fails
      // silently when the popup is closed (no listener) — the caller still
      // gets the eventual ok/error via sendResponse.
      chrome.runtime.sendMessage({ action: "ankiProgress", progress }).catch(() => {});
    },
  });

  const title = set.title || "flashcards";
  const blob = new Blob([new Uint8Array(bytes)], { type: "application/octet-stream" });
  const outcome = await downloadBlob(blob, `${title}.apkg`);
  return { failedUrls, canceled: outcome === "canceled" };
}

// ── Helpers ─────────────────────────────────────────────

// Chrome MV3 service workers don't expose URL.createObjectURL but accept data:
// URLs in chrome.downloads. Firefox event pages have createObjectURL but block
// data: URLs. Branch per environment to keep both happy.
const SUPPORTS_BLOB_URL = typeof URL !== "undefined" && typeof URL.createObjectURL === "function";

async function downloadBlob(blob: Blob, filename: string): Promise<"ok" | "canceled"> {
  const safeName = sanitizeFilename(filename);

  if (!SUPPORTS_BLOB_URL) {
    const buf = await blob.arrayBuffer();
    const dataUrl = bytesToDataUrl(new Uint8Array(buf), blob.type || "application/octet-stream");
    try {
      await chrome.downloads.download({ url: dataUrl, filename: safeName, saveAs: true });
      return "ok";
    } catch (err) {
      if (isDownloadCanceled(err)) return "canceled";
      throw err;
    }
  }

  const url = URL.createObjectURL(blob);
  let downloadId: number | undefined;
  try {
    downloadId = await chrome.downloads.download({ url, filename: safeName, saveAs: true });
  } catch (err) {
    URL.revokeObjectURL(url);
    if (isDownloadCanceled(err)) return "canceled";
    throw err;
  }

  // Revoke the blob URL once the download is no longer reading from it. We
  // listen for completion/failure and fall back to a 5-minute timeout so a
  // missed event cannot leak the underlying bytes indefinitely.
  const onChanged = (delta: chrome.downloads.DownloadDelta): void => {
    if (delta.id !== downloadId) return;
    const next = delta.state?.current;
    if (next === "complete" || next === "interrupted") {
      URL.revokeObjectURL(url);
      chrome.downloads.onChanged.removeListener(onChanged);
    }
  };
  chrome.downloads.onChanged.addListener(onChanged);
  setTimeout(
    () => {
      URL.revokeObjectURL(url);
      chrome.downloads.onChanged.removeListener(onChanged);
    },
    5 * 60 * 1000,
  );
  return "ok";
}

function bytesToDataUrl(bytes: Uint8Array, mimeType: string): string {
  return `data:${mimeType};base64,${bytesToBase64(bytes)}`;
}
