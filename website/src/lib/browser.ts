import { AMO_URL, CWS_URL } from "$lib/site";

export type BrowserStoreId = "chromium" | "firefox";
export type BrowserTarget = BrowserStoreId | "other";

export interface BrowserStore {
  readonly id: BrowserStoreId;
  readonly storeName: string;
  readonly ctaLabel: string;
  readonly browsers: string;
  readonly href: string;
}

export interface BrowserHints {
  readonly uaDataMobile?: boolean;
  readonly uaDataPlatform?: string;
  readonly coarsePointerOnly?: boolean;
}

export const BROWSER_STORES: Record<BrowserStoreId, BrowserStore> = {
  chromium: {
    id: "chromium",
    storeName: "Chrome Web Store",
    ctaLabel: "Add to Chrome",
    browsers: "Chrome, Edge, Brave, Opera",
    href: CWS_URL,
  },
  firefox: {
    id: "firefox",
    storeName: "Firefox Add-ons",
    ctaLabel: "Add to Firefox",
    browsers: "Firefox",
    href: AMO_URL,
  },
};

const MOBILE_UA_RE = /Android|iPhone|iPad|iPod|Mobile|Tablet/i;
const BOT_OR_EMBEDDED_UA_RE =
  /(?:\bbot\b|Googlebot|bingbot|crawler|spider|\bHeadlessChrome\/|\bElectron\/|\bQtWebEngine\/|;\s*wv\))/i;
const FIREFOX_UA_RE = /\bFirefox\//i;
const INCOMPATIBLE_GECKO_UA_RE = /\b(?:SeaMonkey|Goanna|PaleMoon|Basilisk)\//i;
const CHROMIUM_UA_RE = /\b(?:Chrome|Chromium|Edg|OPR|Brave|Vivaldi)\//i;

/**
 * Classifies desktop visitors into the matching extension store. Mobile,
 * Safari, crawlers, embedded Chromium webviews (Electron, QtWebEngine),
 * incompatible Goanna/XUL forks, and unknown user agents map to "other" so we
 * never show an incompatible browser-specific install button.
 */
export function detectBrowser(userAgent: string, hints: BrowserHints = {}): BrowserTarget {
  if (!userAgent) return "other";
  if (
    hints.uaDataMobile === true ||
    hints.uaDataPlatform?.toLowerCase() === "android" ||
    hints.coarsePointerOnly === true
  ) {
    return "other";
  }
  if (MOBILE_UA_RE.test(userAgent) || BOT_OR_EMBEDDED_UA_RE.test(userAgent)) {
    return "other";
  }
  if (FIREFOX_UA_RE.test(userAgent) && !INCOMPATIBLE_GECKO_UA_RE.test(userAgent)) {
    return "firefox";
  }
  if (CHROMIUM_UA_RE.test(userAgent)) {
    return "chromium";
  }
  return "other";
}

/**
 * Returns both stores with the visitor's detected browser first so Chrome and
 * Firefox always remain equal peers while putting the likely match on top.
 */
export function orderedStores(target: BrowserTarget): readonly [BrowserStore, BrowserStore] {
  if (target === "firefox") {
    return [BROWSER_STORES.firefox, BROWSER_STORES.chromium];
  }
  return [BROWSER_STORES.chromium, BROWSER_STORES.firefox];
}
