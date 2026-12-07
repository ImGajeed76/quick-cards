import { jsPDF } from "jspdf";
import type { FlashcardSet } from "./types";
import { normalizePdfText, selectFont } from "./pdf-font";
import { createPdfImageSession } from "./pdf-image";
import type { PdfImageSession } from "./pdf-image";
import { imageHeightFor } from "./pdf-pane";
import type { ImageMap } from "./pdf-pane";
import { wrapText } from "./text-utils";

// A4 dimensions in mm
const PAGE_WIDTH = 210;
const PAGE_HEIGHT = 297;

// Margins
const MARGIN_TOP = 20;
const MARGIN_BOTTOM = 20;
const MARGIN_LEFT = 15;
const MARGIN_RIGHT = 15;

// Content area
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_LEFT - MARGIN_RIGHT;
const PAGE_BOTTOM = PAGE_HEIGHT - MARGIN_BOTTOM;

// Table settings
const ROW_HEIGHT = 8;
const CELL_PAD_Y = 3;
const CELL_PAD_X = 2;
const HEADER_HEIGHT = 10;
const COL_NUM_WIDTH = 12;
const COL_TERM_WIDTH = (CONTENT_WIDTH - COL_NUM_WIDTH) * 0.4;
const COL_DEF_WIDTH = (CONTENT_WIDTH - COL_NUM_WIDTH) * 0.6;

// A picture in a reference sheet is a reminder, not the subject, so it is
// capped rather than scaled to the column. Bounded on both axes: a tall image
// constrained only by width would push one row across a whole page.
const IMAGE_MAX_HEIGHT = 24;
const IMAGE_MAX_WIDTH = 32;
const IMAGE_GAP = 2;

// Font sizes
const TITLE_FONT_SIZE = 18;
const DESCRIPTION_FONT_SIZE = 11;
const TABLE_HEADER_FONT_SIZE = 10;
const TABLE_BODY_FONT_SIZE = 10;

// Violet color scheme (matches extension theme)
const PRIMARY_VIOLET: [number, number, number] = [139, 92, 246]; // violet-500 (#8B5CF6)
const DARK_VIOLET: [number, number, number] = [91, 33, 182]; // violet-700
const LIGHT_VIOLET: [number, number, number] = [237, 233, 254]; // violet-100

// Colors
const HEADER_BG_COLOR = PRIMARY_VIOLET;
const HEADER_TEXT_COLOR: [number, number, number] = [255, 255, 255];
const ALT_ROW_COLOR = LIGHT_VIOLET;
const BORDER_COLOR: [number, number, number] = [221, 214, 254]; // violet-200
const TEXT_COLOR: [number, number, number] = [30, 41, 59]; // slate-800
const TITLE_COLOR = DARK_VIOLET;

/** Content height of a single table cell (text + optional gap + image). */
function cellContentHeight(
  lineCount: number,
  imageHeight: number,
  lineHeight: number,
): number {
  const textHeight = lineCount * lineHeight;
  const gap = lineCount > 0 && imageHeight > 0 ? IMAGE_GAP : 0;
  return textHeight + gap + imageHeight;
}

/** Row height derived from both columns using the exact drawing geometry. */
function rowHeightFor(
  termLineCount: number,
  defLineCount: number,
  termImageHeight: number,
  defImageHeight: number,
  lineHeight: number,
): number {
  const tallest = Math.max(
    cellContentHeight(termLineCount, termImageHeight, lineHeight),
    cellContentHeight(defLineCount, defImageHeight, lineHeight),
  );
  return Math.max(ROW_HEIGHT, tallest + CELL_PAD_Y * 2);
}

/**
 * Calculates the height needed for a row based on text wrapping and images.
 */
function calculateRowHeight(
  doc: jsPDF,
  font: string,
  term: string,
  definition: string,
  lineHeight: number,
  media: {
    termImage?: Uint8Array;
    defImage?: Uint8Array;
    imageSession: PdfImageSession;
  },
): {
  height: number;
  termLines: string[];
  defLines: string[];
  termImageHeight: number;
  defImageHeight: number;
} {
  // Always reset to body font before measuring: drawTableHeader leaves "bold"
  // active, which would otherwise over-measure row 0 and top-of-page rows.
  doc.setFont(font, "normal");
  doc.setFontSize(TABLE_BODY_FONT_SIZE);

  const cleanTerm = normalizePdfText(term).trim();
  const cleanDef = normalizePdfText(definition).trim();
  const termLines = cleanTerm
    ? wrapText(
        doc,
        cleanTerm,
        COL_TERM_WIDTH - CELL_PAD_X * 2,
        TABLE_BODY_FONT_SIZE,
      )
    : [];
  const defLines = cleanDef
    ? wrapText(
        doc,
        cleanDef,
        COL_DEF_WIDTH - CELL_PAD_X * 2,
        TABLE_BODY_FONT_SIZE,
      )
    : [];

  // The image is part of the row's height, not an overlay. Getting this wrong
  // does not just look bad: this function is what decides page breaks, so a row
  // measured short overlaps the next one and runs off the page.
  const termImageHeight = imageHeightFor(
    media.termImage,
    Math.min(IMAGE_MAX_WIDTH, COL_TERM_WIDTH - CELL_PAD_X * 2),
    IMAGE_MAX_HEIGHT,
    media.imageSession,
  );
  const defImageHeight = imageHeightFor(
    media.defImage,
    Math.min(IMAGE_MAX_WIDTH, COL_DEF_WIDTH - CELL_PAD_X * 2),
    IMAGE_MAX_HEIGHT,
    media.imageSession,
  );

  const height = rowHeightFor(
    termLines.length,
    defLines.length,
    termImageHeight,
    defImageHeight,
    lineHeight,
  );
  return { height, termLines, defLines, termImageHeight, defImageHeight };
}

/**
 * Draws the table header
 */
function drawTableHeader(doc: jsPDF, y: number, font: string): number {
  const x = MARGIN_LEFT;

  // Header background
  doc.setFillColor(...HEADER_BG_COLOR);
  doc.rect(x, y, CONTENT_WIDTH, HEADER_HEIGHT, "F");

  // Header text
  doc.setFontSize(TABLE_HEADER_FONT_SIZE);
  doc.setFont(font, "bold");
  doc.setTextColor(...HEADER_TEXT_COLOR);

  const textY = y + HEADER_HEIGHT / 2 + 1.5;
  doc.text("#", x + COL_NUM_WIDTH / 2, textY, { align: "center" });
  doc.text("Term", x + COL_NUM_WIDTH + 4, textY);
  doc.text("Definition", x + COL_NUM_WIDTH + COL_TERM_WIDTH + 4, textY);

  // Column separators
  doc.setDrawColor(...HEADER_TEXT_COLOR);
  doc.setLineWidth(0.2);
  doc.line(x + COL_NUM_WIDTH, y, x + COL_NUM_WIDTH, y + HEADER_HEIGHT);
  doc.line(
    x + COL_NUM_WIDTH + COL_TERM_WIDTH,
    y,
    x + COL_NUM_WIDTH + COL_TERM_WIDTH,
    y + HEADER_HEIGHT,
  );

  return y + HEADER_HEIGHT;
}

/** Draws a cell's image at its measured height. Returns false if embedding fails. */
function drawCellImage(
  doc: jsPDF,
  bytes: Uint8Array | undefined,
  x: number,
  y: number,
  height: number,
  maxWidth: number,
  imageSession: PdfImageSession,
): boolean {
  if (!bytes || height <= 0) return true;
  const header = imageSession.prepare(bytes);
  if (!header) return false;
  try {
    const width = Math.min(maxWidth, (header.width / header.height) * height);
    doc.addImage(
      header.bytes,
      header.format,
      x,
      y,
      width,
      height,
      header.alias,
      header.format === "PNG" ? "FAST" : undefined,
    );
    return true;
  } catch {
    // Unreadable bytes or embed failure. Skip image rather than crashing export.
    imageSession.release(bytes);
    return false;
  }
}

/**
 * Draws a single table row (or one page-slice of an oversized row).
 */
function drawTableRow(
  doc: jsPDF,
  y: number,
  rowLabel: string,
  termLines: string[],
  defLines: string[],
  rowHeight: number,
  isAlternate: boolean,
  font: string,
  media: {
    termImage?: Uint8Array;
    defImage?: Uint8Array;
    termImageUrl?: string;
    defImageUrl?: string;
    termImageHeight: number;
    defImageHeight: number;
    imageSession: PdfImageSession;
    onImageError?: (url: string) => void;
  },
): number {
  const x = MARGIN_LEFT;
  const lineHeight = TABLE_BODY_FONT_SIZE * 0.4;

  // Row background
  if (isAlternate) {
    doc.setFillColor(...ALT_ROW_COLOR);
    doc.rect(x, y, CONTENT_WIDTH, rowHeight, "F");
  }

  // Border
  doc.setDrawColor(...BORDER_COLOR);
  doc.setLineWidth(0.2);
  doc.rect(x, y, CONTENT_WIDTH, rowHeight, "S");

  // Column separators
  doc.line(x + COL_NUM_WIDTH, y, x + COL_NUM_WIDTH, y + rowHeight);
  doc.line(
    x + COL_NUM_WIDTH + COL_TERM_WIDTH,
    y,
    x + COL_NUM_WIDTH + COL_TERM_WIDTH,
    y + rowHeight,
  );

  // Text
  doc.setFontSize(TABLE_BODY_FONT_SIZE);
  doc.setFont(font, "normal");
  doc.setTextColor(...TEXT_COLOR);

  // Row number (centered vertically on normal rows, anchored near top on tall rows)
  if (rowLabel) {
    const numY = y + Math.min(rowHeight / 2, 12) + 1.2;
    doc.text(rowLabel, x + COL_NUM_WIDTH / 2, numY, { align: "center" });
  }

  // Text baselines align identically with cellContentHeight().
  const firstBaselineY = y + CELL_PAD_Y + lineHeight * 0.72;
  for (const [i, line] of termLines.entries()) {
    doc.text(
      line,
      x + COL_NUM_WIDTH + CELL_PAD_X,
      firstBaselineY + i * lineHeight,
    );
  }
  for (const [i, line] of defLines.entries()) {
    doc.text(
      line,
      x + COL_NUM_WIDTH + COL_TERM_WIDTH + CELL_PAD_X,
      firstBaselineY + i * lineHeight,
    );
  }

  // Images sit directly below their column's text (or at CELL_PAD_Y when
  // image-only), matching cellContentHeight() to the exact millimetre.
  const termImageY =
    y +
    CELL_PAD_Y +
    termLines.length * lineHeight +
    (termLines.length > 0 ? IMAGE_GAP : 0);
  const defImageY =
    y +
    CELL_PAD_Y +
    defLines.length * lineHeight +
    (defLines.length > 0 ? IMAGE_GAP : 0);

  if (
    !drawCellImage(
      doc,
      media.termImage,
      x + COL_NUM_WIDTH + CELL_PAD_X,
      termImageY,
      media.termImageHeight,
      COL_TERM_WIDTH - CELL_PAD_X * 2,
      media.imageSession,
    ) &&
    media.termImageUrl
  ) {
    media.onImageError?.(media.termImageUrl);
  }
  if (
    !drawCellImage(
      doc,
      media.defImage,
      x + COL_NUM_WIDTH + COL_TERM_WIDTH + CELL_PAD_X,
      defImageY,
      media.defImageHeight,
      COL_DEF_WIDTH - CELL_PAD_X * 2,
      media.imageSession,
    ) &&
    media.defImageUrl
  ) {
    media.onImageError?.(media.defImageUrl);
  }

  return y + rowHeight;
}

/**
 * Generates a vocabulary list PDF with title, description, and table
 */
export function generateListPDF(
  set: FlashcardSet,
  opts: {
    images?: ImageMap;
    maxImageBytes?: number;
    onImageError?: (url: string) => void;
  } = {},
): jsPDF {
  const { images, maxImageBytes, onImageError } = opts;
  const imageSession = createPdfImageSession(maxImageBytes);
  const reportedErrors = new Set<string>();
  const reportImageError = (url: string): void => {
    if (reportedErrors.has(url)) return;
    reportedErrors.add(url);
    onImageError?.(url);
  };

  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const font = selectFont(doc, set);
  doc.setFont(font, "normal");

  let currentY = MARGIN_TOP;

  // Title (wrapped and paginated so long titles never clip off the right or bottom)
  doc.setFontSize(TITLE_FONT_SIZE);
  doc.setFont(font, "bold");
  doc.setTextColor(...TITLE_COLOR);
  const titleText =
    normalizePdfText(set.title || "Vocabulary List").trim() ||
    "Vocabulary List";
  const titleLines = wrapText(doc, titleText, CONTENT_WIDTH, TITLE_FONT_SIZE);
  const titleLineHeight = TITLE_FONT_SIZE * 0.45;
  for (const line of titleLines) {
    if (currentY + titleLineHeight > PAGE_BOTTOM) {
      doc.addPage();
      currentY = MARGIN_TOP;
    }
    doc.text(line, MARGIN_LEFT, currentY);
    currentY += titleLineHeight;
  }
  currentY += 3;

  // Description (if exists)
  const descText = normalizePdfText(set.description ?? "").trim();
  if (descText) {
    doc.setFontSize(DESCRIPTION_FONT_SIZE);
    doc.setFont(font, "normal");
    doc.setTextColor(100, 100, 100);

    const descLines = wrapText(
      doc,
      descText,
      CONTENT_WIDTH,
      DESCRIPTION_FONT_SIZE,
    );
    const descLineHeight = DESCRIPTION_FONT_SIZE * 0.42;
    for (const line of descLines) {
      if (currentY + descLineHeight > PAGE_BOTTOM) {
        doc.addPage();
        currentY = MARGIN_TOP;
      }
      doc.text(line, MARGIN_LEFT, currentY);
      currentY += descLineHeight;
    }
    currentY += 5;
  } else {
    currentY += 2;
  }

  // Ensure the table header + at least one minimal row fits on the first page
  if (currentY + HEADER_HEIGHT + ROW_HEIGHT > PAGE_BOTTOM) {
    doc.addPage();
    currentY = MARGIN_TOP;
  }

  // Table header
  currentY = drawTableHeader(doc, currentY, font);

  // Table body
  const lineHeight = TABLE_BODY_FONT_SIZE * 0.4;
  const maxPageRowHeight = PAGE_BOTTOM - (MARGIN_TOP + HEADER_HEIGHT);

  for (const [i, card] of set.cards.entries()) {
    const termImageUrl = card.termMedia?.image;
    const defImageUrl = card.definitionMedia?.image;
    const termImage = termImageUrl ? images?.get(termImageUrl) : undefined;
    const defImage = defImageUrl ? images?.get(defImageUrl) : undefined;

    const { height, termLines, defLines, termImageHeight, defImageHeight } =
      calculateRowHeight(doc, font, card.term, card.definition, lineHeight, {
        termImage,
        defImage,
        imageSession,
      });

    if (termImage && termImageUrl && termImageHeight === 0)
      reportImageError(termImageUrl);
    if (defImage && defImageUrl && defImageHeight === 0)
      reportImageError(defImageUrl);

    if (height <= maxPageRowHeight) {
      if (currentY + height > PAGE_BOTTOM) {
        doc.addPage();
        currentY = drawTableHeader(doc, MARGIN_TOP, font);
      }
      currentY = drawTableRow(
        doc,
        currentY,
        String(i + 1),
        termLines,
        defLines,
        height,
        i % 2 === 1,
        font,
        {
          termImage,
          defImage,
          termImageUrl,
          defImageUrl,
          termImageHeight,
          defImageHeight,
          imageSession,
          onImageError: reportImageError,
        },
      );
      continue;
    }

    // Oversized row taller than a single page: split across continuation pages
    // so text and images never clip off the bottom margin.
    const remTerm = [...termLines];
    const remDef = [...defLines];
    let remTermImg = termImageHeight > 0 ? termImage : undefined;
    let remTermImgH = termImageHeight;
    let remDefImg = defImageHeight > 0 ? defImage : undefined;
    let remDefImgH = defImageHeight;
    let firstSlice = true;

    while (
      remTerm.length > 0 ||
      remDef.length > 0 ||
      remTermImgH > 0 ||
      remDefImgH > 0
    ) {
      let availH = PAGE_BOTTOM - currentY;
      if (availH < ROW_HEIGHT + CELL_PAD_Y * 2) {
        doc.addPage();
        currentY = drawTableHeader(doc, MARGIN_TOP, font);
        availH = PAGE_BOTTOM - currentY;
      }

      const maxLines = Math.max(
        1,
        Math.floor((availH - CELL_PAD_Y * 2) / lineHeight),
      );
      const sliceTerm = remTerm.splice(0, maxLines);
      const sliceDef = remDef.splice(0, maxLines);

      let sliceTermImg: Uint8Array | undefined;
      let sliceTermImgH = 0;
      if (remTerm.length === 0 && remTermImgH > 0) {
        const needed =
          cellContentHeight(sliceTerm.length, remTermImgH, lineHeight) +
          CELL_PAD_Y * 2;
        if (needed <= availH) {
          sliceTermImg = remTermImg;
          sliceTermImgH = remTermImgH;
          remTermImg = undefined;
          remTermImgH = 0;
        }
      }

      let sliceDefImg: Uint8Array | undefined;
      let sliceDefImgH = 0;
      if (remDef.length === 0 && remDefImgH > 0) {
        const needed =
          cellContentHeight(sliceDef.length, remDefImgH, lineHeight) +
          CELL_PAD_Y * 2;
        if (needed <= availH) {
          sliceDefImg = remDefImg;
          sliceDefImgH = remDefImgH;
          remDefImg = undefined;
          remDefImgH = 0;
        }
      }

      // If no text remained and the remaining image(s) couldn't fit in the
      // leftover space on this page, advance to a fresh page before drawing.
      if (
        sliceTerm.length === 0 &&
        sliceDef.length === 0 &&
        sliceTermImgH === 0 &&
        sliceDefImgH === 0
      ) {
        doc.addPage();
        currentY = drawTableHeader(doc, MARGIN_TOP, font);
        continue;
      }

      const sliceH = rowHeightFor(
        sliceTerm.length,
        sliceDef.length,
        sliceTermImgH,
        sliceDefImgH,
        lineHeight,
      );
      currentY = drawTableRow(
        doc,
        currentY,
        firstSlice ? String(i + 1) : "",
        sliceTerm,
        sliceDef,
        sliceH,
        i % 2 === 1,
        font,
        {
          termImage: sliceTermImg,
          defImage: sliceDefImg,
          termImageUrl,
          defImageUrl,
          termImageHeight: sliceTermImgH,
          defImageHeight: sliceDefImgH,
          imageSession,
          onImageError: reportImageError,
        },
      );
      firstSlice = false;

      if (
        remTerm.length > 0 ||
        remDef.length > 0 ||
        remTermImgH > 0 ||
        remDefImgH > 0
      ) {
        doc.addPage();
        currentY = drawTableHeader(doc, MARGIN_TOP, font);
      }
    }
  }

  return doc;
}

/**
 * Generates and saves the vocabulary list PDF to a file
 */
export async function saveListPDF(
  set: FlashcardSet,
  outputPath: string,
): Promise<void> {
  const doc = generateListPDF(set);
  const pdfOutput = doc.output("arraybuffer");
  await Bun.write(outputPath, pdfOutput);
}
