/**
 * Hosts the user has agreed to load set images and audio from.
 *
 * A share link can reference media on a host the allowlist does not know, and
 * the right answer is not to break the export and make the user wait for a
 * release. They are shown the host and can allow it, and that choice is
 * remembered so they are not asked again.
 *
 * Scope matters: this list is consulted only by fetchSetMedia. Agreeing to see
 * images from a host never becomes permission to send anything there.
 */

const KEY = "qc.allowedMediaHosts";

function isBrowser(): boolean {
  return typeof localStorage !== "undefined";
}

export function allowedMediaHosts(): string[] {
  if (!isBrowser()) return [];
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    // Stored data is still input: a hand-edited value must not become a host.
    return Array.isArray(parsed) ? parsed.filter((h): h is string => typeof h === "string") : [];
  } catch {
    return [];
  }
}

export function allowMediaHost(host: string): void {
  if (!isBrowser() || !host) return;
  const current = allowedMediaHosts();
  if (current.includes(host)) return;
  try {
    localStorage.setItem(KEY, JSON.stringify([...current, host]));
  } catch {
    // Storage can be full or blocked. The user simply gets asked again.
  }
}

export function forgetMediaHost(host: string): void {
  if (!isBrowser()) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(allowedMediaHosts().filter((h) => h !== host)));
  } catch {
    // Same as above: not being able to forget is not worth failing an export.
  }
}
