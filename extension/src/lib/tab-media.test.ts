import { beforeEach, describe, expect, test } from "bun:test";
import { base64ToBytes, bytesToBase64, isQuizletMediaUrl, quizletMediaHost } from "./media-codec";
import {
  _resetTabMediaStateForTest,
  cleanupStaleMediaCorsRules,
  createTabMediaSession,
  pickQuizletTab,
  QUIZLET_MEDIA_RULE_ID_BASE,
  type TabCandidate,
  type TabMediaDeps,
} from "./tab-media";

interface FakeTabMediaEnv {
  deps: TabMediaDeps;
  sessionRules: Map<number, chrome.declarativeNetRequest.Rule>;
  updateCalls: chrome.declarativeNetRequest.UpdateRuleOptions[];
  fetchCalls: Array<{ tabId: number; url: string; maxFileBytes: number }>;
  getQueryCount: () => number;
}

function createFakeDeps(
  tabs: TabCandidate[] = [{ id: 7, url: "https://quizlet.com/123/set/", active: true }],
): FakeTabMediaEnv {
  const sessionRules = new Map<number, chrome.declarativeNetRequest.Rule>();
  const updateCalls: chrome.declarativeNetRequest.UpdateRuleOptions[] = [];
  const fetchCalls: Array<{ tabId: number; url: string; maxFileBytes: number }> = [];
  let queryCount = 0;

  const deps: TabMediaDeps = {
    async queryQuizletTabs() {
      queryCount++;
      return tabs;
    },
    async sendFetchMessage(tabId, url, maxFileBytes) {
      fetchCalls.push({ tabId, url, maxFileBytes });
      return { ok: true, base64: bytesToBase64(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])) };
    },
    async updateSessionRules(options) {
      updateCalls.push(options);
      for (const id of options.removeRuleIds ?? []) {
        sessionRules.delete(id);
      }
      for (const rule of options.addRules ?? []) {
        sessionRules.set(rule.id, rule);
      }
    },
    async getSessionRules() {
      return [...sessionRules.values()];
    },
  };

  return {
    deps,
    sessionRules,
    updateCalls,
    fetchCalls,
    getQueryCount: () => queryCount,
  };
}

describe("media-codec", () => {
  test("quizletMediaHost accepts HTTPS Quizlet hosts and rejects spoofed or non-HTTPS URLs", () => {
    expect(quizletMediaHost("https://o.quizlet.com/abc_m.jpg")).toBe("o.quizlet.com");
    expect(quizletMediaHost("https://quizlet.com/v1/tts/en.mp3")).toBe("quizlet.com");
    expect(quizletMediaHost("http://o.quizlet.com/abc_m.jpg")).toBeNull();
    expect(quizletMediaHost("https://evilquizlet.com/abc_m.jpg")).toBeNull();
    expect(quizletMediaHost("https://user:pass@o.quizlet.com/abc_m.jpg")).toBeNull();
    expect(quizletMediaHost("not-a-url")).toBeNull();
    expect(isQuizletMediaUrl("https://o.quizlet.com/abc_m.jpg")).toBe(true);
    expect(isQuizletMediaUrl("https://cdn.example.com/a.jpg")).toBe(false);
  });

  test("bytesToBase64 and base64ToBytes round-trip buffers larger than one chunk", () => {
    const input = new Uint8Array(70_000);
    for (let i = 0; i < input.length; i++) {
      input[i] = i & 0xff;
    }
    const encoded = bytesToBase64(input);
    const decoded = base64ToBytes(encoded);
    expect(decoded).not.toBeNull();
    expect(decoded?.byteLength).toBe(input.byteLength);
    expect(decoded).toEqual(input);
    expect(base64ToBytes("!!!not-valid-base64!!!")).toBeNull();
  });
});

describe("pickQuizletTab", () => {
  test("prefers an active non-discarded Quizlet tab, then any non-discarded tab", () => {
    expect(
      pickQuizletTab([
        { id: 1, url: "https://example.com/", active: true },
        { id: 2, url: "https://quizlet.com/1/a/", active: false },
        { id: 3, url: "https://quizlet.com/2/b/", active: true, discarded: true },
        { id: 4, url: "https://quizlet.com/3/c/", active: true, discarded: false },
      ]),
    ).toEqual({ tabId: 4, tabOrigin: "https://quizlet.com" });

    expect(
      pickQuizletTab([
        { id: 3, url: "https://quizlet.com/2/b/", active: true, discarded: true },
        { id: 2, url: "https://quizlet.com/1/a/", active: false, discarded: false },
      ]),
    ).toEqual({ tabId: 2, tabOrigin: "https://quizlet.com" });

    expect(pickQuizletTab([{ id: 1, url: "http://quizlet.com/1/a/" }])).toBeNull();
  });
});

describe("createTabMediaSession", () => {
  beforeEach(() => {
    _resetTabMediaStateForTest();
  });

  test("is lazy and touches neither tabs nor DNR when never used", async () => {
    const env = createFakeDeps();
    const session = createTabMediaSession(env.deps);
    await session.close();
    expect(env.getQueryCount()).toBe(0);
    expect(env.updateCalls).toHaveLength(0);
  });

  test("refuses non-Quizlet URLs without installing rules", async () => {
    const env = createFakeDeps();
    const session = createTabMediaSession(env.deps);
    const result = await session.fetch("https://cdn.example.com/pic.jpg", 1024);
    await session.close();
    expect(result).toBeNull();
    expect(env.getQueryCount()).toBe(0);
    expect(env.updateCalls).toHaveLength(0);
  });

  test("installs a scoped DNR rule during fetch and removes it on close", async () => {
    const env = createFakeDeps();
    const session = createTabMediaSession(env.deps);

    const bytes = await session.fetch("https://o.quizlet.com/img_m.jpg", 1024);
    expect(bytes).toEqual(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]));
    expect(env.sessionRules.size).toBe(1);

    const [rule] = [...env.sessionRules.values()];
    expect(rule).toBeDefined();
    if (!rule) return;
    expect(rule.id).toBe(QUIZLET_MEDIA_RULE_ID_BASE);
    expect(rule.condition.tabIds).toEqual([7]);
    expect(rule.condition.urlFilter).toBe("|https://o.quizlet.com/");
    expect(rule.condition.requestDomains).toBeUndefined();
    expect(rule.condition.initiatorDomains).toEqual(["quizlet.com"]);
    expect(rule.action.responseHeaders).toEqual([
      { header: "access-control-allow-origin", operation: "set", value: "https://quizlet.com" },
      { header: "access-control-allow-credentials", operation: "set", value: "true" },
    ]);

    await session.close();
    expect(env.sessionRules.size).toBe(0);
  });

  test("fails over to another Quizlet tab when the active tab has no content-script receiver", async () => {
    const env = createFakeDeps([
      { id: 10, url: "https://quizlet.com/111/stale/", active: true, discarded: false },
      { id: 20, url: "https://quizlet.com/222/live/", active: false, discarded: false },
    ]);
    const baseSend = env.deps.sendFetchMessage;
    env.deps.sendFetchMessage = async (tabId, url, maxFileBytes) => {
      if (tabId === 10) {
        throw new Error("Could not establish connection. Receiving end does not exist.");
      }
      return baseSend(tabId, url, maxFileBytes);
    };

    const session = createTabMediaSession(env.deps);
    const bytes = await session.fetch("https://o.quizlet.com/img_m.jpg", 1024);

    expect(bytes).toEqual(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]));
    // Dead tab 10's DNR rule should already be released; only live tab 20's remains.
    expect(env.sessionRules.size).toBe(1);
    const [rule] = [...env.sessionRules.values()];
    expect(rule?.condition.tabIds).toEqual([20]);
    expect(rule?.condition.urlFilter).toBe("|https://o.quizlet.com/");
    expect(rule?.condition.requestDomains).toBeUndefined();

    await session.close();
    expect(env.sessionRules.size).toBe(0);
  });

  test("rejects payloads exceeding maxFileBytes", async () => {
    const env = createFakeDeps();
    const session = createTabMediaSession(env.deps);
    const bytes = await session.fetch("https://o.quizlet.com/img_m.jpg", 2);
    await session.close();
    expect(bytes).toBeNull();
  });

  test("ref-counts concurrent exports on the same tab so one close does not drop the other's rule", async () => {
    const env = createFakeDeps();
    const s1 = createTabMediaSession(env.deps);
    const s2 = createTabMediaSession(env.deps);

    const [b1, b2] = await Promise.all([
      s1.fetch("https://o.quizlet.com/1_m.jpg", 1024),
      s2.fetch("https://o.quizlet.com/2_m.jpg", 1024),
    ]);
    expect(b1).not.toBeNull();
    expect(b2).not.toBeNull();
    expect(env.sessionRules.size).toBe(1);

    await s1.close();
    expect(env.sessionRules.size).toBe(1);

    await s2.close();
    expect(env.sessionRules.size).toBe(0);
  });

  test("cleanupStaleMediaCorsRules removes orphaned rules but keeps active leases and unrelated IDs", async () => {
    const env = createFakeDeps();
    env.sessionRules.set(42, {
      id: 42,
      action: { type: "allow" as chrome.declarativeNetRequest.RuleActionType },
      condition: {},
    });
    env.sessionRules.set(QUIZLET_MEDIA_RULE_ID_BASE + 99, {
      id: QUIZLET_MEDIA_RULE_ID_BASE + 99,
      action: { type: "allow" as chrome.declarativeNetRequest.RuleActionType },
      condition: {},
    });

    const active = createTabMediaSession(env.deps);
    await active.fetch("https://o.quizlet.com/1_m.jpg", 1024);
    expect(env.sessionRules.size).toBe(3);

    await cleanupStaleMediaCorsRules(env.deps);
    expect(env.sessionRules.has(42)).toBe(true);
    expect(env.sessionRules.has(QUIZLET_MEDIA_RULE_ID_BASE)).toBe(true);
    expect(env.sessionRules.has(QUIZLET_MEDIA_RULE_ID_BASE + 99)).toBe(false);

    await active.close();
    expect([...env.sessionRules.keys()]).toEqual([42]);
  });
});
