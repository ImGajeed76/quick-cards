import { describe, expect, test } from "bun:test";
import { escapeHtml, plural, sanitizeFilename } from "./strings";
import { bucketDays, bucketSets } from "./buckets";
import { recommendedPacePerDay } from "./pacing";
import { buildFailedMediaLog } from "./media";

describe("plural", () => {
  test("only 1 is singular", () => {
    expect(plural(0)).toBe("cards");
    expect(plural(1)).toBe("card");
    expect(plural(2)).toBe("cards");
  });

  test("the word is caller-chosen", () => {
    expect(plural(1, "set")).toBe("set");
    expect(plural(3, "set")).toBe("sets");
  });
});

describe("sanitizeFilename", () => {
  test("no path separator survives, which is what stops traversal", () => {
    // `..` itself is kept, since dots are legal in a filename. Harmless without
    // a separator to walk, and that is the part being removed.
    expect(sanitizeFilename("../../etc/passwd")).toBe(".._.._etc_passwd");
    expect(sanitizeFilename("a/b\\c")).toBe("a_b_c");
    for (const name of ["/etc/passwd", "..\\..\\win.ini", "a:b"]) {
      expect(sanitizeFilename(name)).not.toMatch(/[/\\:]/);
    }
  });

  test("dots, dashes, underscores and case are kept", () => {
    expect(sanitizeFilename("My-Set_v2.apkg")).toBe("My-Set_v2.apkg");
  });

  test("length is capped", () => {
    expect(sanitizeFilename("a".repeat(500))).toHaveLength(200);
  });

  test("non-latin titles collapse rather than vanish", () => {
    // Cyrillic is outside the allowed class, so it is replaced, not dropped.
    expect(sanitizeFilename("Русский")).toBe("_______");
  });
});

describe("escapeHtml", () => {
  test("all five entities", () => {
    expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;");
  });

  test("ampersand is escaped once, not twice", () => {
    // The failure mode of a chained-replace implementation whose & pass runs
    // after the others.
    expect(escapeHtml("&lt;")).toBe("&amp;lt;");
  });

  test("a script tag cannot survive", () => {
    expect(escapeHtml("<script>alert(1)</script>")).not.toInclude("<script>");
  });

  test("a non-string reaching it is still escaped", () => {
    // The type says string, but a decoded share link carries whatever JSON the
    // sender wrote. An array-wrapped payload used to walk straight through:
    // `for..of` over it yields whole strings, which match no branch.
    const payload = "<img src=x onerror=pycmd(1)>";
    const escaped = "&lt;img src=x onerror=pycmd(1)&gt;";
    expect(escapeHtml([payload] as unknown as string)).toBe(escaped);
    expect(escapeHtml(payload)).toBe(escaped);
    for (const hostile of [[payload], { toString: () => payload }, [payload, payload]]) {
      expect(escapeHtml(hostile as unknown as string)).not.toInclude("<img");
    }
  });

  test("ordinary text is untouched, including non-latin", () => {
    expect(escapeHtml("das Haus")).toBe("das Haus");
    expect(escapeHtml("дом")).toBe("дом");
  });
});

describe("analytics buckets", () => {
  test("day boundaries", () => {
    expect(bucketDays(3)).toBe("1-3 days");
    expect(bucketDays(4)).toBe("4-7 days");
    expect(bucketDays(7)).toBe("4-7 days");
    expect(bucketDays(8)).toBe("8-14 days");
    expect(bucketDays(61)).toBe("60+ days");
  });

  test("set counts", () => {
    expect(bucketSets(2)).toBe("2");
    expect(bucketSets(3)).toBe("3");
    expect(bucketSets(9)).toBe("4+");
  });
});

describe("recommendedPacePerDay", () => {
  test("never asks for zero cards a day", () => {
    expect(recommendedPacePerDay(0, 30)).toBe(1);
    expect(recommendedPacePerDay(1, 365)).toBe(1);
  });

  test("a zero-day deadline does not divide by zero", () => {
    expect(Number.isFinite(recommendedPacePerDay(50, 0))).toBe(true);
  });

  test("tighter deadlines demand a higher pace", () => {
    expect(recommendedPacePerDay(100, 7)).toBeGreaterThan(recommendedPacePerDay(100, 30));
  });
});

describe("buildFailedMediaLog", () => {
  const at = new Date("2026-08-15T12:00:00.000Z");

  test("one failure reads URL, not URLs", () => {
    const log = buildFailedMediaLog({
      setTitle: "Set",
      source: "website",
      urls: ["https://example.com/a.mp3"],
      generatedAt: at,
    });
    expect(log).toInclude("Failed: 1 URL\n");
    expect(log).not.toInclude("1 URLs");
  });

  test("the set title is quoted, so a newline in it cannot forge a line", () => {
    const log = buildFailedMediaLog({
      setTitle: "evil\nFailed: 0 URLs",
      source: "website",
      urls: [],
      generatedAt: at,
    });
    expect(log.split("\n").filter((l) => l.startsWith("Failed:"))).toHaveLength(1);
  });

  test("every URL is listed after the header", () => {
    const urls = ["https://a.example/1.mp3", "https://b.example/2.mp3"];
    const log = buildFailedMediaLog({ setTitle: "S", source: "extension v1", urls, generatedAt: at });
    expect(log).toInclude("Failed: 2 URLs");
    expect(log).toInclude("Source: extension v1");
    for (const u of urls) expect(log).toInclude(u);
  });
});
