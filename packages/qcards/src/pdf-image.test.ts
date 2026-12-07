import { describe, expect, test } from "bun:test";
import { deflateSync } from "node:zlib";
import { preparePdfImage, readImageHeader } from "./pdf-image";

function ascii(text: string): number[] {
  return [...text].map((c) => c.charCodeAt(0));
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  new DataView(chunk.buffer).setUint32(0, data.length, false);
  chunk.set(ascii(type), 4);
  chunk.set(data, 8);
  return chunk;
}

function makeIhdr(
  width: number,
  height: number,
  bitDepth = 8,
  colorType = 2,
  interlace = 0,
): Uint8Array {
  const data = new Uint8Array(13);
  const view = new DataView(data.buffer);
  view.setUint32(0, width, false);
  view.setUint32(4, height, false);
  data[8] = bitDepth;
  data[9] = colorType;
  data[10] = 0;
  data[11] = 0;
  data[12] = interlace;
  return makePngChunk("IHDR", data);
}

function makePng(
  width: number,
  height: number,
  opts: {
    bitDepth?: number;
    rawPayload?: Uint8Array;
    deflateLevel?: number;
    extraChunks?: Uint8Array[];
    colorType?: number;
    interlace?: number;
    omitIend?: boolean;
  } = {},
): Uint8Array {
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const bitDepth = opts.bitDepth ?? 8;
  const colorType = opts.colorType ?? 2;
  const interlace = opts.interlace ?? 0;
  const ihdr = makeIhdr(width, height, bitDepth, colorType, interlace);
  const channels =
    colorType === 0 || colorType === 3
      ? 1
      : colorType === 4
        ? 2
        : colorType === 6
          ? 4
          : 3;
  const raw =
    opts.rawPayload ??
    new Uint8Array(Math.min(height * (1 + width * channels), 16));
  const compressed = deflateSync(raw, { level: opts.deflateLevel ?? 6 });
  const idat = makePngChunk("IDAT", new Uint8Array(compressed));
  const iend = makePngChunk("IEND", new Uint8Array(0));
  const parts = [
    sig,
    ihdr,
    ...(opts.extraChunks ?? []),
    idat,
    ...(opts.omitIend ? [] : [iend]),
  ];
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const part of parts) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

function makeGif(
  screenW: number,
  screenH: number,
  opts: {
    version?: "87a" | "89a";
    frameX?: number;
    frameY?: number;
    frameW?: number;
    frameH?: number;
    withGct?: boolean;
    withExtension?: boolean;
  } = {},
): Uint8Array {
  const version = opts.version ?? "89a";
  const frameX = opts.frameX ?? 0;
  const frameY = opts.frameY ?? 0;
  const frameW = opts.frameW ?? screenW;
  const frameH = opts.frameH ?? screenH;
  const parts: Uint8Array[] = [];

  const header = new Uint8Array(13);
  header.set(ascii(`GIF${version}`), 0);
  const hv = new DataView(header.buffer);
  hv.setUint16(6, screenW, true);
  hv.setUint16(8, screenH, true);
  header[10] = opts.withGct ? 0x80 : 0x00; // 2-color GCT (6 bytes) when set
  parts.push(header);

  if (opts.withGct) parts.push(new Uint8Array(6));
  if (opts.withExtension) {
    // Graphic Control Extension (4 bytes payload + 0 terminator)
    parts.push(
      new Uint8Array([0x21, 0xf9, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00]),
    );
  }

  const desc = new Uint8Array(10);
  desc[0] = 0x2c;
  const dv = new DataView(desc.buffer);
  dv.setUint16(1, frameX, true);
  dv.setUint16(3, frameY, true);
  dv.setUint16(5, frameW, true);
  dv.setUint16(7, frameH, true);
  desc[9] = 0x00;
  parts.push(desc);

  // Minimal LZW min code size + 1 sub-block + block terminator + GIF trailer.
  parts.push(new Uint8Array([0x02, 0x02, 0x44, 0x01, 0x00, 0x3b]));

  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const part of parts) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

function makeJpeg(width: number, height: number): Uint8Array {
  return new Uint8Array([
    0xff,
    0xd8,
    0xff,
    0xe0,
    0x00,
    0x04,
    0x00,
    0x00,
    0xff,
    0xc0,
    0x00,
    0x0b,
    0x08,
    (height >> 8) & 0xff,
    height & 0xff,
    (width >> 8) & 0xff,
    width & 0xff,
    0x01,
    0x01,
    0x11,
    0x00,
    0xff,
    0xda,
    0x00,
    0x08,
    0x01,
    0x01,
    0x00,
    0x00,
    0x3f,
    0x00,
    0xff,
    0xd9,
  ]);
}

function makeBmp(width: number, height: number): Uint8Array {
  const rowStride = Math.ceil((width * 24) / 32) * 4;
  const pixelBytes = rowStride * Math.abs(height);
  const total = 54 + pixelBytes;
  const buf = new Uint8Array(total);
  buf[0] = 0x42; // 'B'
  buf[1] = 0x4d; // 'M'
  const view = new DataView(buf.buffer);
  view.setUint32(2, total, true);
  view.setUint32(10, 54, true); // pixel offset
  view.setUint32(14, 40, true); // BITMAPINFOHEADER
  view.setUint32(18, width, true);
  view.setInt32(22, height, true);
  view.setUint16(26, 1, true); // planes
  view.setUint16(28, 24, true); // bpp
  view.setUint32(30, 0, true); // BI_RGB
  return buf;
}

function makeRiffChunk(fourcc: string, payload: Uint8Array): Uint8Array {
  const padded = payload.length + (payload.length & 1);
  const chunk = new Uint8Array(8 + padded);
  chunk.set(ascii(fourcc), 0);
  new DataView(chunk.buffer).setUint32(4, payload.length, true);
  chunk.set(payload, 8);
  return chunk;
}

function makeWebp(chunks: Uint8Array[]): Uint8Array {
  const total = 12 + chunks.reduce((sum, c) => sum + c.length, 0);
  const buf = new Uint8Array(total);
  buf.set(ascii("RIFF"), 0);
  new DataView(buf.buffer).setUint32(4, total - 8, true);
  buf.set(ascii("WEBP"), 8);
  let offset = 12;
  for (const c of chunks) {
    buf.set(c, offset);
    offset += c.length;
  }
  return buf;
}

function makeVp8lChunk(width: number, height: number): Uint8Array {
  const payload = new Uint8Array(5);
  payload[0] = 0x2f;
  const bits = (((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14)) >>> 0;
  new DataView(payload.buffer).setUint32(1, bits, true);
  return makeRiffChunk("VP8L", payload);
}

function makeVp8xChunk(width: number, height: number): Uint8Array {
  const payload = new Uint8Array(10);
  const w = width - 1;
  const h = height - 1;
  payload[4] = w & 0xff;
  payload[5] = (w >> 8) & 0xff;
  payload[6] = (w >> 16) & 0xff;
  payload[7] = h & 0xff;
  payload[8] = (h >> 8) & 0xff;
  payload[9] = (h >> 16) & 0xff;
  return makeRiffChunk("VP8X", payload);
}

function makeAnmfChunk(
  frameW: number,
  frameH: number,
  nested: Uint8Array[],
): Uint8Array {
  const nestedBytes = nested.reduce((sum, c) => sum + c.length, 0);
  const payload = new Uint8Array(16 + nestedBytes);
  const w = frameW - 1;
  const h = frameH - 1;
  payload[6] = w & 0xff;
  payload[7] = (w >> 8) & 0xff;
  payload[8] = (w >> 16) & 0xff;
  payload[9] = h & 0xff;
  payload[10] = (h >> 8) & 0xff;
  payload[11] = (h >> 16) & 0xff;
  let pos = 16;
  for (const c of nested) {
    payload.set(c, pos);
    pos += c.length;
  }
  return makeRiffChunk("ANMF", payload);
}

describe("readImageHeader", () => {
  test("parses valid PNG (stored, fixed, dynamic deflate), JPEG, GIF, WebP, and BMP headers", () => {
    expect(readImageHeader(makePng(8, 6, { deflateLevel: 0 }))).toEqual({
      width: 8,
      height: 6,
      format: "PNG",
    });
    expect(readImageHeader(makePng(16, 12, { deflateLevel: 1 }))).toEqual({
      width: 16,
      height: 12,
      format: "PNG",
    });
    expect(readImageHeader(makePng(32, 24, { deflateLevel: 9 }))).toEqual({
      width: 32,
      height: 24,
      format: "PNG",
    });
    expect(readImageHeader(makeJpeg(640, 480))).toEqual({
      width: 640,
      height: 480,
      format: "JPEG",
    });
    expect(
      readImageHeader(
        makeGif(100, 50, {
          version: "87a",
          withGct: true,
          withExtension: true,
        }),
      ),
    ).toEqual({
      width: 100,
      height: 50,
      format: "GIF",
    });
    expect(readImageHeader(makeBmp(24, 18))).toEqual({
      width: 24,
      height: 18,
      format: "BMP",
    });

    const vp8Payload = new Uint8Array(10);
    vp8Payload.set([0x00, 0x00, 0x00, 0x9d, 0x01, 0x2a], 0);
    new DataView(vp8Payload.buffer).setUint16(6, 400, true);
    new DataView(vp8Payload.buffer).setUint16(8, 300, true);
    expect(
      readImageHeader(makeWebp([makeRiffChunk("VP8 ", vp8Payload)])),
    ).toEqual({
      width: 400,
      height: 300,
      format: "WEBP",
    });

    expect(readImageHeader(makeWebp([makeVp8lChunk(256, 128)]))).toEqual({
      width: 256,
      height: 128,
      format: "WEBP",
    });

    expect(
      readImageHeader(
        makeWebp([makeVp8xChunk(512, 512), makeVp8lChunk(512, 512)]),
      ),
    ).toEqual({
      width: 512,
      height: 512,
      format: "WEBP",
    });

    // Animated WebP with smaller first frame reports the decoded frame's own aspect ratio.
    const animWebp = makeWebp([
      makeVp8xChunk(24, 18),
      makeRiffChunk("ANIM", new Uint8Array(6)),
      makeAnmfChunk(8, 8, [makeVp8lChunk(8, 8)]),
    ]);
    expect(readImageHeader(animWebp)).toEqual({
      width: 8,
      height: 8,
      format: "WEBP",
    });
  });

  test("rejects oversized dimensions, zero dimensions, unknown formats, and truncated PNGs", () => {
    expect(
      readImageHeader(makePng(8000, 8000, { rawPayload: new Uint8Array(1) })),
    ).toBeNull();
    expect(
      readImageHeader(makePng(0, 100, { rawPayload: new Uint8Array(1) })),
    ).toBeNull();
    // Truncated 24-byte PNG prefix (missing IDAT/IEND) must fail during measurement.
    expect(readImageHeader(makePng(20, 20).slice(0, 24))).toBeNull();
    expect(readImageHeader(makePng(20, 20, { omitIend: true }))).toBeNull();
    expect(readImageHeader(makeJpeg(6000, 6000))).toBeNull();
    expect(readImageHeader(makeGif(6000, 6000))).toBeNull();
    expect(readImageHeader(makeBmp(3000, 3000))).toBeNull();
    expect(
      readImageHeader(new Uint8Array([0x01, 0x02, 0x03, 0x04])),
    ).toBeNull();
    expect(
      readImageHeader(
        makeWebp([makeVp8xChunk(10, 10), makeVp8lChunk(8000, 8000)]),
      ),
    ).toBeNull();
  });

  test("rejects PNG duplicate IHDR and IDAT deflate bombs before raster decoding", () => {
    // Duplicate IHDR trying to overwrite 1x1 with 8000x8000.
    const dupIhdr = makePng(1, 1, {
      rawPayload: new Uint8Array(4),
      extraChunks: [makeIhdr(8000, 8000)],
    });
    expect(readImageHeader(dupIhdr)).toBeNull();

    // 1x1 greyscale PNG whose IDAT inflates to 500 KB of zeros (expected max is 2 bytes).
    const deflateBomb = makePng(1, 1, {
      colorType: 0,
      rawPayload: new Uint8Array(500_000),
      deflateLevel: 9,
    });
    expect(deflateBomb.byteLength).toBeLessThan(2_000);
    expect(readImageHeader(deflateBomb)).toBeNull();
  });

  test("rejects animated WebP smuggling an oversized nested bitstream inside ANMF", () => {
    const smuggled = makeWebp([
      makeVp8xChunk(1, 1),
      makeRiffChunk("ANIM", new Uint8Array(6)),
      makeAnmfChunk(1, 1, [makeVp8lChunk(6000, 6000)]),
    ]);
    expect(readImageHeader(smuggled)).toBeNull();
  });

  test("rejects GIFs whose Frame 0 descriptor overflows or exceeds screen geometry", () => {
    // Tiny logical screen with oversized Frame 0 descriptor.
    expect(
      readImageHeader(makeGif(10, 10, { frameW: 8000, frameH: 8000 })),
    ).toBeNull();
    // Sparse-blit case: wide thin screen + tall square frame.
    expect(
      readImageHeader(makeGif(65535, 381, { frameW: 4096, frameH: 4096 })),
    ).toBeNull();
    // Frame 0 offset overflows logical screen right/bottom edge.
    expect(
      readImageHeader(
        makeGif(200, 200, { frameX: 150, frameW: 100, frameH: 100 }),
      ),
    ).toBeNull();
  });

  test("rejects WebP nested ANMF, partial ANMF tail, BMP palette bomb, 16-bit BMP, GIF 0x21 0xff differential, and JPEG truncated at SOS", () => {
    // Nested ANMF inside ANMF alongside a valid 1x1 frame.
    const nestedAnmf = makeWebp([
      makeVp8xChunk(1, 1),
      makeRiffChunk("ANIM", new Uint8Array(6)),
      makeAnmfChunk(1, 1, [
        makeVp8lChunk(1, 1),
        makeAnmfChunk(1, 1, [makeVp8lChunk(2500, 2500)]),
      ]),
    ]);
    expect(readImageHeader(nestedAnmf)).toBeNull();

    // Partial trailing bytes inside ANMF.
    const validInner = makeVp8lChunk(8, 8);
    const badTailPayload = new Uint8Array(16 + validInner.length + 3);
    badTailPayload.set(validInner, 16);
    const partialTailWebp = makeWebp([
      makeVp8xChunk(8, 8),
      makeRiffChunk("ANIM", new Uint8Array(6)),
      makeRiffChunk("ANMF", badTailPayload),
    ]);
    expect(readImageHeader(partialTailWebp)).toBeNull();

    // BMP biClrUsed oversized palette: 1x1 8-bit BMP claiming 50M palette colors.
    const paletteBomb = new Uint8Array(58);
    paletteBomb[0] = 0x42;
    paletteBomb[1] = 0x4d;
    const pbv = new DataView(paletteBomb.buffer);
    pbv.setUint32(2, 58, true);
    pbv.setUint32(10, 54, true);
    pbv.setUint32(14, 40, true);
    pbv.setUint32(18, 1, true);
    pbv.setInt32(22, 1, true);
    pbv.setUint16(26, 1, true);
    pbv.setUint16(28, 8, true);
    pbv.setUint32(46, 50_000_000, true);
    expect(readImageHeader(paletteBomb)).toBeNull();

    // 16-bit BMP rejected because jsPDF miscolors RGB555.
    const bmp16 = makeBmp(4, 4);
    new DataView(bmp16.buffer).setUint16(28, 16, true);
    expect(readImageHeader(bmp16)).toBeNull();

    // GIF 0x21 0xff 0x00 omggif differential smuggling a 4000x4000 Frame 0.
    const gifDiff = new Uint8Array(54);
    gifDiff.set(ascii("GIF89a"), 0);
    const gdv = new DataView(gifDiff.buffer);
    gdv.setUint16(6, 10, true);
    gdv.setUint16(8, 10, true);
    gifDiff.set([0x21, 0xff, 0x00], 13);
    gifDiff[16] = 0x2c;
    gdv.setUint16(21, 1, true);
    gdv.setUint16(23, 1, true);
    gifDiff.set([0x02, 0x02, 0x44, 0x01, 0x00], 26);
    gifDiff[32] = 0x2c;
    gdv.setUint16(37, 4000, true);
    gdv.setUint16(39, 4000, true);
    gifDiff.set([0x02, 0x02, 0x44, 0x01, 0x00, 0x3b], 42);
    expect(readImageHeader(gifDiff)).toBeNull();

    // JPEG truncated immediately at SOS marker.
    const fullJpeg = makeJpeg(64, 48);
    const sosIdx = fullJpeg.findIndex(
      (b, i) => b === 0xff && fullJpeg[i + 1] === 0xda,
    );
    expect(readImageHeader(fullJpeg.slice(0, sosIdx + 2))).toBeNull();
  });

  test("handles dynamic Huffman PNGs, multi-IDAT PNGs, Adam7 interlaced PNGs, and strips iCCP chunks", async () => {
    const { preparePdfImage } = await import("./pdf-image");

    // Dynamic Huffman + multi-IDAT PNG with an iCCP bomb chunk.
    const raw = new Uint8Array(20 * (1 + 100 * 3));
    for (let i = 0; i < raw.length; i++) raw[i] = (i * 37 + (i >> 3)) & 0xff;
    const compressed = new Uint8Array(deflateSync(raw, { level: 6 }));
    const half = Math.floor(compressed.length / 2);
    const sig = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    const ihdr = makeIhdr(100, 20, 8, 2, 0);
    const iccpPayload = new Uint8Array([
      ...ascii("Display P3"),
      0x00,
      0x00,
      ...new Uint8Array(deflateSync(new Uint8Array(500_000), { level: 9 })),
    ]);
    const iccp = makePngChunk("iCCP", iccpPayload);
    const idat1 = makePngChunk("IDAT", compressed.subarray(0, half));
    const idat2 = makePngChunk("IDAT", compressed.subarray(half));
    const iend = makePngChunk("IEND", new Uint8Array(0));
    const parts = [sig, ihdr, iccp, idat1, idat2, iend];
    const multiIdatPng = new Uint8Array(
      parts.reduce((s, p) => s + p.length, 0),
    );
    let pos = 0;
    for (const p of parts) {
      multiIdatPng.set(p, pos);
      pos += p.length;
    }

    const prepared = preparePdfImage(multiIdatPng);
    expect(prepared).not.toBeNull();
    expect(prepared?.width).toBe(100);
    expect(prepared?.height).toBe(20);
    expect(prepared!.bytes.length).toBe(multiIdatPng.length - iccp.length);
    const asLatin1 = Buffer.from(prepared!.bytes).toString("latin1");
    expect(asLatin1).not.toInclude("iCCP");
    expect(asLatin1).not.toInclude("Display P3");

    // Adam7 interlaced 9x9 RGBA PNG: exact interlaced inflated size (343 B) passes, +1 B fails.
    const adam7Exact = makePng(9, 9, {
      colorType: 6,
      interlace: 1,
      rawPayload: new Uint8Array(343),
    });
    expect(readImageHeader(adam7Exact)).toEqual({
      width: 9,
      height: 9,
      format: "PNG",
    });
    const adam7Over = makePng(9, 9, {
      colorType: 6,
      interlace: 1,
      rawPayload: new Uint8Array(344),
    });
    expect(readImageHeader(adam7Over)).toBeNull();
  });

  test("rejects indexed BMP with DIB header > 40 bytes, non-BGRA 32-bit BI_BITFIELDS BMP, and normalizes BMP subarray views", async () => {
    const { preparePdfImage } = await import("./pdf-image");

    // Helper to build a valid 2x2 indexed 8-bit BMP with configurable DIB header size.
    const makeIndexedBmp = (
      headerSize: number,
      opts?: { colors?: number; offsetOverride?: number },
    ): Uint8Array => {
      const paletteBytes = (opts?.colors ?? 2) * 4;
      const offset = opts?.offsetOverride ?? 14 + headerSize + paletteBytes;
      const rowStride = 4; // 2 bytes rounded up to 4-byte multiple
      const pixelBytes = rowStride * 2;
      const buf = new Uint8Array(
        Math.max(offset + pixelBytes, 14 + headerSize),
      );
      buf[0] = 0x42;
      buf[1] = 0x4d;
      const dv = new DataView(buf.buffer);
      dv.setUint32(2, buf.length, true);
      dv.setUint32(10, offset, true);
      dv.setUint32(14, headerSize, true);
      dv.setUint32(18, 2, true);
      dv.setInt32(22, 2, true);
      dv.setUint16(26, 1, true);
      dv.setUint16(28, 8, true);
      dv.setUint32(46, opts?.colors ?? 2, true);
      return buf;
    };

    // Standard 40-byte BITMAPINFOHEADER indexed BMP passes.
    expect(readImageHeader(makeIndexedBmp(40))).toEqual({
      width: 2,
      height: 2,
      format: "BMP",
    });
    // 124-byte V5 DIB indexed BMP rejected (jsPDF reads palette at fixed offset 54).
    expect(readImageHeader(makeIndexedBmp(124))).toBeNull();
    // Palette length > 1 << bitPP rejected even when offset is large enough.
    expect(readImageHeader(makeIndexedBmp(40, { colors: 300 }))).toBeNull();
    // Palette overlapping pixel offset rejected even when colors <= 1 << bitPP.
    expect(
      readImageHeader(makeIndexedBmp(40, { colors: 2, offsetOverride: 54 })),
    ).toBeNull();

    // 32-bit BI_BITFIELDS BMP: BGRA masks accepted, RGBA masks rejected.
    const makeBitfieldsBmp = (r: number, g: number, b: number): Uint8Array => {
      const headerSize = 108; // V4 DIB
      const offset = 14 + headerSize;
      const buf = new Uint8Array(offset + 2 * 2 * 4);
      buf[0] = 0x42;
      buf[1] = 0x4d;
      const dv = new DataView(buf.buffer);
      dv.setUint32(2, buf.length, true);
      dv.setUint32(10, offset, true);
      dv.setUint32(14, headerSize, true);
      dv.setUint32(18, 2, true);
      dv.setInt32(22, 2, true);
      dv.setUint16(26, 1, true);
      dv.setUint16(28, 32, true);
      dv.setUint32(30, 3, true); // BI_BITFIELDS
      dv.setUint32(54, r, true);
      dv.setUint32(58, g, true);
      dv.setUint32(62, b, true);
      return buf;
    };
    expect(
      readImageHeader(makeBitfieldsBmp(0x00ff0000, 0x0000ff00, 0x000000ff)),
    ).toEqual({ width: 2, height: 2, format: "BMP" });
    expect(
      readImageHeader(makeBitfieldsBmp(0x000000ff, 0x0000ff00, 0x00ff0000)),
    ).toBeNull();

    // Subarray BMP view (both Uint8Array and Node/Bun Buffer) is normalized to a zero-offset standalone buffer.
    const validBmp = makeIndexedBmp(40);
    const backing = new Uint8Array(validBmp.length + 16);
    backing.set(validBmp, 8);
    const view = backing.subarray(8, 8 + validBmp.length);
    const prepared = preparePdfImage(view);
    expect(prepared).not.toBeNull();
    expect(prepared!.bytes.byteOffset).toBe(0);
    expect(prepared!.bytes.byteLength).toBe(prepared!.bytes.buffer.byteLength);

    const nodeBuf = Buffer.alloc(validBmp.length + 16);
    nodeBuf.set(validBmp, 8);
    const bufView = nodeBuf.subarray(8, 8 + validBmp.length);
    const bufPrepared = preparePdfImage(bufView);
    expect(bufPrepared).not.toBeNull();
    expect(bufPrepared!.bytes.byteOffset).toBe(0);
    expect(bufPrepared!.bytes.byteLength).toBe(
      bufPrepared!.bytes.buffer.byteLength,
    );

    // 1-bit and 4-bit BMPs rejected (jsPDF bit1/bit4 swap red and blue).
    for (const bitPP of [1, 4]) {
      const b = makeIndexedBmp(40, { colors: 2 });
      new DataView(b.buffer).setUint16(28, bitPP, true);
      expect(readImageHeader(b)).toBeNull();
    }

    // 32-bit BI_BITFIELDS with offset < 66 rejected.
    const shortBitfields = makeBitfieldsBmp(0x00ff0000, 0x0000ff00, 0x000000ff);
    new DataView(shortBitfields.buffer).setUint32(14, 40, true);
    new DataView(shortBitfields.buffer).setUint32(10, 62, true);
    expect(readImageHeader(shortBitfields)).toBeNull();
  });

  test("rejects 16-bit alpha PNGs, DHT-before-SOF / SOF9 JPEGs, and composites GIF Frame 0 transparency / partial frames cleanly", async () => {
    // 16-bit PNGs with alpha (color types 4 and 6) rejected; 16-bit RGB (color type 2) accepted.
    const rgb16 = makePng(4, 4, { bitDepth: 16, colorType: 2 });
    const rgb8 = makePng(4, 4, { bitDepth: 8, colorType: 2 });
    expect(readImageHeader(rgb16)).toEqual({
      width: 4,
      height: 4,
      format: "PNG",
    });
    // 16-bit estimate must exceed 8-bit estimate.
    expect(preparePdfImage(rgb16)!.estimatedPdfBytes).toBeGreaterThan(
      preparePdfImage(rgb8)!.estimatedPdfBytes,
    );
    expect(
      readImageHeader(makePng(4, 4, { bitDepth: 16, colorType: 4 })),
    ).toBeNull();
    expect(
      readImageHeader(makePng(4, 4, { bitDepth: 16, colorType: 6 })),
    ).toBeNull();

    // Indexed PNG with tRNS estimates larger than without tRNS.
    const idxRaw = new Uint8Array(4 * (1 + 4));
    const idxCompressed = new Uint8Array(deflateSync(idxRaw));
    const sig = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    const idxIhdr = makeIhdr(4, 4, 8, 3, 0);
    const plte = makePngChunk("PLTE", new Uint8Array([255, 0, 0, 0, 255, 0]));
    const trns = makePngChunk("tRNS", new Uint8Array([0, 255]));
    const idxIdat = makePngChunk("IDAT", idxCompressed);
    const idxIend = makePngChunk("IEND", new Uint8Array(0));
    const concat = (arrs: Uint8Array[]): Uint8Array => {
      const out = new Uint8Array(arrs.reduce((s, a) => s + a.length, 0));
      let p = 0;
      for (const a of arrs) {
        out.set(a, p);
        p += a.length;
      }
      return out;
    };
    const idxOpaque = concat([sig, idxIhdr, plte, idxIdat, idxIend]);
    const idxAlpha = concat([sig, idxIhdr, plte, trns, idxIdat, idxIend]);
    expect(preparePdfImage(idxAlpha)!.estimatedPdfBytes).toBeGreaterThan(
      preparePdfImage(idxOpaque)!.estimatedPdfBytes,
    );

    // JPEG with DHT (0xc4) before SOF0 (0xc0) rejected (jsPDF treats 0xc4 as SOF).
    const dhtBeforeSof = new Uint8Array([
      0xff,
      0xd8, // SOI
      0xff,
      0xe0,
      0x00,
      0x04,
      0x00,
      0x00, // APP0 (len 4)
      0xff,
      0xc4,
      0x00,
      0x04,
      0x00,
      0x00, // DHT before SOF0
      0xff,
      0xc0,
      0x00,
      0x0b,
      0x08,
      0x00,
      0x10,
      0x00,
      0x20,
      0x03,
      0x01,
      0x11,
      0x00, // SOF0 32x16
      0xff,
      0xda,
      0x00,
      0x08,
      0x01,
      0x01,
      0x00,
      0x00,
      0x3f,
      0x00, // SOS
      0x00,
      0xff,
      0xd9, // scan + EOI
    ]);
    expect(readImageHeader(dhtBeforeSof)).toBeNull();

    // Arithmetic-coded JPEG (SOF9 = 0xc9) rejected (jsPDF only checks 0xc0..0xc7).
    const sof9Jpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc9, 0x00, 0x0b,
      0x08, 0x00, 0x10, 0x00, 0x20, 0x03, 0x01, 0x11, 0x00, 0xff, 0xda, 0x00,
      0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x00, 0xff, 0xd9,
    ]);
    expect(readImageHeader(sof9Jpeg)).toBeNull();

    // Transparent Frame 0 GIF has transparency flag cleared and transparent palette entry set to white.
    const transGif = new Uint8Array([
      ...ascii("GIF89a"),
      4,
      0,
      4,
      0, // screen 4x4
      0x80,
      0,
      0, // global palette flag (2 colors = 6 bytes)
      0x00,
      0xff,
      0x00, // index 0: green (transparent)
      0xff,
      0x00,
      0x00, // index 1: red
      0x21,
      0xf9,
      0x04,
      0x01,
      0x00,
      0x00,
      0x00,
      0x00, // GCE: transparent flag=1, index=0
      0x2c,
      0,
      0,
      0,
      0,
      4,
      0,
      4,
      0,
      0, // Frame 0: 4x4 at (0,0)
      0x02,
      0x02,
      0x44,
      0x01,
      0x00,
      0x3b,
    ]);
    const prepTrans = preparePdfImage(transGif);
    expect(prepTrans).not.toBeNull();
    // Transparent palette entry 0 (bytes 13..15) rewritten to white (0xff, 0xff, 0xff).
    expect(Array.from(prepTrans!.bytes.subarray(13, 16))).toEqual([
      255, 255, 255,
    ]);
    // GCE packed byte (byte 22) has transparent flag (bit 0) cleared.
    expect((prepTrans!.bytes[22] ?? 1) & 1).toBe(0);

    // Partial Frame 0 GIF (20x15 on 40x20 screen) rewrites logical screen to Frame 0 and zeros origin.
    const partialGif = new Uint8Array([
      ...ascii("GIF89a"),
      40,
      0,
      20,
      0, // screen 40x20
      0x80,
      0,
      0,
      0xff,
      0x00,
      0x00,
      0x00,
      0x00,
      0xff,
      0x2c,
      5,
      0,
      2,
      0,
      20,
      0,
      15,
      0,
      0, // Frame 0: 20x15 at (5,2)
      0x02,
      0x02,
      0x44,
      0x01,
      0x00,
      0x3b,
    ]);
    const prepPartial = preparePdfImage(partialGif);
    expect(prepPartial).not.toBeNull();
    expect(prepPartial!.width).toBe(20);
    expect(prepPartial!.height).toBe(15);
    const pdv = new DataView(prepPartial!.bytes.buffer);
    expect(pdv.getUint16(6, true)).toBe(20);
    expect(pdv.getUint16(8, true)).toBe(15);
    expect(pdv.getUint16(20, true)).toBe(0);
    expect(pdv.getUint16(22, true)).toBe(0);
  });

  test("rejects GIF Plain Text (0x01), invalid 0xf9 / unknown extension, and bad blocks after Frame 0, plus JPEG/WebP guard edge cases", () => {
    const makeGifWithExt = (
      extBytes: number[],
      tailBytes: number[] = [0x3b],
    ): Uint8Array => {
      const head = new Uint8Array(13);
      head.set(ascii("GIF89a"), 0);
      const dv = new DataView(head.buffer);
      dv.setUint16(6, 4, true);
      dv.setUint16(8, 4, true);
      const frame = [
        0x2c,
        0,
        0,
        0,
        0,
        4,
        0,
        4,
        0,
        0, // Image descriptor 4x4
        0x02,
        0x02,
        0x44,
        0x01,
        0x00, // LZW data
      ];
      return new Uint8Array([...head, ...extBytes, ...frame, ...tailBytes]);
    };

    // Valid 0xf9 Graphic Control Extension passes.
    expect(
      readImageHeader(
        makeGifWithExt([0x21, 0xf9, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00]),
      ),
    ).toEqual({ width: 4, height: 4, format: "GIF" });
    // Plain Text Extension (0x01) rejected (omggif throws on 0x01).
    expect(
      readImageHeader(
        makeGifWithExt([0x21, 0x01, 0x0c, ...new Array(12).fill(0), 0x00]),
      ),
    ).toBeNull();
    // Invalid 0xf9 length / terminator rejected.
    expect(
      readImageHeader(
        makeGifWithExt([0x21, 0xf9, 0x03, 0x00, 0x00, 0x00, 0x00]),
      ),
    ).toBeNull();
    expect(
      readImageHeader(
        makeGifWithExt([0x21, 0xf9, 0x04, 0x00, 0x00, 0x00, 0x00, 0x01]),
      ),
    ).toBeNull();
    // Unknown extension label rejected.
    expect(readImageHeader(makeGifWithExt([0x21, 0xaa, 0x00]))).toBeNull();
    // Corrupt block after Frame 0 rejected (omggif scans the entire file).
    expect(readImageHeader(makeGifWithExt([], [0x99, 0x3b]))).toBeNull();

    // WebP VP8X nested inside ANMF rejected.
    const nestedVp8x = makeWebp([
      makeVp8xChunk(4, 4),
      makeRiffChunk("ANIM", new Uint8Array(6)),
      makeAnmfChunk(4, 4, [makeVp8lChunk(4, 4), makeVp8xChunk(4, 4)]),
    ]);
    expect(readImageHeader(nestedVp8x)).toBeNull();

    // JPEG with intact SOS header but missing EOI rejected.
    const fullJpeg = makeJpeg(16, 16);
    expect(readImageHeader(fullJpeg.slice(0, fullJpeg.length - 2))).toBeNull();

    // JPEG with invalid SOS length (< 6) rejected.
    const badSosLen = fullJpeg.slice();
    const sosIdx = badSosLen.findIndex(
      (b, i) => b === 0xff && badSosLen[i + 1] === 0xda,
    );
    badSosLen[sosIdx + 2] = 0x00;
    badSosLen[sosIdx + 3] = 0x04;
    expect(readImageHeader(badSosLen)).toBeNull();
  });

  test("createPdfImageSession caches per export, assigns unique aliases, enforces budget, and refunds released failures", async () => {
    const { createPdfImageSession } = await import("./pdf-image");

    const pngA = makePng(10, 10, { colorType: 2 });
    const pngB = makePng(10, 10, { colorType: 2 });
    const estA = createPdfImageSession().prepare(pngA)!.estimatedPdfBytes;
    const cap = estA + Math.floor(estA / 2);
    const session = createPdfImageSession(cap);

    const first = session.prepare(pngA);
    expect(first).not.toBeNull();
    expect(first!.alias).toBeTruthy();
    // Repeated lookup returns exact cached object with same alias and does not double-charge.
    expect(session.prepare(pngA)).toBe(first);
    expect(session.usedBytes).toBe(estA);

    // Distinct second buffer pushes total > cap -> temporarily rejected.
    expect(session.prepare(pngB)).toBeNull();
    expect(session.usedBytes).toBe(estA);

    // Releasing a failed embed refunds its reserved budget, prevents retrying the
    // failed buffer, and lets the previously capacity-denied buffer fit.
    session.release(pngA);
    expect(session.usedBytes).toBe(0);
    expect(session.prepare(pngA)).toBeNull();
    const admittedB = session.prepare(pngB);
    expect(admittedB).not.toBeNull();
    expect(admittedB!.alias).not.toBe(first!.alias);

    // A fresh session starts with a fresh cache and budget (no cross-export staleness).
    const fresh = createPdfImageSession(cap);
    expect(fresh.prepare(pngB)).not.toBeNull();
  });

  test("GIF local-palette rewrite preserves caller bytes and rejects out-of-range transparent indices", () => {
    // 2x2 GIF with 2-entry global palette (green, blue) and 2-entry local palette
    // (red, black) with GCE transparent index 1 -> local palette index 1 becomes white,
    // global palette stays untouched, and caller's buffer is not mutated in place.
    const localGif = new Uint8Array([
      0x47,
      0x49,
      0x46,
      0x38,
      0x39,
      0x61,
      0x02,
      0x00,
      0x02,
      0x00,
      0x80,
      0x00,
      0x00,
      0x00,
      0xff,
      0x00,
      0x00,
      0x00,
      0xff, // global palette (offset 13)
      0x21,
      0xf9,
      0x04,
      0x01,
      0x00,
      0x00,
      0x01,
      0x00, // GCE: transFlag=1, transIdx=1
      0x2c,
      0x00,
      0x00,
      0x00,
      0x00,
      0x02,
      0x00,
      0x02,
      0x00,
      0x80, // local palette flag
      0xff,
      0x00,
      0x00,
      0x10,
      0x20,
      0x30, // local palette (offset 37)
      0x02,
      0x02,
      0x44,
      0x01,
      0x00,
      0x3b,
    ]);
    const originalCopy = new Uint8Array(localGif);
    const prepared = preparePdfImage(localGif);
    expect(prepared).not.toBeNull();
    // Caller's buffer is untouched.
    expect(Buffer.compare(localGif, originalCopy)).toBe(0);
    // Global palette untouched; local palette index 1 rewritten to white.
    expect(Array.from(prepared!.bytes.subarray(13, 19))).toEqual([
      0x00, 0xff, 0x00, 0x00, 0x00, 0xff,
    ]);
    expect(Array.from(prepared!.bytes.subarray(40, 43))).toEqual([
      0xff, 0xff, 0xff,
    ]);

    // Transparent index past the 2-entry palette is rejected.
    const oobGif = new Uint8Array(localGif);
    oobGif[25] = 2; // transIdx = 2 (>= 2 entries)
    expect(preparePdfImage(oobGif)).toBeNull();
  });

  test("rejects 2-component JPEG and counts both filter bytes on RGBA PNG", () => {
    const twoCompJpeg = makeJpeg(16, 16);
    const sofIdx = twoCompJpeg.findIndex(
      (b, i) => b === 0xff && twoCompJpeg[i + 1] === 0xc0,
    );
    twoCompJpeg[sofIdx + 9] = 2; // 2 components (unsupported by PDF DeviceGray/RGB/CMYK)
    expect(preparePdfImage(twoCompJpeg)).toBeNull();

    // RGBA8 splits into colour (3 B/px + 1 filter/row) and SMask (1 B/px + 1 filter/row).
    const h = 4000;
    const w = 1;
    const rgba = makePng(w, h, { colorType: 6, bitDepth: 8 });
    const est = preparePdfImage(rgba)!.estimatedPdfBytes;
    const minWithBothFilters = h * (1 + 3) + h * (1 + 1);
    expect(est).toBeGreaterThanOrEqual(minWithBothFilters);
  });
});
