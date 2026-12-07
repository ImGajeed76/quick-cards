import {
  BlockedEgressError,
  DEFAULT_MEDIA_BUDGET,
  downloadWithPool,
  fetchSetMedia,
  readResponseBytes,
} from "@qcards/core";
import { allowedMediaHosts } from "$lib/allowed-media-hosts";
import type { DownloadProgress, DownloadResult, MediaBudget, MediaEntry } from "@qcards/core";

export type { DownloadProgress, DownloadResult };

/**
 * The website's media downloader: no session, and off-allowlist hosts load only
 * if the user has agreed to them. The pool around it is shared.
 */
export async function downloadMedia(
  entries: MediaEntry[],
  onProgress?: (progress: DownloadProgress) => void,
  budget: MediaBudget = DEFAULT_MEDIA_BUDGET,
): Promise<DownloadResult> {
  // Collected here rather than in the pool: a refused host is a decision the
  // user can act on, unlike a network error, which they can only be told about.
  const blocked = new Set<string>();
  const blockedUrls = new Set<string>();

  const maxFileBytes = budget.maxFileBytes ?? DEFAULT_MEDIA_BUDGET.maxFileBytes;

  const fetchOne = async (url: string): Promise<Uint8Array | null> => {
    try {
      const res = await fetchSetMedia(url, {
        provenance: "share-link",
        userAllowedHosts: allowedMediaHosts(),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) return null;
      return await readResponseBytes(res, maxFileBytes);
    } catch (err) {
      if (err instanceof BlockedEgressError && err.allowable) {
        blocked.add(err.host);
        blockedUrls.add(url);
      }
      // Network errors, CORS rejections, non-allowable schemes/hosts, oversized
      // responses, and aborted requests: all treated as skipped/failed downloads.
      return null;
    }
  };

  const { files, failedUrls } = await downloadWithPool(entries, fetchOne, onProgress, 6, budget);
  return {
    files,
    // A refused host is not a failed download: the request was never made. The
    // pool cannot tell the two apart, so the subtraction happens here, where it
    // can. Leaving it in both lists gives the user two toasts at once that
    // prescribe different actions for one cause.
    failedUrls: failedUrls.filter((url) => !blockedUrls.has(url)),
    blockedHosts: [...blocked],
  };
}
