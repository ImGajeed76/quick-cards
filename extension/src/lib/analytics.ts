// Anonymous analytics via Plausible.
//
// The credentials decision is not made here: egressFetch applies the policy the
// allowlist states for this host. It matters, because extension origins include
// credentials by default and that fails the preflight against Plausible's
// `ACAO: *` response, so a silent default would break the request as well as
// attach a session nobody asked for.
//
// `keepalive: true` lets the request finish even if the popup closes the moment
// after the user clicks an export.

import { egressFetch } from "@qcards/core";
import { hasDataCollectionConsent, requestDataCollectionConsent } from "./firefox-consent";

const DOMAIN = "quickcards.org";
const URL = "https://quickcards.org/extension/popup";
const ENDPOINT = "https://analytics.oseifert.ch/api/event";

type Props = Record<string, string | number | boolean>;

const STORAGE_KEY = "analyticsEnabled";

/**
 * Cache only the local stored preference, never the browser-level Firefox
 * permission: users can revoke `technicalAndInteraction` in about:addons while
 * the popup stays open, so browser consent is checked fresh on every send.
 */
let storedFlag: Promise<boolean> | null = null;
let toggleSeq = 0;
let persistChain: Promise<void> = Promise.resolve();
let latestToggle: Promise<boolean> = Promise.resolve(false);

function readStoredFlag(): Promise<boolean> {
  try {
    return (
      chrome.storage.sync
        .get({ [STORAGE_KEY]: true })
        .then((s: Record<string, unknown>) => s[STORAGE_KEY] !== false)
        // Not knowing the user's choice is not a reason to send anyway.
        .catch(() => false)
    );
  } catch {
    return Promise.resolve(false);
  }
}

function getStoredFlag(): Promise<boolean> {
  storedFlag ??= readStoredFlag();
  return storedFlag;
}

function persistStoredFlag(value: boolean, seq: number): Promise<boolean> {
  let ok = false;
  const run = async (): Promise<void> => {
    if (seq !== toggleSeq) return;
    try {
      await chrome.storage.sync.set({ [STORAGE_KEY]: value });
      ok = true;
    } catch {
      ok = false;
    }
  };
  const next = persistChain.then(run, run);
  persistChain = next;
  return next.then(() => ok);
}

export async function isAnalyticsEnabled(): Promise<boolean> {
  for (;;) {
    const seq = toggleSeq;
    const [stored, consented] = await Promise.all([
      getStoredFlag(),
      hasDataCollectionConsent("technicalAndInteraction"),
    ]);
    // Once either preference is off, never retry into a later opt-in: an event
    // queued while analytics was disabled stays discarded.
    if (!stored || !consented) return false;
    // Re-evaluate if a toggle changed local preference while awaiting consent
    // so an in-flight event cannot fire after an opt-out completed.
    if (seq === toggleSeq) return true;
  }
}

/**
 * Persist and apply the user's analytics toggle. Returns the effective state:
 * on Firefox, enabling requests optional `technicalAndInteraction` consent and
 * resolves `false` if the user declines.
 */
export function setAnalyticsEnabled(value: boolean): Promise<boolean> {
  const seq = ++toggleSeq;

  const current = (async (): Promise<boolean> => {
    if (!value) {
      storedFlag = Promise.resolve(false);
      const saved = await persistStoredFlag(false, seq);
      if (seq !== toggleSeq) return latestToggle;
      if (!saved) {
        storedFlag = null;
        return isAnalyticsEnabled();
      }
      return false;
    }

    // Request browser consent synchronously from the click handler so Firefox
    // preserves transient user activation; only persist after the user agrees
    // and no newer toggle has superseded this one.
    const granted = await requestDataCollectionConsent("technicalAndInteraction");
    if (seq !== toggleSeq) return latestToggle;

    if (!granted) {
      storedFlag = Promise.resolve(false);
      await persistStoredFlag(false, seq);
      if (seq !== toggleSeq) return latestToggle;
      return false;
    }

    const saved = await persistStoredFlag(true, seq);
    if (seq !== toggleSeq) return latestToggle;
    if (!saved) {
      storedFlag = null;
      return isAnalyticsEnabled();
    }

    storedFlag = Promise.resolve(true);
    const consented = await hasDataCollectionConsent("technicalAndInteraction");
    if (seq !== toggleSeq) return latestToggle;
    return consented;
  })();

  latestToggle = current;
  return current;
}

export function track(event: string, props?: Props): void {
  const body = JSON.stringify({
    domain: DOMAIN,
    name: event,
    url: URL,
    ...(props ? { props } : {}),
  });

  void (async () => {
    if (!(await isAnalyticsEnabled())) return;
    await egressFetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
    }).catch(() => {
      // Silent. Analytics must never break UX.
    });
  })();
}

export { bucketDays, bucketSets } from "@qcards/core";
