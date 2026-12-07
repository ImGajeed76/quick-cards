import type { FlashcardSet as CoreFlashcardSet } from "@qcards/core";

export type { CardSideMedia, Flashcard } from "@qcards/core";

/**
 * A set as the website holds it. Always carries an ID because a set here is
 * addressable: the ID is what the URL shows and what storage keys on.
 */
export interface FlashcardSet extends CoreFlashcardSet {
  /** Short URL-safe ID. Stable across saves; the address bar shows this. */
  id: string;
  /** Wall-clock millis the set was last persisted. Set by the storage layer. */
  updatedAt?: number;
}
