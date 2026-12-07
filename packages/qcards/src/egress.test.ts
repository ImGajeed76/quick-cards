import { describe, expect, test } from "bun:test";
import {
  DESTINATIONS,
  destinationFor,
  egressFetch,
  buildTimeFetch,
  fetchSetMedia,
  BlockedEgressError,
} from "./egress";

// The point of the allowlist is that it cannot be bypassed by accident, so
// these tests are about refusal as much as permission.

describe("allowlist matching", () => {
  test("an exact host is allowed", () => {
    expect(destinationFor("https://quizlet.com/123/set")?.host).toBe("quizlet.com");
  });

  test("a wildcard covers subdomains at any depth", () => {
    expect(destinationFor("https://assets.quizlet.com/a.jpg")?.host).toBe("*.quizlet.com");
    expect(destinationFor("https://a.b.c.quizlet.com/a.jpg")?.host).toBe("*.quizlet.com");
  });

  test("a port makes a host a different host", () => {
    // Nothing in the list uses a port, so this must not silently pass.
    expect(destinationFor("https://quizlet.com:8443/a.jpg")).toBeNull();
  });

  test("userinfo in the URL does not spoof the host", () => {
    // `new URL().host` drops userinfo, so this resolves to evil.com.
    expect(destinationFor("https://quizlet.com@evil.com/a.jpg")).toBeNull();
  });

  test("a lookalike host is NOT matched by the wildcard", () => {
    // The trap a naive endsWith check falls into.
    expect(destinationFor("https://evilquizlet.com/x")).toBeNull();
    expect(destinationFor("https://quizlet.com.evil.tld/x")).toBeNull();
  });

  test("an unrelated host is not allowed", () => {
    expect(destinationFor("https://example.com/")).toBeNull();
    expect(destinationFor("https://api.openai.com/v1/chat")).toBeNull();
  });

  test("a malformed URL is not allowed", () => {
    expect(destinationFor("not a url")).toBeNull();
    expect(destinationFor("")).toBeNull();
  });

  test("non-HTTPS schemes are never allowed", () => {
    expect(destinationFor("http://quizlet.com/123/set")).toBeNull();
    expect(destinationFor("http://assets.quizlet.com/a.jpg")).toBeNull();
    expect(destinationFor("file:///etc/passwd")).toBeNull();
    expect(destinationFor("data:text/plain,hello")).toBeNull();
  });
});

describe("egressFetch refuses what is not listed", () => {
  test("an unlisted host rejects rather than making the request", async () => {
    await expect(egressFetch("https://evil.example/steal")).rejects.toBeInstanceOf(
      BlockedEgressError,
    );
  });

  test("the error names the host and says how to proceed", async () => {
    try {
      await egressFetch("https://evil.example/steal");
      throw new Error("should have rejected");
    } catch (err) {
      expect(String(err)).toInclude("evil.example");
      expect(String(err)).toInclude("egress.ts");
    }
  });

  test("a build-time-only destination is refused at runtime", async () => {
    // api.github.com is read while the site is built. Reaching it from a user's
    // browser would be new egress nobody disclosed.
    await expect(egressFetch("https://api.github.com/repos/x/y")).rejects.toBeInstanceOf(
      BlockedEgressError,
    );
  });

  test("plaintext http is refused even for an allowlisted host", async () => {
    await expect(
      egressFetch("http://quizlet.com/webapi/3.4/sets/1"),
    ).rejects.toBeInstanceOf(BlockedEgressError);
  });
});

// --------------------------------------------------------------------------
// Set media
//
// Media URLs are data chosen by whoever produced the set, so what matters is
// where the set came from, not which surface is asking.
// --------------------------------------------------------------------------

describe("set media by provenance", () => {
  test("a share-link set cannot pull media from an unknown host", async () => {
    await expect(
      fetchSetMedia("https://tracker.example/pixel.png", { provenance: "share-link" }),
    ).rejects.toBeInstanceOf(BlockedEgressError);
  });

  test("a share-link set cannot pull media from non-media allowlisted hosts", async () => {
    await expect(
      fetchSetMedia("https://analytics.oseifert.ch/pixel.png", { provenance: "share-link" }),
    ).rejects.toBeInstanceOf(BlockedEgressError);
    await expect(
      fetchSetMedia(
        "https://3gso5evnnzbr7l4ubazdtfa4wq.appsync-api.us-east-1.amazonaws.com/img.png",
        { provenance: "share-link" },
      ),
    ).rejects.toBeInstanceOf(BlockedEgressError);
  });

  test("non-HTTPS media URLs are refused on both provenances", async () => {
    await expect(
      fetchSetMedia("http://assets.quizlet.com/a.jpg", { provenance: "share-link" }),
    ).rejects.toBeInstanceOf(BlockedEgressError);
    await expect(
      fetchSetMedia("http://some-cdn.example/a.jpg", { provenance: "quizlet-page" }),
    ).rejects.toBeInstanceOf(BlockedEgressError);
    await expect(
      fetchSetMedia("file:///etc/passwd", { provenance: "quizlet-page" }),
    ).rejects.toBeInstanceOf(BlockedEgressError);
  });

  test("the refusal names the host, so the user can be asked about it", async () => {
    try {
      await fetchSetMedia("https://tracker.example/pixel.png", { provenance: "share-link" });
      throw new Error("should have rejected");
    } catch (err) {
      expect((err as BlockedEgressError).host).toBe("tracker.example");
    }
  });

  test("a host the user allowed is no longer refused", async () => {
    // Reaching the network would fail in tests, so the assertion is that it is
    // no longer a BlockedEgressError: the decision point has been passed.
    const attempt = fetchSetMedia("https://tracker.example/pixel.png", {
      provenance: "share-link",
      userAllowedHosts: ["tracker.example"],
    }).catch((err: unknown) => err);
    expect(await attempt).not.toBeInstanceOf(BlockedEgressError);
  });

  test("allowing one host does not allow a different one", async () => {
    await expect(
      fetchSetMedia("https://other.example/pixel.png", {
        provenance: "share-link",
        userAllowedHosts: ["tracker.example"],
      }),
    ).rejects.toBeInstanceOf(BlockedEgressError);
  });

  test("a user-allowed host does NOT become general egress", async () => {
    // The override is scoped to media. egressFetch must still refuse it, or
    // agreeing to see an image would become permission to send anything.
    await expect(egressFetch("https://tracker.example/collect")).rejects.toBeInstanceOf(
      BlockedEgressError,
    );
  });

  test("media from the page the user is viewing is not restricted by host", async () => {
    // Already fetched by Quizlet's own page, so blocking it would break real
    // exports without preventing any exposure.
    const attempt = fetchSetMedia("https://some-cdn.example/img.jpg", {
      provenance: "quizlet-page",
    }).catch((err: unknown) => err);
    expect(await attempt).not.toBeInstanceOf(BlockedEgressError);
  });
});

// --------------------------------------------------------------------------
// Applied credentials
//
// The table is only worth anything if the request actually carries what it
// says. Refusal tests alone would let a hardcoded `credentials: "include"`
// attach the user's session to every allowed host and stay green.
// --------------------------------------------------------------------------

const ANALYTICS = "https://analytics.oseifert.ch/api/event";
const KNOWT = "https://3gso5evnnzbr7l4ubazdtfa4wq.appsync-api.us-east-1.amazonaws.com/graphql";

/** Records what was handed to the platform, without touching the network. */
async function capture(run: () => Promise<unknown>): Promise<RequestInit[]> {
  const calls: RequestInit[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = ((_url: string, init: RequestInit = {}) => {
    calls.push(init);
    return Promise.resolve(new Response("ok"));
  }) as typeof globalThis.fetch;
  try {
    await run();
  } finally {
    globalThis.fetch = original;
  }
  return calls;
}

describe("requests carry the credentials and redirect policy the table promises", () => {
  test("quizlet.com gets the user's own session", async () => {
    const [init] = await capture(() => egressFetch("https://quizlet.com/webapi/3.4/sets/1"));
    expect(init?.credentials).toBe("include");
  });

  test("analytics and Knowt do not", async () => {
    const [analytics] = await capture(() => egressFetch(ANALYTICS, { method: "POST" }));
    expect(analytics?.credentials).toBe("omit");
    const [knowt] = await capture(() => egressFetch(KNOWT, { method: "POST" }));
    expect(knowt?.credentials).toBe("omit");
  });

  test("a caller cannot talk a destination into sending cookies or following redirects", async () => {
    const [init] = await capture(() =>
      egressFetch(ANALYTICS, {
        credentials: "include",
        redirect: "follow",
        method: "POST",
      }),
    );
    expect(init?.credentials).toBe("omit");
    expect(init?.redirect).toBe("error");
  });

  test("share-link media never carries cookies, even to an allowlisted host", async () => {
    // A credentialed cross-origin fetch is rejected against Quizlet's `ACAO: *`,
    // so applying the table's "include" here would fail every image on the
    // website. The recipient has no relationship with the host regardless.
    const [img] = await capture(() =>
      fetchSetMedia("https://assets.quizlet.com/a.jpg", { provenance: "share-link" }),
    );
    expect(img?.credentials).toBe("omit");
    const [tts] = await capture(() =>
      fetchSetMedia("https://quizlet.com/tts/a.mp3", { provenance: "share-link" }),
    );
    expect(tts?.credentials).toBe("omit");
  });

  test("a user-allowed media host gets no session either", async () => {
    const [init] = await capture(() =>
      fetchSetMedia("https://tracker.example/pixel.png", {
        provenance: "share-link",
        userAllowedHosts: ["tracker.example"],
      }),
    );
    expect(init?.credentials).toBe("omit");
  });

  test("quizlet-page media sends cookies only to Quizlet hosts and omits them elsewhere", async () => {
    const [quizletCdn] = await capture(() =>
      fetchSetMedia("https://o.quizlet.com/img.jpg", { provenance: "quizlet-page" }),
    );
    expect(quizletCdn?.credentials).toBe("include");

    const [quizletTts] = await capture(() =>
      fetchSetMedia("https://quizlet.com/tts/a.mp3", { provenance: "quizlet-page" }),
    );
    expect(quizletTts?.credentials).toBe("include");

    const [thirdParty] = await capture(() =>
      fetchSetMedia("https://some-cdn.example/img.jpg", { provenance: "quizlet-page" }),
    );
    expect(thirdParty?.credentials).toBe("omit");
  });

  test("fetchSetMedia forwards an AbortSignal when provided", async () => {
    const controller = new AbortController();
    const [init] = await capture(() =>
      fetchSetMedia("https://assets.quizlet.com/a.jpg", {
        provenance: "share-link",
        signal: controller.signal,
      }),
    );
    expect(init?.signal).toBe(controller.signal);
  });

  test("fetchSetMedia disables HTTP redirects on every provenance branch", async () => {
    const [quizletPage] = await capture(() =>
      fetchSetMedia("https://o.quizlet.com/img.jpg", { provenance: "quizlet-page" }),
    );
    expect(quizletPage?.redirect).toBe("error");

    const [thirdPartyPage] = await capture(() =>
      fetchSetMedia("https://some-cdn.example/img.jpg", { provenance: "quizlet-page" }),
    );
    expect(thirdPartyPage?.redirect).toBe("error");

    const [shareQuizlet] = await capture(() =>
      fetchSetMedia("https://assets.quizlet.com/a.jpg", { provenance: "share-link" }),
    );
    expect(shareQuizlet?.redirect).toBe("error");

    const [shareAllowed] = await capture(() =>
      fetchSetMedia("https://tracker.example/pixel.png", {
        provenance: "share-link",
        userAllowedHosts: ["tracker.example"],
      }),
    );
    expect(shareAllowed?.redirect).toBe("error");
  });

  test("BlockedEgressError marks only allow-listable HTTPS hosts as allowable", async () => {
    const cases: Array<[string, boolean]> = [
      ["https://tracker.example/pixel.png", true],
      ["http://tracker.example/pixel.png", false],
      ["data:image/png;base64,AAAA", false],
      ["javascript:alert(1)", false],
      ["not a url", false],
      ["https://analytics.oseifert.ch/pixel.png", false],
      ["https://user:pass@tracker.example/pixel.png", false],
    ];
    for (const [url, expectedAllowable] of cases) {
      let caught: unknown;
      try {
        await fetchSetMedia(url, { provenance: "share-link" });
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(BlockedEgressError);
      expect((caught as BlockedEgressError).allowable).toBe(expectedAllowable);
    }
  });
});

describe("buildTimeFetch refuses to run in a browser", () => {
  // The allowlist row cannot tell build time from runtime. Without this guard a
  // universal load re-running on client-side navigation would contact the host
  // from the visitor's IP, while the published disclosure says it never does.
  test("a browser global is enough to refuse, even for a build-time host", async () => {
    const had = "window" in globalThis;
    (globalThis as unknown as { window?: unknown }).window = {};
    try {
      await expect(
        buildTimeFetch("https://api.github.com/repos/x/y"),
      ).rejects.toBeInstanceOf(BlockedEgressError);
    } finally {
      if (!had) delete (globalThis as unknown as { window?: unknown }).window;
    }
  });

  test("off a browser, a build-time host is still allowed", async () => {
    const calls: string[] = [];
    const fake = ((url: string) => {
      calls.push(String(url));
      return Promise.resolve(new Response("ok"));
    }) as unknown as typeof globalThis.fetch;
    await buildTimeFetch("https://api.github.com/repos/x/y", {}, fake);
    expect(calls).toHaveLength(1);
  });

  test("a runtime host is refused either way", async () => {
    await expect(buildTimeFetch("https://quizlet.com/x")).rejects.toBeInstanceOf(
      BlockedEgressError,
    );
  });
});

describe("the allowlist itself stays honest", () => {
  test("every destination states a reason", () => {
    for (const d of DESTINATIONS) {
      expect(d.why.length).toBeGreaterThan(20);
      expect(d.surfaces.length).toBeGreaterThan(0);
    }
  });

  test("every destination decides credentials explicitly", () => {
    for (const d of DESTINATIONS) {
      expect(["include", "omit"]).toContain(d.credentials);
    }
  });

  test("analytics never carries the user's cookies", () => {
    const analytics = DESTINATIONS.find((d) => d.host.includes("analytics"));
    expect(analytics?.credentials).toBe("omit");
  });

  test("no duplicate hosts, which would make the reasons ambiguous", () => {
    const hosts = DESTINATIONS.map((d) => d.host);
    expect(new Set(hosts).size).toBe(hosts.length);
  });
});
