/**
 * Quizlet-tab media fallback for background exports.
 *
 * Cloudflare protects some Quizlet media hosts (notably o.quizlet.com) with a
 * partitioned __cf_bm cookie keyed to top-level site https://quizlet.com.
 * Background service worker fetches run under the extension's top-level site,
 * so the browser omits that cookie and Cloudflare returns 403.
 *
 * Running the fetch inside an open Quizlet tab's content script sends the
 * browser's real partitioned cookie, so Cloudflare returns 200 OK. Because
 * o.quizlet.com responds with `Access-Control-Allow-Origin: *`, the browser
 * blocks credentialed fetches from reading the body unless the response header
 * names the exact tab origin with `Access-Control-Allow-Credentials: true`.
 *
 * While an export needs this fallback, we install a temporary session-scoped
 * declarativeNetRequest rule limited to that exact Quizlet tab and the failing
 * Quizlet host's XHR/fetch requests, then remove it in `finally`.
 */

import { base64ToBytes, isQuizletMediaUrl, quizletMediaHost } from "./media-codec";

export const QUIZLET_MEDIA_RULE_ID_BASE = 10_000;

export interface TabCandidate {
  id?: number;
  url?: string;
  active?: boolean;
  discarded?: boolean;
}

export interface TabMediaResponse {
  ok?: boolean;
  base64?: string;
}

export interface TabMediaDeps {
  queryQuizletTabs: () => Promise<TabCandidate[]>;
  sendFetchMessage: (
    tabId: number,
    url: string,
    maxFileBytes: number,
  ) => Promise<TabMediaResponse | undefined>;
  updateSessionRules: (options: chrome.declarativeNetRequest.UpdateRuleOptions) => Promise<void>;
  getSessionRules: () => Promise<chrome.declarativeNetRequest.Rule[]>;
}

const defaultDeps: TabMediaDeps = {
  queryQuizletTabs: () => chrome.tabs.query({ url: "*://*.quizlet.com/*" }),
  sendFetchMessage: (tabId, url, maxFileBytes) =>
    chrome.tabs.sendMessage(tabId, {
      action: "fetchMedia",
      url,
      maxFileBytes,
    }) as Promise<TabMediaResponse | undefined>,
  updateSessionRules: async (options) => {
    if (!chrome.declarativeNetRequest?.updateSessionRules) return;
    await chrome.declarativeNetRequest.updateSessionRules(options);
  },
  getSessionRules: async () => {
    if (!chrome.declarativeNetRequest?.getSessionRules) return [];
    return chrome.declarativeNetRequest.getSessionRules();
  },
};

interface CorsLease {
  ruleId: number;
  refCount: number;
  ready: Promise<void>;
}

interface ResolvedTab {
  tabId: number;
  tabOrigin: string;
}

const activeLeases = new Map<string, CorsLease>();
const activeRuleIds = new Set<number>();
let nextRuleId = QUIZLET_MEDIA_RULE_ID_BASE;

export function buildQuizletCorsRule(
  ruleId: number,
  tabId: number,
  tabOrigin: string,
  requestHost: string,
): chrome.declarativeNetRequest.Rule {
  let initiatorHost = "quizlet.com";
  try {
    initiatorHost = new URL(tabOrigin).hostname;
  } catch {
    // Fall back to quizlet.com if tabOrigin is unexpectedly malformed.
  }
  return {
    id: ruleId,
    priority: 1,
    action: {
      type: "modifyHeaders" as chrome.declarativeNetRequest.RuleActionType,
      responseHeaders: [
        {
          header: "access-control-allow-origin",
          operation: "set" as chrome.declarativeNetRequest.HeaderOperation,
          value: tabOrigin,
        },
        {
          header: "access-control-allow-credentials",
          operation: "set" as chrome.declarativeNetRequest.HeaderOperation,
          value: "true",
        },
      ],
    },
    condition: {
      urlFilter: `|https://${requestHost}/`,
      initiatorDomains: [initiatorHost],
      tabIds: [tabId],
      resourceTypes: ["xmlhttprequest" as chrome.declarativeNetRequest.ResourceType],
    },
  };
}

export function rankQuizletTabs(tabs: readonly TabCandidate[]): ResolvedTab[] {
  const valid: Array<ResolvedTab & { active: boolean; discarded: boolean }> = [];
  for (const tab of tabs) {
    if (typeof tab.id !== "number" || !tab.url) continue;
    if (!quizletMediaHost(tab.url)) continue;
    try {
      const origin = new URL(tab.url).origin;
      valid.push({
        tabId: tab.id,
        tabOrigin: origin,
        active: Boolean(tab.active),
        discarded: Boolean(tab.discarded),
      });
    } catch {
      // Malformed tab URL; skip.
    }
  }
  const rank = (t: { active: boolean; discarded: boolean }): number => {
    if (t.active && !t.discarded) return 0;
    if (!t.discarded) return 1;
    return 2;
  };
  return valid
    .sort((a, b) => rank(a) - rank(b))
    .map(({ tabId, tabOrigin }) => ({ tabId, tabOrigin }));
}

export function pickQuizletTab(tabs: readonly TabCandidate[]): ResolvedTab | null {
  return rankQuizletTabs(tabs)[0] ?? null;
}

async function acquireCorsRule(
  tabId: number,
  tabOrigin: string,
  requestHost: string,
  deps: TabMediaDeps,
): Promise<() => Promise<void>> {
  const key = `${tabId}:${tabOrigin}:${requestHost}`;
  let lease = activeLeases.get(key);

  if (lease) {
    lease.refCount++;
    await lease.ready;
  } else {
    const ruleId = nextRuleId++;
    const rule = buildQuizletCorsRule(ruleId, tabId, tabOrigin, requestHost);
    activeRuleIds.add(ruleId);
    const ready = deps
      .updateSessionRules({
        removeRuleIds: [ruleId],
        addRules: [rule],
      })
      .catch(() => {
        // Firefox content scripts with host permissions can still fetch without
        // the DNR override; do not fail the export if DNR is unavailable.
      });
    lease = { ruleId, refCount: 1, ready };
    activeLeases.set(key, lease);
    await ready;
  }

  let released = false;
  return async () => {
    if (released) return;
    released = true;
    const current = activeLeases.get(key);
    if (!current || current !== lease) return;
    current.refCount--;
    if (current.refCount > 0) return;

    activeLeases.delete(key);
    activeRuleIds.delete(current.ruleId);
    await deps.updateSessionRules({ removeRuleIds: [current.ruleId] }).catch(() => {});
  };
}

/**
 * Remove any session rules left behind if the background worker was terminated
 * mid-export. Rules currently held by an active lease are skipped.
 */
export async function cleanupStaleMediaCorsRules(deps: TabMediaDeps = defaultDeps): Promise<void> {
  try {
    const rules = await deps.getSessionRules();
    const staleIds = rules
      .map((r) => r.id)
      .filter((id) => id >= QUIZLET_MEDIA_RULE_ID_BASE && !activeRuleIds.has(id));
    if (staleIds.length > 0) {
      await deps.updateSessionRules({ removeRuleIds: staleIds });
    }
  } catch {
    // Best-effort startup hygiene.
  }
}

export interface TabMediaSession {
  fetch(url: string, maxFileBytes: number): Promise<Uint8Array | null>;
  /** True once no open Quizlet tab can be reached (none open or all candidates died). */
  isUnavailable(): boolean;
  close(): Promise<void>;
}

/**
 * Lazy, per-export session for fetching challenged Quizlet media via an open
 * Quizlet tab. If an export never hits a 403, no tab query or DNR rule runs.
 * If the preferred tab lacks a content script or closes mid-export, fails over
 * to the next eligible Quizlet tab and releases the dead tab's rules.
 */
export function createTabMediaSession(deps: TabMediaDeps = defaultDeps): TabMediaSession {
  let candidatesPromise: Promise<ResolvedTab[]> | null = null;
  const deadTabIds = new Set<number>();
  const sessionLeases = new Map<string, Promise<() => Promise<void>>>();
  let exhausted = false;
  let closed = false;

  function loadCandidates(): Promise<ResolvedTab[]> {
    if (closed) return Promise.resolve([]);
    if (!candidatesPromise) {
      candidatesPromise = deps
        .queryQuizletTabs()
        .then((tabs) => rankQuizletTabs(tabs))
        .catch(() => []);
    }
    return candidatesPromise;
  }

  async function ensureLease(tab: ResolvedTab, requestHost: string): Promise<boolean> {
    if (closed || deadTabIds.has(tab.tabId)) return false;
    const key = `${tab.tabId}:${requestHost}`;
    let leasePromise = sessionLeases.get(key);
    if (!leasePromise) {
      leasePromise = acquireCorsRule(tab.tabId, tab.tabOrigin, requestHost, deps);
      sessionLeases.set(key, leasePromise);
    }
    const release = await leasePromise;
    if (closed || deadTabIds.has(tab.tabId)) {
      sessionLeases.delete(key);
      await release();
      return false;
    }
    return true;
  }

  async function releaseTabLeases(tabId: number): Promise<void> {
    const prefix = `${tabId}:`;
    const toRelease: Promise<() => Promise<void>>[] = [];
    for (const [key, leasePromise] of sessionLeases.entries()) {
      if (key.startsWith(prefix)) {
        sessionLeases.delete(key);
        toRelease.push(leasePromise);
      }
    }
    for (const p of toRelease) {
      const release = await p;
      await release();
    }
  }

  return {
    async fetch(url: string, maxFileBytes: number): Promise<Uint8Array | null> {
      const requestHost = quizletMediaHost(url);
      if (!requestHost || !isQuizletMediaUrl(url) || closed) return null;

      const candidates = await loadCandidates();
      for (const tab of candidates) {
        if (closed) return null;
        if (deadTabIds.has(tab.tabId)) continue;

        const ready = await ensureLease(tab, requestHost);
        if (!ready) continue;

        try {
          const res = await deps.sendFetchMessage(tab.tabId, url, maxFileBytes);
          if (res === undefined) {
            // No response from receiver (tab closed or orphaned content script).
            deadTabIds.add(tab.tabId);
            await releaseTabLeases(tab.tabId);
            continue;
          }
          if (!res.ok || typeof res.base64 !== "string") {
            // Content script responded explicitly; do not churn other tabs for a 404/oversize.
            return null;
          }
          const bytes = base64ToBytes(res.base64);
          if (!bytes || bytes.byteLength > maxFileBytes) return null;
          return bytes;
        } catch {
          deadTabIds.add(tab.tabId);
          await releaseTabLeases(tab.tabId);
        }
      }

      exhausted = true;
      return null;
    },

    isUnavailable(): boolean {
      return closed || exhausted;
    },

    async close(): Promise<void> {
      closed = true;
      const toRelease = [...sessionLeases.values()];
      sessionLeases.clear();
      for (const p of toRelease) {
        const release = await p;
        await release();
      }
    },
  };
}

/** Reset internal lease state. For unit tests only. */
export function _resetTabMediaStateForTest(): void {
  activeLeases.clear();
  activeRuleIds.clear();
  nextRuleId = QUIZLET_MEDIA_RULE_ID_BASE;
}
