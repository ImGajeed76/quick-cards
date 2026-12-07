/**
 * Every network destination either surface may contact, and why.
 *
 * The product's claim is "free, no account, in your browser, open source", and
 * "100% client-side, no server, no upload". Those promises previously lived
 * only in prose, in a store listing nobody can enforce. This file is the
 * enforcement: `egressFetch` refuses any host that is not listed below, so a
 * new destination cannot be added quietly. Adding one is a visible one-line
 * change here, which is exactly what AGENTS.md 1.7 asks for.
 *
 * The user-facing disclosure is generated from this list, so the documentation
 * cannot drift from what the code actually does.
 */

export type Surface = "website" | "extension";

/**
 * Whether the user's cookies ride along.
 *
 * This is stated per destination rather than left to the platform default.
 * Extension-origin requests include credentials unless told otherwise, so
 * omitting the field silently attaches the user's session, which is not
 * something a privacy-relevant decision should inherit by accident.
 */
export type CredentialsPolicy = "include" | "omit";

export interface Destination {
  /** Exact host, or a leading "*." matching that domain and any subdomain. */
  host: string;
  /** Plain-language reason, published verbatim in the disclosure. */
  why: string;
  credentials: CredentialsPolicy;
  surfaces: Surface[];
  /** True when the request happens during a build, never in a user's browser. */
  buildTimeOnly?: boolean;
  /** True when a set's media URLs may target this host without prompting. */
  media?: boolean;
}

export const DESTINATIONS: Destination[] = [
  {
    host: "quizlet.com",
    why: "Reads the set you have open (extension), and fetches Quizlet TTS audio referenced by a set (website sends no cookies).",
    credentials: "include",
    surfaces: ["extension", "website"],
    // Quizlet hosts TTS audio directly on quizlet.com/tts/...
    media: true,
  },
  {
    host: "*.quizlet.com",
    why: "Fetches the images and audio a set references. See the media note below: the extension uses your Quizlet session only on Quizlet hosts, the website sends no cookies.",
    // The worst case of the two surfaces, so the disclosure never understates.
    // Media does not read this field; `fetchSetMedia` decides per surface.
    credentials: "include",
    surfaces: ["extension", "website"],
    media: true,
  },
  {
    host: "3gso5evnnzbr7l4ubazdtfa4wq.appsync-api.us-east-1.amazonaws.com",
    why: "Knowt's API. Creates the set you asked to import, authenticated with the token Knowt already issued you.",
    credentials: "omit",
    surfaces: ["extension"],
  },
  {
    host: "cognito-identity.us-east-1.amazonaws.com",
    why: "Knowt's Cognito identity pool. Exchanges your existing Knowt session token for short-lived S3 credentials when importing a set with images.",
    credentials: "omit",
    surfaces: ["extension"],
  },
  {
    host: "knowt-user-attachments.s3.us-east-1.amazonaws.com",
    why: "Knowt's image storage bucket. Uploads the images referenced by your set during a Knowt import so they render on knowt.com.",
    credentials: "omit",
    surfaces: ["extension"],
  },
  {
    host: "analytics.oseifert.ch",
    why: "Self-hosted usage counter. Records that an action happened, never what you converted.",
    credentials: "omit",
    surfaces: ["extension", "website"],
  },
  {
    host: "api.github.com",
    why: "Reads the repository's star count for the site header. Runs while the site is being built, so your browser never contacts GitHub.",
    credentials: "omit",
    surfaces: ["website"],
    buildTimeOnly: true,
  },
];

function hostMatches(pattern: string, host: string): boolean {
  if (pattern.startsWith("*.")) {
    // The leading dot is what stops "evilquizlet.com" matching "*.quizlet.com".
    const suffix = pattern.slice(1); // ".quizlet.com"
    return host.endsWith(suffix) || host === pattern.slice(2);
  }
  return host === pattern;
}

function parseHttpsUrl(url: string): URL | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return null;
    // Fetch rejects Request URLs containing embedded credentials, so treat
    // them as invalid rather than allow-listable hosts.
    if (parsed.username || parsed.password) return null;
    return parsed;
  } catch {
    // Malformed URLs cannot match any destination.
    return null;
  }
}

/** The destination this URL belongs to, or null when it is not allowed. */
export function destinationFor(url: string): Destination | null {
  const parsed = parseHttpsUrl(url);
  if (!parsed) return null;
  return DESTINATIONS.find((d) => hostMatches(d.host, parsed.host)) ?? null;
}

export class BlockedEgressError extends Error {
  /** The host that was refused, so a caller can offer to allow it. */
  readonly host: string;
  /**
   * True when the URL is a valid HTTPS URL whose host the user could add to
   * their allowed-media-hosts list. False for non-HTTPS schemes, embedded
   * credentials, malformed URLs, or internal non-media destinations.
   */
  readonly allowable: boolean;

  constructor(url: string, opts?: { allowable?: boolean }) {
    let host = url;
    let isHttpsHost = false;
    try {
      const parsed = new URL(url);
      if (parsed.host) host = parsed.host;
      isHttpsHost =
        parsed.protocol === "https:" &&
        parsed.host.length > 0 &&
        !parsed.username &&
        !parsed.password;
    } catch {
      // Keep the raw value; it is going into an error message, not a request.
    }
    super(
      `Refusing to contact ${host}: not in the egress allowlist. ` +
        `Add it to packages/qcards/src/egress.ts with a reason, or do not make the request.`,
    );
    this.name = "BlockedEgressError";
    this.host = host;
    this.allowable = opts?.allowable ?? isHttpsHost;
  }
}

/**
 * Where a set's media URLs came from, which is what decides whether they can
 * be trusted.
 *
 * `quizlet-page`: the user is looking at the Quizlet set right now, so their
 * browser already fetched these images to render the page. Re-fetching them for
 * an export is not new exposure, and restricting them would only break real
 * exports when Quizlet uses a CDN host we failed to predict, which costs a store
 * review to fix while the user stays broken.
 *
 * `share-link`: the URLs arrived in a link someone else wrote. The recipient has
 * never visited Quizlet and their browser has not touched these hosts, so the
 * export would be the first contact. This is the case worth constraining, and it
 * is also the case that is cheap to fix, since the website deploys in minutes.
 */
export type MediaProvenance = "quizlet-page" | "share-link";

/**
 * Fetch media a set references.
 *
 * Separate from `egressFetch` because media URLs are data, not code: they are
 * chosen by whoever produced the set. The user-allowed list is honoured HERE
 * ONLY, never for general egress, so agreeing to load images from a host can
 * never become permission to send anything anywhere.
 *
 * Redirects are refused on every branch so an approved host cannot redirect a
 * share-link fetch to an unlisted origin or carry Quizlet credentials beyond
 * Quizlet hosts.
 */
export function fetchSetMedia(
  url: string,
  opts: {
    provenance: MediaProvenance;
    userAllowedHosts?: readonly string[];
    signal?: AbortSignal;
  },
): Promise<Response> {
  const parsed = parseHttpsUrl(url);
  if (!parsed) {
    return Promise.reject(new BlockedEgressError(url, { allowable: false }));
  }

  const destination =
    DESTINATIONS.find((d) => hostMatches(d.host, parsed.host)) ?? null;
  const init: RequestInit = {
    ...(opts.signal ? { signal: opts.signal } : {}),
    redirect: "error",
  };

  if (opts.provenance === "quizlet-page") {
    // Only attach cookies on Quizlet's own hosts. Sending credentials to an
    // arbitrary third-party CDN leaks cookies and fails against `ACAO: *`.
    const credentials: CredentialsPolicy =
      destination?.media && destination.credentials === "include"
        ? "include"
        : "omit";
    return fetch(url, { ...init, credentials });
  }

  // Never the destination's credentials policy. That policy describes the
  // extension, which holds a host permission and is exempt from CORS; from a
  // page, a credentialed cross-origin fetch is rejected outright against
  // Quizlet's `ACAO: *`, so every image would fail. Only hosts marked `media`
  // are auto-allowed here so analytics or API endpoints cannot be abused.
  if (destination?.media && !destination.buildTimeOnly) {
    return fetch(url, { ...init, credentials: "omit" });
  }

  // Internal non-media allowlisted destinations (analytics, Knowt API, GitHub)
  // are never allow-listable as media hosts.
  if (destination) {
    return Promise.reject(new BlockedEgressError(url, { allowable: false }));
  }

  if (opts.userAllowedHosts?.includes(parsed.host)) {
    // The user was shown this host and chose to load from it. Their own session
    // is deliberately NOT attached to a host they were merely willing to see
    // images from.
    return fetch(url, { ...init, credentials: "omit" });
  }

  return Promise.reject(new BlockedEgressError(url, { allowable: true }));
}

/**
 * Every non-media network call goes through here. Media goes through
 * `fetchSetMedia` instead.
 *
 * Applies the destination's credentials policy rather than letting the caller
 * or the platform decide, so "does this carry the user's session" is answered
 * in one readable table. Disables redirects so an allowlisted host cannot
 * bounce requests or cookies to an unlisted origin.
 */
export function egressFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const destination = destinationFor(url);
  if (!destination || destination.buildTimeOnly) {
    return Promise.reject(new BlockedEgressError(url));
  }
  return fetch(url, {
    ...init,
    credentials: destination.credentials,
    redirect: "error",
  });
}

/**
 * For requests made while the site is being built, never in a user's browser.
 *
 * Separate from `egressFetch` so the two cannot be confused: this one accepts
 * only destinations marked `buildTimeOnly`, and `egressFetch` rejects exactly
 * those. A build-time call that drifts into runtime therefore fails loudly
 * instead of quietly becoming egress nobody disclosed.
 *
 * `fetchImpl` exists because SvelteKit hands its own fetch to load functions.
 */
export function buildTimeFetch(
  url: string,
  init: RequestInit = {},
  fetchImpl: typeof globalThis.fetch = fetch,
): Promise<Response> {
  // A browser reaching this is the drift the name exists to prevent: the
  // allowlist row alone cannot tell build time from runtime, so without this
  // the disclosure's "your browser never contacts GitHub" is unenforced.
  if (typeof window !== "undefined") {
    return Promise.reject(new BlockedEgressError(url));
  }
  const destination = destinationFor(url);
  if (!destination?.buildTimeOnly) {
    return Promise.reject(new BlockedEgressError(url));
  }
  return fetchImpl(url, {
    ...init,
    credentials: destination.credentials,
    redirect: "error",
  });
}
