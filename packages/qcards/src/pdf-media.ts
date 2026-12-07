import type { Flashcard, FlashcardSet } from "./types";
import { PDF_MEDIA_BUDGET, type MediaDownloader } from "./media";
import type { ImageMap } from "./pdf-pane";

/**
 * Every distinct image URL a set references, in the order first seen.
 *
 * Only images: a PDF cannot play the audio and TTS a card also carries, so
 * downloading those would be bytes nobody hears.
 */
export function imageUrls(set: FlashcardSet): string[] {
  const seen = new Set<string>();
  const sides = (c: Flashcard) => [c.termMedia?.image, c.definitionMedia?.image];
  for (const card of set.cards) {
    for (const url of sides(card)) {
      if (url) seen.add(url);
    }
  }
  return [...seen];
}

/**
 * Fetches a set's images for a PDF export, keyed by URL.
 *
 * Reuses the surface's own `MediaDownloader`, so the extension keeps its
 * IndexedDB cache and the website keeps its allowed-host prompt rather than
 * either growing a second way to reach the network.
 *
 * A failure is not an error: the exporters fall back to text for any image
 * that is missing, and the caller gets the failed URLs to report.
 */
export async function downloadPdfImages(
  set: FlashcardSet,
  downloadMedia: MediaDownloader,
): Promise<{ images: ImageMap; failedUrls: string[]; blockedHosts: string[] }> {
  const urls = imageUrls(set);
  if (urls.length === 0) {
    return { images: new Map(), failedUrls: [], blockedHosts: [] };
  }

  // The downloader is keyed by filename, but the exporters look images up by
  // the URL the card holds, so the URL is used as its own filename here.
  const entries = urls.map((url) => ({ url, filename: url }));
  const { files, failedUrls, blockedHosts } = await downloadMedia(
    entries,
    undefined,
    PDF_MEDIA_BUDGET,
  );

  // Enforce the PDF byte budget even if a custom downloader ignored the budget arg.
  const images = new Map<string, Uint8Array>();
  const allFailed = new Set(failedUrls);
  let totalBytes = 0;
  for (const [url, bytes] of files) {
    if (
      bytes.byteLength === 0 ||
      bytes.byteLength > PDF_MEDIA_BUDGET.maxFileBytes ||
      totalBytes + bytes.byteLength > PDF_MEDIA_BUDGET.maxTotalBytes
    ) {
      allFailed.add(url);
      continue;
    }
    totalBytes += bytes.byteLength;
    images.set(url, bytes);
  }

  return { images, failedUrls: [...allFailed], blockedHosts };
}
