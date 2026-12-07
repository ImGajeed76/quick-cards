import {
  DEFAULT_MEDIA_BUDGET,
  downloadWithPool,
  fetchSetMedia,
  readResponseBytes,
} from "@qcards/core";
import type { DownloadProgress, DownloadResult, MediaBudget, MediaEntry } from "@qcards/core";
import { enforceMediaCap, getCachedMedia, putCachedMedia } from "./cache";
import { quizletMediaHost } from "./media-codec";
import { createTabMediaSession, type TabMediaSession } from "./tab-media";

export type { DownloadProgress, DownloadResult };

/**
 * The extension's media downloader: an IndexedDB cache in front, and the page's
 * own Quizlet session on the wire. The pool around it is shared.
 *
 * Direct service-worker fetches run first so TTS and non-challenged hosts stay
 * fast. When a Quizlet host returns 403 (Cloudflare partitioned-cookie check),
 * the export falls back to an open Quizlet tab for that host.
 */
export async function downloadMedia(
  entries: MediaEntry[],
  onProgress?: (progress: DownloadProgress) => void,
  budget: MediaBudget = DEFAULT_MEDIA_BUDGET,
): Promise<DownloadResult> {
  const maxFileBytes = budget.maxFileBytes ?? DEFAULT_MEDIA_BUDGET.maxFileBytes;
  const tabSession = createTabMediaSession();
  const tabPreferredHosts = new Set<string>();

  let files: Map<string, Uint8Array>;
  let failedUrls: string[];
  try {
    ({ files, failedUrls } = await downloadWithPool(
      entries,
      (url) => fetchOne(url, maxFileBytes, tabSession, tabPreferredHosts),
      onProgress,
      6,
      budget,
    ));
  } finally {
    await tabSession.close();
  }

  // Evict oldest cached media until under cap. One sweep per export, not per
  // file, to keep this off the parallel download path.
  await enforceMediaCap();

  // Never populated here: media comes from the page the user is viewing, so
  // fetchSetMedia does not apply the allowlist to it.
  return { files, failedUrls, blockedHosts: [] };
}

async function fetchOne(
  url: string,
  maxFileBytes: number,
  tabSession: TabMediaSession,
  tabPreferredHosts: Set<string>,
): Promise<Uint8Array | null> {
  const cached = await getCachedMedia(url);
  if (cached) return cached.byteLength <= maxFileBytes ? cached : null;

  const qHost = quizletMediaHost(url);

  // Once a Quizlet host has succeeded via the tab after a 403 during this
  // export, try the Quizlet tab first instead of repeating 403s. If the tab
  // returns null (either because it declined this specific URL or closed
  // mid-export), fall through to a direct SW fetch so reachable files are not
  // stranded. Only demote the host when the tab session itself is unavailable.
  let triedTab = false;
  if (qHost && tabPreferredHosts.has(qHost)) {
    triedTab = true;
    const bytes = await tabSession.fetch(url, maxFileBytes);
    if (bytes) {
      await putCachedMedia(url, bytes);
      return bytes;
    }
    if (tabSession.isUnavailable()) {
      tabPreferredHosts.delete(qHost);
    }
  }

  try {
    const res = await fetchSetMedia(url, {
      provenance: "quizlet-page",
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) {
      const contentType = res.headers.get("content-type")?.toLowerCase() ?? "";
      if (contentType.startsWith("text/html")) return null;
      const bytes = await readResponseBytes(res, maxFileBytes);
      if (!bytes) return null;
      // Cache write happens off the response path; we hand the bytes back
      // immediately. The await keeps the call within the export's progress
      // arithmetic but the write is cheap.
      await putCachedMedia(url, bytes);
      return bytes;
    }

    if (res.status === 403 && qHost && !triedTab && !tabSession.isUnavailable()) {
      const bytes = await tabSession.fetch(url, maxFileBytes);
      if (!bytes) return null;
      tabPreferredHosts.add(qHost);
      await putCachedMedia(url, bytes);
      return bytes;
    }

    return null;
  } catch {
    // Network errors, CORS rejections, aborted requests: all treated as skip.
    // We never retry, since a re-export picks up the same URLs again.
    return null;
  }
}
