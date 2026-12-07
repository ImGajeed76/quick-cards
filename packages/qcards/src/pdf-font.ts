import type { jsPDF } from "jspdf";
import type { FlashcardSet } from "./types";
import { DEJAVU_SANS_BASE64, DEJAVU_SANS_BOLD_BASE64 } from "../fonts/dejavu";

/**
 * jsPDF's built-in fonts are the standard Type 1 faces, which use WinAnsi
 * encoding. WinAnsi stops at Latin-1, and jsPDF truncates anything above it to
 * a single byte, so a Russian set printed as `A?8A>:` rather than `список`.
 * Embedding a font that covers the script is the fix; PDF itself is fine with
 * Unicode.
 */
const FAMILY = "DejaVuSans";

/** The last codepoint WinAnsi can represent. */
const LATIN1_MAX = 0xff;

/**
 * Common symbols absent from both WinAnsi and the embedded DejaVu Sans subset
 * (U+0020-017F, Greek, Cyrillic, U+2010-2027, Euro). Mapping them before font
 * selection and drawing prevents silent missing-glyph drops like "5 - 3" -> "5 3".
 */
const SYMBOL_FALLBACKS: Readonly<Record<string, string>> = {
  "\u2212": "-",
  "\u2122": "TM",
  "\u2192": "->",
  "\u2190": "<-",
  "\u2194": "<->",
  "\u2264": "<=",
  "\u2265": ">=",
  "\u2260": "!=",
  "\u2248": "~=",
};

/**
 * Compose decomposed accents (e.g. NFD `e` + U+0301 from macOS/Quizlet) into
 * NFC and replace common symbols missing from the font subset before measuring,
 * checking Latin-1 coverage, or drawing.
 */
export function normalizePdfText(text: string): string {
  const nfc = text.normalize("NFC");
  let out = "";
  for (const ch of nfc) {
    const mapped = SYMBOL_FALLBACKS[ch];
    if (mapped !== undefined) {
      out += mapped;
      continue;
    }
    const code = ch.codePointAt(0) ?? 0;
    if ((code >= 0x2000 && code <= 0x200a) || code === 0x202f || code === 0x205f) {
      out += " ";
    } else if ((code >= 0x200b && code <= 0x200d) || code === 0xfeff) {
      // Drop zero-width formatting characters so they do not render as tofu.
    } else {
      out += ch;
    }
  }
  return out;
}

function beyondLatin1(text: string | undefined): boolean {
  if (!text) return false;
  for (const ch of normalizePdfText(text)) {
    if ((ch.codePointAt(0) ?? 0) > LATIN1_MAX) return true;
  }
  return false;
}

/**
 * Whether this set needs the embedded font.
 *
 * Checked rather than always embedding, because the font costs about 25 KB in
 * every PDF it is added to. An English or German deck does not need it and
 * should keep its 3 KB export.
 */
export function needsUnicodeFont(set: FlashcardSet): boolean {
  if (beyondLatin1(set.title) || beyondLatin1(set.description)) return true;
  return set.cards.some((c) => beyondLatin1(c.term) || beyondLatin1(c.definition));
}

/**
 * Registers the embedded font when the set needs it, and returns the family to
 * pass to `setFont`. Callers must use the returned name rather than hardcoding
 * "helvetica", or half the document renders in the wrong face.
 */
export function selectFont(doc: jsPDF, set: FlashcardSet): string {
  if (!needsUnicodeFont(set)) return "helvetica";

  doc.addFileToVFS(`${FAMILY}.ttf`, DEJAVU_SANS_BASE64);
  doc.addFont(`${FAMILY}.ttf`, FAMILY, "normal");
  doc.addFileToVFS(`${FAMILY}-Bold.ttf`, DEJAVU_SANS_BOLD_BASE64);
  doc.addFont(`${FAMILY}-Bold.ttf`, FAMILY, "bold");
  return FAMILY;
}
