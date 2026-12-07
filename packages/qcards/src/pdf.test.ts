import { describe, expect, test } from "bun:test";
import { generateListPDF } from "./pdf-list";
import { needsUnicodeFont } from "./pdf-font";
import { generateFlashcardsPDF } from "./pdf-flashcards";
import { preparePdfImage } from "./pdf-image";
import type { FlashcardSet } from "./types";
import { SQUARE_PNG } from "./pdf-fixtures";

// The PDF exporters had no assertions at all: `bun run test:pdf` wrote four
// files for a human to open and exited 0 whatever happened. These are the
// contracts that are checkable without looking at the output.

const set = (n: number, title = "T"): FlashcardSet => ({
  id: "t",
  title,
  description: "",
  cards: Array.from({ length: n }, (_, i) => ({
    term: `term-${i}`,
    definition: `definition-${i}`,
  })),
});

const LONG = "a ".repeat(400).trim();

describe("flashcard sheets", () => {
  test("a sheet holds 8 cards and costs two pages, front and back", () => {
    // The back page is what gets printed on the reverse, so the count must stay
    // even: an odd page count means a sheet whose answers have nowhere to go.
    for (const [cards, pages] of [
      [1, 2],
      [8, 2],
      [9, 4],
      [16, 4],
      [17, 6],
    ] as const) {
      expect(generateFlashcardsPDF(set(cards)).getNumberOfPages()).toBe(pages);
    }
  });

  test("the page count is always even, so every front has its back", () => {
    for (const n of [1, 3, 8, 9, 25, 40]) {
      expect(generateFlashcardsPDF(set(n)).getNumberOfPages() % 2).toBe(0);
    }
  });

  test("an empty set does not throw", () => {
    // Currently yields a single empty page. Pinned as the known behaviour so a
    // change to it is a decision rather than a surprise.
    expect(generateFlashcardsPDF(set(0)).getNumberOfPages()).toBe(1);
  });

  test("a definition far longer than a card does not throw", () => {
    expect(() => generateFlashcardsPDF(set(1))).not.toThrow();
    const long: FlashcardSet = {
      id: "t",
      title: "T",
      description: "",
      cards: [{ term: LONG, definition: LONG }],
    };
    expect(generateFlashcardsPDF(long).getNumberOfPages()).toBe(2);
  });
});

describe("vocabulary list", () => {
  test("a small set fits on one page", () => {
    expect(generateListPDF(set(1)).getNumberOfPages()).toBe(1);
    expect(generateListPDF(set(10)).getNumberOfPages()).toBe(1);
  });

  test("a long set paginates rather than running off the page", () => {
    // Silent truncation is the failure this guards: rows past the bottom of
    // page one must appear on page two, not vanish.
    const pages = generateListPDF(set(200)).getNumberOfPages();
    expect(pages).toBeGreaterThan(1);
  });

  test("more cards never means fewer pages", () => {
    let previous = 0;
    for (const n of [1, 25, 50, 100, 200, 400]) {
      const pages = generateListPDF(set(n)).getNumberOfPages();
      expect(pages).toBeGreaterThanOrEqual(previous);
      previous = pages;
    }
  });

  test("an empty set and an untitled set do not throw", () => {
    expect(() => generateListPDF(set(0))).not.toThrow();
    expect(() => generateListPDF(set(3, ""))).not.toThrow();
  });

  test("a row taller than a page does not hang or throw", () => {
    const long: FlashcardSet = {
      id: "t",
      title: "T",
      description: "",
      cards: [{ term: LONG, definition: LONG }],
    };
    expect(() => generateListPDF(long)).not.toThrow();
  });

  test("text reaches the PDF as text, not just without throwing", () => {
    // Asserting only "does not throw" is what let the encoding bug below sit
    // unnoticed: generation succeeds and the output is garbage.
    const doc = generateListPDF({
      id: "t",
      title: "T",
      description: "",
      cards: [{ term: "cafe au lait", definition: "milky coffee" }],
    });
    const raw = Buffer.from(doc.output("arraybuffer")).toString("latin1");
    expect(raw).toInclude("cafe au lait");
    expect(raw).toInclude("milky coffee");
  });

  test("scripts beyond Latin-1 embed a Unicode font rather than mangling", () => {
    // jsPDF's built-in fonts are WinAnsi and truncate each codepoint to its low
    // byte, so "список" used to be written as "A?8A>:". The fix embeds a font.
    //
    // Asserted through the font machinery rather than by searching the bytes:
    // an embedded CID font writes glyph indices, not the literal string, so a
    // substring check would be false whether it worked or not.
    for (const text of ["список", "λέξη", "żółw", "şğı"]) {
      const set: FlashcardSet = {
        id: "t",
        title: "T",
        description: "",
        cards: [{ term: text, definition: "x" }],
      };
      expect(needsUnicodeFont(set)).toBe(true);
      const raw = Buffer.from(
        generateListPDF(set).output("arraybuffer"),
      ).toString("latin1");
      // A CID font with Identity-H encoding and a ToUnicode map is what makes
      // the text both render and stay selectable.
      expect(raw).toInclude("Identity-H");
      expect(raw).toInclude("DejaVuSans");
    }
  });

  test("a Latin-1 set does not pay for the font it does not need", () => {
    // The embedded font costs about 25 KB. An English or German deck should
    // keep its small export.
    const latin: FlashcardSet = {
      id: "t",
      title: "Cafe uber nino",
      description: "",
      cards: [{ term: "cafe", definition: "uber nino" }],
    };
    expect(needsUnicodeFont(latin)).toBe(false);
    const raw = Buffer.from(
      generateListPDF(latin).output("arraybuffer"),
    ).toString("latin1");
    expect(raw).not.toInclude("DejaVuSans");
    // Latin-1 text is written literally, so it is still checkable directly.
    expect(raw).toInclude("uber nino");
  });

  test("the title alone is enough to trigger the font", () => {
    const set: FlashcardSet = {
      id: "t",
      title: "Русский",
      description: "",
      cards: [{ term: "a", definition: "b" }],
    };
    expect(needsUnicodeFont(set)).toBe(true);
  });
});

// --------------------------------------------------------------------------
// Images
//
// Cards can carry a picture on either side. The layout rule is the same
// everywhere: text only behaves as before, image only fills the space, and
// both split the box.
// --------------------------------------------------------------------------

describe("images in the exports", () => {
  const withImages = (n: number, url = "u"): FlashcardSet => ({
    id: "t",
    title: "T",
    description: "",
    cards: Array.from({ length: n }, (_, i) => ({
      term: `term-${i}`,
      definition: `definition-${i}`,
      definitionMedia: { image: url },
    })),
  });
  const map = new Map([["u", SQUARE_PNG]]);

  test("a set with images still produces the same page count", () => {
    // The image lives inside the card, so it must not change the sheet maths.
    expect(
      generateFlashcardsPDF(withImages(8), { images: map }).getNumberOfPages(),
    ).toBe(2);
    expect(
      generateFlashcardsPDF(withImages(9), { images: map }).getNumberOfPages(),
    ).toBe(4);
  });

  test("images make list rows taller, so fewer fit on a page", () => {
    // If row height ignored the image, both would paginate identically and the
    // pictures would overlap the row beneath.
    const withPics = generateListPDF(withImages(40), {
      images: map,
    }).getNumberOfPages();
    const without = generateListPDF(withImages(40)).getNumberOfPages();
    expect(withPics).toBeGreaterThan(without);
  });

  test("an image on the term side is handled too", () => {
    const set: FlashcardSet = {
      id: "t",
      title: "T",
      description: "",
      cards: [{ term: "a", definition: "b", termMedia: { image: "u" } }],
    };
    expect(() => generateListPDF(set, { images: map })).not.toThrow();
    expect(() => generateFlashcardsPDF(set, { images: map })).not.toThrow();
  });

  test("no image map at all behaves exactly as before", () => {
    const set = withImages(6);
    const a = generateListPDF(set).getNumberOfPages();
    const b = generateListPDF({
      ...set,
      cards: set.cards.map(({ ...c }) => ({
        ...c,
        definitionMedia: undefined,
      })),
    }).getNumberOfPages();
    expect(a).toBe(b);
  });

  test("a referenced image that failed to download does not break the export", () => {
    // The map is empty, as it would be after a failed fetch.
    const set = withImages(4);
    expect(() => generateListPDF(set, { images: new Map() })).not.toThrow();
    expect(() =>
      generateFlashcardsPDF(set, { images: new Map() }),
    ).not.toThrow();
  });

  test("image-only list rows do not reserve phantom text lines above the image", () => {
    // 15 image-only rows (24mm image + 6mm pad = 30mm -> 7 on p1 + 8 on p2 = 2 pages)
    // vs 15 rows with text + gap + image (36mm -> 6 on p1 + 6 on p2 + 3 on p3 = 3 pages).
    const imgOnly15: FlashcardSet = {
      id: "t",
      title: "T",
      description: "",
      cards: Array.from({ length: 15 }, () => ({
        term: "",
        definition: "",
        termMedia: { image: "u" },
      })),
    };
    const withText15: FlashcardSet = {
      id: "t",
      title: "T",
      description: "",
      cards: Array.from({ length: 15 }, () => ({
        term: "Label",
        definition: "Description",
        termMedia: { image: "u" },
      })),
    };
    expect(generateListPDF(imgOnly15, { images: map }).getNumberOfPages()).toBe(
      2,
    );
    expect(
      generateListPDF(withText15, { images: map }).getNumberOfPages(),
    ).toBe(3);
  });
});

describe("PDF robustness and Unicode normalization", () => {
  test("decomposed NFD Latin-1 accents normalize to NFC instead of triggering DejaVu", () => {
    const nfd: FlashcardSet = {
      id: "t",
      title: "Cafe\u0301",
      description: "",
      cards: [{ term: "re\u0301sume\u0301", definition: "na\u0069\u0308ve" }],
    };
    expect(needsUnicodeFont(nfd)).toBe(false);
    const raw = Buffer.from(
      generateListPDF(nfd).output("arraybuffer"),
    ).toString("latin1");
    expect(raw).not.toInclude("DejaVuSans");
    expect(raw).toInclude("Caf\xe9");
  });

  test("a single list row taller than one page splits across pages instead of overflowing", () => {
    const huge: FlashcardSet = {
      id: "t",
      title: "T",
      description: "",
      cards: [
        { term: "Term", definition: "definitionword ".repeat(600).trim() },
      ],
    };
    // 600 words at 10pt in a ~100mm column takes ~150 lines (~600mm) -> needs 3+ pages.
    expect(generateListPDF(huge).getNumberOfPages()).toBeGreaterThanOrEqual(3);
  });

  test("corrupt image bytes in the map are reported via onImageError for both formats", () => {
    const badUrl = "https://o.quizlet.com/corrupt.png";
    const images = new Map<string, Uint8Array>([
      [badUrl, new Uint8Array([0, 1, 2, 3, 4])],
    ]);
    const sample: FlashcardSet = {
      id: "t",
      title: "T",
      description: "",
      cards: [
        {
          term: "",
          definition: "fallback text",
          termMedia: { image: badUrl },
          definitionMedia: { image: badUrl },
        },
      ],
    };

    const flashErrors: string[] = [];
    generateFlashcardsPDF(sample, {
      images,
      onImageError: (u) => flashErrors.push(u),
    });
    expect(flashErrors).toEqual([badUrl]);

    const listErrors: string[] = [];
    generateListPDF(sample, {
      images,
      onImageError: (u) => listErrors.push(u),
    });
    expect(listErrors).toEqual([badUrl]);
  });

  test("very long vocabulary-list titles paginate instead of drawing past the bottom margin", () => {
    const longTitle = `${"titleword ".repeat(700)}END_MARKER`;
    const sample: FlashcardSet = {
      id: "t",
      title: longTitle,
      description: "",
      cards: [{ term: "one", definition: "two" }],
    };
    const doc = generateListPDF(sample);
    // ~700 words at 18pt bold spans >60 lines (~500mm) -> must paginate across
    // at least 3 pages rather than drawing off page 1 and dumping the table on page 2.
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(3);
    const raw = Buffer.from(doc.output("arraybuffer")).toString("latin1");
    expect(raw).toInclude("END_MARKER");
  });

  test("common symbols absent from the DejaVu subset fall back cleanly instead of vanishing", () => {
    const sample: FlashcardSet = {
      id: "t",
      title: "Math & Brands",
      description: "",
      cards: [{ term: "5 \u2212 3", definition: "QuickCards\u2122 \u2192 ok" }],
    };
    const raw = Buffer.from(
      generateListPDF(sample).output("arraybuffer"),
    ).toString("latin1");
    expect(raw).toInclude("5 - 3");
    expect(raw).toInclude("QuickCardsTM -> ok");
  });

  test("oversized PNG dimensions are rejected from header before jsPDF decodes pixels", async () => {
    const { jsPDF } = await import("jspdf");
    const api = jsPDF.API as unknown as {
      processPNG: (...args: unknown[]) => unknown;
    };
    const origProcessPNG = api.processPNG;
    let processPngCalls = 0;
    api.processPNG = (...args: unknown[]) => {
      processPngCalls++;
      return origProcessPNG.apply(api, args);
    };

    // Minimal PNG signature + IHDR chunk declaring 8000x8000 (64 MP > 25 MP cap).
    const headerOnly = new Uint8Array(24);
    headerOnly.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    headerOnly.set([0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52], 8);
    const view = new DataView(headerOnly.buffer);
    view.setUint32(16, 8000, false);
    view.setUint32(20, 8000, false);

    const bombUrl = "https://o.quizlet.com/bomb.png";
    const images = new Map<string, Uint8Array>([[bombUrl, headerOnly]]);
    const sample: FlashcardSet = {
      id: "t",
      title: "Bomb",
      description: "",
      cards: [
        {
          term: "front",
          definition: "back",
          termMedia: { image: bombUrl },
          definitionMedia: { image: bombUrl },
        },
      ],
    };

    try {
      const flashErrors: string[] = [];
      generateFlashcardsPDF(sample, {
        images,
        onImageError: (u) => flashErrors.push(u),
      });
      expect(flashErrors).toEqual([bombUrl]);

      const listErrors: string[] = [];
      generateListPDF(sample, {
        images,
        onImageError: (u) => listErrors.push(u),
      });
      expect(listErrors).toEqual([bombUrl]);

      expect(processPngCalls).toBe(0);
    } finally {
      api.processPNG = origProcessPNG;
    }
  });

  test("crafted PNG deflate bomb, animated WebP ANMF bomb, and mismatched GIF never invoke jsPDF decoders", async () => {
    const { deflateSync } = await import("node:zlib");
    const { jsPDF } = await import("jspdf");
    const api = jsPDF.API as unknown as {
      processPNG: (...args: unknown[]) => unknown;
      processWEBP: (...args: unknown[]) => unknown;
      processGIF89A: (...args: unknown[]) => unknown;
    };
    const origPng = api.processPNG;
    const origWebp = api.processWEBP;
    const origGif = api.processGIF89A;
    let decoderCalls = 0;
    api.processPNG = (...args: unknown[]) => {
      decoderCalls++;
      return origPng.apply(api, args);
    };
    api.processWEBP = (...args: unknown[]) => {
      decoderCalls++;
      return origWebp.apply(api, args);
    };
    api.processGIF89A = (...args: unknown[]) => {
      decoderCalls++;
      return origGif.apply(api, args);
    };

    const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));

    // 1. 1x1 greyscale PNG whose IDAT inflates to 500 KB of zeros.
    const makePngChunk = (type: string, data: Uint8Array): Uint8Array => {
      const out = new Uint8Array(12 + data.length);
      new DataView(out.buffer).setUint32(0, data.length, false);
      out.set(ascii(type), 4);
      out.set(data, 8);
      return out;
    };
    const ihdr = new Uint8Array(13);
    new DataView(ihdr.buffer).setUint32(0, 1, false);
    new DataView(ihdr.buffer).setUint32(4, 1, false);
    ihdr[8] = 8;
    ihdr[9] = 0;
    const idat = new Uint8Array(
      deflateSync(new Uint8Array(500_000), { level: 9 }),
    );
    const pngParts = [
      new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      makePngChunk("IHDR", ihdr),
      makePngChunk("IDAT", idat),
      makePngChunk("IEND", new Uint8Array(0)),
    ];
    const pngBomb = new Uint8Array(pngParts.reduce((n, p) => n + p.length, 0));
    let off = 0;
    for (const p of pngParts) {
      pngBomb.set(p, off);
      off += p.length;
    }

    // 2. Animated WebP (1x1 VP8X + 1x1 ANMF wrapping 6000x6000 VP8L).
    const makeChunk = (fourcc: string, payload: Uint8Array): Uint8Array => {
      const out = new Uint8Array(8 + payload.length + (payload.length & 1));
      out.set(ascii(fourcc), 0);
      new DataView(out.buffer).setUint32(4, payload.length, true);
      out.set(payload, 8);
      return out;
    };
    const vp8lPayload = new Uint8Array(5);
    vp8lPayload[0] = 0x2f;
    new DataView(vp8lPayload.buffer).setUint32(
      1,
      ((5999 & 0x3fff) | ((5999 & 0x3fff) << 14)) >>> 0,
      true,
    );
    const vp8l = makeChunk("VP8L", vp8lPayload);
    const anmfPayload = new Uint8Array(16 + vp8l.length);
    anmfPayload.set(vp8l, 16);
    const webpChunks = [
      makeChunk("VP8X", new Uint8Array(10)),
      makeChunk("ANIM", new Uint8Array(6)),
      makeChunk("ANMF", anmfPayload),
    ];
    const webpBomb = new Uint8Array(
      12 + webpChunks.reduce((n, c) => n + c.length, 0),
    );
    webpBomb.set(ascii("RIFF"), 0);
    new DataView(webpBomb.buffer).setUint32(4, webpBomb.length - 8, true);
    webpBomb.set(ascii("WEBP"), 8);
    off = 12;
    for (const c of webpChunks) {
      webpBomb.set(c, off);
      off += c.length;
    }

    // 3. GIF with 10x10 screen and 8000x8000 Frame 0 descriptor.
    const gifBomb = new Uint8Array(29);
    gifBomb.set(ascii("GIF89a"), 0);
    const gv = new DataView(gifBomb.buffer);
    gv.setUint16(6, 10, true);
    gv.setUint16(8, 10, true);
    gifBomb[13] = 0x2c;
    gv.setUint16(18, 8000, true);
    gv.setUint16(20, 8000, true);
    gifBomb.set([0x02, 0x02, 0x44, 0x01, 0x00, 0x3b], 23);

    const urls = [
      "https://o.quizlet.com/deflate-bomb.png",
      "https://o.quizlet.com/anmf-bomb.webp",
      "https://o.quizlet.com/frame-bomb.gif",
    ];
    const images = new Map<string, Uint8Array>([
      [urls[0]!, pngBomb],
      [urls[1]!, webpBomb],
      [urls[2]!, gifBomb],
    ]);
    const sample: FlashcardSet = {
      id: "t",
      title: "Bombs",
      description: "",
      cards: urls.map((u, i) => ({
        term: `card ${i}`,
        definition: "def",
        termMedia: { image: u },
      })),
    };

    try {
      const flashErrors: string[] = [];
      generateFlashcardsPDF(sample, {
        images,
        onImageError: (u) => flashErrors.push(u),
      });
      expect(flashErrors).toEqual(urls);

      const listErrors: string[] = [];
      generateListPDF(sample, {
        images,
        onImageError: (u) => listErrors.push(u),
      });
      expect(listErrors).toEqual(urls);

      expect(decoderCalls).toBe(0);
    } finally {
      api.processPNG = origPng;
      api.processWEBP = origWebp;
      api.processGIF89A = origGif;
    }
  });

  test("valid BMP embeds cleanly and truncated PNG does not inflate list row height", () => {
    // 24x18 24-bit BI_RGB BMP.
    const rowStride = Math.ceil((24 * 24) / 32) * 4;
    const bmp = new Uint8Array(54 + rowStride * 18);
    bmp[0] = 0x42;
    bmp[1] = 0x4d;
    const bv = new DataView(bmp.buffer);
    bv.setUint32(2, bmp.length, true);
    bv.setUint32(10, 54, true);
    bv.setUint32(14, 40, true);
    bv.setUint32(18, 24, true);
    bv.setInt32(22, 18, true);
    bv.setUint16(26, 1, true);
    bv.setUint16(28, 24, true);

    const bmpUrl = "https://o.quizlet.com/sample.bmp";
    const bmpErrors: string[] = [];
    const bmpSet: FlashcardSet = {
      id: "b",
      title: "BMP",
      description: "",
      cards: [
        { term: "front", definition: "back", termMedia: { image: bmpUrl } },
      ],
    };
    generateFlashcardsPDF(bmpSet, {
      images: new Map([[bmpUrl, bmp]]),
      onImageError: (u) => bmpErrors.push(u),
    });
    generateListPDF(bmpSet, {
      images: new Map([[bmpUrl, bmp]]),
      onImageError: (u) => bmpErrors.push(u),
    });
    expect(bmpErrors).toEqual([]);

    // Truncated 24-byte PNG repeated across 10 short rows must not reserve image height.
    const truncated = new Uint8Array(24);
    truncated.set(
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d],
      0,
    );
    truncated.set([0x49, 0x48, 0x44, 0x52], 12);
    new DataView(truncated.buffer).setUint32(16, 400, false);
    new DataView(truncated.buffer).setUint32(20, 400, false);

    const truncUrl = "https://o.quizlet.com/truncated.png";
    const truncErrors: string[] = [];
    const truncSet: FlashcardSet = {
      id: "tr",
      title: "Truncated",
      description: "",
      cards: Array.from({ length: 10 }, (_, i) => ({
        term: `Term ${i}`,
        definition: `Def ${i}`,
        termMedia: { image: truncUrl },
      })),
    };
    const doc = generateListPDF(truncSet, {
      images: new Map([[truncUrl, truncated]]),
      onImageError: (u) => truncErrors.push(u),
    });
    expect(truncErrors).toEqual([truncUrl]);
    expect(doc.getNumberOfPages()).toBe(1);
  });

  test("PNGs with a truncated iCCP profile or an iCCP deflate bomb embed cleanly after stripping iCCP", async () => {
    const { deflateSync } = await import("node:zlib");
    const fs = await import("node:fs");
    const path = await import("node:path");
    const realPng = new Uint8Array(
      fs.readFileSync(
        path.resolve(
          import.meta.dir,
          "../../../extension/public/icons/icon16.png",
        ),
      ),
    );

    const makeIccp = (compressedProfile: Uint8Array): Uint8Array => {
      const payload = new Uint8Array([
        ...[..."Display P3"].map((c) => c.charCodeAt(0)),
        0x00,
        0x00,
        ...compressedProfile,
      ]);
      const chunk = new Uint8Array(12 + payload.length);
      new DataView(chunk.buffer).setUint32(0, payload.length, false);
      chunk.set([0x69, 0x43, 0x43, 0x50], 4); // "iCCP"
      chunk.set(payload, 8);
      return chunk;
    };

    const injectAfterIhdr = (
      png: Uint8Array,
      extra: Uint8Array,
    ): Uint8Array => {
      const out = new Uint8Array(png.length + extra.length);
      out.set(png.subarray(0, 33), 0);
      out.set(extra, 33);
      out.set(png.subarray(33), 33 + extra.length);
      return out;
    };

    // 1. Truncated iCCP (would throw in pako 2.2.0 if not stripped).
    const truncatedIccpPng = injectAfterIhdr(
      realPng,
      makeIccp(new Uint8Array([0x78, 0x9c, 0x01, 0x02])),
    );
    // 2. 500 KB iCCP deflate bomb (would inflate unboundedly in fast-png if not stripped).
    const bombIccpPng = injectAfterIhdr(
      realPng,
      makeIccp(
        new Uint8Array(deflateSync(new Uint8Array(500_000), { level: 9 })),
      ),
    );

    const urls = [
      "https://o.quizlet.com/trunc-iccp.png",
      "https://o.quizlet.com/bomb-iccp.png",
    ];
    const images = new Map<string, Uint8Array>([
      [urls[0]!, truncatedIccpPng],
      [urls[1]!, bombIccpPng],
    ]);
    const sample: FlashcardSet = {
      id: "iccp",
      title: "iCCP",
      description: "",
      cards: urls.map((u, i) => ({
        term: `Term ${i}`,
        definition: `Def ${i}`,
        termMedia: { image: u },
      })),
    };

    const flashErrors: string[] = [];
    generateFlashcardsPDF(sample, {
      images,
      onImageError: (u) => flashErrors.push(u),
    });
    expect(flashErrors).toEqual([]);

    const listErrors: string[] = [];
    generateListPDF(sample, {
      images,
      onImageError: (u) => listErrors.push(u),
    });
    expect(listErrors).toEqual([]);
  });

  test("enforces an aggregate document image-byte budget across distinct images without double-charging repeats", async () => {
    const { preparePdfImage } = await import("./pdf-image");
    const fs = await import("node:fs");
    const path = await import("node:path");
    const iconBytes = new Uint8Array(
      fs.readFileSync(
        path.resolve(
          import.meta.dir,
          "../../../extension/public/icons/icon16.png",
        ),
      ),
    );
    // Two distinct buffers with the same valid PNG payload.
    const img1 = iconBytes.slice();
    const img2 = iconBytes.slice();
    const singleBytes = preparePdfImage(img1)!.estimatedPdfBytes;
    const cap = singleBytes + Math.floor(singleBytes / 2);
    const url1 = "https://o.quizlet.com/budget-1.png";
    const url2 = "https://o.quizlet.com/budget-2.png";
    const set: FlashcardSet = {
      id: "budget",
      title: "Budget",
      description: "",
      cards: [
        { term: "Card 1", definition: "Def 1", termMedia: { image: url1 } },
        { term: "Card 2", definition: "Def 2", termMedia: { image: url1 } }, // repeat: should NOT double-charge
        { term: "Card 3", definition: "Def 3", termMedia: { image: url2 } }, // over cap
      ],
    };
    const images = new Map<string, Uint8Array>([
      [url1, img1],
      [url2, img2],
    ]);

    const flashErrors: string[] = [];
    generateFlashcardsPDF(set, {
      images,
      maxImageBytes: cap,
      onImageError: (u) => flashErrors.push(u),
    });
    expect(flashErrors).toEqual([url2]);

    const listErrors: string[] = [];
    generateListPDF(set, {
      images,
      maxImageBytes: cap,
      onImageError: (u) => listErrors.push(u),
    });
    expect(listErrors).toEqual([url2]);
  });

  test("does not retain stale cached preflight results across separate exports when a caller mutates a buffer", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const iconBytes = new Uint8Array(
      fs.readFileSync(
        path.resolve(
          import.meta.dir,
          "../../../extension/public/icons/icon16.png",
        ),
      ),
    );
    const mutableBuf = new Uint8Array(iconBytes.length); // starts all zeros (invalid)
    const url = "https://o.quizlet.com/mutable.png";
    const set: FlashcardSet = {
      id: "mutable",
      title: "Mutable",
      description: "",
      cards: [{ term: "Term", definition: "Def", termMedia: { image: url } }],
    };
    const images = new Map<string, Uint8Array>([[url, mutableBuf]]);

    const firstErrors: string[] = [];
    generateListPDF(set, { images, onImageError: (u) => firstErrors.push(u) });
    expect(firstErrors).toEqual([url]);

    // Populate the same buffer with valid PNG bytes and re-export.
    mutableBuf.set(iconBytes);
    const secondErrors: string[] = [];
    generateListPDF(set, { images, onImageError: (u) => secondErrors.push(u) });
    expect(secondErrors).toEqual([]);
  });

  test("assigns distinct aliases so images sharing a first-half prefix never collide, and compresses PNG streams with FlateDecode", async () => {
    const { deflateSync } = await import("node:zlib");
    // Build two valid 16x16 RGB PNGs with identical first-half bytes (identical signature, IHDR,
    // and IDAT prefix) but different pixel colors.
    const crcTable = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++)
        c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[i] = c >>> 0;
    }
    const crc32 = (data: Uint8Array): number => {
      let c = 0xffffffff;
      for (let i = 0; i < data.length; i++)
        c = (crcTable[(c ^ data[i]!) & 0xff]! ^ (c >>> 8)) >>> 0;
      return (c ^ 0xffffffff) >>> 0;
    };
    const chunk = (type: string, payload: Uint8Array): Uint8Array => {
      const out = new Uint8Array(12 + payload.length);
      const dv = new DataView(out.buffer);
      dv.setUint32(0, payload.length, false);
      for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
      out.set(payload, 8);
      dv.setUint32(
        8 + payload.length,
        crc32(out.subarray(4, 8 + payload.length)),
        false,
      );
      return out;
    };
    const makeSwatch = (r: number, g: number, b: number): Uint8Array => {
      const raw = new Uint8Array(16 * (1 + 16 * 3));
      for (let y = 0; y < 16; y++) {
        const row = y * (1 + 48);
        raw[row] = 0;
        for (let x = 0; x < 16; x++) {
          raw[row + 1 + x * 3] = r;
          raw[row + 2 + x * 3] = g;
          raw[row + 3 + x * 3] = b;
        }
      }
      const ihdrData = new Uint8Array(13);
      const idv = new DataView(ihdrData.buffer);
      idv.setUint32(0, 16, false);
      idv.setUint32(4, 16, false);
      ihdrData[8] = 8; // bitDepth
      ihdrData[9] = 2; // RGB
      const parts = [
        new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk("IHDR", ihdrData),
        chunk(
          "tEXt",
          new TextEncoder().encode("Title\0QuickCards swatch fixture padding"),
        ),
        chunk("IDAT", new Uint8Array(deflateSync(raw))),
        chunk("IEND", new Uint8Array(0)),
      ];
      const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
      let pos = 0;
      for (const p of parts) {
        out.set(p, pos);
        pos += p.length;
      }
      return out;
    };

    const grayPng = makeSwatch(126, 126, 126);
    const navyPng = makeSwatch(0, 0, 128);
    // Confirm the two fixtures actually share their first half (the jsPDF alias collision trigger).
    const half = Math.floor(Math.min(grayPng.length, navyPng.length) / 2);
    expect(
      Buffer.compare(grayPng.subarray(0, half), navyPng.subarray(0, half)),
    ).toBe(0);

    const uGray = "https://o.quizlet.com/gray.png";
    const uNavy = "https://o.quizlet.com/navy.png";
    const set: FlashcardSet = {
      id: "alias",
      title: "Alias",
      description: "",
      cards: [
        { term: "Gray 1", definition: "D", termMedia: { image: uGray } },
        { term: "Navy", definition: "D", termMedia: { image: uNavy } },
        { term: "Gray 2", definition: "D", termMedia: { image: uGray } },
      ],
    };
    const images = new Map<string, Uint8Array>([
      [uGray, grayPng],
      [uNavy, navyPng],
    ]);

    for (const build of [generateListPDF, generateFlashcardsPDF]) {
      const errors: string[] = [];
      const doc = build(set, { images, onImageError: (u) => errors.push(u) });
      expect(errors).toEqual([]);
      const pdf = Buffer.from(doc.output("arraybuffer")).toString("latin1");
      // Exactly 2 distinct image XObjects (/I0 and /I1), with /I0 drawn twice and /I1 once.
      expect(pdf).toInclude("/I0 ");
      expect(pdf).toInclude("/I1 ");
      expect(pdf).not.toInclude("/I2 ");
      expect((pdf.match(/\/I0 Do/g) ?? []).length).toBe(2);
      expect((pdf.match(/\/I1 Do/g) ?? []).length).toBe(1);
      // FAST PNG Flate compression is active.
      expect(pdf).toInclude("/Filter /FlateDecode");
      expect(pdf).toInclude("/Predictor 11");
    }
  });

  test("failed term embed refunds budget so a healthy definition image on the same and later rows still embeds", async () => {
    const { deflateSync } = await import("zlib");
    const crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
    const chunk = (type: string, data: Uint8Array): Uint8Array => {
      const out = new Uint8Array(12 + data.length);
      const dv = new DataView(out.buffer);
      dv.setUint32(0, data.length, false);
      for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
      out.set(data, 8);
      let crc = 0xffffffff;
      for (let i = 4; i < 8 + data.length; i++) {
        crc = crcTable[(crc ^ out[i]!) & 0xff]! ^ (crc >>> 8);
      }
      dv.setUint32(8 + data.length, (crc ^ 0xffffffff) >>> 0, false);
      return out;
    };
    const join = (parts: Uint8Array[]): Uint8Array => {
      const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
      let pos = 0;
      for (const p of parts) {
        out.set(p, pos);
        pos += p.length;
      }
      return out;
    };
    const sig = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);

    // Sub-8-bit Adam7 interlaced indexed PNG: passes header validation but throws inside
    // fast-png during doc.addImage, exercising the draw-time catch + refund path.
    const badIhdr = new Uint8Array(13);
    const badDv = new DataView(badIhdr.buffer);
    badDv.setUint32(0, 23, false);
    badDv.setUint32(4, 17, false);
    badIhdr[8] = 2; // 2-bit indexed
    badIhdr[9] = 3; // indexed
    badIhdr[12] = 1; // Adam7 interlaced
    const badPng = join([
      sig,
      chunk("IHDR", badIhdr),
      chunk(
        "PLTE",
        new Uint8Array([255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 0]),
      ),
      chunk("IDAT", new Uint8Array(deflateSync(new Uint8Array(120)))),
      chunk("IEND", new Uint8Array(0)),
    ]);

    // Healthy 16x16 grayscale PNG.
    const goodIhdr = new Uint8Array(13);
    const goodDv = new DataView(goodIhdr.buffer);
    goodDv.setUint32(0, 16, false);
    goodDv.setUint32(4, 16, false);
    goodIhdr[8] = 8;
    goodIhdr[9] = 0; // grayscale
    const goodRaw = new Uint8Array(16 * 17);
    for (let y = 0; y < 16; y++) {
      goodRaw[y * 17] = 0;
      goodRaw.fill(126, y * 17 + 1, y * 17 + 17);
    }
    const goodPng = join([
      sig,
      chunk("IHDR", goodIhdr),
      chunk("IDAT", new Uint8Array(deflateSync(goodRaw))),
      chunk("IEND", new Uint8Array(0)),
    ]);

    const estBad = preparePdfImage(badPng)!.estimatedPdfBytes;
    const estGood = preparePdfImage(goodPng)!.estimatedPdfBytes;
    const tightCap = Math.max(estBad, estGood);
    expect(estBad + estGood).toBeGreaterThan(tightCap);

    const uBad = "https://o.quizlet.com/bad-adam7.png";
    const uGood = "https://o.quizlet.com/good-gray.png";
    const set: FlashcardSet = {
      id: "refund",
      title: "Refund Recovery",
      description: "",
      cards: [
        {
          term: "Row 1",
          definition: "Def 1",
          termMedia: { image: uBad },
          definitionMedia: { image: uGood },
        },
        {
          term: "Row 2",
          definition: "Def 2",
          definitionMedia: { image: uGood },
        },
      ],
    };
    const images = new Map<string, Uint8Array>([
      [uBad, badPng],
      [uGood, goodPng],
    ]);

    for (const build of [generateListPDF, generateFlashcardsPDF]) {
      const errors: string[] = [];
      const doc = build(set, {
        images,
        maxImageBytes: tightCap,
        onImageError: (u) => errors.push(u),
      });
      expect(errors).toEqual([uBad]);
      const pdf = Buffer.from(doc.output("arraybuffer")).toString("latin1");
      // Healthy definition image embedded once and drawn on both Row 1 and Row 2.
      expect(pdf).toInclude("/I0 ");
      expect(pdf).not.toInclude("/I1 ");
      expect((pdf.match(/\/I0 Do/g) ?? []).length).toBe(2);
    }
  });
});
