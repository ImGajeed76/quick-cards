import type { FlashcardSet } from "./types";

// Plain-text and CSV rendering, shared by both surfaces.

/** Collapse newlines and runs of whitespace: these formats have no quoting, so
 *  an embedded newline would otherwise break the record apart. */
function sanitize(text: string): string {
  return text
    .replace(/\r?\n/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function formatCards(set: FlashcardSet, termSep: string, cardSep: string): string {
  return set.cards
    .map((c) => `${sanitize(c.term)}${termSep}${sanitize(c.definition)}`)
    .join(cardSep);
}

// Excel and Sheets evaluate a cell whose first character is one of these, so
// without neutralisation an exported set could run code when the recipient
// opens the file. Quoting does not prevent it.
const FORMULA_LEADS = ["=", "+", "-", "@", "\t", "\r"];

/**
 * Quote a value for CSV, forcing it to text if it would otherwise be read as a
 * formula. The leading apostrophe is consumed and hidden by Excel and Sheets,
 * so the spreadsheet path looks unchanged; a CSV imported into Anki instead
 * keeps it literally, which is the accepted trade since .apkg is the Anki path.
 */
function csvCell(value: string): string {
  const first = value[0];
  const risky = first !== undefined && FORMULA_LEADS.includes(first);
  return `"${(risky ? `'${value}` : value).replace(/"/g, '""')}"`;
}

export function toCsv(set: FlashcardSet): string {
  const rows = set.cards.map((c) => `${csvCell(c.term)},${csvCell(c.definition)}`);
  return `term,definition\n${rows.join("\n")}`;
}
