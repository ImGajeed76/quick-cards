// What counts as reaching the network, defined once for all three configs.
//
// The point of the egress allowlist is that a future edit cannot quietly step
// around it. A guard that only knew the bare `fetch` identifier left several
// doors open, and three copies of the list would have been a fourth problem.

const USE_EGRESS =
  "Use egressFetch from @qcards/core, or fetchSetMedia for media. Every destination is listed with a reason and a credentials policy in packages/qcards/src/egress.ts.";

/** Extra entries for `no-restricted-globals`, alongside `fetch` itself. */
export const NETWORK_GLOBALS = [
  { name: "XMLHttpRequest", message: USE_EGRESS },
  { name: "WebSocket", message: USE_EGRESS },
  { name: "EventSource", message: USE_EGRESS },
];

/**
 * Member-expression forms `no-restricted-globals` cannot see. `globalThis.fetch`
 * and `window.fetch` are the same call wearing a hat, and `sendBeacon` is a
 * network send that never looks like one.
 */
export const NETWORK_SYNTAX = [
  {
    selector: "MemberExpression[object.name=/^(globalThis|window|self)$/][property.name='fetch']",
    message: USE_EGRESS,
  },
  {
    selector: "MemberExpression[object.name='navigator'][property.name='sendBeacon']",
    message: USE_EGRESS,
  },
];
