// Small text helpers both surfaces need. Each of these existed twice or more
// before, which is the whole reason they live here.

/**
 * "card" or "cards". A count of 1 reading "1 cards" is the bug this prevents,
 * and it is the one both surfaces kept re-deriving inline.
 */
export function plural(count: number, singular = "card"): string {
  return count === 1 ? singular : `${singular}s`;
}

/**
 * A download name safe on every platform: an attacker-chosen set title must not
 * be able to escape the downloads directory or overrun a path limit.
 */
export function sanitizeFilename(name: string): string {
  return name.replace(/[^a-z0-9\-_.]/gi, "_").slice(0, 200);
}

/**
 * Escape text for HTML. A character scan rather than chained replaces: the repo
 * bans regex for building strings, and the chained form silently depends on `&`
 * being handled first or it double-escapes everything after it.
 */
export function escapeHtml(text: string): string {
  // Coerced, not trusted. The type says string, but this is reachable from a
  // decoded share link, where a card field is whatever JSON the sender wrote.
  // `for..of` over an array yields whole strings, so an array-wrapped payload
  // matched no branch and was copied out as live markup.
  const source = typeof text === "string" ? text : String(text);
  let out = "";
  for (const ch of source) {
    if (ch === "&") out += "&amp;";
    else if (ch === "<") out += "&lt;";
    else if (ch === ">") out += "&gt;";
    else if (ch === '"') out += "&quot;";
    else if (ch === "'") out += "&#39;";
    else out += ch;
  }
  return out;
}
