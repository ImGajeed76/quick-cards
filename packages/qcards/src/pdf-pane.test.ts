import { describe, expect, test } from "bun:test";
import { jsPDF } from "jspdf";
import { createPdfImageSession } from "./pdf-image";
import { drawPane, fitText, imageHeightFor } from "./pdf-pane";
import type { Box, PaneContent, TextStyle } from "./pdf-pane";
import { WIDE_PNG, TALL_PNG, SQUARE_PNG } from "./pdf-fixtures";

// drawPane is the one layout primitive both exporters use, for every card side
// and every list cell. Its three shapes are what the whole feature rests on.

const STYLE: TextStyle = {
  font: "helvetica",
  weight: "normal",
  color: [0, 0, 0],
  minFontSize: 8,
  maxFontSize: 24,
  center: true,
};

const BOX: Box = { x: 0, y: 0, w: 90, h: 60 };
const doc = (): jsPDF => new jsPDF({ unit: "mm", format: "a4" });
const map = (bytes: Uint8Array): Map<string, Uint8Array> =>
  new Map([["u", bytes]]);
const pane = (c: Omit<PaneContent, "imageSession"> = {}): PaneContent => ({
  ...c,
  imageSession: createPdfImageSession(),
});

/** What actually reached the page, as jsPDF records it. */
function render(fn: (d: jsPDF) => void): { images: number; text: number } {
  const d = doc();
  let images = 0;
  let text = 0;
  const addImage = d.addImage.bind(d);
  const drawText = d.text.bind(d);
  (d as unknown as { addImage: unknown }).addImage = (...a: unknown[]) => {
    images++;
    return (addImage as (...x: unknown[]) => unknown)(...a);
  };
  (d as unknown as { text: unknown }).text = (...a: unknown[]) => {
    text++;
    return (drawText as (...x: unknown[]) => unknown)(...a);
  };
  fn(d);
  return { images, text };
}

describe("drawPane shapes", () => {
  test("text only draws text and no image", () => {
    const r = render((d) => drawPane(d, BOX, pane({ text: "hello" }), STYLE));
    expect(r.images).toBe(0);
    expect(r.text).toBeGreaterThan(0);
  });

  test("image only draws the image and no text", () => {
    const r = render((d) =>
      drawPane(d, BOX, pane({ imageUrl: "u", images: map(SQUARE_PNG) }), STYLE),
    );
    expect(r.images).toBe(1);
    expect(r.text).toBe(0);
  });

  test("both draws both", () => {
    const r = render((d) =>
      drawPane(
        d,
        BOX,
        pane({ text: "hello", imageUrl: "u", images: map(SQUARE_PNG) }),
        STYLE,
      ),
    );
    expect(r.images).toBe(1);
    expect(r.text).toBeGreaterThan(0);
  });

  test("an empty pane draws nothing", () => {
    const r = render((d) => drawPane(d, BOX, pane(), STYLE));
    expect(r.images).toBe(0);
    expect(r.text).toBe(0);
  });

  test("whitespace-only text counts as no text", () => {
    const r = render((d) =>
      drawPane(
        d,
        BOX,
        pane({ text: "   \n  ", imageUrl: "u", images: map(SQUARE_PNG) }),
        STYLE,
      ),
    );
    expect(r.images).toBe(1);
    expect(r.text).toBe(0);
  });
});

describe("a missing or broken image never loses the text", () => {
  test("an image URL with no downloaded bytes falls back to text", () => {
    const r = render((d) =>
      drawPane(
        d,
        BOX,
        pane({ text: "hello", imageUrl: "u", images: new Map() }),
        STYLE,
      ),
    );
    expect(r.images).toBe(0);
    expect(r.text).toBeGreaterThan(0);
  });

  test("bytes that are not an image fall back to text", () => {
    const junk = new Uint8Array([1, 2, 3, 4]);
    const r = render((d) =>
      drawPane(
        d,
        BOX,
        pane({ text: "hello", imageUrl: "u", images: map(junk) }),
        STYLE,
      ),
    );
    expect(r.images).toBe(0);
    expect(r.text).toBeGreaterThan(0);
  });

  test("a broken image with no text draws nothing rather than throwing", () => {
    const junk = new Uint8Array([1, 2, 3, 4]);
    expect(() =>
      render((d) =>
        drawPane(d, BOX, pane({ imageUrl: "u", images: map(junk) }), STYLE),
      ),
    ).not.toThrow();
  });
});

describe("images keep their aspect ratio", () => {
  const heightIn = (bytes: Uint8Array, w: number, h: number): number =>
    imageHeightFor(bytes, w, h, createPdfImageSession());

  test("a wide image is limited by width", () => {
    // 40x10 in a 90x60 box: width-bound, so 90 wide and a quarter of that tall.
    expect(heightIn(WIDE_PNG, 90, 60)).toBeCloseTo(22.5, 5);
  });

  test("a tall image is limited by height", () => {
    // 10x40 cannot exceed the box height whatever the width allows.
    expect(heightIn(TALL_PNG, 90, 60)).toBeCloseTo(60, 5);
  });

  test("a square image in a square box fills it", () => {
    expect(heightIn(SQUARE_PNG, 40, 40)).toBeCloseTo(40, 5);
  });

  test("missing or unreadable bytes measure zero", () => {
    expect(heightIn(undefined as unknown as Uint8Array, 90, 60)).toBe(0);
    expect(heightIn(new Uint8Array([9, 9, 9]), 90, 60)).toBe(0);
  });
});

describe("fitText shrinks rather than overflowing", () => {
  test("a short string gets the largest size", () => {
    expect(fitText(doc(), "hi", BOX, STYLE).fontSize).toBe(STYLE.maxFontSize);
  });

  test("a long string is shrunk to fit", () => {
    const long = "word ".repeat(200);
    const fit = fitText(doc(), long, BOX, STYLE);
    expect(fit.fontSize).toBeLessThan(STYLE.maxFontSize);
    expect(fit.fontSize).toBeGreaterThanOrEqual(STYLE.minFontSize);
  });

  test("text that cannot fit even at the minimum still returns lines", () => {
    const huge = "word ".repeat(5000);
    const fit = fitText(doc(), huge, { x: 0, y: 0, w: 20, h: 5 }, STYLE);
    expect(fit.fontSize).toBe(STYLE.minFontSize);
    expect(fit.lines.length).toBeGreaterThan(0);
  });

  test("fitText measures using style.weight even if the doc was left in bold", () => {
    const d1 = doc();
    d1.setFont("helvetica", "normal");
    const normal = fitText(
      d1,
      "W".repeat(40),
      { x: 0, y: 0, w: 60, h: 20 },
      STYLE,
    );

    const d2 = doc();
    d2.setFont("helvetica", "bold");
    const afterBold = fitText(
      d2,
      "W".repeat(40),
      { x: 0, y: 0, w: 60, h: 20 },
      STYLE,
    );

    expect(afterBold).toEqual(normal);
  });
});

describe("drawPane geometry and fault tolerance", () => {
  test("when addImage throws at draw time, drawPane falls back to text instead of crashing", () => {
    const d = doc();
    let textCalls = 0;
    const origText = d.text.bind(d);
    (d as unknown as { addImage: unknown }).addImage = () => {
      throw new Error("corrupt deflate stream");
    };
    (d as unknown as { text: unknown }).text = (...a: unknown[]) => {
      textCalls++;
      return (origText as (...x: unknown[]) => unknown)(...a);
    };
    expect(() =>
      drawPane(
        d,
        BOX,
        pane({
          text: "fallback survives",
          imageUrl: "u",
          images: map(SQUARE_PNG),
        }),
        STYLE,
      ),
    ).not.toThrow();
    expect(textCalls).toBeGreaterThan(0);
  });

  test("long text paired with an image never overlaps the image or escapes the box", () => {
    const d = doc();
    const textYs: number[] = [];
    let imgRect: { y: number; h: number } | null = null;
    const origText = d.text.bind(d);
    const origImg = d.addImage.bind(d);
    (d as unknown as { text: unknown }).text = (
      t: unknown,
      x: number,
      y: number,
      ...rest: unknown[]
    ) => {
      textYs.push(y);
      return (origText as (...a: unknown[]) => unknown)(t, x, y, ...rest);
    };
    (d as unknown as { addImage: unknown }).addImage = (
      bytes: unknown,
      fmt: unknown,
      x: number,
      y: number,
      w: number,
      h: number,
    ) => {
      imgRect = { y, h };
      return (origImg as (...a: unknown[]) => unknown)(bytes, fmt, x, y, w, h);
    };

    const longText =
      "The mitochondria is the powerhouse of the cell and generates adenosine triphosphate through oxidative phosphorylation in eukaryotic organisms. ".repeat(
        6,
      );
    drawPane(
      d,
      BOX,
      pane({ text: longText, imageUrl: "u", images: map(SQUARE_PNG) }),
      STYLE,
    );

    expect(imgRect).not.toBeNull();
    expect(textYs.length).toBeGreaterThan(0);
    for (const y of textYs) {
      expect(y).toBeGreaterThanOrEqual(BOX.y);
      expect(y).toBeLessThan(imgRect!.y);
    }
    expect(imgRect!.y + imgRect!.h).toBeLessThanOrEqual(BOX.y + BOX.h);
  });

  test("extreme text-only content stays strictly inside the box bounds", () => {
    const d = doc();
    const textYs: number[] = [];
    const origText = d.text.bind(d);
    (d as unknown as { text: unknown }).text = (
      t: unknown,
      x: number,
      y: number,
      ...rest: unknown[]
    ) => {
      textYs.push(y);
      return (origText as (...a: unknown[]) => unknown)(t, x, y, ...rest);
    };

    drawPane(d, BOX, pane({ text: "superlongword ".repeat(300) }), STYLE);
    expect(textYs.length).toBeGreaterThan(0);
    for (const y of textYs) {
      expect(y).toBeGreaterThanOrEqual(BOX.y);
      expect(y).toBeLessThanOrEqual(BOX.y + BOX.h);
    }
  });

  test("split-pane text that fits never gets falsely truncated by floating-point rounding", () => {
    const d = doc();
    const drawn: string[] = [];
    const origText = d.text.bind(d);
    (d as unknown as { text: unknown }).text = (
      t: unknown,
      ...rest: unknown[]
    ) => {
      if (typeof t === "string") drawn.push(t);
      return (origText as (...a: unknown[]) => unknown)(t, ...rest);
    };

    const text =
      "Membrane-bound organelle that generates most of the cell supply of ATP, used as a source of chemical energy.";
    drawPane(
      d,
      { x: 8, y: 8, w: 89, h: 58.25 },
      pane({ text, imageUrl: "u", images: map(SQUARE_PNG) }),
      STYLE,
    );
    expect(drawn.join(" ")).toBe(text);
  });
});
