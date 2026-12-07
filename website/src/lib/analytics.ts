// Thin wrapper around Plausible's tagged-events API. The script is loaded from
// app.html and exposes `window.plausible` — this helper just narrows the types
// and no-ops when the script isn't available (e.g. an ad-blocker dropped it).

type PlausibleProps = Record<string, string | number | boolean>;

declare global {
  interface Window {
    plausible?: (event: string, options?: { props?: PlausibleProps }) => void;
  }
}

export function track(event: string, props?: PlausibleProps): void {
  if (typeof window === "undefined") return;
  window.plausible?.(event, props ? { props } : undefined);
}

export { bucketDays, bucketSets } from "@qcards/core";
