import type { Flashcard } from "../../lib/types";

/**
 * Build a deduplication key for a card. Non-empty terms deduplicate by
 * normalized term (matching the existing merge semantics); cards with empty
 * terms fall back to definition + media URLs so distinct image-only cards do
 * not collapse into a single card.
 */
function dedupKey(card: Flashcard): string | null {
  const term = card.term.trim().toLowerCase();
  if (term) return `t:${term}`;

  const def = card.definition.trim().toLowerCase();
  const tImg = card.termMedia?.image ?? "";
  const tAud = card.termMedia?.audio ?? "";
  const dImg = card.definitionMedia?.image ?? "";
  const dAud = card.definitionMedia?.audio ?? "";
  if (!def && !tImg && !tAud && !dImg && !dAud) return null;
  return `m:${def}\0${tImg}\0${tAud}\0${dImg}\0${dAud}`;
}

export function dedupCards(cards: Flashcard[]): Flashcard[] {
  const seen = new Set<string>();
  const out: Flashcard[] = [];
  for (const card of cards) {
    const key = dedupKey(card);
    if (key !== null) {
      if (seen.has(key)) continue;
      seen.add(key);
    }
    out.push(card);
  }
  return out;
}

export function countDuplicates(cards: Flashcard[]): number {
  return cards.length - dedupCards(cards).length;
}
