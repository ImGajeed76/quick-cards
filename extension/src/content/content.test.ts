import { describe, expect, test } from "bun:test";

type MessageListener = (
  message: Record<string, unknown>,
  sender: unknown,
  sendResponse: (response: unknown) => void,
) => boolean;

describe("content script getCards lifecycle", () => {
  test("reloads cards after client-side SPA navigation and responds on failure", async () => {
    let currentPath = "/111/set-one/";
    let nextDataText = JSON.stringify({
      props: {
        pageProps: {
          dehydratedReduxStateKey: JSON.stringify({
            setPage: { set: { id: 111, title: "Set One" } },
            studyModesCommon: {
              studiableData: {
                studiableItems: [
                  {
                    id: 1,
                    cardSides: [
                      { media: [{ type: 1, plainText: "one-t" }] },
                      { media: [{ type: 1, plainText: "one-d" }] },
                    ],
                  },
                ],
              },
            },
          }),
        },
      },
    });

    const listeners: MessageListener[] = [];
    const copied: string[] = [];
    let bannerAppended = false;
    let copyClickHandler: (() => Promise<void> | void) | null = null;
    const makeFakeBtn = (isCopy: boolean): Record<string, unknown> => ({
      style: {},
      textContent: isCopy ? "Copy" : "",
      hasAttribute: () => false,
      setAttribute: () => {},
      removeAttribute: () => {},
      addEventListener: (ev: string, fn: () => Promise<void> | void) => {
        if (isCopy && ev === "click") copyClickHandler = fn;
      },
    });
    const copyBtn = makeFakeBtn(true);
    const moreBtn = makeFakeBtn(false);

    const g = globalThis as Record<string, unknown>;
    const saved = [
      ["window", "window" in g, g.window],
      ["document", "document" in g, g.document],
      ["requestAnimationFrame", "requestAnimationFrame" in g, g.requestAnimationFrame],
      ["chrome", "chrome" in g, g.chrome],
      ["navigator", "navigator" in g, g.navigator],
    ] as const;
    const origFetch = globalThis.fetch;

    g.window = {
      location: {
        get pathname() {
          return currentPath;
        },
      },
    };
    g.document = {
      getElementById: (id: string) => {
        if (id === "__NEXT_DATA__") return { textContent: nextDataText };
        if (id === "quickcards-banner") return bannerAppended ? {} : null;
        if (id === "quickcards-copy") return copyBtn;
        if (id === "quickcards-more") return moreBtn;
        return null;
      },
      createElement: () => ({
        id: "",
        innerHTML: "",
        style: {},
        setAttribute: () => {},
        remove: () => {},
      }),
      body: {
        appendChild: () => {
          bannerAppended = true;
        },
      },
    };
    g.requestAnimationFrame = () => 0;
    g.navigator = {
      clipboard: {
        writeText: async (text: string) => {
          copied.push(text);
        },
      },
    };
    g.chrome = {
      runtime: {
        onMessage: {
          addListener: (fn: MessageListener) => {
            listeners.push(fn);
          },
        },
        sendMessage: async () => ({ ok: false }),
      },
      storage: { sync: { get: async (d: object) => d } },
    };
    // Simulate Quizlet web API being blocked by Cloudflare so __NEXT_DATA__ fallback runs.
    globalThis.fetch = (async () =>
      new Response("Forbidden", { status: 403 })) as unknown as typeof globalThis.fetch;

    try {
      await import("./content");
      expect(listeners.length).toBeGreaterThan(0);
      const listener = listeners.at(-1);
      if (!listener) throw new Error("Expected content script listener");

      const askCards = (): Promise<Record<string, unknown>> =>
        new Promise<Record<string, unknown>>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error("getCards never responded")), 500);
          const keepOpen = listener({ action: "getCards" }, {}, (res) => {
            clearTimeout(timer);
            resolve(res as Record<string, unknown>);
          });
          expect(keepOpen).toBe(true);
        });

      const first = await askCards();
      expect(first.title).toBe("Set One");
      expect(first.setId).toBe("111");
      expect(first.cards).toEqual([{ quizletId: "1", term: "one-t", definition: "one-d" }]);

      // Let init's getData().then(injectBanner) microtask settle, then navigate to /learn.
      await new Promise((r) => setTimeout(r, 10));
      expect(copyClickHandler).not.toBeNull();
      currentPath = "/111/set-one/learn";
      const clickCopy = copyClickHandler as (() => Promise<void> | void) | null;
      if (!clickCopy) throw new Error("Expected copy button handler");
      await clickCopy();
      expect(copied).toEqual(["one-t\tone-d"]);

      // Client-side SPA navigation to set 222 within the same content-script instance.
      currentPath = "/222/set-two/";
      nextDataText = JSON.stringify({
        props: {
          pageProps: {
            dehydratedReduxStateKey: JSON.stringify({
              setPage: { set: { id: 222, title: "Set Two" } },
              studyModesCommon: {
                studiableData: {
                  studiableItems: [
                    {
                      id: 2,
                      cardSides: [
                        { media: [{ type: 1, plainText: "two-t" }] },
                        { media: [{ type: 1, plainText: "two-d" }] },
                      ],
                    },
                  ],
                },
              },
            }),
          },
        },
      });

      const second = await askCards();
      expect(second.title).toBe("Set Two");
      expect(second.setId).toBe("222");
      expect(second.cards).toEqual([{ quizletId: "2", term: "two-t", definition: "two-d" }]);

      // Even after set 222 replaces the cache and __NEXT_DATA__, the banner mounted
      // for set 111 must still copy set 111's cards rather than silently failing.
      await clickCopy();
      expect(copied).toEqual(["one-t\tone-d", "one-t\tone-d"]);

      // Transient failure / empty page must not stay permanently cached when data appears.
      currentPath = "/333/set-three/";
      nextDataText = "";
      const missing = await askCards();
      expect(missing.cards).toEqual([]);

      nextDataText = JSON.stringify({
        props: {
          pageProps: {
            dehydratedReduxStateKey: JSON.stringify({
              setPage: { set: { id: 333, title: "Set Three" } },
              studyModesCommon: {
                studiableData: {
                  studiableItems: [
                    {
                      id: 3,
                      cardSides: [
                        { media: [{ type: 1, plainText: "three-t" }] },
                        { media: [{ type: 1, plainText: "three-d" }] },
                      ],
                    },
                  ],
                },
              },
            }),
          },
        },
      });
      const recovered = await askCards();
      expect(recovered.title).toBe("Set Three");
      expect(recovered.setId).toBe("333");
    } finally {
      for (const [key, had, val] of saved) {
        if (had) g[key] = val;
        else Reflect.deleteProperty(g, key);
      }
      globalThis.fetch = origFetch;
    }
  });
});
