import type { FlashcardSet as CoreFlashcardSet } from "@qcards/core";

export type { CardSideMedia, Flashcard } from "@qcards/core";

/** A set as scraped from Quizlet, which carries things only Quizlet has. */
export interface FlashcardSet extends CoreFlashcardSet {
  /** Set thumbnail (used for diagram sets). */
  thumbnailUrl?: string;
}
