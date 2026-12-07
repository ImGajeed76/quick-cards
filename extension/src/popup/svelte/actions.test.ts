import { beforeEach, describe, expect, test } from "bun:test";
import type { FlashcardSet } from "../../lib/types";

// Every case here is a regression the Svelte port shipped and 27 pixel-identical
// screenshots did not catch. None of them is visible in a render: they are about
// what a screen remembers, what it sends, and where Back goes.

interface Sent {
  action?: string;
  set?: unknown;
  [key: string]: unknown;
}

let sent: Sent[];
let stored: Record<string, unknown>;
let clipboard: string[];

function installChrome(): void {
  sent = [];
  stored = {};
  clipboard = [];
  (globalThis as unknown as { chrome: unknown }).chrome = {
    runtime: {
      sendMessage: (msg: Sent) => {
        sent.push(msg);
        return Promise.resolve({ ok: true, failedUrls: [] });
      },
      getManifest: () => ({ version: "test" }),
    },
    storage: { sync: { get: (d: object) => Promise.resolve({ ...d, ...stored }), set: () => {} } },
    permissions: { getAll: () => Promise.resolve({}) },
    tabs: { create: () => {} },
  };
  (globalThis as unknown as { navigator: { clipboard: unknown } }).navigator = {
    clipboard: {
      writeText: (t: string) => {
        clipboard.push(t);
        return Promise.resolve();
      },
    },
  };
  globalThis.fetch = (() =>
    Promise.resolve(new Response("ok"))) as unknown as typeof globalThis.fetch;
}

// Imported statically: a cache-busting query would not match the Svelte
// loader's filter, so the rune module would arrive uncompiled. State is
// module-level by design, so each case resets it instead.
import * as actions from "./actions";
import { setIdFromUrl } from "./boot";
import * as state from "./state.svelte";

function resetState(): void {
  Object.assign(state.ui, {
    screen: "loading",
    originalSet: null,
    exportSet: null,
    exportSource: "main",
    otherSets: [],
    mergeSets: [],
    dedupEnabled: true,
    preview: false,
    copied: false,
    exportCopied: false,
    termSep: "Tab",
    cardSep: "Newline",
    analytics: true,
  });
  Object.assign(state.anki, {
    days: 14,
    pace: true,
    generating: false,
    progressPhase: "",
    progressDone: 0,
    progressTotal: 0,
    failedUrls: [],
    failedCopied: false,
    error: "",
  });
  Object.assign(state.pdf, {
    busy: "",
    error: "",
    failedUrls: [],
    failedCopied: false,
  });
  Object.assign(state.knowt, {
    step: "form",
    title: "",
    description: "",
    error: "",
    createdUrl: "",
    importing: false,
  });
}

const load = async (): Promise<{ actions: typeof actions; state: typeof state }> => ({
  actions,
  state,
});

const cardsNamed = (prefix: string, n: number): FlashcardSet["cards"] =>
  Array.from({ length: n }, (_, i) => ({ term: `${prefix}${i}`, definition: `d${i}` }));

const setOf = (n: number, title = "Set"): FlashcardSet => ({
  title,
  description: "",
  cards: cardsNamed("t", n),
});

beforeEach(() => {
  installChrome();
  resetState();
});

describe("saved settings are restored, not just written", () => {
  test("separators and the pace toggle come back from storage", async () => {
    stored = { termSeparator: " :: ", cardSeparator: "|", ankiPace: false };
    const { actions, state } = await load();
    await actions.loadSettings();
    expect(state.ui.termSep).toBe(" :: ");
    expect(state.ui.cardSep).toBe("|");
    expect(state.anki.pace).toBe(false);
  });

  test("defaults stand when nothing was ever saved", async () => {
    const { actions, state } = await load();
    await actions.loadSettings();
    expect(state.ui.termSep).toBe("Tab");
    expect(state.anki.pace).toBe(true);
  });
});

describe("Back from Export returns where the export came from", () => {
  test("opening from Main records Main", async () => {
    const { actions, state } = await load();
    state.ui.originalSet = setOf(2);
    actions.openExport();
    expect(state.ui.exportSource).toBe("main");
  });

  test("a merge records Merge, so Back does not discard it", async () => {
    const { actions, state } = await load();
    // Distinct terms on purpose: dedup is on by default and would otherwise
    // collapse the two sets into one, which is correct but tests nothing here.
    state.ui.mergeSets = [
      {
        id: "a",
        tabId: 1,
        title: "A",
        cards: 2,
        cardData: cardsNamed("a", 2),
        checked: true,
        current: true,
      },
      {
        id: "b",
        tabId: 2,
        title: "B",
        cards: 2,
        cardData: cardsNamed("b", 2),
        checked: true,
        current: false,
      },
    ];
    actions.mergeAndExport();
    expect(state.ui.exportSource).toBe("merge");
    expect(state.ui.exportSet?.cards).toHaveLength(4);
  });

  test("dedup drops a card the two sets share", async () => {
    const { actions, state } = await load();
    state.ui.mergeSets = [
      {
        id: "a",
        tabId: 1,
        title: "A",
        cards: 2,
        cardData: cardsNamed("x", 2),
        checked: true,
        current: true,
      },
      {
        id: "b",
        tabId: 2,
        title: "B",
        cards: 2,
        cardData: cardsNamed("x", 2),
        checked: true,
        current: false,
      },
    ];
    actions.mergeAndExport();
    expect(state.ui.exportSet?.cards).toHaveLength(2);
  });
});

describe("Copy on Main copies what Main shows", () => {
  test("after a merge, Main still copies the current tab's set", async () => {
    const { actions, state } = await load();
    const original = setOf(2, "Original");
    state.ui.originalSet = original;
    state.ui.exportSet = setOf(9, "Merged");

    await actions.copyFromMain();
    expect(clipboard[0]?.split("\n")).toHaveLength(2);

    await actions.copyFromExport();
    expect(clipboard[1]?.split("\n")).toHaveLength(9);
  });
});

describe("nothing reactive crosses the extension boundary", () => {
  // Firefox's sendMessage structured-clones the payload and refuses a Proxy,
  // which $state wraps every assigned object in.
  const clonable = (value: unknown): boolean => {
    try {
      structuredClone(value);
      return true;
    } catch {
      return false;
    }
  };

  test("a set read straight out of state is NOT clonable", async () => {
    const { state } = await load();
    state.ui.exportSet = setOf(2);
    expect(clonable(state.ui.exportSet)).toBe(false);
  });

  // `structuredClone(undefined)` succeeds, so asserting clonability alone is
  // green when nothing was sent at all. Each case proves the message exists and
  // carries the cards first, then that it survives a clone.
  function sentSet(action: string): unknown {
    const msg = sent.find((m) => m.action === action);
    expect(msg).toBeDefined();
    expect((msg?.set as FlashcardSet | undefined)?.cards).toHaveLength(2);
    return msg?.set;
  }

  test("the PDF path sends a clonable set", async () => {
    const { actions, state } = await load();
    state.ui.exportSet = setOf(2);
    actions.download("pdf-list");
    expect(clonable(sentSet("generatePDF"))).toBe(true);
  });

  test("the Anki path sends a clonable set", async () => {
    const { actions, state } = await load();
    state.ui.exportSet = setOf(2);
    await actions.downloadAnki();
    expect(clonable(sentSet("generateAnki"))).toBe(true);
  });

  test("the Knowt path sends a clonable set", async () => {
    const { actions, state } = await load();
    state.ui.exportSet = setOf(2);
    actions.openKnowt();
    state.knowt.title = "Title";
    await actions.runKnowtImport();
    expect(clonable(sentSet("importToKnowt"))).toBe(true);
  });
});

describe("leaving the Anki screen clears the failure banner", () => {
  test("a failed run does not block the next attempt", async () => {
    // The banner replaces the Download button, so leaving it set strands the
    // user with no way to retry short of reopening the popup.
    const { actions, state } = await load();
    state.anki.failedUrls = ["https://example.com/a.mp3"];
    state.anki.failedCopied = true;
    actions.closeAnki();
    expect(state.anki.failedUrls).toEqual([]);
    expect(state.anki.failedCopied).toBe(false);
    expect(state.ui.screen).toBe("export");
  });
});

describe("Firefox Knowt consent is bound and fails closed", () => {
  test("calls chrome.permissions.request as a method and blocks import on refusal", async () => {
    const calls: unknown[] = [];
    const permissions = {
      getAll: () => Promise.resolve({ data_collection: [] }),
      request(this: unknown, arg: unknown) {
        if (this !== permissions) throw new TypeError("Illegal invocation");
        calls.push(arg);
        return Promise.resolve(false);
      },
    };
    const chromeObj = (globalThis as unknown as { chrome: Record<string, unknown> }).chrome;
    chromeObj.permissions = permissions;

    const { actions, state } = await load();
    state.ui.exportSet = setOf(2);
    actions.openKnowt();
    state.knowt.title = "Title";
    await actions.runKnowtImport();

    expect(calls).toEqual([{ data_collection: ["websiteContent"] }]);
    expect(state.knowt.step).toBe("error");
    expect(sent.find((m) => m.action === "importToKnowt")).toBeUndefined();
  });

  test("fails closed on Firefox when permissions.request throws", async () => {
    const permissions = {
      getAll: () => Promise.resolve({ data_collection: [] }),
      request() {
        return Promise.reject(new Error("user gesture lost"));
      },
    };
    const chromeObj = (globalThis as unknown as { chrome: Record<string, unknown> }).chrome;
    chromeObj.permissions = permissions;

    const { actions, state } = await load();
    state.ui.exportSet = setOf(2);
    actions.openKnowt();
    state.knowt.title = "Title";
    await actions.runKnowtImport();

    expect(state.knowt.step).toBe("error");
    expect(sent.find((m) => m.action === "importToKnowt")).toBeUndefined();
  });
});

describe("PDF export surfaces failed media and errors", () => {
  test("records failedUrls returned by generatePDF", async () => {
    const chromeObj = (
      globalThis as unknown as {
        chrome: { runtime: { sendMessage: (msg: Sent) => Promise<unknown> } };
      }
    ).chrome;
    chromeObj.runtime.sendMessage = (msg: Sent) => {
      sent.push(msg);
      return Promise.resolve({ ok: true, failedUrls: ["https://o.quizlet.com/broken.jpg"] });
    };

    const { actions, state } = await load();
    state.ui.exportSet = setOf(2);
    await actions.download("pdf-list");

    expect(state.pdf.failedUrls).toEqual(["https://o.quizlet.com/broken.jpg"]);
    expect(state.pdf.error).toBe("");
  });

  test("surfaces error and does not track analytics when generatePDF fails", async () => {
    const tracked: string[] = [];
    globalThis.fetch = ((url: string) => {
      tracked.push(String(url));
      return Promise.resolve(new Response("ok"));
    }) as unknown as typeof globalThis.fetch;

    const chromeObj = (
      globalThis as unknown as {
        chrome: { runtime: { sendMessage: (msg: Sent) => Promise<unknown> } };
      }
    ).chrome;
    chromeObj.runtime.sendMessage = (msg: Sent) => {
      sent.push(msg);
      return Promise.resolve({ ok: false, error: "PDF generation crashed" });
    };

    const { actions, state } = await load();
    state.ui.exportSet = setOf(2);
    await actions.download("pdf-cards");
    await new Promise((r) => setTimeout(r, 10));

    expect(state.pdf.error).toBe("PDF generation crashed");
    expect(tracked).toEqual([]);
  });
});

describe("Anki export surfaces errors inline", () => {
  test("sets anki.error when generateAnki returns ok: false", async () => {
    const chromeObj = (
      globalThis as unknown as {
        chrome: { runtime: { sendMessage: (msg: Sent) => Promise<unknown> } };
      }
    ).chrome;
    chromeObj.runtime.sendMessage = (msg: Sent) => {
      sent.push(msg);
      return Promise.resolve({ ok: false, error: "sql.js failed" });
    };

    const { actions, state } = await load();
    state.ui.exportSet = setOf(2);
    await actions.downloadAnki();

    expect(state.anki.error).toBe("sql.js failed");
  });
});

describe("merge dedup preserves distinct image-only cards", () => {
  test("does not collapse cards with empty terms and distinct images", async () => {
    const { actions, state } = await load();
    state.ui.mergeSets = [
      {
        id: "a",
        tabId: 1,
        title: "A",
        cards: 2,
        cardData: [
          {
            term: "",
            definition: "Heart",
            termMedia: { image: "https://o.quizlet.com/heart.jpg" },
          },
          { term: "", definition: "Lung", termMedia: { image: "https://o.quizlet.com/lung.jpg" } },
        ],
        checked: true,
        current: true,
      },
      {
        id: "b",
        tabId: 2,
        title: "B",
        cards: 2,
        cardData: [
          {
            term: "",
            definition: "Heart",
            termMedia: { image: "https://o.quizlet.com/heart.jpg" },
          },
          {
            term: "",
            definition: "Liver",
            termMedia: { image: "https://o.quizlet.com/liver.jpg" },
          },
        ],
        checked: true,
        current: false,
      },
    ];
    actions.mergeAndExport();
    expect(state.ui.exportSet?.cards.map((c) => c.definition)).toEqual(["Heart", "Lung", "Liver"]);
  });
});

describe("saveAnalytics syncs toggle with Firefox refusal", () => {
  test("reverts ui.analytics to false when Firefox declines consent", async () => {
    const permissions = {
      getAll: () => Promise.resolve({ data_collection: [] }),
      request() {
        return Promise.resolve(false);
      },
    };
    (globalThis as unknown as { chrome: Record<string, unknown> }).chrome.permissions = permissions;

    const { actions, state } = await load();
    state.ui.analytics = true;
    await actions.saveAnalytics();
    expect(state.ui.analytics).toBe(false);
  });
});

describe("setIdFromUrl validates host", () => {
  test("accepts quizlet.com and subdomains, rejects other hosts", () => {
    expect(setIdFromUrl("https://quizlet.com/123456789/german-basics/")).toBe("123456789");
    expect(setIdFromUrl("https://de.quizlet.com/123456789/german-basics/")).toBe("123456789");
    expect(setIdFromUrl("https://evil.example/123456789/german-basics/")).toBeNull();
    expect(setIdFromUrl("https://evilquizlet.com/123456789/german-basics/")).toBeNull();
    expect(setIdFromUrl("javascript:alert(1)")).toBeNull();
  });
});
