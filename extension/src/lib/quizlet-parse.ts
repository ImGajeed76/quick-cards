import type { CardSideMedia, Flashcard, FlashcardSet } from "./types";

// Media type IDs returned by Quizlet's studiable-item-documents endpoint.
// 1 = text (with optional auto TTS), 2 = image, 4 = user-recorded audio.
// Type 3 has not been observed in the wild.
type ApiMediaText = {
  type: 1;
  plainText?: string | null;
  languageCode?: string | null;
  ttsUrl?: string | null;
  ttsSlowUrl?: string | null;
  richText?: string | null;
};
type ApiMediaImage = {
  type: 2;
  url?: string | null;
  width?: number;
  height?: number;
  code?: string;
};
type ApiMediaAudio = {
  type: 4;
  url?: string | null;
  code?: string;
};
type ApiMedia = ApiMediaText | ApiMediaImage | ApiMediaAudio | { type: number };

interface ApiCardSide {
  sideId?: number;
  label?: string;
  media?: ApiMedia[];
}

export interface StudiableItem {
  /** Quizlet's stable per-card ID. Numeric in the JSON, kept as a string for safety. */
  id?: number | string;
  cardSides?: ApiCardSide[];
}

interface ExtractedSide {
  text: string;
  media: CardSideMedia;
}

function extractSide(side: ApiCardSide | undefined): ExtractedSide {
  const media: CardSideMedia = {};
  let text = "";

  if (!side || typeof side !== "object" || !Array.isArray(side.media)) {
    return { text, media };
  }

  for (const entry of side.media) {
    if (!entry || typeof entry !== "object") continue;
    if (entry.type === 1) {
      const t = entry as ApiMediaText;
      if (!text && typeof t.plainText === "string" && t.plainText) text = t.plainText;
      if (typeof t.ttsUrl === "string" && t.ttsUrl && !media.tts) media.tts = t.ttsUrl;
      if (typeof t.ttsSlowUrl === "string" && t.ttsSlowUrl && !media.ttsSlow) {
        media.ttsSlow = t.ttsSlowUrl;
      }
      if (typeof t.languageCode === "string" && t.languageCode && !media.language) {
        media.language = t.languageCode;
      }
    } else if (entry.type === 2) {
      const i = entry as ApiMediaImage;
      if (typeof i.url === "string" && i.url && !media.image) media.image = i.url;
    } else if (entry.type === 4) {
      const a = entry as ApiMediaAudio;
      if (typeof a.url === "string" && a.url && !media.audio) media.audio = a.url;
    }
  }

  return { text, media };
}

function hasMedia(media: CardSideMedia): boolean {
  return Boolean(media.image || media.audio || media.tts || media.ttsSlow);
}

/**
 * The numeric set ID from a Quizlet set-page path, or null for anything else.
 *
 * A set page is `/{id}/{slug}` with an optional two-letter country prefix.
 * Learning modes add a further segment (`/learn`, `/test`, `/match`), and the
 * trailing `[^/]+\/?$` is what excludes them: matching those too would make the
 * on-page banner appear where there is nothing to export.
 *
 * One copy, because it decides both "are we on a set page" and "which set".
 */
export function setIdFromQuizletPath(pathname: string): string | null {
  const match = pathname.match(/^\/(?:[a-z]{2}\/)?(\d+)\/[^/]+\/?$/);
  return match?.[1] ?? null;
}

/**
 * Convert one studiable item from Quizlet's API into a Flashcard, or null if
 * both sides are completely empty (no text and no media worth keeping).
 */
export function extractCardFromItem(item: StudiableItem): Flashcard | null {
  if (!item || typeof item !== "object") return null;
  const sides = Array.isArray(item.cardSides) ? item.cardSides : [];
  const front = extractSide(sides[0]);
  const back = extractSide(sides[1]);

  const card: Flashcard = {
    term: front.text,
    definition: back.text,
  };
  if (hasMedia(front.media)) card.termMedia = front.media;
  if (hasMedia(back.media)) card.definitionMedia = back.media;
  if (typeof item.id === "number" || typeof item.id === "string") {
    card.quizletId = String(item.id);
  }

  if (!card.term && !card.definition && !card.termMedia && !card.definitionMedia) {
    return null;
  }
  return card;
}

/**
 * Normalize a Quizlet language code to the short form used in `/v1/tts/<lang>.mp3`.
 * "en-US" -> "en", "KO" -> "ko". Returns null for empty/invalid input.
 */
export function normalizeLangCode(raw: string | null | undefined): string | null {
  if (typeof raw !== "string" || !raw) return null;
  const short = raw.split("-")[0]?.toLowerCase().trim();
  return short && /^[a-z]+$/.test(short) ? short : null;
}

/**
 * Swap the language segment of a Quizlet TTS URL while leaving the query
 * string (b, s, v, speed) untouched. Quizlet's `s` signature is computed over
 * the text only, so this rewrite is safe.
 *
 * Returns the input untouched if it's not a recognizable TTS URL or the
 * new lang code is empty.
 */
export function swapTtsLang(ttsUrl: string, newLang: string | null): string {
  if (!newLang) return ttsUrl;
  let u: URL;
  try {
    u = new URL(ttsUrl);
  } catch {
    return ttsUrl;
  }
  const segments = u.pathname.split("/");
  const last = segments.at(-1);
  if (!last || !last.endsWith(".mp3")) return ttsUrl;
  segments[segments.length - 1] = `${newLang}.mp3`;
  u.pathname = segments.join("/");
  return u.toString();
}

/**
 * Apply wordLang/defLang to a card's TTS URLs in place, returning the
 * mutated card. Side 0 (term) uses wordLang, side 1 (definition) uses defLang.
 */
export function applyLangsToCard(
  card: Flashcard,
  wordLang: string | null,
  defLang: string | null,
): Flashcard {
  if (card.termMedia) {
    if (card.termMedia.tts) card.termMedia.tts = swapTtsLang(card.termMedia.tts, wordLang);
    if (card.termMedia.ttsSlow)
      card.termMedia.ttsSlow = swapTtsLang(card.termMedia.ttsSlow, wordLang);
  }
  if (card.definitionMedia) {
    if (card.definitionMedia.tts)
      card.definitionMedia.tts = swapTtsLang(card.definitionMedia.tts, defLang);
    if (card.definitionMedia.ttsSlow)
      card.definitionMedia.ttsSlow = swapTtsLang(card.definitionMedia.ttsSlow, defLang);
  }
  return card;
}

/**
 * Fallback parser for Quizlet's embedded `<script id="__NEXT_DATA__">` JSON
 * when the web API is unreachable. Rejects stale or unverifiable payloads whose
 * set ID is missing or does not match `expectedSetId` (e.g. after client-side navigation).
 */
export function parseNextDataSet(rawJson: string, expectedSetId?: string): FlashcardSet | null {
  if (!rawJson) return null;

  let nextData: Record<string, unknown>;
  try {
    // Untrusted page-embedded JSON can be malformed or partially replaced.
    const parsed: unknown = JSON.parse(rawJson);
    if (!parsed || typeof parsed !== "object") return null;
    nextData = parsed as Record<string, unknown>;
  } catch {
    return null;
  }

  const props = nextData.props as { pageProps?: { dehydratedReduxStateKey?: unknown } } | undefined;
  const reduxKey = props?.pageProps?.dehydratedReduxStateKey;
  if (!reduxKey) return null;

  let reduxState: {
    studyModesCommon?: { studiableData?: { studiableItems?: unknown } };
    setPage?: {
      set?: {
        id?: number | string;
        title?: unknown;
        description?: unknown;
        wordLang?: string | null;
        defLang?: string | null;
        _thumbnailUrl?: unknown;
      };
    };
  };
  try {
    // dehydratedReduxStateKey is typically a JSON string nested inside JSON.
    const parsed: unknown = typeof reduxKey === "string" ? JSON.parse(reduxKey) : reduxKey;
    if (!parsed || typeof parsed !== "object") return null;
    reduxState = parsed as typeof reduxState;
  } catch {
    return null;
  }

  const rawSetInfo = reduxState.setPage?.set;
  const setInfo = rawSetInfo && typeof rawSetInfo === "object" ? rawSetInfo : undefined;
  if (expectedSetId !== undefined) {
    if (
      setInfo?.id === undefined ||
      setInfo.id === null ||
      (typeof setInfo.id !== "number" && typeof setInfo.id !== "string") ||
      String(setInfo.id) !== expectedSetId
    ) {
      return null;
    }
  }

  const rawItems = reduxState.studyModesCommon?.studiableData?.studiableItems;
  if (!Array.isArray(rawItems) || rawItems.length === 0) return null;

  const cards: Flashcard[] = [];
  for (const item of rawItems) {
    if (!item || typeof item !== "object") continue;
    const card = extractCardFromItem(item as StudiableItem);
    if (card) cards.push(card);
  }
  if (cards.length === 0) return null;

  const wordLang = normalizeLangCode(setInfo?.wordLang);
  const defLang = normalizeLangCode(setInfo?.defLang);
  for (const card of cards) {
    applyLangsToCard(card, wordLang, defLang);
  }

  const title = typeof setInfo?.title === "string" && setInfo.title ? setInfo.title : "Quizlet Set";
  const description = typeof setInfo?.description === "string" ? setInfo.description : "";
  const thumbnailUrl =
    typeof setInfo?._thumbnailUrl === "string" && setInfo._thumbnailUrl
      ? setInfo._thumbnailUrl
      : undefined;

  return {
    title,
    description,
    cards,
    ...(wordLang ? { wordLang } : {}),
    ...(defLang ? { defLang } : {}),
    ...(thumbnailUrl ? { thumbnailUrl } : {}),
  };
}
