/**
 * Shared media URL and byte encoding helpers used across the background worker
 * and the Quizlet content script. Kept free of Chrome APIs so content.js stays
 * lean and unit tests can import it directly.
 */

/** Return the lowercase hostname if `url` is a valid HTTPS Quizlet URL, else null. */
export function quizletMediaHost(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    if (host === "quizlet.com" || host.endsWith(".quizlet.com")) {
      return host;
    }
    return null;
  } catch {
    return null;
  }
}

/** True when `url` is an HTTPS URL on quizlet.com or any subdomain. */
export function isQuizletMediaUrl(url: string): boolean {
  return quizletMediaHost(url) !== null;
}

/**
 * Chunked Uint8Array -> base64 encoding. Spreading a large buffer into
 * String.fromCharCode overflows the JS argument limit.
 */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, chunk as unknown as number[]);
  }
  return btoa(binary);
}

/** Decode a base64 string into a Uint8Array, returning null on malformed input. */
export function base64ToBytes(encoded: string): Uint8Array | null {
  try {
    const binary = atob(encoded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}
