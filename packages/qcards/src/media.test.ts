import { describe, expect, test } from "bun:test";
import { downloadWithPool, readResponseBytes } from "./media";
import type { DownloadProgress } from "./media";
import type { MediaEntry } from "./anki-fields";

// The pool is what both surfaces now share, so its contract is pinned here:
// nothing is dropped silently, a failure is reported rather than thrown, and
// progress reaches the caller.

const entries = (n: number): MediaEntry[] =>
  Array.from({ length: n }, (_, i) => ({
    url: `https://x.example/${i}.mp3`,
    filename: `${i}.mp3`,
  }));

const bytes = (n: number): Uint8Array => new Uint8Array([n]);

describe("downloadWithPool", () => {
  test("every entry is fetched exactly once", async () => {
    const seen: string[] = [];
    const { files } = await downloadWithPool(entries(20), async (url) => {
      seen.push(url);
      return bytes(1);
    });
    expect(seen).toHaveLength(20);
    expect(new Set(seen).size).toBe(20);
    expect(files.size).toBe(20);
  });

  test("files are keyed by filename, not URL", async () => {
    const { files } = await downloadWithPool(entries(2), async () => bytes(7));
    expect([...files.keys()].sort()).toEqual(["0.mp3", "1.mp3"]);
  });

  test("a failure is reported, never thrown, and does not stop the rest", async () => {
    const { files, failedUrls } = await downloadWithPool(
      entries(5),
      async (url) => (url.endsWith("2.mp3") ? null : bytes(1)),
    );
    expect(failedUrls).toEqual(["https://x.example/2.mp3"]);
    expect(files.size).toBe(4);
  });

  test("an empty set still reports progress and does not hang", async () => {
    const seen: DownloadProgress[] = [];
    const { files, failedUrls } = await downloadWithPool(
      [],
      async () => bytes(1),
      (p) => seen.push(p),
    );
    expect(files.size).toBe(0);
    expect(failedUrls).toEqual([]);
    expect(seen).toEqual([{ phase: "download", done: 0, total: 0, failed: 0 }]);
  });

  test("progress ends at done === total and counts failures", async () => {
    const seen: DownloadProgress[] = [];
    await downloadWithPool(
      entries(4),
      async (url) => (url.endsWith("0.mp3") ? null : bytes(1)),
      (p) => seen.push(p),
    );
    const last = seen[seen.length - 1];
    expect(last).toEqual({ phase: "download", done: 4, total: 4, failed: 1 });
    // One initial event plus one per completion.
    expect(seen).toHaveLength(5);
  });

  test("concurrency is capped and never exceeded", async () => {
    let active = 0;
    let peak = 0;
    await downloadWithPool(
      entries(30),
      async () => {
        active++;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 1));
        active--;
        return bytes(1);
      },
      undefined,
      4,
    );
    expect(peak).toBeLessThanOrEqual(4);
    expect(peak).toBeGreaterThan(1);
  });

  test("fewer entries than the cap does not spawn idle workers", async () => {
    let peak = 0;
    let active = 0;
    await downloadWithPool(
      entries(2),
      async () => {
        active++;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 1));
        active--;
        return bytes(1);
      },
      undefined,
      10,
    );
    expect(peak).toBeLessThanOrEqual(2);
  });

  test("files exceeding maxFileBytes or maxTotalBytes are skipped and reported in failedUrls", async () => {
    const { files, failedUrls } = await downloadWithPool(
      entries(4),
      async (url) => {
        if (url.endsWith("0.mp3")) return new Uint8Array(60); // exceeds per-file 50
        return new Uint8Array(40); // 1.mp3 (40) + 2.mp3 (80) fit in 90; 3.mp3 (120) exceeds total
      },
      undefined,
      1,
      { maxFileBytes: 50, maxTotalBytes: 90 },
    );
    expect(files.size).toBe(2);
    expect(failedUrls).toContain("https://x.example/0.mp3");
    expect(failedUrls).toContain("https://x.example/3.mp3");
    expect(failedUrls).toHaveLength(2);
  });
});

describe("readResponseBytes enforces per-file limits while streaming", () => {
  test("rejects upfront on oversized Content-Length without reading body chunks", async () => {
    let pulls = 0;
    let canceled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls++;
        controller.enqueue(new Uint8Array(10));
      },
      cancel() {
        canceled = true;
      },
    });
    const res = new Response(stream, { headers: { "content-length": "100" } });
    expect(await readResponseBytes(res, 50)).toBeNull();
    expect(pulls).toBe(0);
    expect(canceled).toBe(true);
  });

  test("cancels mid-stream when chunks cross maxBytes even with a lying Content-Length", async () => {
    let chunksSent = 0;
    let canceled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksSent++;
        controller.enqueue(new Uint8Array(30));
      },
      cancel() {
        canceled = true;
      },
    });
    const res = new Response(stream, { headers: { "content-length": "10" } });
    expect(await readResponseBytes(res, 50)).toBeNull();
    expect(chunksSent).toBe(2);
    expect(canceled).toBe(true);
  });

  test("accepts an exact-cap body and rejects an empty body", async () => {
    const exact = await readResponseBytes(new Response(new Uint8Array(50)), 50);
    expect(exact?.byteLength).toBe(50);
    expect(
      await readResponseBytes(new Response(new Uint8Array(0)), 50),
    ).toBeNull();
  });
});

describe("buildFailedMediaLog redacts URL credentials", () => {
  test("strips embedded username and password before copying diagnostics", async () => {
    const { buildFailedMediaLog } = await import("./media");
    const log = buildFailedMediaLog({
      setTitle: "Test Set",
      source: "website",
      generatedAt: new Date("2026-01-01T00:00:00Z"),
      urls: [
        "https://alice:topsecret@cdn.example.com/img.png?v=1",
        "https://onlyuser@cdn.example.com/a.mp3",
        "//bob:hunter2@cdn.example.com/b.png",
        " //carol:secret3@cdn.example.com/c.png",
        "\\\\dave:secret4@cdn.example.com/d.png",
        "/\t/eve:secret5@cdn.example.com/e.png",
        "https:frank:secret6@cdn.example.com/f.png",
        "https:/grace:secret7@cdn.example.com/g.png",
        "https:\\heidi:secret8@cdn.example.com/h.png",
        "HTTPS:ivan:secret9@cdn.example.com/i.png",
        "https://o.quizlet.com/ok.jpg",
      ],
    });
    for (const secret of [
      "alice",
      "topsecret",
      "onlyuser",
      "bob",
      "hunter2",
      "carol",
      "secret3",
      "dave",
      "secret4",
      "eve",
      "secret5",
      "frank",
      "secret6",
      "grace",
      "secret7",
      "heidi",
      "secret8",
      "ivan",
      "secret9",
    ]) {
      expect(log).not.toInclude(secret);
    }
    expect(log).toInclude("https://cdn.example.com/img.png?v=1");
    expect(log).toInclude("https://cdn.example.com/a.mp3");
    expect(log).toInclude("//cdn.example.com/b.png");
    expect(log).toInclude("//cdn.example.com/c.png");
    expect(log).toInclude("//cdn.example.com/d.png");
    expect(log).toInclude("//cdn.example.com/e.png");
    expect(log).toInclude("https://cdn.example.com/f.png");
    expect(log).toInclude("https://cdn.example.com/g.png");
    expect(log).toInclude("https://cdn.example.com/h.png");
    expect(log).toInclude("https://cdn.example.com/i.png");
    expect(log).toInclude("https://o.quizlet.com/ok.jpg");
  });
});
