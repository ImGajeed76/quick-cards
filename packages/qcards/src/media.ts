import type { MediaEntry } from "./anki-fields";
import { plural } from "./strings";

export interface DownloadProgress {
  /** Phase: "download" while pulling media, "build" while sql.js is packing the .apkg. */
  phase: "download" | "build";
  /** Items completed so far in the current phase. */
  done: number;
  /** Total items in the current phase (0 in `build` phase). */
  total: number;
  /** How many items failed to download (skipped). */
  failed: number;
}

export interface DownloadResult {
  files: Map<string, Uint8Array>;
  /** URLs that failed to download. Empty when everything succeeded. */
  failedUrls: string[];
  /**
   * Hosts refused by the media allowlist, deduped.
   *
   * Kept apart from `failedUrls` because the two need different answers: a
   * network failure is worth a diagnostic log, whereas a refused host is a
   * decision the user can make. Collapsing them would bury the actionable case
   * inside the one that is only informational.
   */
  blockedHosts: string[];
}

export interface MediaBudget {
  /** Maximum bytes accepted for a single file (applies to network and cache hits). */
  maxFileBytes?: number;
  /** Maximum aggregate bytes retained across all files in one export. */
  maxTotalBytes?: number;
}

/** Default media cap for Anki exports (images + audio). */
export const DEFAULT_MEDIA_BUDGET: Required<MediaBudget> = {
  maxFileBytes: 10 * 1024 * 1024,
  maxTotalBytes: 100 * 1024 * 1024,
};

/** Tighter image cap for PDF exports, where bytes are embedded inline in the PDF. */
export const PDF_MEDIA_BUDGET: Required<MediaBudget> = {
  maxFileBytes: 5 * 1024 * 1024,
  maxTotalBytes: 25 * 1024 * 1024,
};

/**
 * How a surface fetches media bytes.
 *
 * This is a parameter rather than an import because the two surfaces fetch
 * differently and legitimately so: the extension downloads from its background
 * worker, which carries the user's Quizlet session and an IndexedDB cache, while
 * the website fetches directly with no session. A failed download is not an
 * error; it is reported through `failedUrls` so the caller can surface a count.
 */
export type MediaDownloader = (
  entries: MediaEntry[],
  onProgress?: (progress: DownloadProgress) => void,
  budget?: MediaBudget,
) => Promise<DownloadResult>;

/** Fetch one file's bytes, or null when it could not be had. Never throws. */
export type MediaFetcher = (url: string) => Promise<Uint8Array | null>;

/**
 * Reads a fetch Response up to `maxBytes`, aborting mid-stream if exceeded so a
 * giant response cannot exhaust worker or tab memory before size checks run.
 */
export async function readResponseBytes(
  res: Response,
  maxBytes: number,
): Promise<Uint8Array | null> {
  const lengthHeader = res.headers.get("content-length");
  if (lengthHeader !== null) {
    const declared = Number(lengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      await res.body?.cancel().catch(() => {});
      return null;
    }
  }

  if (!res.body) {
    const buf = new Uint8Array(await res.arrayBuffer());
    return buf.byteLength > 0 && buf.byteLength <= maxBytes ? buf : null;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  }
  if (total === 0) return null;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * Download every entry with capped concurrency, emitting progress after each
 * completion.
 *
 * The pool is shared; only `fetchOne` differs between surfaces, and that is the
 * part that genuinely does (the extension reads its IndexedDB cache and carries
 * the page's session, the website honours the user's allowed-host list). A
 * failed download is not an error: the .apkg simply references a missing file,
 * which Anki tolerates, so failures are collected and reported rather than
 * thrown.
 *
 * Concurrency is intentionally modest. Six parallel fetches saturate the link
 * without tripping a CDN's rate-limit heuristics.
 */
export async function downloadWithPool(
  entries: MediaEntry[],
  fetchOne: MediaFetcher,
  onProgress?: (progress: DownloadProgress) => void,
  concurrency = 6,
  budget?: MediaBudget,
): Promise<{ files: Map<string, Uint8Array>; failedUrls: string[] }> {
  const files = new Map<string, Uint8Array>();
  const failedUrls: string[] = [];
  const total = entries.length;
  const maxFileBytes = budget?.maxFileBytes;
  const maxTotalBytes = budget?.maxTotalBytes;

  if (total === 0) {
    onProgress?.({ phase: "download", done: 0, total: 0, failed: 0 });
    return { files, failedUrls };
  }

  let cursor = 0;
  let done = 0;
  let retainedBytes = 0;

  onProgress?.({ phase: "download", done: 0, total, failed: 0 });

  async function worker(): Promise<void> {
    while (cursor < total) {
      const entry = entries[cursor++];
      if (!entry) continue;
      if (maxTotalBytes !== undefined && retainedBytes >= maxTotalBytes) {
        failedUrls.push(entry.url);
        done++;
        onProgress?.({
          phase: "download",
          done,
          total,
          failed: failedUrls.length,
        });
        continue;
      }
      const bytes = await fetchOne(entry.url);
      const fitsFile =
        bytes !== null &&
        bytes.byteLength > 0 &&
        (maxFileBytes === undefined || bytes.byteLength <= maxFileBytes);
      const fitsTotal =
        fitsFile &&
        (maxTotalBytes === undefined ||
          retainedBytes + bytes.byteLength <= maxTotalBytes);

      if (bytes && fitsTotal) {
        retainedBytes += bytes.byteLength;
        files.set(entry.filename, bytes);
      } else {
        failedUrls.push(entry.url);
      }
      done++;
      onProgress?.({
        phase: "download",
        done,
        total,
        failed: failedUrls.length,
      });
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, total) }, worker),
  );

  return { files, failedUrls };
}

function sanitizeUrlForLog(raw: string): string {
  const trimmed = raw.trim();
  let parsed: URL;
  let isAbsolute = false;
  try {
    parsed = new URL(trimmed);
    isAbsolute = true;
  } catch {
    try {
      parsed = new URL(trimmed, "https://quickcards.invalid/");
    } catch {
      // Non-URL strings are returned verbatim.
      return raw;
    }
  }
  if (!parsed.username && !parsed.password) return raw;
  parsed.username = "";
  parsed.password = "";
  const cleaned = parsed.toString();
  return isAbsolute ? cleaned : cleaned.slice("https:".length);
}

/**
 * The diagnostic log offered when media fails, identical on both surfaces so a
 * pasted report reads the same wherever it came from.
 *
 * `source` names the surface and its version, which is the only part that
 * legitimately differs.
 */
export function buildFailedMediaLog(input: {
  setTitle: string;
  source: string;
  urls: readonly string[];
  generatedAt: Date;
}): string {
  const count = input.urls.length;
  return [
    "QuickCards failed media log",
    `Generated: ${input.generatedAt.toISOString()}`,
    `Set: ${JSON.stringify(input.setTitle)}`,
    `Source: ${input.source}`,
    `Failed: ${count} ${plural(count, "URL")}`,
    "",
    ...input.urls.map(sanitizeUrlForLog),
  ].join("\n");
}
