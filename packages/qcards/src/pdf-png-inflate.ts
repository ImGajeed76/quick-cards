/**
 * Zero-dependency RFC 1950 (zlib) + RFC 1951 (deflate) output-length verifier.
 *
 * Counts the exact inflated byte length of concatenated PNG IDAT chunks without
 * allocating a decompressed pixel buffer or sliding window, aborting as soon as
 * output exceeds `maxBytes`. This blocks small compressed deflate bombs before
 * `fast-png` inflates the entire stream into memory.
 */

interface HuffmanTable {
  count: Int32Array;
  symbols: Int32Array;
}

const MAX_BITS = 15;
const CODE_LEN_ORDER = [
  16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15,
];

const LENGTH_BASE = [
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67,
  83, 99, 115, 131, 163, 195, 227, 258,
];
const LENGTH_EXTRA = [
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5,
  5, 5, 0,
];
const DIST_BASE = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769,
  1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
];
const DIST_EXTRA = [
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11,
  11, 12, 12, 13, 13,
];

function buildHuffman(
  lengths: Int32Array,
  countLimit: number,
): HuffmanTable | null {
  const count = new Int32Array(MAX_BITS + 1);
  for (let i = 0; i < countLimit; i++) {
    const len = lengths[i] ?? 0;
    if (len < 0 || len > MAX_BITS) return null;
    if (len > 0) count[len] = (count[len] ?? 0) + 1;
  }

  let left = 1;
  let total = 0;
  for (let len = 1; len <= MAX_BITS; len++) {
    const c = count[len] ?? 0;
    total += c;
    left = (left << 1) - c;
    if (left < 0) return null; // Oversubscribed Huffman tree.
  }

  const offs = new Int32Array(MAX_BITS + 1);
  for (let len = 1; len < MAX_BITS; len++) {
    offs[len + 1] = (offs[len] ?? 0) + (count[len] ?? 0);
  }

  const symbols = new Int32Array(total);
  for (let sym = 0; sym < countLimit; sym++) {
    const len = lengths[sym] ?? 0;
    if (len > 0) {
      const idx = offs[len] ?? 0;
      symbols[idx] = sym;
      offs[len] = idx + 1;
    }
  }
  return { count, symbols };
}

const FIXED_LIT_LEN: HuffmanTable = (() => {
  const lengths = new Int32Array(288);
  lengths.fill(8, 0, 144);
  lengths.fill(9, 144, 256);
  lengths.fill(7, 256, 280);
  lengths.fill(8, 280, 288);
  const table = buildHuffman(lengths, 288);
  if (!table)
    throw new Error("Failed to build fixed literal/length Huffman table");
  return table;
})();

const FIXED_DIST: HuffmanTable = (() => {
  const lengths = new Int32Array(32);
  lengths.fill(5);
  const table = buildHuffman(lengths, 32);
  if (!table) throw new Error("Failed to build fixed distance Huffman table");
  return table;
})();

class ChunkBitReader {
  private chunkIdx = 0;
  private byteIdx = 0;
  private bitBuf = 0;
  private bitCount = 0;

  constructor(private readonly chunks: readonly Uint8Array[]) {}

  readByte(): number {
    while (this.chunkIdx < this.chunks.length) {
      const chunk = this.chunks[this.chunkIdx];
      if (chunk && this.byteIdx < chunk.length) {
        return chunk[this.byteIdx++] ?? -1;
      }
      this.chunkIdx++;
      this.byteIdx = 0;
    }
    return -1;
  }

  readBits(n: number): number {
    if (n === 0) return 0;
    while (this.bitCount < n) {
      const b = this.readByte();
      if (b < 0) return -1;
      this.bitBuf |= b << this.bitCount;
      this.bitCount += 8;
    }
    const out = this.bitBuf & ((1 << n) - 1);
    this.bitBuf >>>= n;
    this.bitCount -= n;
    return out;
  }

  alignToByte(): void {
    this.bitBuf = 0;
    this.bitCount = 0;
  }

  skipBytes(n: number): boolean {
    let remaining = n;
    while (remaining > 0) {
      while (this.chunkIdx < this.chunks.length) {
        const chunk = this.chunks[this.chunkIdx];
        if (chunk && this.byteIdx < chunk.length) break;
        this.chunkIdx++;
        this.byteIdx = 0;
      }
      const chunk = this.chunks[this.chunkIdx];
      if (!chunk) return false;
      const avail = chunk.length - this.byteIdx;
      const take = Math.min(avail, remaining);
      this.byteIdx += take;
      remaining -= take;
    }
    return true;
  }

  decodeSymbol(table: HuffmanTable): number {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let len = 1; len <= MAX_BITS; len++) {
      if (this.bitCount === 0) {
        const b = this.readByte();
        if (b < 0) return -1;
        this.bitBuf = b;
        this.bitCount = 8;
      }
      code |= this.bitBuf & 1;
      this.bitBuf >>>= 1;
      this.bitCount--;

      const count = table.count[len] ?? 0;
      if (code - count < first) {
        return table.symbols[index + (code - first)] ?? -1;
      }
      index += count;
      first = (first + count) << 1;
      code <<= 1;
    }
    return -1;
  }
}

function readDynamicTables(reader: ChunkBitReader): {
  litLen: HuffmanTable;
  dist: HuffmanTable;
} | null {
  const hlitBits = reader.readBits(5);
  const hdistBits = reader.readBits(5);
  const hclenBits = reader.readBits(4);
  if (hlitBits < 0 || hdistBits < 0 || hclenBits < 0) return null;

  const hlit = hlitBits + 257;
  const hdist = hdistBits + 1;
  const hclen = hclenBits + 4;
  if (hlit > 286 || hdist > 30) return null;

  const codeLenLengths = new Int32Array(19);
  for (let i = 0; i < hclen; i++) {
    const bits = reader.readBits(3);
    if (bits < 0) return null;
    const slot = CODE_LEN_ORDER[i];
    if (slot === undefined) return null;
    codeLenLengths[slot] = bits;
  }
  const codeLenTable = buildHuffman(codeLenLengths, 19);
  if (!codeLenTable) return null;

  const total = hlit + hdist;
  const lengths = new Int32Array(total);
  let idx = 0;
  while (idx < total) {
    const sym = reader.decodeSymbol(codeLenTable);
    if (sym < 0) return null;
    if (sym < 16) {
      lengths[idx++] = sym;
    } else if (sym === 16) {
      if (idx === 0) return null;
      const extra = reader.readBits(2);
      if (extra < 0) return null;
      const repeat = 3 + extra;
      if (idx + repeat > total) return null;
      const prev = lengths[idx - 1] ?? 0;
      lengths.fill(prev, idx, idx + repeat);
      idx += repeat;
    } else if (sym === 17) {
      const extra = reader.readBits(3);
      if (extra < 0) return null;
      const repeat = 3 + extra;
      if (idx + repeat > total) return null;
      idx += repeat;
    } else if (sym === 18) {
      const extra = reader.readBits(7);
      if (extra < 0) return null;
      const repeat = 11 + extra;
      if (idx + repeat > total) return null;
      idx += repeat;
    } else {
      return null;
    }
  }

  // End-of-block symbol (256) must have a non-zero code length.
  if ((lengths[256] ?? 0) === 0) return null;

  const litLen = buildHuffman(lengths.subarray(0, hlit), hlit);
  const dist = buildHuffman(lengths.subarray(hlit, total), hdist);
  if (!litLen || !dist) return null;
  return { litLen, dist };
}

/**
 * Returns `true` iff the concatenated RFC 1950 zlib stream in `chunks` is
 * structurally valid and its inflated length is between 1 and `maxBytes`.
 */
export function verifyZlibInflateWithinLimit(
  chunks: readonly Uint8Array[],
  maxBytes: number,
): boolean {
  if (maxBytes <= 0 || chunks.length === 0) return false;
  const reader = new ChunkBitReader(chunks);

  // RFC 1950 2-byte zlib header: CMF + FLG.
  const cmf = reader.readByte();
  const flg = reader.readByte();
  if (cmf < 0 || flg < 0) return false;
  if ((cmf & 0x0f) !== 8) return false; // Must be deflate.
  if (cmf >>> 4 > 7) return false; // Window size must be <= 32 KiB.
  if (((cmf << 8) | flg) % 31 !== 0) return false;
  if ((flg & 0x20) !== 0) return false; // Preset dictionary is invalid in PNG.

  let outBytes = 0;
  let bfinal = 0;

  while (bfinal === 0) {
    bfinal = reader.readBits(1);
    const btype = reader.readBits(2);
    if (bfinal < 0 || btype < 0 || btype === 3) return false;

    if (btype === 0) {
      reader.alignToByte();
      const lenLo = reader.readByte();
      const lenHi = reader.readByte();
      const nlenLo = reader.readByte();
      const nlenHi = reader.readByte();
      if (lenLo < 0 || lenHi < 0 || nlenLo < 0 || nlenHi < 0) return false;
      const len = lenLo | (lenHi << 8);
      const nlen = nlenLo | (nlenHi << 8);
      if ((len ^ nlen) !== 0xffff) return false;
      outBytes += len;
      if (outBytes > maxBytes) return false;
      if (!reader.skipBytes(len)) return false;
      continue;
    }

    let litLen: HuffmanTable;
    let dist: HuffmanTable;
    if (btype === 1) {
      litLen = FIXED_LIT_LEN;
      dist = FIXED_DIST;
    } else {
      const tables = readDynamicTables(reader);
      if (!tables) return false;
      litLen = tables.litLen;
      dist = tables.dist;
    }

    for (;;) {
      const sym = reader.decodeSymbol(litLen);
      if (sym < 0) return false;
      if (sym < 256) {
        outBytes++;
        if (outBytes > maxBytes) return false;
      } else if (sym === 256) {
        break;
      } else if (sym <= 285) {
        const lenIdx = sym - 257;
        const lenBase = LENGTH_BASE[lenIdx];
        const lenExtraBits = LENGTH_EXTRA[lenIdx];
        if (lenBase === undefined || lenExtraBits === undefined) return false;
        const lenExtra = reader.readBits(lenExtraBits);
        if (lenExtra < 0) return false;
        const matchLen = lenBase + lenExtra;

        const distSym = reader.decodeSymbol(dist);
        if (distSym < 0 || distSym > 29) return false;
        const distBase = DIST_BASE[distSym];
        const distExtraBits = DIST_EXTRA[distSym];
        if (distBase === undefined || distExtraBits === undefined) return false;
        const distExtra = reader.readBits(distExtraBits);
        if (distExtra < 0) return false;
        const matchDist = distBase + distExtra;

        if (matchDist > outBytes || matchDist > 32768) return false;
        outBytes += matchLen;
        if (outBytes > maxBytes) return false;
      } else {
        return false;
      }
    }
  }

  // RFC 1950 4-byte Adler-32 trailer must be present.
  reader.alignToByte();
  if (!reader.skipBytes(4)) return false;
  return outBytes > 0 && outBytes <= maxBytes;
}
