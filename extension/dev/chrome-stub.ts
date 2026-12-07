/**
 * Enough of chrome.* for the popup to run outside an extension.
 *
 * Dev only: never bundled into the extension, because build.ts reads only
 * src/.
 */

import type { Flashcard } from "../src/lib/types";

const WORDS: [string, string][] = [
  ["das Haus", "the house"],
  ["der Baum", "the tree"],
  ["die Katze", "the cat"],
  ["der Hund", "the dog"],
  ["das Wasser", "the water"],
  ["das Buch", "the book"],
  ["die Sonne", "the sun"],
  ["der Mond", "the moon"],
];

export function makeCards(count: number): Flashcard[] {
  return Array.from({ length: count }, (_, i) => {
    const [term, definition] = WORDS[i % WORDS.length] as [string, string];
    return { term: count > WORDS.length ? `${term} ${i + 1}` : term, definition };
  });
}

export interface StubOptions {
  cards: number;
  /** Offer a second Quizlet tab, so the merge option appears. */
  otherTabs: boolean;
  /** Land on the error screen instead, as a non-Quizlet tab would. */
  notQuizlet: boolean;
  /** Replace the generated cards, for shapes a count cannot express. */
  cardData?: Flashcard[];
  /** Override the set title. An empty string is real: Quizlet allows it. */
  title?: string;
}

const nativeFetch = globalThis.fetch.bind(globalThis);

/**
 * Installs the stub on `window`. Values are deliberately plausible rather than
 * empty, so spacing and truncation look like they will in real use.
 */
export function installChromeStub(opts: StubOptions): void {
  const quizletTab = { id: 1, url: "https://quizlet.com/123456789/german-basics/" };
  const secondTab = { id: 2, url: "https://quizlet.com/987654321/french-basics/" };
  const syncStore: Record<string, unknown> = { analyticsEnabled: false };

  // Keep preview analytics local even when exercising the Privacy toggle.
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith("https://analytics.oseifert.ch/")) {
      return Promise.resolve(new Response("ok", { status: 202 }));
    }
    return nativeFetch(input, init);
  }) as typeof globalThis.fetch;

  const chromeStub = {
    runtime: {
      onMessage: { addListener: () => undefined },
      getManifest: () => ({ version: "dev" }),
      sendMessage: (msg: { action?: string }) => {
        if (msg?.action === "fetchSet") {
          return Promise.resolve({
            ok: true,
            set: { title: "French Basics", cards: makeCards(18) },
          });
        }
        // Anki and Knowt both resolve successfully, so the happy paths are
        // reachable without a network or a real account.
        if (msg?.action === "importToKnowt") {
          return Promise.resolve({ ok: true, url: "https://knowt.com/flashcards/dev" });
        }
        return Promise.resolve({ ok: true, failedUrls: [] });
      },
    },
    tabs: {
      query: (q: { url?: string }) => {
        if (opts.notQuizlet) return Promise.resolve([{ id: 1, url: "https://example.com/" }]);
        if (q?.url) return Promise.resolve(opts.otherTabs ? [quizletTab, secondTab] : [quizletTab]);
        return Promise.resolve([quizletTab]);
      },
      get: (tabId: number) => {
        if (opts.notQuizlet) return Promise.resolve({ id: 1, url: "https://example.com/" });
        return Promise.resolve(tabId === secondTab.id ? secondTab : quizletTab);
      },
      sendMessage: (tabId: number) => {
        if (tabId === secondTab.id) {
          return Promise.resolve({
            setId: "987654321",
            title: "French Basics",
            description: "",
            cards: makeCards(18),
          });
        }
        return Promise.resolve({
          setId: "123456789",
          title: opts.title ?? "German Basics",
          description: "Chapter 1 vocabulary",
          cards: opts.cardData ?? makeCards(opts.cards),
        });
      },
      create: () => undefined,
    },
    storage: {
      sync: {
        get: (defaults: Record<string, unknown>) => Promise.resolve({ ...defaults, ...syncStore }),
        set: (values: Record<string, unknown>) => {
          Object.assign(syncStore, values);
          return Promise.resolve();
        },
      },
      local: { get: () => Promise.resolve({}), remove: () => Promise.resolve() },
    },
    permissions: {
      getAll: () => Promise.resolve({}),
      request: () => Promise.resolve(true),
    },
  };

  (globalThis as unknown as { chrome: unknown }).chrome = chromeStub;
}
