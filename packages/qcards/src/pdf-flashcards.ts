import { jsPDF } from "jspdf";
import type { FlashcardSet } from "./types";
import { selectFont } from "./pdf-font";
import { createPdfImageSession } from "./pdf-image";
import type { PdfImageSession } from "./pdf-image";
import { drawPane } from "./pdf-pane";
import type { Box, ImageMap, TextStyle } from "./pdf-pane";

// A4 dimensions in mm
const PAGE_WIDTH = 210;
const PAGE_HEIGHT = 297;

// Grid: 2 columns x 4 rows = 8 cards per page
const COLS = 2;
const ROWS = 4;
const CARDS_PER_PAGE = COLS * ROWS;

// Card dimensions (full page split, no margins between cards)
const CARD_WIDTH = PAGE_WIDTH / COLS; // 105mm
const CARD_HEIGHT = PAGE_HEIGHT / ROWS; // 74.25mm

// Text settings
const MAX_FONT_SIZE = 24;
const MIN_FONT_SIZE = 8;
const CARD_PADDING = 8; // padding inside card for text

// Line width for cut guides
const CUT_LINE_WIDTH = 0.3;

// Colors
const CUT_GUIDE_COLOR: [number, number, number] = [196, 181, 253]; // violet-300
const TERM_TEXT_COLOR: [number, number, number] = [30, 41, 59]; // slate-800
const DEF_TEXT_COLOR: [number, number, number] = [71, 85, 105]; // slate-600

/**
 * Draws cut guide lines on the page
 */
function drawCutGuides(doc: jsPDF): void {
  doc.setDrawColor(...CUT_GUIDE_COLOR);
  doc.setLineWidth(CUT_LINE_WIDTH);
  doc.setLineDashPattern([2, 2], 0);

  // Vertical lines (between columns)
  for (let col = 1; col < COLS; col++) {
    const x = col * CARD_WIDTH;
    doc.line(x, 0, x, PAGE_HEIGHT);
  }

  // Horizontal lines (between rows)
  for (let row = 1; row < ROWS; row++) {
    const y = row * CARD_HEIGHT;
    doc.line(0, y, PAGE_WIDTH, y);
  }

  // Reset dash pattern
  doc.setLineDashPattern([], 0);
}

/**
 * Draws one card side into its cell.
 *
 * The back side is mirrored horizontally so that front and back line up once
 * the sheet is printed double-sided and cut.
 */
function drawCardSide(
  doc: jsPDF,
  content: {
    text?: string;
    imageUrl?: string;
    images?: ImageMap;
    imageSession: PdfImageSession;
    onImageError?: (url: string) => void;
  },
  col: number,
  row: number,
  mirrored: boolean,
  font: string,
): void {
  const actualCol = mirrored ? COLS - 1 - col : col;
  const box: Box = {
    x: actualCol * CARD_WIDTH + CARD_PADDING,
    y: row * CARD_HEIGHT + CARD_PADDING,
    w: CARD_WIDTH - CARD_PADDING * 2,
    h: CARD_HEIGHT - CARD_PADDING * 2,
  };
  const style: TextStyle = {
    font,
    weight: "normal",
    color: mirrored ? DEF_TEXT_COLOR : TERM_TEXT_COLOR,
    minFontSize: MIN_FONT_SIZE,
    maxFontSize: MAX_FONT_SIZE,
    center: true,
  };
  drawPane(doc, box, content, style);
}

/**
 * Generates a double-sided flashcard PDF
 * Front pages have terms, back pages have definitions (mirrored for alignment)
 */
export function generateFlashcardsPDF(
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

  const cards = set.cards;
  const totalPages = Math.ceil(cards.length / CARDS_PER_PAGE);

  for (let pageIndex = 0; pageIndex < totalPages; pageIndex++) {
    const startCardIndex = pageIndex * CARDS_PER_PAGE;

    // === FRONT PAGE (Terms) ===
    if (pageIndex > 0 || startCardIndex > 0) {
      doc.addPage();
    }
    drawCutGuides(doc);

    for (let i = 0; i < CARDS_PER_PAGE; i++) {
      const cardIndex = startCardIndex + i;
      const card = cards[cardIndex];
      if (!card) break;

      const col = i % COLS;
      const row = Math.floor(i / COLS);
      drawCardSide(
        doc,
        {
          text: card.term,
          imageUrl: card.termMedia?.image,
          images,
          imageSession,
          onImageError: reportImageError,
        },
        col,
        row,
        false,
        font,
      );
    }

    // === BACK PAGE (Definitions - mirrored) ===
    doc.addPage();
    drawCutGuides(doc);

    for (let i = 0; i < CARDS_PER_PAGE; i++) {
      const cardIndex = startCardIndex + i;
      const card = cards[cardIndex];
      if (!card) break;

      const col = i % COLS;
      const row = Math.floor(i / COLS);
      drawCardSide(
        doc,
        {
          text: card.definition,
          imageUrl: card.definitionMedia?.image,
          images,
          imageSession,
          onImageError: reportImageError,
        },
        col,
        row,
        true,
        font,
      );
    }
  }

  return doc;
}

/**
 * Generates and saves the flashcards PDF to a file
 */
export async function saveFlashcardsPDF(
  set: FlashcardSet,
  outputPath: string,
): Promise<void> {
  const doc = generateFlashcardsPDF(set);
  const pdfOutput = doc.output("arraybuffer");
  await Bun.write(outputPath, pdfOutput);
}
