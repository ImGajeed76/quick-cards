import { describe, expect, test } from "bun:test";
import { decodePayload, decodeShareLink, encodePayload, encodeShareLink } from "./share";
import type { FlashcardSet } from "./export/types";

// A share link is the only place the website accepts a whole set from someone
// else. Everything decoded here is attacker-controlled.
//
// Note: bun's CompressionStream has no brotli, so encodeShareLink takes its
// gzip fallback in these tests. decodeShareLink tries brotli then gzip, so the
// round trip still exercises the real path.

// --------------------------------------------------------------------------
// Helpers
// --------------------------------------------------------------------------

function set(cards: FlashcardSet["cards"]): FlashcardSet {
  return { id: "sender-id", title: "Shared", description: "", cards };
}

async function gzipToBase64Url(input: Uint8Array): Promise<string> {
  const stream = new Blob([input as BlobPart]).stream().pipeThrough(new CompressionStream("gzip"));
  const chunks: Uint8Array[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  let total = 0;
  for (const c of chunks) total += c.length;
  const bytes = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    bytes.set(c, off);
    off += c.length;
  }
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// --------------------------------------------------------------------------
// Quizlet IDs are not carried across a share link
//
// A note GUID is derived from quizletId, and a non-empty GUID suppresses Anki's
// duplicate prompt. If a link could choose the GUID, opening it and exporting
// would silently OVERWRITE notes already in the recipient's collection,
// destroying their review history.
//
// Validating the ID's shape would not help: a real numeric Quizlet ID is a
// perfectly valid value, and that is exactly what an attacker would send. The
// sender's card identity simply has no authority over the recipient's
// collection, which is the same reason adoptPayload already mints a fresh set
// ID rather than trusting the one in the payload.
// --------------------------------------------------------------------------

describe("share links do not carry card identity", () => {
  test("quizletId is dropped from a decoded share link", async () => {
    const encoded = await encodeShareLink({
      kind: "vocab",
      set: set([{ term: "a", definition: "b", quizletId: "12345" }]),
    });
    const decoded = await decodeShareLink(encoded);
    expect(decoded?.kind).toBe("vocab");
    if (decoded?.kind !== "vocab") return;
    expect(decoded.set.cards[0].quizletId).toBeUndefined();
  });

  test("quizletId is dropped from the legacy ?d= payload too", () => {
    const encoded = encodePayload({
      kind: "vocab",
      set: set([{ term: "a", definition: "b", quizletId: "999" }]),
    });
    const decoded = decodePayload(encoded);
    if (decoded?.kind !== "vocab") throw new Error("expected a vocab payload");
    expect(decoded.set.cards[0].quizletId).toBeUndefined();
  });

  test("every card is stripped, not just the first", async () => {
    const encoded = await encodeShareLink({
      kind: "vocab",
      set: set([
        { term: "a", definition: "b", quizletId: "1" },
        { term: "c", definition: "d", quizletId: "2" },
        { term: "e", definition: "f", quizletId: "3" },
      ]),
    });
    const decoded = await decodeShareLink(encoded);
    if (decoded?.kind !== "vocab") throw new Error("expected a vocab payload");
    for (const card of decoded.set.cards) expect(card.quizletId).toBeUndefined();
  });

  test("the rest of the card survives", async () => {
    const encoded = await encodeShareLink({
      kind: "vocab",
      set: set([
        {
          term: "das Haus",
          definition: "the house",
          quizletId: "1",
          termMedia: { image: "https://x.com/p.jpg", language: "de" },
        },
      ]),
    });
    const decoded = await decodeShareLink(encoded);
    if (decoded?.kind !== "vocab") throw new Error("expected a vocab payload");
    const card = decoded.set.cards[0];
    expect(card.term).toBe("das Haus");
    expect(card.definition).toBe("the house");
    expect(card.termMedia?.image).toBe("https://x.com/p.jpg");
    expect(card.termMedia?.language).toBe("de");
  });

  test("a normal set still round-trips", async () => {
    const encoded = await encodeShareLink({
      kind: "vocab",
      set: set([{ term: "a", definition: "b" }]),
    });
    const decoded = await decodeShareLink(encoded);
    if (decoded?.kind !== "vocab") throw new Error("expected a vocab payload");
    expect(decoded.set.title).toBe("Shared");
    expect(decoded.set.cards).toHaveLength(1);
  });
});

// --------------------------------------------------------------------------
// Decode is bounded
//
// The size limit lives on the write path only, so decode would happily expand
// whatever it was handed. Compressed formats reach ratios high enough that a
// small fragment can exhaust memory in the recipient's tab.
// --------------------------------------------------------------------------

describe("decode is bounded", () => {
  // Deliberately VALID JSON, not random bytes. A payload of zeros also comes
  // back null, but only because JSON.parse fails after the whole thing has
  // already been expanded in memory, so it would pass without any cap and
  // prove nothing. This one parses successfully if the cap is missing.
  test("a payload that expands past the cap is rejected even though it is valid", async () => {
    const huge = {
      kind: "vocab",
      set: { id: "x", title: "t", description: "", cards: [{ term: "a", definition: "" }] },
    };
    huge.set.cards[0].definition = "a".repeat(24 * 1024 * 1024);
    const bomb = await gzipToBase64Url(new TextEncoder().encode(JSON.stringify(huge)));
    // A few KB on the wire, 24 MB once expanded.
    expect(bomb.length).toBeLessThan(200_000);
    expect(await decodeShareLink(bomb)).toBeNull();
  }, 60_000);

  // Named for what it actually asserts. A cap makes this return early, but it
  // would return null anyway once decompression failed, so this is a
  // robustness check rather than evidence the cap exists.
  test("an absurdly long encoded string returns null", async () => {
    expect(await decodeShareLink("A".repeat(4_000_000))).toBeNull();
  }, 30_000);

  test("a legitimately large set still decodes", async () => {
    const cards = Array.from({ length: 2000 }, (_, i) => ({
      term: `term ${i}`,
      definition: `definition number ${i} with some extra text to make it realistic`,
    }));
    const encoded = await encodeShareLink({ kind: "vocab", set: set(cards) });
    const decoded = await decodeShareLink(encoded);
    if (decoded?.kind !== "vocab") throw new Error("expected a vocab payload");
    expect(decoded.set.cards).toHaveLength(2000);
  }, 30_000);

  test("garbage input returns null rather than throwing", async () => {
    expect(await decodeShareLink("not-valid-base64!!!")).toBeNull();
    expect(decodePayload("nonsense")).toBeNull();
  });
});

// --------------------------------------------------------------------------
// Base64url padding
//
// A stripped base64url string's length mod 4 is 0, 2 or 3, needing 0, 2 and 1
// pad characters respectively. The padding was sliced from "==" instead of
// "===", which supplied 0, 1 and 0, so only the length-divisible-by-4 case
// decoded at all. Since compressed length varies with content, that silently
// broke most real share links.
// --------------------------------------------------------------------------

describe("base64url padding", () => {
  test("sets of many different sizes all round-trip", async () => {
    // Varying the card count walks the compressed length through every
    // length-mod-4 class, which is what the old padding got wrong.
    for (let count = 1; count <= 24; count++) {
      const cards = Array.from({ length: count }, (_, i) => ({
        term: `term-${i}`,
        definition: `definition-${i}`,
      }));
      const encoded = await encodeShareLink({ kind: "vocab", set: set(cards) });
      const decoded = await decodeShareLink(encoded);
      if (decoded?.kind !== "vocab") {
        throw new Error(`failed to decode a ${count}-card set (encoded length ${encoded.length})`);
      }
      expect(decoded.set.cards).toHaveLength(count);
    }
  }, 30_000);
});

// --------------------------------------------------------------------------
// A shared Quizlet reference is rendered as a real anchor, so its URL is an
// injection sink: `javascript:` executes on our origin, where the saved sets
// live. The sender chooses this string, so the scheme and host are checked at
// the decode boundary rather than trusted.
// --------------------------------------------------------------------------

describe("shared Quizlet references cannot carry a hostile URL", () => {
  const hostile = [
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    " javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "https://evil.example/phish",
    "https://evilquizlet.com/1/x",
    "https://quizlet.com.evil.example/1/x",
  ];

  for (const url of hostile) {
    test(`rejects ${JSON.stringify(url)}`, async () => {
      const encoded = await encodeShareLink({ kind: "quizlet", sets: [{ id: "1", url }] });
      expect(await decodeShareLink(encoded)).toBeNull();
    });
  }

  test("keeps a genuine Quizlet set URL", async () => {
    const url = "https://quizlet.com/123456789/german-basics/";
    const encoded = await encodeShareLink({ kind: "quizlet", sets: [{ id: "123456789", url }] });
    const decoded = await decodeShareLink(encoded);
    if (decoded?.kind !== "quizlet") throw new Error("expected a quizlet payload");
    expect(decoded.sets).toEqual([{ id: "123456789", url }]);
  });

  test("drops only the hostile entries when a payload mixes both", async () => {
    const good = "https://quizlet.com/1/a/";
    const encoded = await encodeShareLink({
      kind: "quizlet",
      sets: [
        { id: "1", url: good },
        { id: "2", url: "javascript:alert(1)" },
      ],
    });
    const decoded = await decodeShareLink(encoded);
    if (decoded?.kind !== "quizlet") throw new Error("expected a quizlet payload");
    expect(decoded.sets).toEqual([{ id: "1", url: good }]);
  });
});

describe("malformed decoded payload shapes are rejected", () => {
  const badPayloads: Array<[string, unknown]> = [
    ["null root", null],
    ["primitive root", "hello"],
    [
      "non-array cards with length",
      { kind: "vocab", set: { title: "t", description: "", cards: { length: 1 } } },
    ],
    ["null card element", { kind: "vocab", set: { title: "t", description: "", cards: [null] } }],
    [
      "non-string card term",
      {
        kind: "vocab",
        set: { title: "t", description: "", cards: [{ term: 123, definition: "ok" }] },
      },
    ],
    [
      "missing card definition",
      { kind: "vocab", set: { title: "t", description: "", cards: [{ term: "ok" }] } },
    ],
    [
      "non-string set title",
      {
        kind: "vocab",
        set: { title: 42, description: "", cards: [{ term: "a", definition: "b" }] },
      },
    ],
    [
      "non-object termMedia",
      {
        kind: "vocab",
        set: {
          title: "t",
          description: "",
          cards: [{ term: "a", definition: "b", termMedia: "bad" }],
        },
      },
    ],
    [
      "non-string termMedia.image",
      {
        kind: "vocab",
        set: {
          title: "t",
          description: "",
          cards: [{ term: "a", definition: "b", termMedia: { image: 123 } }],
        },
      },
    ],
    ["non-array quizlet sets", { kind: "quizlet", sets: { length: 1 } }],
    ["null quizlet ref", { kind: "quizlet", sets: [null] }],
    [
      "non-string quizlet id",
      { kind: "quizlet", sets: [{ id: 123, url: "https://quizlet.com/1/a" }] },
    ],
  ];

  for (const [label, raw] of badPayloads) {
    test(`decodeShareLink rejects ${label}`, async () => {
      const encoded = await gzipToBase64Url(new TextEncoder().encode(JSON.stringify(raw)));
      expect(await decodeShareLink(encoded)).toBeNull();
    });

    test(`decodePayload rejects ${label}`, () => {
      const encoded = encodePayload(raw as never);
      expect(decodePayload(encoded)).toBeNull();
    });
  }
});

describe("encodeShareLink enforces the decode size limit", () => {
  test("rejects payloads larger than 4 MB uncompressed", async () => {
    const huge = set([{ term: "a", definition: "x".repeat(4_100_000) }]);
    await expect(encodeShareLink({ kind: "vocab", set: huge })).rejects.toThrow();
  });
});

describe("media TTS fields survive share-link round-trip", () => {
  test("tts and ttsSlow survive both modern and legacy codecs", async () => {
    const payload = {
      kind: "vocab" as const,
      set: set([
        {
          term: "bonjour",
          definition: "hello",
          termMedia: {
            image: "https://o.quizlet.com/a.jpg",
            audio: "https://o.quizlet.com/rec.mp3",
            tts: "https://quizlet.com/tts/fr/a.mp3",
            ttsSlow: "https://quizlet.com/tts/fr/a-slow.mp3",
            language: "fr",
          },
          definitionMedia: {
            tts: "https://quizlet.com/tts/en/b.mp3",
            ttsSlow: "https://quizlet.com/tts/en/b-slow.mp3",
            language: "en",
          },
        },
      ]),
    };

    const modern = await decodeShareLink(await encodeShareLink(payload));
    if (modern?.kind !== "vocab") throw new Error("expected vocab payload");
    expect(modern.set.cards[0].termMedia).toEqual(payload.set.cards[0].termMedia);
    expect(modern.set.cards[0].definitionMedia).toEqual(payload.set.cards[0].definitionMedia);

    const legacy = decodePayload(encodePayload(payload));
    if (legacy?.kind !== "vocab") throw new Error("expected vocab payload");
    expect(legacy.set.cards[0].termMedia).toEqual(payload.set.cards[0].termMedia);
    expect(legacy.set.cards[0].definitionMedia).toEqual(payload.set.cards[0].definitionMedia);
  });

  test("rejects non-string tts or ttsSlow values", async () => {
    const bad = {
      kind: "vocab",
      set: {
        title: "t",
        description: "",
        cards: [{ term: "a", definition: "b", termMedia: { tts: 123 } }],
      },
    };
    const encoded = await gzipToBase64Url(new TextEncoder().encode(JSON.stringify(bad)));
    expect(await decodeShareLink(encoded)).toBeNull();
    expect(decodePayload(encodePayload(bad as never))).toBeNull();
  });
});

describe("legacy ?d= decode enforces UTF-8 byte cap during decompression", () => {
  test("rejects a small lz-string payload that expands beyond 4 MB UTF-8", () => {
    // 1.6M CJK chars are < 4M UTF-16 code units, but 4.8 MB in UTF-8 bytes!
    const multiByte = {
      kind: "vocab" as const,
      set: set([{ term: "a", definition: "漢".repeat(1_600_000) }]),
    };
    const bomb = encodePayload(multiByte);
    expect(bomb.length).toBeLessThan(20_000);
    expect(decodePayload(bomb)).toBeNull();
  });

  test("round-trips ASCII, CJK, emoji surrogate pairs, and space-for-plus URL mangling", () => {
    const payload = {
      kind: "vocab" as const,
      set: set([
        { term: "hello world", definition: "日本語テスト 🎓🚀✨ café naïve" },
        { term: "αβγд", definition: "👨‍👩‍👧‍👦 flag 🇨🇭 math 5 − 3" },
      ]),
    };
    const encoded = encodePayload(payload);
    // Query parsers often turn `+` into space in legacy ?d= params.
    const withSpaces = encoded.replaceAll("+", " ");
    const decoded = decodePayload(withSpaces);
    expect(decoded).toEqual({
      kind: "vocab",
      set: { ...payload.set },
    });
  });
});
