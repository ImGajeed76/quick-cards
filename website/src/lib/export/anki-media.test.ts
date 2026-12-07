import { describe, expect, test } from "bun:test";
import { downloadMedia } from "./anki-media";
import type { MediaEntry } from "@qcards/core";

// A share link can point its media anywhere, so the export has to distinguish
// "this host is not allowed" from "this download failed". They lead the user to
// different actions, and the toasts that report them contradict each other if
// one cause lands in both lists.

const entry = (host: string, name: string): MediaEntry => ({
  url: `https://${host}/${name}`,
  filename: name,
});

describe("blocked hosts are not reported as failed downloads", () => {
  test("a refused host lands in blockedHosts only", async () => {
    const result = await downloadMedia([entry("cdn.example.com", "a.png")]);
    expect(result.blockedHosts).toEqual(["cdn.example.com"]);
    // The request was never made, so calling it a failed download is wrong and
    // its diagnostic log would be noise.
    expect(result.failedUrls).toEqual([]);
    expect(result.files.size).toBe(0);
  });

  test("several files on one refused host report the host once", async () => {
    const result = await downloadMedia([
      entry("cdn.example.com", "a.png"),
      entry("cdn.example.com", "b.png"),
      entry("cdn.example.com", "c.png"),
    ]);
    expect(result.blockedHosts).toEqual(["cdn.example.com"]);
    expect(result.failedUrls).toEqual([]);
  });

  test("two different refused hosts are both named", async () => {
    const result = await downloadMedia([
      entry("one.example", "a.png"),
      entry("two.example", "b.png"),
    ]);
    expect([...result.blockedHosts].sort()).toEqual(["one.example", "two.example"]);
    expect(result.failedUrls).toEqual([]);
  });

  test("an empty set reports neither", async () => {
    const result = await downloadMedia([]);
    expect(result.blockedHosts).toEqual([]);
    expect(result.failedUrls).toEqual([]);
  });

  test("non-HTTPS, malformed, and non-media allowlisted URLs are reported as failed, not allow-listable hosts", async () => {
    const result = await downloadMedia([
      { url: "http://cdn.example.com/a.png", filename: "a.png" },
      { url: "data:image/png;base64,AAAA", filename: "b.png" },
      { url: "not a url", filename: "c.png" },
      { url: "https://analytics.oseifert.ch/pixel.png", filename: "d.png" },
      { url: "https://user:pass@cdn.example.com/e.png", filename: "e.png" },
    ]);
    expect(result.blockedHosts).toEqual([]);
    expect(result.failedUrls.sort()).toEqual([
      "data:image/png;base64,AAAA",
      "http://cdn.example.com/a.png",
      "https://analytics.oseifert.ch/pixel.png",
      "https://user:pass@cdn.example.com/e.png",
      "not a url",
    ]);
  });
});
