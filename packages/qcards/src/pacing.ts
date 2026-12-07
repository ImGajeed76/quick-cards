/**
 * Cards per day to finish a set by its deadline, as shown on both export
 * screens.
 *
 * Deliberately not in `anki.ts`: that module pulls ankipack and sql.js, and
 * this is only ever rendered as a label. Importing it must not drag the deck
 * builder into a page that is merely displaying a number.
 *
 * The 0.6 assumes the user does not study every remaining day, so the pace has
 * to be higher than a flat division suggests. It is a judgement call, not a
 * derived figure.
 */
/** Anki's upper bound for a deck's maximum review interval, in whole days. */
export const MAX_REVIEW_INTERVAL_DAYS = 36500;

export function recommendedPacePerDay(cardCount: number, days: number): number {
  return Math.max(1, Math.ceil(cardCount / Math.max(1, days * 0.6)));
}
