export interface CardSideMedia {
  /** Image URL. May be a static .jpg/.png or an animated .gif (Quizlet "video" cards). */
  image?: string;
  /** User-recorded audio URL (mp3), when the set creator added voice for this side. */
  audio?: string;
  /** Auto-generated TTS audio URL for the side's text, if Quizlet provides one. */
  tts?: string;
  /** Slow-speed TTS variant of `tts`. */
  ttsSlow?: string;
  /** Language code Quizlet associates with the text (e.g. "en", "es"). */
  language?: string;
}

export interface Flashcard {
  term: string;
  definition: string;
  termMedia?: CardSideMedia;
  definitionMedia?: CardSideMedia;
  /** Stable Quizlet card ID, when available. Used for re-import dedup in Anki. */
  quizletId?: string;
}

/**
 * The fields every exporter needs. Each surface extends this with what only it
 * has: the website adds a persisted `id`, the extension adds a Quizlet
 * thumbnail. Exporters take this base type, so either surface's set satisfies
 * them.
 */
export interface FlashcardSet {
  title: string;
  description: string;
  cards: Flashcard[];
  /** Term-side language (ISO short code), authoritative over per-media language. */
  wordLang?: string;
  /** Definition-side language. */
  defLang?: string;
}
