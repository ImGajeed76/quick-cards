// Shared core for both surfaces. The website and the extension import from
// here rather than each keeping their own copy.
//
// Consumed as TypeScript source: Vite and Bun both compile it as part of the
// surface that imports it, so there is no build step for this package.
//
// The PDF exporters are deliberately NOT re-exported here. They pull in jspdf,
// which is large, and the website loads them behind a dynamic import to keep it
// out of the initial bundle. They have their own subpath exports
// (@qcards/core/pdf-list, @qcards/core/pdf-flashcards) so that boundary
// survives. `wrapText` stays internal for the same reason: only those two
// modules use it.

export type { CardSideMedia, Flashcard, FlashcardSet } from "./types";

export { FIELD_NAMES, MediaIndex, flashcardToFields, hashName } from "./anki-fields";
export type { MediaEntry, SetLangs } from "./anki-fields";

// buildAnkiPackage is types-only here for the same reason as the PDF modules:
// it pulls ankipack and sql.js, which both surfaces load lazily. Import the
// implementation from @qcards/core/anki.
export type { AnkiBuildResult, AnkiExportOptions, AnkiTemplates } from "./anki";

export type {
  DownloadProgress,
  DownloadResult,
  MediaBudget,
  MediaDownloader,
  MediaFetcher,
} from "./media";
export {
  DEFAULT_MEDIA_BUDGET,
  PDF_MEDIA_BUDGET,
  buildFailedMediaLog,
  downloadWithPool,
  readResponseBytes,
} from "./media";

export { plural, sanitizeFilename, escapeHtml } from "./strings";
export { downloadPdfImages, imageUrls } from "./pdf-media";
export type { ImageMap } from "./pdf-pane";
export { bucketDays, bucketSets } from "./buckets";
export { MAX_REVIEW_INTERVAL_DAYS, recommendedPacePerDay } from "./pacing";

export {
  TERM_SEP_MAP,
  CARD_SEP_MAP,
  TERM_SEP_PRESETS,
  CARD_SEP_PRESETS,
  resolveTermSep,
  resolveCardSep,
} from "./separators";

export { formatCards, toCsv } from "./text-format";

export {
  DESTINATIONS,
  destinationFor,
  egressFetch,
  buildTimeFetch,
  BlockedEgressError,
} from "./egress";
export { fetchSetMedia } from "./egress";
export type { CredentialsPolicy, Destination, MediaProvenance, Surface } from "./egress";
