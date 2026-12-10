import { detectBrowser, type BrowserTarget } from "$lib/browser";

interface NavigatorUADataLike {
  readonly mobile?: boolean;
  readonly platform?: string;
}

// Shared client-side browser detection state. Stays "other" during SSR and
// initial hydration so prerendered HTML never flashes Chrome copy on Firefox.
class BrowserState {
  target = $state<BrowserTarget>("other");
  mounted = $state(false);

  init(): void {
    if (this.mounted || typeof navigator === "undefined") return;
    const uaData = (navigator as Navigator & { userAgentData?: NavigatorUADataLike }).userAgentData;
    const coarsePointerOnly =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(hover: none) and (pointer: coarse)").matches;

    this.target = detectBrowser(navigator.userAgent, {
      uaDataMobile: uaData?.mobile,
      uaDataPlatform: uaData?.platform,
      coarsePointerOnly,
    });
    this.mounted = true;
  }
}

export const browserState = new BrowserState();
