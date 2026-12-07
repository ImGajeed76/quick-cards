import { verifyZlibInflateWithinLimit } from "./pdf-png-inflate";

/** Upper bound on decoded pixel count for PNG/JPEG images. */
export const MAX_IMAGE_PIXELS = 25_000_000;

/**
 * Tighter pixel budget for formats jsPDF decodes into a plain JS RGBA array
 * and re-encodes as JPEG (GIF, WebP, BMP). 4 MP keeps worst-case peak memory
 * around ~300-460 MB instead of >1 GB in browser tabs and MV3 service workers.
 */
export const MAX_REENCODED_IMAGE_PIXELS = 4_000_000;

/**
 * Per-document cap on estimated retained image bytes inside jsPDF so a deck
 * of individually valid images cannot exceed V8's string serialization limit.
 */
export const MAX_DOCUMENT_IMAGE_BYTES = 128 * 1024 * 1024;

export type PdfImageFormat = "PNG" | "JPEG" | "GIF" | "WEBP" | "BMP";

export interface ImageHeader {
  width: number;
  height: number;
  format: PdfImageFormat;
}

export interface PreparedPdfImage extends ImageHeader {
  /** Image bytes ready for jsPDF (for PNGs, any `iCCP` chunks are stripped). */
  bytes: Uint8Array;
  /** Conservative estimate of stream bytes retained by jsPDF for this image. */
  estimatedPdfBytes: number;
}

export interface SessionPdfImage extends PreparedPdfImage {
  /** Unique document-scoped jsPDF alias preventing prefix-hash collisions. */
  alias: string;
}

export interface PdfImageSession {
  /** Validates headers and checks current budget fit without reserving bytes. */
  peek(bytes: Uint8Array): PreparedPdfImage | null;
  /** Validates and admits an image against this export's cache and byte budget. */
  prepare(bytes: Uint8Array): SessionPdfImage | null;
  /** Refunds reserved bytes and blacklists a buffer if jsPDF fails to embed it. */
  release(bytes: Uint8Array): void;
  /** Total estimated image bytes admitted so far in this export. */
  readonly usedBytes: number;
}

const ADAM7_X_START = [0, 4, 0, 2, 0, 1, 0] as const;
const ADAM7_X_STEP = [8, 8, 4, 4, 2, 2, 1] as const;
const ADAM7_Y_START = [0, 0, 4, 0, 2, 0, 1] as const;
const ADAM7_Y_STEP = [8, 8, 8, 4, 4, 2, 2] as const;

function u16le(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8);
}

function u16be(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);
}

function u24le(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] ?? 0) |
    ((bytes[offset + 1] ?? 0) << 8) |
    ((bytes[offset + 2] ?? 0) << 16)
  );
}

function u32be(bytes: Uint8Array, offset: number): number {
  return (
    (((bytes[offset] ?? 0) << 24) |
      ((bytes[offset + 1] ?? 0) << 16) |
      ((bytes[offset + 2] ?? 0) << 8) |
      (bytes[offset + 3] ?? 0)) >>>
    0
  );
}

function u32le(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) |
      ((bytes[offset + 1] ?? 0) << 8) |
      ((bytes[offset + 2] ?? 0) << 16) |
      ((bytes[offset + 3] ?? 0) << 24)) >>>
    0
  );
}

function i32le(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] ?? 0) |
    ((bytes[offset + 1] ?? 0) << 8) |
    ((bytes[offset + 2] ?? 0) << 16) |
    ((bytes[offset + 3] ?? 0) << 24)
  );
}

function matchAscii(bytes: Uint8Array, offset: number, text: string): boolean {
  if (offset + text.length > bytes.length) return false;
  for (let i = 0; i < text.length; i++) {
    if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

function withinPixelBudget(
  width: number,
  height: number,
  maxPixels: number,
): boolean {
  return width > 0 && height > 0 && width * height <= maxPixels;
}

function isJpegSofMarker(marker: number): boolean {
  return (
    (marker >= 0xc0 && marker <= 0xc3) ||
    (marker >= 0xc5 && marker <= 0xc7) ||
    (marker >= 0xc9 && marker <= 0xcb) ||
    (marker >= 0xcd && marker <= 0xcf)
  );
}

function pngBitsPerPixel(bitDepth: number, colorType: number): number | null {
  switch (colorType) {
    case 0:
      return bitDepth === 1 ||
        bitDepth === 2 ||
        bitDepth === 4 ||
        bitDepth === 8 ||
        bitDepth === 16
        ? bitDepth
        : null;
    case 2:
      return bitDepth === 8 || bitDepth === 16 ? bitDepth * 3 : null;
    case 3:
      return bitDepth === 1 ||
        bitDepth === 2 ||
        bitDepth === 4 ||
        bitDepth === 8
        ? bitDepth
        : null;
    case 4:
      return bitDepth === 8 || bitDepth === 16 ? bitDepth * 2 : null;
    case 6:
      return bitDepth === 8 || bitDepth === 16 ? bitDepth * 4 : null;
    default:
      return null;
  }
}

function expectedPngInflatedBytes(
  width: number,
  height: number,
  bitsPerPixel: number,
  interlace: number,
): number {
  if (interlace === 0) {
    return height * (1 + Math.ceil((width * bitsPerPixel) / 8));
  }
  let total = 0;
  for (let p = 0; p < 7; p++) {
    const xStart = ADAM7_X_START[p] ?? 0;
    const xStep = ADAM7_X_STEP[p] ?? 1;
    const yStart = ADAM7_Y_START[p] ?? 0;
    const yStep = ADAM7_Y_STEP[p] ?? 1;
    const passW = width > xStart ? Math.ceil((width - xStart) / xStep) : 0;
    const passH = height > yStart ? Math.ceil((height - yStart) / yStep) : 0;
    if (passW > 0 && passH > 0) {
      total += passH * (1 + Math.ceil((passW * bitsPerPixel) / 8));
    }
  }
  return total;
}

function readPngHeader(bytes: Uint8Array): PreparedPdfImage | null {
  if (bytes.length < 33) return null;
  if (
    bytes[0] !== 0x89 ||
    bytes[1] !== 0x50 ||
    bytes[2] !== 0x4e ||
    bytes[3] !== 0x47 ||
    bytes[4] !== 0x0d ||
    bytes[5] !== 0x0a ||
    bytes[6] !== 0x1a ||
    bytes[7] !== 0x0a
  ) {
    return null;
  }
  if (u32be(bytes, 8) !== 13 || !matchAscii(bytes, 12, "IHDR")) return null;

  const width = u32be(bytes, 16);
  const height = u32be(bytes, 20);
  if (!withinPixelBudget(width, height, MAX_IMAGE_PIXELS)) return null;

  const bitDepth = bytes[24] ?? 0;
  const colorType = bytes[25] ?? 0;
  const compression = bytes[26] ?? 0;
  const filter = bytes[27] ?? 0;
  const interlace = bytes[28] ?? 0;
  if (compression !== 0 || filter !== 0 || (interlace !== 0 && interlace !== 1))
    return null;

  const bpp = pngBitsPerPixel(bitDepth, colorType);
  if (bpp === null) return null;
  // jsPDF processAlphaPNG reads fast-png's native Uint16Array as big-endian, swapping sample bytes.
  if (bitDepth === 16 && (colorType === 4 || colorType === 6)) return null;

  // Walk chunks to reject duplicate IHDR or truncation, and strip unused iCCP
  // profiles so fast-png cannot inflate unbounded or truncated profile streams.
  const idatChunks: Uint8Array[] = [];
  const keptSlices: Uint8Array[] = [bytes.subarray(0, 33)];
  let hasIccp = false;
  let hasTrns = false;
  let sawIend = false;
  let pos = 33; // After 8-byte signature + 25-byte IHDR chunk.
  while (pos + 12 <= bytes.length) {
    const chunkLen = u32be(bytes, pos);
    const dataStart = pos + 8;
    const chunkEnd = dataStart + chunkLen + 4; // +4 for CRC.
    if (chunkEnd > bytes.length) return null;

    if (matchAscii(bytes, pos + 4, "IHDR")) return null; // Duplicate IHDR.
    if (matchAscii(bytes, pos + 4, "iCCP")) {
      hasIccp = true;
    } else {
      keptSlices.push(bytes.subarray(pos, chunkEnd));
      if (matchAscii(bytes, pos + 4, "IDAT")) {
        if (chunkLen > 0)
          idatChunks.push(bytes.subarray(dataStart, dataStart + chunkLen));
      } else if (matchAscii(bytes, pos + 4, "tRNS")) {
        hasTrns = true;
      } else if (matchAscii(bytes, pos + 4, "IEND")) {
        if (chunkLen !== 0) return null;
        sawIend = true;
        break;
      }
    }
    pos = chunkEnd;
  }
  if (!sawIend || idatChunks.length === 0) return null;

  const maxInflated = expectedPngInflatedBytes(width, height, bpp, interlace);
  if (!verifyZlibInflateWithinLimit(idatChunks, maxInflated)) return null;

  let cleanBytes = bytes;
  if (hasIccp) {
    const total = keptSlices.reduce((sum, slice) => sum + slice.length, 0);
    cleanBytes = new Uint8Array(total);
    let outPos = 0;
    for (const slice of keptSlices) {
      cleanBytes.set(slice, outPos);
      outPos += slice.length;
    }
  }

  // Estimate retained PDF stream bytes including per-row filter bytes, SMask, and Flate overhead.
  let colorStream: number;
  let alphaStream: number;
  if (colorType === 4 || colorType === 6) {
    const colorBpp = (colorType === 4 ? 1 : 3) * bitDepth;
    colorStream = height * (1 + Math.ceil((width * colorBpp) / 8));
    alphaStream = height * (1 + Math.ceil((width * bitDepth) / 8));
  } else {
    colorStream = height * (1 + Math.ceil((width * bpp) / 8));
    alphaStream = colorType === 3 && hasTrns ? height * (1 + width) : 0;
  }
  const rawTotal = colorStream + alphaStream;
  const flateOverhead =
    Math.ceil(rawTotal / 16384) * 5 + 64 + (colorType === 3 ? 768 : 0);

  return {
    width,
    height,
    format: "PNG",
    bytes: cleanBytes,
    estimatedPdfBytes: rawTotal + flateOverhead,
  };
}

function skipGifSubBlocks(bytes: Uint8Array, start: number): number {
  let pos = start;
  while (pos < bytes.length) {
    const subLen = bytes[pos++] ?? 0;
    if (subLen === 0) return pos;
    pos += subLen;
    if (pos > bytes.length) return -1;
  }
  return -1;
}

function readGifHeader(bytes: Uint8Array): PreparedPdfImage | null {
  if (bytes.length < 14) return null;
  if (!matchAscii(bytes, 0, "GIF87a") && !matchAscii(bytes, 0, "GIF89a"))
    return null;

  const screenW = u16le(bytes, 6);
  const screenH = u16le(bytes, 8);
  if (!withinPixelBudget(screenW, screenH, MAX_REENCODED_IMAGE_PIXELS))
    return null;

  const packed = bytes[10] ?? 0;
  const globalPaletteOffset = 13;
  const globalPaletteSize =
    (packed & 0x80) !== 0 ? 1 << ((packed & 0x07) + 1) : 0;
  let pos = 13 + globalPaletteSize * 3;
  if (pos >= bytes.length) return null;

  // Walk all blocks matching omggif's switch and capture Frame 0's GCE and palette.
  let hasFrame0 = false;
  let frame0GcePackedPos = -1;
  let frame0TransparentIndex = -1;
  let frame0DescPos = -1;
  let frame0X = 0;
  let frame0Y = 0;
  let frame0W = 0;
  let frame0H = 0;
  let frame0PaletteOffset = globalPaletteOffset;
  let frame0PaletteSize = globalPaletteSize;

  while (pos < bytes.length) {
    const blockId = bytes[pos++] ?? 0;
    if (blockId === 0x21) {
      if (pos >= bytes.length) return null;
      const label = bytes[pos++] ?? 0;
      if (label === 0xf9) {
        if (
          pos + 5 >= bytes.length ||
          bytes[pos] !== 0x04 ||
          bytes[pos + 5] !== 0x00
        ) {
          return null;
        }
        if (!hasFrame0) {
          const gcePacked = bytes[pos + 1] ?? 0;
          frame0GcePackedPos = pos + 1;
          frame0TransparentIndex =
            (gcePacked & 1) !== 0 ? (bytes[pos + 4] ?? 0) : -1;
        }
        pos += 6;
      } else if (label === 0xff) {
        if (
          pos >= bytes.length ||
          bytes[pos] !== 0x0b ||
          pos + 12 > bytes.length
        )
          return null;
        pos += 12;
        pos = skipGifSubBlocks(bytes, pos);
        if (pos < 0) return null;
      } else if (label === 0xfe) {
        pos = skipGifSubBlocks(bytes, pos);
        if (pos < 0) return null;
      } else {
        return null;
      }
    } else if (blockId === 0x2c) {
      if (pos + 9 > bytes.length) return null;
      const descPos = pos;
      const frameX = u16le(bytes, pos);
      const frameY = u16le(bytes, pos + 2);
      const frameW = u16le(bytes, pos + 4);
      const frameH = u16le(bytes, pos + 6);
      const framePacked = bytes[pos + 8] ?? 0;
      pos += 9;

      let localPaletteSize = 0;
      if ((framePacked & 0x80) !== 0) {
        localPaletteSize = 1 << ((framePacked & 0x07) + 1);
      }

      if (!hasFrame0) {
        if (frameW <= 0 || frameH <= 0) return null;
        if (frameX + frameW > screenW || frameY + frameH > screenH) return null;
        frame0DescPos = descPos;
        frame0X = frameX;
        frame0Y = frameY;
        frame0W = frameW;
        frame0H = frameH;
        if (localPaletteSize > 0) {
          frame0PaletteOffset = pos;
          frame0PaletteSize = localPaletteSize;
        }
        hasFrame0 = true;
      }

      pos += localPaletteSize * 3;
      if (pos >= bytes.length) return null;
      pos++;
      pos = skipGifSubBlocks(bytes, pos);
      if (pos < 0) return null;
    } else if (blockId === 0x3b) {
      break;
    } else {
      return null;
    }
  }
  if (!hasFrame0) return null;

  // jsPDF blits GIF Frame 0 into a sparse array (turning skipped pixels green).
  // Composite transparent pixels onto white and crop partial screens to Frame 0.
  const hasTransparent = frame0TransparentIndex >= 0;
  const isPartial =
    frame0X !== 0 ||
    frame0Y !== 0 ||
    frame0W !== screenW ||
    frame0H !== screenH;
  if (
    hasTransparent &&
    (frame0PaletteSize === 0 || frame0TransparentIndex >= frame0PaletteSize)
  ) {
    return null;
  }

  let cleanBytes = bytes;
  if (hasTransparent || isPartial) {
    cleanBytes = new Uint8Array(bytes);
    if (hasTransparent) {
      cleanBytes[frame0GcePackedPos] =
        (cleanBytes[frame0GcePackedPos] ?? 0) & ~1;
      const rgbPos = frame0PaletteOffset + frame0TransparentIndex * 3;
      cleanBytes[rgbPos] = 0xff;
      cleanBytes[rgbPos + 1] = 0xff;
      cleanBytes[rgbPos + 2] = 0xff;
    }
    if (isPartial) {
      cleanBytes[6] = frame0W & 0xff;
      cleanBytes[7] = (frame0W >>> 8) & 0xff;
      cleanBytes[8] = frame0H & 0xff;
      cleanBytes[9] = (frame0H >>> 8) & 0xff;
      cleanBytes[frame0DescPos] = 0;
      cleanBytes[frame0DescPos + 1] = 0;
      cleanBytes[frame0DescPos + 2] = 0;
      cleanBytes[frame0DescPos + 3] = 0;
    }
  }

  const outW = isPartial ? frame0W : screenW;
  const outH = isPartial ? frame0H : screenH;
  return {
    width: outW,
    height: outH,
    format: "GIF",
    bytes: cleanBytes,
    estimatedPdfBytes: Math.max(
      cleanBytes.length,
      Math.ceil(outW * outH * 4.5) + 1024,
    ),
  };
}

function hasJpegEoi(bytes: Uint8Array, start: number): boolean {
  for (let i = start; i + 1 < bytes.length; i++) {
    if (bytes[i] === 0xff && bytes[i + 1] === 0xd9) return true;
  }
  return false;
}

// Mirrors jsPDF's getJpegInfo (which mistakes 0xc4 DHT for SOF5 and skips 0xc9..0xcf).
function jsPdfJpegInfo(
  bytes: Uint8Array,
): { width: number; height: number; components: number } | null {
  if (bytes.length < 6) return null;
  let blockLength = u16be(bytes, 4);
  for (let i = 4; i < bytes.length; i += 2) {
    i += blockLength;
    if (i + 1 >= bytes.length) return null;
    const marker = bytes[i + 1] ?? 0;
    if (marker >= 0xc0 && marker <= 0xc7) {
      if (i + 9 >= bytes.length) return null;
      return {
        height: u16be(bytes, i + 5),
        width: u16be(bytes, i + 7),
        components: bytes[i + 9] ?? 0,
      };
    }
    if (i + 3 >= bytes.length) return null;
    blockLength = u16be(bytes, i + 2);
  }
  return null;
}

function readJpegHeader(bytes: Uint8Array): PreparedPdfImage | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let pos = 2;
  let dims: { width: number; height: number; components: number } | null = null;
  while (pos + 1 < bytes.length) {
    if (bytes[pos] !== 0xff) return null;
    while (pos < bytes.length && bytes[pos] === 0xff) pos++;
    if (pos >= bytes.length) return null;
    const marker = bytes[pos++] ?? 0;

    // SOS: require dimensions, jsPDF parser agreement, intact scan header, and EOI.
    if (marker === 0xda) {
      if (
        !dims ||
        !withinPixelBudget(dims.width, dims.height, MAX_IMAGE_PIXELS)
      )
        return null;
      if (pos + 2 > bytes.length) return null;
      const sosLen = u16be(bytes, pos);
      if (sosLen < 6 || pos + sosLen >= bytes.length) return null;
      if (!hasJpegEoi(bytes, pos + sosLen)) return null;
      const jp = jsPdfJpegInfo(bytes);
      if (
        !jp ||
        jp.width !== dims.width ||
        jp.height !== dims.height ||
        jp.components !== dims.components ||
        (dims.components !== 1 &&
          dims.components !== 3 &&
          dims.components !== 4)
      ) {
        return null;
      }
      return {
        width: dims.width,
        height: dims.height,
        format: "JPEG",
        bytes,
        estimatedPdfBytes: bytes.length,
      };
    }
    if (marker === 0xd9) return null;
    // Standalone markers without a length payload.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;

    if (pos + 2 > bytes.length) return null;
    const segLen = u16be(bytes, pos);
    if (segLen < 2 || pos + segLen > bytes.length) return null;

    if (isJpegSofMarker(marker)) {
      if (segLen < 8) return null;
      const height = u16be(bytes, pos + 3);
      const width = u16be(bytes, pos + 5);
      const components = bytes[pos + 7] ?? 0;
      dims = { width, height, components };
    }
    pos += segLen;
  }
  return null;
}

function readWebpBitstreamChunk(
  bytes: Uint8Array,
  pos: number,
  dataStart: number,
  chunkSize: number,
): ImageHeader | null {
  if (matchAscii(bytes, pos, "VP8 ")) {
    if (chunkSize < 10) return null;
    if (
      bytes[dataStart + 3] !== 0x9d ||
      bytes[dataStart + 4] !== 0x01 ||
      bytes[dataStart + 5] !== 0x2a
    ) {
      return null;
    }
    const width = u16le(bytes, dataStart + 6) & 0x3fff;
    const height = u16le(bytes, dataStart + 8) & 0x3fff;
    if (!withinPixelBudget(width, height, MAX_REENCODED_IMAGE_PIXELS))
      return null;
    return { width, height, format: "WEBP" };
  }
  if (matchAscii(bytes, pos, "VP8L")) {
    if (chunkSize < 5 || bytes[dataStart] !== 0x2f) return null;
    const bits = u32le(bytes, dataStart + 1);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >>> 14) & 0x3fff) + 1;
    if (!withinPixelBudget(width, height, MAX_REENCODED_IMAGE_PIXELS))
      return null;
    return { width, height, format: "WEBP" };
  }
  return null;
}

function readWebpHeader(bytes: Uint8Array): PreparedPdfImage | null {
  if (
    bytes.length < 20 ||
    !matchAscii(bytes, 0, "RIFF") ||
    !matchAscii(bytes, 8, "WEBP")
  ) {
    return null;
  }
  const state: { firstFrame: ImageHeader | null } = { firstFrame: null };

  // Walk RIFF chunks matching WebPRiffParser; reject nested ANMF/VP8X and trailing bytes.
  const scanRange = (
    start: number,
    end: number,
    insideAnmf: boolean,
  ): boolean => {
    let pos = start;
    while (pos + 8 <= end) {
      const chunkSize = u32le(bytes, pos + 4);
      const dataStart = pos + 8;
      const dataEnd = dataStart + chunkSize;
      if (dataEnd > end) return false;

      if (matchAscii(bytes, pos, "VP8 ") || matchAscii(bytes, pos, "VP8L")) {
        const frame = readWebpBitstreamChunk(bytes, pos, dataStart, chunkSize);
        if (!frame) return false;
        state.firstFrame ??= frame;
      } else if (matchAscii(bytes, pos, "VP8X")) {
        if (insideAnmf || chunkSize < 10) return false;
        const width = u24le(bytes, dataStart + 4) + 1;
        const height = u24le(bytes, dataStart + 7) + 1;
        if (!withinPixelBudget(width, height, MAX_REENCODED_IMAGE_PIXELS))
          return false;
      } else if (matchAscii(bytes, pos, "ANMF")) {
        if (insideAnmf || chunkSize < 16) return false;
        const width = u24le(bytes, dataStart + 6) + 1;
        const height = u24le(bytes, dataStart + 9) + 1;
        if (!withinPixelBudget(width, height, MAX_REENCODED_IMAGE_PIXELS))
          return false;
        if (!scanRange(dataStart + 16, dataEnd, true)) return false;
      }

      pos = dataEnd + (chunkSize & 1);
    }
    return pos >= end;
  };

  if (!scanRange(12, bytes.length, false)) return null;
  if (!state.firstFrame) return null;
  return {
    ...state.firstFrame,
    bytes,
    estimatedPdfBytes: Math.max(
      bytes.length,
      Math.ceil(state.firstFrame.width * state.firstFrame.height * 4.5) + 1024,
    ),
  };
}

function readBmpHeader(bytes: Uint8Array): PreparedPdfImage | null {
  if (bytes.length < 54 || bytes[0] !== 0x42 || bytes[1] !== 0x4d) return null;
  const offset = u32le(bytes, 10);
  const headerSize = u32le(bytes, 14);
  if (headerSize < 40 || offset < 14 + headerSize || offset > bytes.length)
    return null;

  const width = u32le(bytes, 18);
  const rawHeight = i32le(bytes, 22);
  const height = Math.abs(rawHeight);
  const planes = u16le(bytes, 26);
  const bitPP = u16le(bytes, 28);
  const compress = u32le(bytes, 30);

  if (planes !== 1) return null;
  // Omit 1/4-bit (bit1/bit4 swap red/blue) and 16-bit (RGB555 miscolored as RGB565).
  if (bitPP !== 8 && bitPP !== 24 && bitPP !== 32) {
    return null;
  }
  if (compress !== 0 && !(compress === 3 && bitPP === 32)) return null;
  if (!withinPixelBudget(width, height, MAX_REENCODED_IMAGE_PIXELS))
    return null;

  if (bitPP === 8) {
    // BmpDecoder reads the palette at fixed offset 54 regardless of headerSize.
    if (headerSize !== 40) return null;
    const colors = u32le(bytes, 46);
    const paletteLen = colors === 0 ? 256 : colors;
    if (paletteLen > 256 || 14 + headerSize + paletteLen * 4 > offset)
      return null;
  }

  if (compress === 3 && bitPP === 32) {
    // BmpDecoder.bit32 hardcodes BGRA order and ignores bitfield masks.
    if (
      offset < 66 ||
      u32le(bytes, 54) !== 0x00ff0000 ||
      u32le(bytes, 58) !== 0x0000ff00 ||
      u32le(bytes, 62) !== 0x000000ff
    ) {
      return null;
    }
  }

  const rowStride = Math.ceil((width * bitPP) / 32) * 4;
  if (offset + rowStride * height > bytes.length) return null;

  // BmpDecoder uses `new DataView(buffer.buffer)` without byteOffset; new Uint8Array
  // copies into a standalone ArrayBuffer even when input is a Node/Bun Buffer view.
  const normalizedBytes =
    bytes.byteOffset !== 0 || bytes.byteLength !== bytes.buffer.byteLength
      ? new Uint8Array(bytes)
      : bytes;

  return {
    width,
    height,
    format: "BMP",
    bytes: normalizedBytes,
    estimatedPdfBytes: Math.max(
      bytes.length,
      Math.ceil(width * height * 4.5) + 1024,
    ),
  };
}

/**
 * Validates PNG, JPEG, GIF, WebP, or BMP headers without decoding pixel
 * rasters and strips unused PNG `iCCP` chunks.
 */
export function preparePdfImage(bytes: Uint8Array): PreparedPdfImage | null {
  return (
    readPngHeader(bytes) ??
    readJpegHeader(bytes) ??
    readGifHeader(bytes) ??
    readWebpHeader(bytes) ??
    readBmpHeader(bytes)
  );
}

/**
 * Creates a per-export preflight cache, alias generator, and retained-byte budget
 * so repeated cards reuse work without leaking state across separate exports.
 */
export function createPdfImageSession(
  maxBytes: number = MAX_DOCUMENT_IMAGE_BYTES,
): PdfImageSession {
  const admitted = new WeakMap<Uint8Array, SessionPdfImage>();
  const parsed = new WeakMap<Uint8Array, PreparedPdfImage>();
  const invalid = new WeakSet<Uint8Array>();
  let used = 0;
  let nextAlias = 0;

  const inspect = (bytes: Uint8Array): PreparedPdfImage | null => {
    if (invalid.has(bytes)) return null;
    const existing = admitted.get(bytes);
    if (existing) return existing;
    let prepared = parsed.get(bytes);
    if (!prepared) {
      const header = preparePdfImage(bytes);
      if (!header) {
        invalid.add(bytes);
        return null;
      }
      prepared = header;
      parsed.set(bytes, header);
    }
    if (used + prepared.estimatedPdfBytes > maxBytes) return null;
    return prepared;
  };

  return {
    get usedBytes(): number {
      return used;
    },
    peek(bytes: Uint8Array): PreparedPdfImage | null {
      return inspect(bytes);
    },
    prepare(bytes: Uint8Array): SessionPdfImage | null {
      const existing = admitted.get(bytes);
      if (existing) return existing;
      const prepared = inspect(bytes);
      if (!prepared) return null;
      used += prepared.estimatedPdfBytes;
      const entry: SessionPdfImage = {
        ...prepared,
        alias: `qc_${nextAlias++}`,
      };
      admitted.set(bytes, entry);
      return entry;
    },
    release(bytes: Uint8Array): void {
      const existing = admitted.get(bytes);
      if (existing) {
        used = Math.max(0, used - existing.estimatedPdfBytes);
        admitted.delete(bytes);
      }
      parsed.delete(bytes);
      invalid.add(bytes);
    },
  };
}

/**
 * Inspects PNG, JPEG, GIF, WebP, or BMP headers without decoding pixel rasters.
 */
export function readImageHeader(bytes: Uint8Array): ImageHeader | null {
  const prepared = preparePdfImage(bytes);
  if (!prepared) return null;
  return {
    width: prepared.width,
    height: prepared.height,
    format: prepared.format,
  };
}
