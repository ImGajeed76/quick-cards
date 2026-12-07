import { describe, expect, test } from "bun:test";
import { formatCards, toCsv } from "./text-format";
import type { FlashcardSet } from "./types";

// --------------------------------------------------------------------------
// Helpers
// --------------------------------------------------------------------------

function set(cards: { term: string; definition: string }[]): FlashcardSet {
  return { title: "Test", description: "", cards };
}


// --------------------------------------------------------------------------
// toCsv
//
// This output is imported by Anki, Excel and Sheets. Quoting is what keeps a
// comma inside a definition from splitting the row.
//
// --------------------------------------------------------------------------

describe("toCsv", () => {
  test("emits a header row", () => {
    expect(toCsv(set([{ term: "a", definition: "b" }]))).toStartWith("term,definition\n");
  });

  test("quotes every field", () => {
    expect(toCsv(set([{ term: "a", definition: "b" }]))).toBe('term,definition\n"a","b"');
  });

  test("a comma inside a value does not split the row", () => {
    const csv = toCsv(set([{ term: "a,b", definition: "c" }]));
    expect(csv).toBe('term,definition\n"a,b","c"');
  });

  test("embedded double quotes are doubled", () => {
    const csv = toCsv(set([{ term: 'say "hi"', definition: "x" }]));
    expect(csv).toBe('term,definition\n"say ""hi""","x"');
  });

  test("a newline inside a value is preserved inside the quotes", () => {
    const csv = toCsv(set([{ term: "line1\nline2", definition: "x" }]));
    expect(csv).toBe('term,definition\n"line1\nline2","x"');
  });

  test("one row per card", () => {
    const csv = toCsv(
      set([
        { term: "a", definition: "1" },
        { term: "b", definition: "2" },
      ]),
    );
    expect(csv.split("\n")).toHaveLength(3);
  });

  test("an empty set is the header alone, with no trailing row", () => {
    expect(toCsv(set([]))).toBe("term,definition\n");
  });

  test("empty values still produce a well-formed row", () => {
    expect(toCsv(set([{ term: "", definition: "" }]))).toBe('term,definition\n"",""');
  });
});


// --------------------------------------------------------------------------
// Formula injection
//
// Excel and Sheets evaluate a cell whose first character is =, +, - or @, so a
// crafted share link could otherwise turn an export into code that runs when
// the recipient opens the file. Quoting does not prevent this; the fix is a
// leading apostrophe, which both applications consume and hide on display.
// --------------------------------------------------------------------------

describe("formula injection", () => {
  test("a cell starting with = is neutralised", () => {
    expect(toCsv(set([{ term: "=1+1", definition: "b" }]))).toBe('term,definition\n"\'=1+1","b"');
  });

  test("the other trigger characters are neutralised too", () => {
    for (const lead of ["+", "-", "@"]) {
      const csv = toCsv(set([{ term: `${lead}danger`, definition: "b" }]));
      expect(csv).toInclude(`"'${lead}danger"`);
    }
  });

  test("a definition is neutralised as well as a term", () => {
    expect(toCsv(set([{ term: "a", definition: "@SUM(1)" }]))).toInclude(`"'@SUM(1)"`);
  });

  test("a leading tab or carriage return is neutralised", () => {
    expect(toCsv(set([{ term: "\tx", definition: "b" }]))).toInclude(`"'\tx"`);
    expect(toCsv(set([{ term: "\rx", definition: "b" }]))).toInclude(`"'\rx"`);
  });

  test("ordinary text is untouched", () => {
    expect(toCsv(set([{ term: "das Haus", definition: "the house" }]))).toBe(
      'term,definition\n"das Haus","the house"',
    );
  });

  test("a trigger character anywhere but the front is untouched", () => {
    expect(toCsv(set([{ term: "a=b", definition: "1+1" }]))).toBe('term,definition\n"a=b","1+1"');
  });

  test("an empty cell is not given a stray prefix", () => {
    expect(toCsv(set([{ term: "", definition: "" }]))).toBe('term,definition\n"",""');
  });
});


// --------------------------------------------------------------------------
// formatCards
//
// The clipboard and TXT paths. Unlike CSV there is no quoting, so newlines
// inside a value are collapsed rather than allowed to break the record.
// --------------------------------------------------------------------------

describe("formatCards", () => {
  test("joins term and definition with the term separator", () => {
    expect(formatCards(set([{ term: "a", definition: "b" }]), "\t", "\n")).toBe("a\tb");
  });

  test("joins cards with the card separator", () => {
    const out = formatCards(
      set([
        { term: "a", definition: "1" },
        { term: "b", definition: "2" },
      ]),
      "\t",
      "\n",
    );
    expect(out).toBe("a\t1\nb\t2");
  });

  test("newlines inside a value collapse to a space", () => {
    expect(formatCards(set([{ term: "a\nb", definition: "c" }]), "\t", "\n")).toBe("a b\tc");
  });

  test("runs of whitespace collapse to one space and ends are trimmed", () => {
    expect(formatCards(set([{ term: "  a   b  ", definition: "c" }]), "\t", "\n")).toBe("a b\tc");
  });

  test("an empty set produces an empty string, not a stray separator", () => {
    expect(formatCards(set([]), "\t", "\n")).toBe("");
  });

  test("a single card produces no card separator", () => {
    expect(formatCards(set([{ term: "a", definition: "b" }]), "\t", "\n")).not.toInclude("\n");
  });
});
