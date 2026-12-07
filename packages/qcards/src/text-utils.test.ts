import { describe, expect, test } from "bun:test";
import type { jsPDF } from "jspdf";
import { wrapText } from "./text-utils";

// wrapText only ever asks the document to set a font size and measure a string,
// so a monospace stand-in makes the arithmetic exact: one character is one
// unit, and a maxWidth is a character count. Measuring with a real jsPDF would
// make every expectation depend on font metrics.
const doc = {
  setFontSize: () => undefined,
  getTextWidth: (text: string) => text.length,
} as unknown as jsPDF;

const wrap = (text: string, maxWidth: number): string[] => wrapText(doc, text, maxWidth, 12);

describe("wrapText", () => {
  test("text that fits stays on one line", () => {
    expect(wrap("hello world", 20)).toEqual(["hello world"]);
  });

  test("text exactly at the limit does not wrap", () => {
    // The boundary is `> maxWidth`, so 10 units in 10 must fit.
    expect(wrap("abcd fghij", 10)).toEqual(["abcd fghij"]);
  });

  test("one unit over the limit wraps", () => {
    expect(wrap("abcde fghij", 10)).toEqual(["abcde", "fghij"]);
  });

  test("wrapping continues across many words", () => {
    expect(wrap("aa bb cc dd ee", 5)).toEqual(["aa bb", "cc dd", "ee"]);
  });

  test("runs of whitespace collapse to a single space", () => {
    expect(wrap("hello    world", 20)).toEqual(["hello world"]);
  });

  test("newlines are treated as whitespace, not kept", () => {
    expect(wrap("hello\nworld", 20)).toEqual(["hello world"]);
  });

  test("empty and whitespace-only input yield one empty line", () => {
    // Callers index the first line unconditionally, so an empty array would
    // read as undefined and print "undefined" into a PDF.
    expect(wrap("", 10)).toEqual([""]);
    expect(wrap("   ", 10)).toEqual([""]);
  });

  test("a word longer than the line is broken and hyphenated", () => {
    const lines = wrap("abcdefghijklmnopqrst", 10);
    expect(lines.length).toBeGreaterThan(1);
    // Every line but the last must fit, and a broken line must show why.
    for (const line of lines.slice(0, -1)) {
      expect(line.length).toBeLessThanOrEqual(10);
      expect(line.endsWith("-")).toBe(true);
    }
    // Nothing may be dropped: the letters survive the break.
    expect(lines.join("").split("-").join("")).toBe("abcdefghijklmnopqrst");
  });

  test("a broken word still lets the following word share the last line", () => {
    const lines = wrap("abcdefghijklmnopqrst ok", 10);
    expect(lines[lines.length - 1]).toInclude("ok");
  });

  test("a real word breaks at a syllable boundary", () => {
    // hyphenation is what keeps the break readable rather than arbitrary.
    expect(wrap("hyphenation", 8)).toEqual(["hyphen-", "ation"]);
  });

  test("a single character narrower than the limit is never lost", () => {
    expect(wrap("a", 1)).toEqual(["a"]);
  });
});
