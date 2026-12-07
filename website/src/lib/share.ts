import LZString from "lz-string";
import type { FlashcardSet } from "$lib/export/types";
import type { QuizletSetRef } from "$lib/parse";

// `SharePayload` covers the two transient payloads we encode into URL
// params for handoff between pages. Saved (persisted) sets live in
// IndexedDB (see storage.ts) and are referenced by short ID; this type
// is for the share-link path (?s=...) and the legacy `?d=<lz-string>`
// URLs that may still be in the wild.
export type SharePayload =
  { kind: "vocab"; set: FlashcardSet } | { kind: "quizlet"; sets: QuizletSetRef[] };

// ---- Legacy: lz-string-compressed payload for ?d=<blob> URLs --------------

const URI_SAFE_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-$";
const URI_SAFE_VALUES = new Map<string, number>(
  Array.from(URI_SAFE_ALPHABET, (ch, idx) => [ch, idx]),
);

function utf8CodeUnitBytes(code: number): number {
  if (code < 0x80) return 1;
  if (code < 0x800) return 2;
  return 3;
}

function isSurrogatePair(prev: number, next: number): boolean {
  return prev >= 0xd800 && prev <= 0xdbff && next >= 0xdc00 && next <= 0xdfff;
}

/**
 * Bounded lz-string URI-safe decoder that tracks the exact UTF-8 byte count
 * during LZW expansion and aborts immediately once `maxBytes` is exceeded.
 * Unlike `LZString.decompressFromEncodedURIComponent`, this prevents small
 * repetitive legacy `?d=` payloads from exhausting memory before returning.
 */
function decompressUriSafeBounded(encoded: string, maxBytes: number): string | null {
  if (!encoded) return null;
  const normalized = encoded.replace(/ /g, "+");
  const length = normalized.length;

  const getNextValue = (index: number): number => {
    if (index >= length) return 0;
    const val = URI_SAFE_VALUES.get(normalized.charAt(index));
    if (val === undefined) throw new Error("invalid lz-string character");
    return val;
  };

  const data = { val: getNextValue(0), position: 32, index: 1 };
  const readBits = (bitCount: number): number => {
    let bits = 0;
    const maxPower = 1 << bitCount;
    let power = 1;
    while (power !== maxPower) {
      const resb = data.val & data.position;
      data.position >>= 1;
      if (data.position === 0) {
        data.position = 32;
        data.val = getNextValue(data.index++);
      }
      if (resb > 0) bits |= power;
      power <<= 1;
    }
    return bits;
  };

  let firstChar: string;
  switch (readBits(2)) {
    case 0:
      firstChar = String.fromCharCode(readBits(8));
      break;
    case 1:
      firstChar = String.fromCharCode(readBits(16));
      break;
    case 2:
      return "";
    default:
      return null;
  }

  const dictionary: string[] = ["", "", "", firstChar];
  const dictBytes: number[] = [0, 0, 0, utf8CodeUnitBytes(firstChar.charCodeAt(0))];
  let enlargeIn = 4;
  let dictSize = 4;
  let numBits = 3;

  let emittedBytes = dictBytes[3];
  if (emittedBytes > maxBytes) return null;
  const result: string[] = [firstChar];
  let w = firstChar;
  let wBytes = dictBytes[3];
  let wLast = firstChar.charCodeAt(0);
  let lastCodeUnit = wLast;

  for (;;) {
    if (data.index > length) return null;

    let c = readBits(numBits);
    if (c === 0) {
      const ch = String.fromCharCode(readBits(8));
      dictionary[dictSize] = ch;
      dictBytes[dictSize] = utf8CodeUnitBytes(ch.charCodeAt(0));
      c = dictSize++;
      enlargeIn--;
    } else if (c === 1) {
      const ch = String.fromCharCode(readBits(16));
      dictionary[dictSize] = ch;
      dictBytes[dictSize] = utf8CodeUnitBytes(ch.charCodeAt(0));
      c = dictSize++;
      enlargeIn--;
    } else if (c === 2) {
      return result.join("");
    }

    if (enlargeIn === 0) {
      enlargeIn = 2 ** numBits;
      numBits++;
    }

    let entry: string;
    let entryBytes: number;
    let entryFirst: number;
    if (c >= 3 && c < dictSize) {
      entry = dictionary[c];
      entryBytes = dictBytes[c];
      entryFirst = entry.charCodeAt(0);
    } else if (c === dictSize) {
      entryFirst = w.charCodeAt(0);
      entryBytes =
        wBytes + utf8CodeUnitBytes(entryFirst) - (isSurrogatePair(wLast, entryFirst) ? 2 : 0);
      const delta = entryBytes - (isSurrogatePair(lastCodeUnit, entryFirst) ? 2 : 0);
      if (emittedBytes + delta > maxBytes) return null;
      entry = w + w.charAt(0);
    } else {
      return null;
    }

    const delta = entryBytes - (isSurrogatePair(lastCodeUnit, entryFirst) ? 2 : 0);
    emittedBytes += delta;
    if (emittedBytes > maxBytes) return null;

    result.push(entry);
    const entryLast = entry.charCodeAt(entry.length - 1);
    lastCodeUnit = entryLast;

    dictionary[dictSize] = w + entry.charAt(0);
    dictBytes[dictSize] =
      wBytes + utf8CodeUnitBytes(entryFirst) - (isSurrogatePair(wLast, entryFirst) ? 2 : 0);
    dictSize++;
    enlargeIn--;

    w = entry;
    wBytes = entryBytes;
    wLast = entryLast;

    if (enlargeIn === 0) {
      enlargeIn = 2 ** numBits;
      numBits++;
    }
  }
}

export function encodePayload(payload: SharePayload): string {
  return LZString.compressToEncodedURIComponent(JSON.stringify(payload));
}

export function decodePayload(encoded: string): SharePayload | null {
  if (encoded.length > MAX_LEGACY_ENCODED_CHARS) return null;
  try {
    const json = decompressUriSafeBounded(encoded, MAX_DECODED_BYTES);
    if (!json) return null;
    return parseValidatedPayload(JSON.parse(json));
  } catch {
    return null;
  }
}

// ---- Share link: brotli (with gzip fallback) + base64url ------------------
//
// Used by the Share button. The blob lives in the URL fragment (#s=<blob>)
// so Vercel never sees it: that means no 14 KB header limit and no entry
// in any access log. Only the browser handles the URL.
//
// We encode with brotli for ~10% smaller URLs vs gzip on real flashcard
// data. CompressionStream('br') is supported in Chrome 124+ (Apr 2024),
// Firefox 127+ (Jun 2024), and Safari 17.4+. We fall back to gzip if the
// browser refuses brotli.
//
// Decoding tries brotli first, then gzip. Old gzip-encoded share links
// (the previous ?s= param format) still decode unchanged.

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(s: string): Uint8Array {
  // Three "=" to slice from, not two: a stripped base64url length mod 4 is 0, 2
  // or 3, needing 0, 2 and 1 pad characters.
  const padded = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

// Everything decoded here came out of a URL someone else wrote, so decoding is
// bounded on both ends. The write path's SHARE_URL_MAX_BYTES only ever limited
// what we produce; it says nothing about what we are handed. Compressed formats
// reach ratios high enough that a few KB in the fragment can otherwise exhaust
// the tab's memory before anything gets validated.
const MAX_ENCODED_CHARS = 1_000_000;
const MAX_LEGACY_ENCODED_CHARS = 250_000;
const MAX_DECODED_BYTES = 4_000_000;

export class ShareSizeError extends Error {
  readonly bytes: number;

  constructor(bytes: number) {
    super("payload exceeds share size limit");
    this.name = "ShareSizeError";
    this.bytes = bytes;
  }
}

async function streamToBytes(
  stream: ReadableStream<Uint8Array>,
  limit = Number.POSITIVE_INFINITY,
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  const reader = stream.getReader();
  let seen = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value) {
      seen += value.length;
      // Abort mid-stream: waiting until the end would mean allocating the very
      // thing the limit exists to prevent.
      if (seen > limit) {
        await reader.cancel();
        throw new Error("decoded payload exceeds the size limit");
      }
      chunks.push(value);
    }
  }
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

// CompressionStream('br') support is checked at call time; older browsers
// throw a TypeError when given an unknown algorithm. We catch and fall
// back to gzip so the share button always produces a working URL.
async function compress(input: Uint8Array, algo: "br" | "gzip"): Promise<Uint8Array> {
  // The CompressionStream constructor type union doesn't include "br" in
  // some lib.dom versions even though it's supported at runtime. Cast at
  // the boundary; behaviour is correct in supporting browsers.
  const stream = new Blob([input as BlobPart])
    .stream()
    .pipeThrough(new CompressionStream(algo as CompressionFormat));
  return streamToBytes(stream);
}

async function decompress(input: Uint8Array, algo: "br" | "gzip"): Promise<Uint8Array> {
  const stream = new Blob([input as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream(algo as CompressionFormat));
  return streamToBytes(stream, MAX_DECODED_BYTES);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseOptionalString(value: unknown): string | undefined | null {
  if (value === undefined) return undefined;
  return typeof value === "string" ? value : null;
}

function parseCardMedia(
  raw: unknown,
): NonNullable<FlashcardSet["cards"][number]["termMedia"]> | undefined | null {
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) return null;

  const image = parseOptionalString(raw.image);
  const audio = parseOptionalString(raw.audio);
  const tts = parseOptionalString(raw.tts);
  const ttsSlow = parseOptionalString(raw.ttsSlow);
  const language = parseOptionalString(raw.language);
  if (image === null || audio === null || tts === null || ttsSlow === null || language === null) {
    return null;
  }

  return {
    ...(image !== undefined ? { image } : {}),
    ...(audio !== undefined ? { audio } : {}),
    ...(tts !== undefined ? { tts } : {}),
    ...(ttsSlow !== undefined ? { ttsSlow } : {}),
    ...(language !== undefined ? { language } : {}),
  };
}

/**
 * Validate untrusted decoded JSON and drop what the sender has no authority to
 * assert about the recipient's data (notably `quizletId`, which derives Anki
 * note GUIDs and would silently overwrite existing notes).
 */
function parseValidatedPayload(raw: unknown): SharePayload | null {
  if (!isRecord(raw)) return null;

  if (raw.kind === "vocab") {
    if (!isRecord(raw.set) || !Array.isArray(raw.set.cards) || raw.set.cards.length === 0) {
      return null;
    }

    const id = parseOptionalString(raw.set.id);
    const title = parseOptionalString(raw.set.title);
    const description = parseOptionalString(raw.set.description);
    const wordLang = parseOptionalString(raw.set.wordLang);
    const defLang = parseOptionalString(raw.set.defLang);
    const thumbnailUrl = parseOptionalString(raw.set.thumbnailUrl);
    if (
      id === null ||
      title === null ||
      description === null ||
      wordLang === null ||
      defLang === null ||
      thumbnailUrl === null
    ) {
      return null;
    }

    const cards: FlashcardSet["cards"] = [];
    for (const item of raw.set.cards) {
      if (!isRecord(item) || typeof item.term !== "string" || typeof item.definition !== "string") {
        return null;
      }
      const termMedia = parseCardMedia(item.termMedia);
      const definitionMedia = parseCardMedia(item.definitionMedia);
      if (termMedia === null || definitionMedia === null) return null;

      // Intentionally omit `quizletId`: sender card identity has no authority
      // over the recipient's Anki collection.
      cards.push({
        term: item.term,
        definition: item.definition,
        ...(termMedia !== undefined ? { termMedia } : {}),
        ...(definitionMedia !== undefined ? { definitionMedia } : {}),
      });
    }

    return {
      kind: "vocab",
      set: {
        id: id ?? "",
        title: title ?? "",
        description: description ?? "",
        cards,
        ...(wordLang !== undefined ? { wordLang } : {}),
        ...(defLang !== undefined ? { defLang } : {}),
        ...(thumbnailUrl !== undefined ? { thumbnailUrl } : {}),
      },
    };
  }

  if (raw.kind === "quizlet") {
    if (!Array.isArray(raw.sets) || raw.sets.length === 0) return null;
    return safeQuizletPayload(raw.sets);
  }

  return null;
}

/**
 * Whether this is a link to a Quizlet set page, and therefore safe to render as
 * an anchor. The sender writes this string, and the recipient's browser follows
 * it on our origin, so `javascript:` and `data:` would run as us.
 */
function isQuizletSetUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  return parsed.host === "quizlet.com" || parsed.host === "www.quizlet.com";
}

/**
 * Keep only references the recipient can safely be shown. Returns null when
 * nothing survives, so a payload made entirely of hostile entries is treated as
 * an unusable link rather than an empty page.
 */
function safeQuizletPayload(rawSets: unknown[]): SharePayload | null {
  const seen = new Set<string>();
  const sets: QuizletSetRef[] = [];
  for (const item of rawSets) {
    if (
      !isRecord(item) ||
      typeof item.id !== "string" ||
      !item.id ||
      typeof item.url !== "string"
    ) {
      return null;
    }
    // Duplicate ids are the key of a keyed list on the receiving page.
    if (!isQuizletSetUrl(item.url) || seen.has(item.id)) continue;
    seen.add(item.id);
    sets.push({ id: item.id, url: item.url });
  }
  return sets.length > 0 ? { kind: "quizlet", sets } : null;
}

export async function encodeShareLink(payload: SharePayload): Promise<string> {
  const json = JSON.stringify(payload);
  const input = new TextEncoder().encode(json);
  if (input.length > MAX_DECODED_BYTES) {
    throw new ShareSizeError(input.length);
  }
  let bytes: Uint8Array;
  try {
    bytes = await compress(input, "br");
  } catch {
    bytes = await compress(input, "gzip");
  }
  return bytesToBase64Url(bytes);
}

export async function decodeShareLink(encoded: string): Promise<SharePayload | null> {
  if (encoded.length > MAX_ENCODED_CHARS) return null;

  const bytes = (() => {
    try {
      return base64UrlToBytes(encoded);
    } catch {
      return null;
    }
  })();
  if (!bytes) return null;

  // Try brotli first (the new default). Fall back to gzip for URLs that
  // were encoded before this change, or by a browser that lacked brotli.
  for (const algo of ["br", "gzip"] as const) {
    try {
      const decompressed = await decompress(bytes, algo);
      const json = new TextDecoder().decode(decompressed);
      const validated = parseValidatedPayload(JSON.parse(json));
      if (validated) return validated;
    } catch {
      // Wrong algorithm, malformed input, or the size limit tripping. All three
      // mean this attempt produced nothing usable; an oversized payload trips
      // the limit again on the next algorithm and ends at the null below.
    }
  }
  return null;
}
