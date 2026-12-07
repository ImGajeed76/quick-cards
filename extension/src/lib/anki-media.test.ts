import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { downloadMedia } from "./anki-media";
import { bytesToBase64 } from "./media-codec";
import { _resetTabMediaStateForTest } from "./tab-media";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

describe("downloadMedia 403 fallback resilience", () => {
  const g = globalThis as Record<string, unknown>;
  const origFetch = globalThis.fetch;
  const hadChrome = "chrome" in g;
  const origChrome = g.chrome;

  beforeEach(() => {
    _resetTabMediaStateForTest();
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    if (hadChrome) g.chrome = origChrome;
    else delete g.chrome;
  });

  test("does not strand remaining downloadable files on the same host when a single URL 403s and no Quizlet tab responds", async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/blocked.jpg")) {
        return new Response("Forbidden", { status: 403 });
      }
      return new Response(JPEG, {
        status: 200,
        headers: { "content-type": "image/jpeg" },
      });
    }) as unknown as typeof globalThis.fetch;

    (globalThis as unknown as { chrome: unknown }).chrome = {
      tabs: {
        query: async () => [],
        sendMessage: async () => {
          throw new Error("No tab");
        },
      },
      declarativeNetRequest: {
        updateSessionRules: async () => {},
        getSessionRules: async () => [],
      },
    };

    const entries = [
      { url: "https://o.quizlet.com/blocked.jpg", filename: "blocked.jpg" },
      ...Array.from({ length: 9 }, (_, i) => ({
        url: `https://o.quizlet.com/ok-${i}.jpg`,
        filename: `ok-${i}.jpg`,
      })),
    ];

    const res = await downloadMedia(entries);
    expect(res.files.size).toBe(9);
    expect(res.failedUrls).toEqual(["https://o.quizlet.com/blocked.jpg"]);
  });

  test("falls back to direct fetches if the Quizlet tab vanishes mid-export after promoting a host", async () => {
    let tabCalls = 0;

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/needs-tab.jpg")) {
        return new Response("Forbidden", { status: 403 });
      }
      return new Response(JPEG, {
        status: 200,
        headers: { "content-type": "image/jpeg" },
      });
    }) as unknown as typeof globalThis.fetch;

    (globalThis as unknown as { chrome: unknown }).chrome = {
      tabs: {
        query: async () => [{ id: 7, url: "https://quizlet.com/123/set/", active: true }],
        sendMessage: async () => {
          tabCalls++;
          if (tabCalls === 1) {
            return { ok: true, base64: bytesToBase64(JPEG) };
          }
          // Tab closed / vanished after serving the first file.
          throw new Error("No tab with id: 7");
        },
      },
      declarativeNetRequest: {
        updateSessionRules: async () => {},
        getSessionRules: async () => [],
      },
    };

    const entries = [
      { url: "https://o.quizlet.com/needs-tab.jpg", filename: "needs-tab.jpg" },
      ...Array.from({ length: 12 }, (_, i) => ({
        url: `https://o.quizlet.com/direct-${i}.jpg`,
        filename: `direct-${i}.jpg`,
      })),
    ];

    const res = await downloadMedia(entries);
    expect(res.files.size).toBe(13);
    expect(res.failedUrls).toEqual([]);
  });

  test("falls back to direct fetch when a live promoted tab declines specific URLs with ok:false", async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/needs-tab.jpg")) {
        return new Response("Forbidden", { status: 403 });
      }
      return new Response(JPEG, {
        status: 200,
        headers: { "content-type": "image/jpeg" },
      });
    }) as unknown as typeof globalThis.fetch;

    const tabUrls: string[] = [];
    (globalThis as unknown as { chrome: unknown }).chrome = {
      tabs: {
        query: async () => [{ id: 7, url: "https://quizlet.com/123/set/", active: true }],
        sendMessage: async (_tabId: number, msg: { url?: string }) => {
          if (msg.url) tabUrls.push(msg.url);
          if (
            msg.url?.endsWith("/tab-declined-1.jpg") ||
            msg.url?.endsWith("/tab-declined-2.jpg")
          ) {
            return { ok: false };
          }
          return { ok: true, base64: bytesToBase64(JPEG) };
        },
      },
      declarativeNetRequest: {
        updateSessionRules: async () => {},
        getSessionRules: async () => [],
      },
    };

    const entries = [
      { url: "https://o.quizlet.com/needs-tab.jpg", filename: "needs-tab.jpg" },
      ...Array.from({ length: 10 }, (_, i) => ({
        url: `https://o.quizlet.com/ok-${i}.jpg`,
        filename: `ok-${i}.jpg`,
      })),
      { url: "https://o.quizlet.com/tab-declined-1.jpg", filename: "tab-declined-1.jpg" },
      { url: "https://o.quizlet.com/tab-declined-2.jpg", filename: "tab-declined-2.jpg" },
    ];

    const res = await downloadMedia(entries);
    expect(tabUrls).toContain("https://o.quizlet.com/tab-declined-1.jpg");
    expect(tabUrls).toContain("https://o.quizlet.com/tab-declined-2.jpg");
    expect(res.files.size).toBe(13);
    expect(res.failedUrls).toEqual([]);
  });
});
