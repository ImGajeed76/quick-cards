import type { jsPDF } from "jspdf";
import { normalizePdfText } from "./pdf-font";
import { MAX_IMAGE_PIXELS } from "./pdf-image";
import type { PdfImageSession } from "./pdf-image";
import { wrapText } from "./text-utils";

export { MAX_IMAGE_PIXELS };

/** A rectangle in millimetres, as jsPDF measures things. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Downloaded media, keyed by the URL the card referenced. */
export type ImageMap = ReadonlyMap<string, Uint8Array>;

export interface PaneContent {
  text?: string;
  /** URL of the image, looked up in the map the caller supplies. */
  imageUrl?: string;
  images?: ImageMap;
  /** Per-export preflight cache and aggregate byte budget. */
  imageSession: PdfImageSession;
  /** Called when bytes exist in `images` for `imageUrl` but fail to decode or embed. */
  onImageError?: (url: string) => void;
}

export interface TextStyle {
  font: string;
  weight: "normal" | "bold";
  color: [number, number, number];
  minFontSize: number;
  maxFontSize: number;
  /** Centred horizontally within the box, as a flashcard wants. */
  center?: boolean;
}

/** jsPDF measures line height as a fraction of the point size. */
const LINE_HEIGHT_RATIO = 0.4;

/** Small breathing room inside an image box so pictures never crowd edges. */
const IMAGE_INSET = 1.5;

/** Vertical gap between text and image in a split pane. */
const SPLIT_GAP = 2.5;

/** Preferred top band for short text when paired with an image. */
const IDEAL_TEXT_SHARE = 0.34;

/** Minimum height share reserved for the image when text is long. */
const MIN_IMAGE_SHARE = 0.36;

/**
 * The largest font at which `text` fits the box, and the lines it wraps to.
 * Shrinks down to `minFontSize`; `drawFittedText` clamps any remaining overflow
 * with "..." so text never bleeds into an image or neighboring card.
 */
export function fitText(
  doc: jsPDF,
  text: string,
  box: Box,
  style: TextStyle,
): { fontSize: number; lines: string[] } {
  const normalized = normalizePdfText(text);
  // Set font before measuring so bold/italic state left by a previous draw
  // call cannot skew line-width calculations.
  doc.setFont(style.font, style.weight);
  for (let size = style.maxFontSize; size >= style.minFontSize; size--) {
    const lines = wrapText(doc, normalized, box.w, size);
    if (lines.length * size * LINE_HEIGHT_RATIO <= box.h) {
      return { fontSize: size, lines };
    }
  }
  return {
    fontSize: style.minFontSize,
    lines: wrapText(doc, normalized, box.w, style.minFontSize),
  };
}

/**
 * Keeps wrapped lines strictly inside `box.h` even when text overflows at
 * `minFontSize`, truncating the final visible line with "..." rather than
 * bleeding into an image or neighboring card.
 */
function clampLinesToBox(
  doc: jsPDF,
  lines: string[],
  box: Box,
  fontSize: number,
): string[] {
  const lineHeight = fontSize * LINE_HEIGHT_RATIO;
  // Epsilon guards against IEEE-754 drift (e.g. (3 * 13 * 0.4) / (13 * 0.4) = 2.9999999999999996).
  const maxLines = Math.max(1, Math.floor((box.h + 1e-6) / lineHeight));
  if (lines.length <= maxLines) return lines;

  doc.setFontSize(fontSize);
  const kept = lines.slice(0, maxLines);
  const ellipsis = "...";
  let last = kept[kept.length - 1] ?? "";
  while (last.length > 0 && doc.getTextWidth(`${last}${ellipsis}`) > box.w) {
    last = last.slice(0, -1).trimEnd();
  }
  kept[kept.length - 1] = last ? `${last}${ellipsis}` : ellipsis;
  return kept;
}

/** Draws pre-fitted text, vertically centred and strictly inside `box`. */
function drawFittedText(
  doc: jsPDF,
  fit: { fontSize: number; lines: string[] },
  box: Box,
  style: TextStyle,
): number {
  doc.setFont(style.font, style.weight);
  doc.setFontSize(fit.fontSize);
  doc.setTextColor(...style.color);

  const lines = clampLinesToBox(doc, fit.lines, box, fit.fontSize);
  const lineHeight = fit.fontSize * LINE_HEIGHT_RATIO;
  const used = lines.length * lineHeight;
  const topPad = Math.max(0, (box.h - used) / 2);
  let y = box.y + topPad + lineHeight * 0.72;

  for (const line of lines) {
    const width = doc.getTextWidth(line);
    const x = style.center
      ? Math.max(box.x, box.x + (box.w - width) / 2)
      : box.x;
    doc.text(line, x, y);
    y += lineHeight;
  }
  return used;
}

/** Draws wrapped text, vertically centred in the box. Returns the height used. */
function drawText(
  doc: jsPDF,
  text: string,
  box: Box,
  style: TextStyle,
): number {
  const fit = fitText(doc, text, box, style);
  return drawFittedText(doc, fit, box, style);
}

/**
 * Draws the image scaled to fit inside the box, centred, aspect preserved.
 *
 * Returns false when the image is unusable, so the caller can fall back to
 * treating the pane as text-only rather than leaving a hole or crashing.
 */
function drawImage(
  doc: jsPDF,
  bytes: Uint8Array,
  box: Box,
  imageSession: PdfImageSession,
): boolean {
  const available = { w: box.w - IMAGE_INSET * 2, h: box.h - IMAGE_INSET * 2 };
  if (available.w <= 0 || available.h <= 0) return false;

  const header = imageSession.prepare(bytes);
  if (!header) return false;

  // Contain, never stretch: a distorted picture is worse than a smaller one.
  const scale = Math.min(
    available.w / header.width,
    available.h / header.height,
  );
  const w = header.width * scale;
  const h = header.height * scale;

  try {
    doc.addImage(
      header.bytes,
      header.format,
      box.x + (box.w - w) / 2,
      box.y + (box.h - h) / 2,
      w,
      h,
      header.alias,
      header.format === "PNG" ? "FAST" : undefined,
    );
  } catch {
    // Header passed inspection but decoding/embedding failed at draw time.
    imageSession.release(bytes);
    return false;
  }
  return true;
}

/**
 * Draws one pane: a card side, or a cell in the list.
 *
 * Three shapes:
 *   - text only  -> the text fills the box
 *   - image only -> the image fills the box, inset slightly
 *   - both       -> dynamic vertical split: short text takes only what it needs
 *                   so the image gets maximum space; long text can expand up to
 *                   (1 - MIN_IMAGE_SHARE) before truncating, never overlapping
 *                   the image
 */
export function drawPane(
  doc: jsPDF,
  box: Box,
  content: PaneContent,
  style: TextStyle,
): void {
  const text = normalizePdfText(content.text ?? "").trim();
  const bytes = content.imageUrl
    ? content.images?.get(content.imageUrl)
    : undefined;

  if (!bytes) {
    if (text) drawText(doc, text, box, style);
    return;
  }

  if (!text) {
    if (!drawImage(doc, bytes, box, content.imageSession) && content.imageUrl) {
      content.onImageError?.(content.imageUrl);
    }
    return;
  }

  const maxTextH = Math.max(
    style.minFontSize * LINE_HEIGHT_RATIO,
    box.h * (1 - MIN_IMAGE_SHARE) - SPLIT_GAP,
  );
  const idealTextH = Math.min(maxTextH, box.h * IDEAL_TEXT_SHARE);

  // Measure against the preferred top band first; only borrow extra height
  // from the image when the text genuinely needs more space at minFontSize.
  let fit = fitText(doc, text, { ...box, h: idealTextH }, style);
  let neededH = fit.lines.length * fit.fontSize * LINE_HEIGHT_RATIO;
  if (neededH > idealTextH && maxTextH > idealTextH) {
    fit = fitText(doc, text, { ...box, h: maxTextH }, style);
    neededH = fit.lines.length * fit.fontSize * LINE_HEIGHT_RATIO;
  }

  const textH = Math.min(maxTextH, neededH);
  const textBox: Box = { x: box.x, y: box.y, w: box.w, h: textH };
  const imageBox: Box = {
    x: box.x,
    y: box.y + textH + SPLIT_GAP,
    w: box.w,
    h: Math.max(0, box.h - textH - SPLIT_GAP),
  };

  // Draw the image first: if the bytes turn out to be corrupt, text reclaims
  // the full box rather than sitting squeezed at the top over empty space.
  if (drawImage(doc, bytes, imageBox, content.imageSession)) {
    drawFittedText(doc, fit, textBox, style);
  } else {
    if (content.imageUrl) content.onImageError?.(content.imageUrl);
    drawText(doc, text, box, style);
  }
}

/** The height an image would occupy in a box of this width. 0 when unusable. */
export function imageHeightFor(
  bytes: Uint8Array | undefined,
  maxWidth: number,
  maxHeight: number,
  imageSession: PdfImageSession,
): number {
  if (!bytes) return 0;
  const header = imageSession.peek(bytes);
  if (!header) return 0;
  const scale = Math.min(maxWidth / header.width, maxHeight / header.height);
  return header.height * scale;
}
