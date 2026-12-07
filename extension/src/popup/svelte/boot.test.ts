import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { installChromeStub } from "../../../dev/chrome-stub";
import { boot } from "./boot";
import * as state from "./state.svelte";

function resetUi(): void {
  Object.assign(state.ui, {
    screen: "loading",
    originalSet: null,
    exportSet: null,
    exportSource: "main",
    otherSets: [],
    mergeSets: [],
  });
}

describe("popup boot and discoverOtherTabs", () => {
  const g = globalThis as Record<string, unknown>;
  const hadChrome = "chrome" in g;
  const origChrome = g.chrome;
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    resetUi();
  });

  afterEach(() => {
    if (hadChrome) g.chrome = origChrome;
    else delete g.chrome;
    globalThis.fetch = origFetch;
  });

  test("tries a live duplicate tab when an earlier discarded tab for the same set fails", async () => {
    const tabs = [
      { id: 1, url: "https://quizlet.com/111/current-set/", active: true, discarded: false },
      { id: 2, url: "https://quizlet.com/222/other-set/", active: false, discarded: true },
      { id: 3, url: "https://quizlet.com/222/other-set/", active: false, discarded: false },
    ];

    (globalThis as unknown as { chrome: unknown }).chrome = {
      runtime: {
        onMessage: { addListener: () => {} },
        sendMessage: async (msg: { action?: string }) => {
          // Background fetchSet fails (e.g. Cloudflare 403 on uncached set).
          if (msg.action === "fetchSet") return { ok: false };
          return { ok: true };
        },
        getManifest: () => ({ version: "test" }),
      },
      storage: {
        sync: { get: async (d: object) => ({ ...d }), set: () => {} },
        local: { get: async () => ({}), remove: async () => {} },
      },
      tabs: {
        query: async (q: { active?: boolean }) => (q.active ? [tabs[0]] : tabs),
        get: async (tabId: number) => tabs.find((t) => t.id === tabId),
        sendMessage: async (tabId: number, msg: { action?: string }) => {
          if (msg.action !== "getCards") return undefined;
          if (tabId === 1) {
            return {
              setId: "111",
              title: "Current Set",
              cards: [{ term: "a", definition: "b" }],
            };
          }
          if (tabId === 2) {
            throw new Error("Could not establish connection. Receiving end does not exist.");
          }
          if (tabId === 3) {
            return {
              setId: "222",
              title: "Other Set",
              cards: [{ term: "c", definition: "d" }],
            };
          }
          return undefined;
        },
      },
    };

    await boot();

    expect(state.ui.screen).toBe("main");
    expect(state.ui.otherSets).toHaveLength(1);
    expect(state.ui.otherSets[0]?.id).toBe("222");
    expect(state.ui.otherSets[0]?.title).toBe("Other Set");
  });

  test("skips a tab that navigated to a different set mid-discovery instead of offering the departed set", async () => {
    const tabs = [
      { id: 1, url: "https://quizlet.com/111/current-set/", active: true, discarded: false },
      { id: 2, url: "https://quizlet.com/222/departed-set/", active: false, discarded: false },
    ];
    let backgroundFetchedOldSet = false;

    (globalThis as unknown as { chrome: unknown }).chrome = {
      runtime: {
        onMessage: { addListener: () => {} },
        sendMessage: async (msg: { action?: string; setId?: string }) => {
          if (msg.action === "fetchSet" && msg.setId === "222") {
            backgroundFetchedOldSet = true;
            return {
              ok: true,
              set: {
                title: "Departed Set 222",
                description: "",
                cards: [{ term: "old", definition: "card" }],
              },
            };
          }
          return { ok: false };
        },
        getManifest: () => ({ version: "test" }),
      },
      storage: {
        sync: { get: async (d: object) => ({ ...d }), set: () => {} },
        local: { get: async () => ({}), remove: async () => {} },
      },
      tabs: {
        query: async (q: { active?: boolean }) => (q.active ? [tabs[0]] : tabs),
        get: async (tabId: number) => tabs.find((t) => t.id === tabId),
        sendMessage: async (tabId: number) => {
          if (tabId === 1) {
            return {
              setId: "111",
              title: "Current Set",
              cards: [{ term: "a", definition: "b" }],
            };
          }
          // Tab 2 navigated client-side from 222 to 333 before sendMessage arrived.
          return {
            setId: "333",
            title: "Set 333",
            cards: [{ term: "new", definition: "card" }],
          };
        },
      },
    };

    await boot();

    expect(state.ui.screen).toBe("main");
    expect(backgroundFetchedOldSet).toBe(false);
    expect(state.ui.otherSets).toHaveLength(0);
  });

  test("skips a tab that navigated to a non-Quizlet page and dropped its content-script receiver", async () => {
    const tabs = [
      { id: 1, url: "https://quizlet.com/111/current-set/", active: true, discarded: false },
      { id: 2, url: "https://quizlet.com/222/departed-set/", active: false, discarded: false },
    ];
    let tab2CurrentUrl = "https://quizlet.com/222/departed-set/";
    let backgroundFetchedOldSet = false;

    (globalThis as unknown as { chrome: unknown }).chrome = {
      runtime: {
        onMessage: { addListener: () => {} },
        sendMessage: async (msg: { action?: string; setId?: string }) => {
          if (msg.action === "fetchSet" && msg.setId === "222") {
            backgroundFetchedOldSet = true;
            return {
              ok: true,
              set: {
                title: "Departed Set 222",
                description: "",
                cards: [{ term: "old", definition: "card" }],
              },
            };
          }
          return { ok: false };
        },
        getManifest: () => ({ version: "test" }),
      },
      storage: {
        sync: { get: async (d: object) => ({ ...d }), set: () => {} },
        local: { get: async () => ({}), remove: async () => {} },
      },
      tabs: {
        query: async (q: { active?: boolean }) => (q.active ? [tabs[0]] : tabs),
        get: async (tabId: number) =>
          tabId === 2 ? { id: 2, url: tab2CurrentUrl } : tabs.find((t) => t.id === tabId),
        sendMessage: async (tabId: number) => {
          if (tabId === 1) {
            return {
              setId: "111",
              title: "Current Set",
              cards: [{ term: "a", definition: "b" }],
            };
          }
          // Tab 2 left Quizlet for example.com before sendMessage resolved.
          tab2CurrentUrl = "https://example.com/";
          throw new Error("Could not establish connection. Receiving end does not exist.");
        },
      },
    };

    await boot();

    expect(state.ui.screen).toBe("main");
    expect(backgroundFetchedOldSet).toBe(false);
    expect(state.ui.otherSets).toHaveLength(0);
  });

  test("skips a tab that navigated to another set while getCards was in flight", async () => {
    const tabs = [
      { id: 1, url: "https://quizlet.com/111/current-set/", active: true, discarded: false },
      { id: 2, url: "https://quizlet.com/222/departed-set/", active: false, discarded: false },
    ];
    let tab2CurrentUrl = "https://quizlet.com/222/departed-set/";

    (globalThis as unknown as { chrome: unknown }).chrome = {
      runtime: {
        onMessage: { addListener: () => {} },
        sendMessage: async () => ({ ok: false }),
        getManifest: () => ({ version: "test" }),
      },
      storage: {
        sync: { get: async (d: object) => ({ ...d }), set: () => {} },
        local: { get: async () => ({}), remove: async () => {} },
      },
      tabs: {
        query: async (q: { active?: boolean }) => (q.active ? [tabs[0]] : tabs),
        get: async (tabId: number) =>
          tabId === 2 ? { id: 2, url: tab2CurrentUrl } : tabs.find((t) => t.id === tabId),
        sendMessage: async (tabId: number) => {
          if (tabId === 1) {
            return {
              setId: "111",
              title: "Current Set",
              cards: [{ term: "a", definition: "b" }],
            };
          }
          // Tab 2 moved to set 333 after getCards captured setId 222.
          tab2CurrentUrl = "https://quizlet.com/333/new-set/";
          return {
            setId: "222",
            title: "Departed Set 222",
            cards: [{ term: "old", definition: "card" }],
          };
        },
      },
    };

    await boot();

    expect(state.ui.screen).toBe("main");
    expect(state.ui.otherSets).toHaveLength(0);
  });

  test("rejects an active-tab getCards response that omits setId", async () => {
    const tabs = [{ id: 1, url: "https://quizlet.com/111/current-set/", active: true }];

    (globalThis as unknown as { chrome: unknown }).chrome = {
      runtime: {
        onMessage: { addListener: () => {} },
        sendMessage: async () => ({ ok: false }),
        getManifest: () => ({ version: "test" }),
      },
      storage: {
        sync: { get: async (d: object) => ({ ...d }), set: () => {} },
        local: { get: async () => ({}), remove: async () => {} },
      },
      tabs: {
        query: async () => tabs,
        sendMessage: async () => ({
          title: "Untagged Set",
          cards: [{ term: "a", definition: "b" }],
        }),
      },
    };

    await boot();
    expect(state.ui.screen).toBe("error");
  });

  test("drops an earlier candidate that navigated away while a later tab was loading", async () => {
    const tabs = [
      { id: 1, url: "https://quizlet.com/111/current-set/", active: true, discarded: false },
      { id: 2, url: "https://quizlet.com/222/second-set/", active: false, discarded: false },
      { id: 3, url: "https://quizlet.com/333/third-set/", active: false, discarded: false },
    ];
    let tab2CurrentUrl = "https://quizlet.com/222/second-set/";

    (globalThis as unknown as { chrome: unknown }).chrome = {
      runtime: {
        onMessage: { addListener: () => {} },
        sendMessage: async () => ({ ok: false }),
        getManifest: () => ({ version: "test" }),
      },
      storage: {
        sync: { get: async (d: object) => ({ ...d }), set: () => {} },
        local: { get: async () => ({}), remove: async () => {} },
      },
      tabs: {
        query: async (q: { active?: boolean }) => (q.active ? [tabs[0]] : tabs),
        get: async (tabId: number) =>
          tabId === 2 ? { id: 2, url: tab2CurrentUrl } : tabs.find((t) => t.id === tabId),
        sendMessage: async (tabId: number) => {
          if (tabId === 1) {
            return {
              setId: "111",
              title: "Current Set",
              cards: [{ term: "a", definition: "b" }],
            };
          }
          if (tabId === 2) {
            return {
              setId: "222",
              title: "Second Set",
              cards: [{ term: "c", definition: "d" }],
            };
          }
          // While awaiting tab 3, tab 2 navigates away from 222 to 444.
          tab2CurrentUrl = "https://quizlet.com/444/other-set/";
          return {
            setId: "333",
            title: "Third Set",
            cards: [{ term: "e", definition: "f" }],
          };
        },
      },
    };

    await boot();

    expect(state.ui.screen).toBe("main");
    expect(state.ui.otherSets.map((s) => s.id)).toEqual(["333"]);
  });

  test("rejects the active tab when it navigates away while getCards is in flight", async () => {
    const tabs = [
      { id: 1, url: "https://quizlet.com/111/current-set/", active: true, discarded: false },
    ];
    let tab1CurrentUrl = "https://quizlet.com/111/current-set/";

    (globalThis as unknown as { chrome: unknown }).chrome = {
      runtime: {
        onMessage: { addListener: () => {} },
        sendMessage: async () => ({ ok: false }),
        getManifest: () => ({ version: "test" }),
      },
      storage: {
        sync: { get: async (d: object) => ({ ...d }), set: () => {} },
        local: { get: async () => ({}), remove: async () => {} },
      },
      tabs: {
        query: async () => tabs,
        get: async () => ({ id: 1, url: tab1CurrentUrl }),
        sendMessage: async () => {
          // Active tab moved to 444 before the 111 reply came back.
          tab1CurrentUrl = "https://quizlet.com/444/new-set/";
          return {
            setId: "111",
            title: "Departed Active Set",
            cards: [{ term: "a", definition: "b" }],
          };
        },
      },
    };

    await boot();

    expect(state.ui.screen).toBe("error");
    expect(state.ui.originalSet).toBeNull();
  });

  test("rejects the active tab when it navigates away during discoverOtherTabs", async () => {
    const tabs = [
      { id: 1, url: "https://quizlet.com/111/current-set/", active: true, discarded: false },
      { id: 2, url: "https://quizlet.com/222/other-set/", active: false, discarded: false },
    ];
    let tab1CurrentUrl = "https://quizlet.com/111/current-set/";

    (globalThis as unknown as { chrome: unknown }).chrome = {
      runtime: {
        onMessage: { addListener: () => {} },
        sendMessage: async () => ({ ok: false }),
        getManifest: () => ({ version: "test" }),
      },
      storage: {
        sync: { get: async (d: object) => ({ ...d }), set: () => {} },
        local: { get: async () => ({}), remove: async () => {} },
      },
      tabs: {
        query: async (q: { active?: boolean }) => (q.active ? [tabs[0]] : tabs),
        get: async (tabId: number) =>
          tabId === 1 ? { id: 1, url: tab1CurrentUrl } : tabs.find((t) => t.id === tabId),
        sendMessage: async (tabId: number) => {
          if (tabId === 1) {
            return {
              setId: "111",
              title: "Current Set",
              cards: [{ term: "a", definition: "b" }],
            };
          }
          // Active tab stays on 111 during its own getCards, then leaves while tab 2 loads.
          tab1CurrentUrl = "https://quizlet.com/444/new-set/";
          return {
            setId: "222",
            title: "Other Set",
            cards: [{ term: "c", definition: "d" }],
          };
        },
      },
    };

    await boot();

    expect(state.ui.screen).toBe("error");
    expect(state.ui.originalSet).toBeNull();
    expect(state.ui.otherSets).toHaveLength(0);
  });

  test("rejects the active tab when it navigates away while consumeBannerFlag is pending", async () => {
    const tabs = [
      { id: 1, url: "https://quizlet.com/111/current-set/", active: true, discarded: false },
    ];
    let tab1CurrentUrl = "https://quizlet.com/111/current-set/";

    (globalThis as unknown as { chrome: unknown }).chrome = {
      runtime: {
        onMessage: { addListener: () => {} },
        sendMessage: async () => ({ ok: false }),
        getManifest: () => ({ version: "test" }),
      },
      storage: {
        sync: { get: async (d: object) => ({ ...d }), set: () => {} },
        local: {
          get: async () => ({ openExportView: true }),
          remove: async () => {
            // Active tab moves away while the banner flag is being cleared.
            tab1CurrentUrl = "https://quizlet.com/444/new-set/";
          },
        },
      },
      tabs: {
        query: async () => tabs,
        get: async () => ({ id: 1, url: tab1CurrentUrl }),
        sendMessage: async () => ({
          setId: "111",
          title: "Departed Active Set",
          cards: [{ term: "a", definition: "b" }],
        }),
      },
    };

    await boot();

    expect(state.ui.screen).toBe("error");
    expect(state.ui.originalSet).toBeNull();
  });

  test("drops a merge candidate that navigates away while consumeBannerFlag is pending", async () => {
    const tabs = [
      { id: 1, url: "https://quizlet.com/111/current-set/", active: true, discarded: false },
      { id: 2, url: "https://quizlet.com/222/other-set/", active: false, discarded: false },
    ];
    let tab2CurrentUrl = "https://quizlet.com/222/other-set/";

    (globalThis as unknown as { chrome: unknown }).chrome = {
      runtime: {
        onMessage: { addListener: () => {} },
        sendMessage: async () => ({ ok: false }),
        getManifest: () => ({ version: "test" }),
      },
      storage: {
        sync: { get: async (d: object) => ({ ...d }), set: () => {} },
        local: {
          get: async () => {
            // Candidate tab 2 moves away while reading the banner flag.
            tab2CurrentUrl = "https://quizlet.com/444/other-set/";
            return {};
          },
          remove: async () => {},
        },
      },
      tabs: {
        query: async (q: { active?: boolean }) => (q.active ? [tabs[0]] : tabs),
        get: async (tabId: number) =>
          tabId === 2 ? { id: 2, url: tab2CurrentUrl } : tabs.find((t) => t.id === tabId),
        sendMessage: async (tabId: number) => {
          if (tabId === 1) {
            return {
              setId: "111",
              title: "Current Set",
              cards: [{ term: "a", definition: "b" }],
            };
          }
          return {
            setId: "222",
            title: "Departed Merge Set",
            cards: [{ term: "c", definition: "d" }],
          };
        },
      },
    };

    await boot();

    expect(state.ui.screen).toBe("main");
    expect(state.ui.otherSets).toHaveLength(0);
  });

  test("boots cleanly with the dev preview chrome stub", async () => {
    installChromeStub({ cards: 42, otherTabs: true, notQuizlet: false });

    await boot();

    expect(state.ui.screen).toBe("main");
    expect(state.ui.originalSet?.title).toBe("German Basics");
    expect(state.ui.originalSet?.cards).toHaveLength(42);
    expect(state.ui.otherSets).toHaveLength(1);
    expect(state.ui.otherSets[0]?.title).toBe("French Basics");
    expect(state.ui.otherSets[0]?.cards).toBe(18);
  });
});
