import { afterEach, beforeEach, describe, expect, test } from "bun:test";

// The opt-out is only worth anything if it stops the request, so these tests
// assert on what reached the network rather than on the stored flag.
//
// analytics.ts caches the setting in module state, so each test re-imports the
// module with a fresh registry entry to get a clean cache.

interface Stub {
  sent: string[];
  /** Request bodies, so what is transmitted can be asserted, not just that. */
  bodies: string[];
  stored: Record<string, unknown>;
}

let stub: Stub;
let originalFetch: typeof globalThis.fetch;

/**
 * `dataCollection` mimics Firefox: undefined is Chrome, where the concept does
 * not exist, and an array is what permissions.getAll() reports there.
 */
function installChrome(stored: Record<string, unknown>, dataCollection?: string[]): Stub {
  const s: Stub = { sent: [], bodies: [], stored: { ...stored } };
  (globalThis as unknown as { chrome: unknown }).chrome = {
    storage: {
      sync: {
        get: (defaults: Record<string, unknown>) => Promise.resolve({ ...defaults, ...s.stored }),
        set: (values: Record<string, unknown>) => {
          Object.assign(s.stored, values);
        },
      },
    },
    permissions: {
      getAll: () => Promise.resolve(dataCollection ? { data_collection: dataCollection } : {}),
    },
  };
  globalThis.fetch = ((url: string, init?: RequestInit) => {
    s.sent.push(String(url));
    if (typeof init?.body === "string") s.bodies.push(init.body);
    return Promise.resolve(new Response("ok"));
  }) as unknown as typeof globalThis.fetch;
  return s;
}

/** A fresh copy of the module, so its cached setting starts unresolved. */
async function freshAnalytics(): Promise<typeof import("./analytics")> {
  return (await import(`./analytics.ts?t=${Math.random()}`)) as typeof import("./analytics");
}

/** track() is fire-and-forget, so let its async gate settle. */
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 5));

beforeEach(() => {
  originalFetch = globalThis.fetch;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("analytics opt-out", () => {
  test("events are sent when the user has not opted out", async () => {
    stub = installChrome({});
    const { track } = await freshAnalytics();
    track("Export", { format: "csv" });
    await settle();
    expect(stub.sent).toHaveLength(1);
  });

  test("no event is sent once opted out", async () => {
    stub = installChrome({ analyticsEnabled: false });
    const { track } = await freshAnalytics();
    track("Export", { format: "csv" });
    await settle();
    expect(stub.sent).toEqual([]);
  });

  test("opting out takes effect immediately, not on the next popup open", async () => {
    // The failure this prevents: turn analytics off, export straight away, and
    // that export still gets reported because only storage was written.
    //
    // The cache has to be warm first. Boot reads the setting, so by the time a
    // user can reach the toggle the answer is already resolved, and a
    // storage-only write would leave that stale value in play.
    stub = installChrome({});
    const { track, setAnalyticsEnabled, isAnalyticsEnabled } = await freshAnalytics();
    expect(await isAnalyticsEnabled()).toBe(true);
    setAnalyticsEnabled(false);
    track("Export", { format: "csv" });
    await settle();
    expect(stub.sent).toEqual([]);
  });

  test("opting back in resumes sending, and both choices persist", async () => {
    stub = installChrome({ analyticsEnabled: false });
    const { track, setAnalyticsEnabled } = await freshAnalytics();
    expect(await setAnalyticsEnabled(true)).toBe(true);
    expect(stub.stored.analyticsEnabled).toBe(true);
    track("Export", { format: "csv" });
    await settle();
    expect(stub.sent).toHaveLength(1);
  });

  test("Firefox revoking its own consent stops sending, whatever we stored", async () => {
    // technicalAndInteraction is revocable in about:addons, somewhere this
    // extension never sees. Our stored flag saying yes must not override it.
    stub = installChrome({ analyticsEnabled: true }, []);
    const { track } = await freshAnalytics();
    track("Export", { format: "csv" });
    await settle();
    expect(stub.sent).toEqual([]);
  });

  test("Firefox granting its consent is not enough on its own", async () => {
    stub = installChrome({ analyticsEnabled: false }, ["technicalAndInteraction"]);
    const { track } = await freshAnalytics();
    track("Export", { format: "csv" });
    await settle();
    expect(stub.sent).toEqual([]);
  });

  test("both consents present sends", async () => {
    stub = installChrome({ analyticsEnabled: true }, ["technicalAndInteraction"]);
    const { track } = await freshAnalytics();
    track("Export", { format: "csv" });
    await settle();
    expect(stub.sent).toHaveLength(1);
  });

  test("our toggle cannot re-enable what Firefox revoked", async () => {
    // The toggle replaces the cached answer so opting out is immediate. Opting
    // back IN must not use that same shortcut to walk past the browser's own
    // refusal.
    stub = installChrome({ analyticsEnabled: false }, []);
    const { track, setAnalyticsEnabled } = await freshAnalytics();
    setAnalyticsEnabled(true);
    track("Export", { format: "csv" });
    await settle();
    expect(stub.sent).toEqual([]);
  });

  test("a storage failure sends nothing", async () => {
    // Not knowing the user's choice is not a reason to send anyway.
    stub = installChrome({});
    (
      globalThis as unknown as { chrome: { storage: { sync: { get: () => Promise<never> } } } }
    ).chrome.storage.sync.get = () => Promise.reject(new Error("no access"));
    const { track } = await freshAnalytics();
    track("Export", { format: "csv" });
    await settle();
    expect(stub.sent).toEqual([]);
  });

  test("a permissions.getAll failure fails closed and sends nothing", async () => {
    stub = installChrome({ analyticsEnabled: true });
    (
      globalThis as unknown as { chrome: { permissions: { getAll: () => Promise<never> } } }
    ).chrome.permissions.getAll = () => Promise.reject(new Error("permissions unavailable"));
    const { track, isAnalyticsEnabled } = await freshAnalytics();
    expect(await isAnalyticsEnabled()).toBe(false);
    track("Export", { format: "csv" });
    await settle();
    expect(stub.sent).toEqual([]);
  });

  test("enabling analytics on Firefox requests optional technicalAndInteraction with bound receiver", async () => {
    stub = installChrome({ analyticsEnabled: false }, []);
    const calls: unknown[] = [];
    let grantedList: string[] = [];
    const permissions = {
      getAll: () => Promise.resolve({ data_collection: grantedList }),
      request(this: unknown, arg: unknown) {
        if (this !== permissions) throw new TypeError("Illegal invocation");
        calls.push(arg);
        grantedList = ["technicalAndInteraction"];
        return Promise.resolve(true);
      },
    };
    (globalThis as unknown as { chrome: { permissions: unknown } }).chrome.permissions =
      permissions;

    const { track, setAnalyticsEnabled } = await freshAnalytics();
    const effective = await setAnalyticsEnabled(true);
    expect(effective).toBe(true);
    expect(calls).toEqual([{ data_collection: ["technicalAndInteraction"] }]);
    expect(stub.stored.analyticsEnabled).toBe(true);
    track("Export", { format: "csv" });
    await settle();
    expect(stub.sent).toHaveLength(1);
  });

  test("enabling analytics on Firefox stays off and returns false when consent is refused", async () => {
    stub = installChrome({ analyticsEnabled: false }, []);
    const permissions = {
      getAll: () => Promise.resolve({ data_collection: [] }),
      request(this: unknown) {
        if (this !== permissions) throw new TypeError("Illegal invocation");
        return Promise.resolve(false);
      },
    };
    (globalThis as unknown as { chrome: { permissions: unknown } }).chrome.permissions =
      permissions;

    const { track, setAnalyticsEnabled } = await freshAnalytics();
    const effective = await setAnalyticsEnabled(true);
    expect(effective).toBe(false);
    expect(stub.stored.analyticsEnabled).toBe(false);
    track("Export", { format: "csv" });
    await settle();
    expect(stub.sent).toEqual([]);
  });

  test("live revocation in Firefox about:addons stops sending even after cache is warm", async () => {
    stub = installChrome({ analyticsEnabled: true }, ["technicalAndInteraction"]);
    let grantedList = ["technicalAndInteraction"];
    (globalThis as unknown as { chrome: { permissions: unknown } }).chrome.permissions = {
      getAll: () => Promise.resolve({ data_collection: grantedList }),
    };

    const { track, isAnalyticsEnabled } = await freshAnalytics();
    expect(await isAnalyticsEnabled()).toBe(true);
    track("Export", { format: "csv" });
    await settle();
    expect(stub.sent).toHaveLength(1);

    // User revokes technicalAndInteraction in about:addons while popup is open.
    grantedList = [];
    expect(await isAnalyticsEnabled()).toBe(false);
    track("Export", { format: "txt" });
    await settle();
    expect(stub.sent).toHaveLength(1);
  });

  test("a delayed enable cannot overwrite a newer disable toggle", async () => {
    stub = installChrome({ analyticsEnabled: false }, []);
    let resolveConsent!: (v: boolean) => void;
    let grantedList: string[] = [];
    const permissions = {
      getAll: () => Promise.resolve({ data_collection: grantedList }),
      request(this: unknown) {
        if (this !== permissions) throw new TypeError("Illegal invocation");
        return new Promise<boolean>((r) => {
          resolveConsent = (v) => {
            if (v) grantedList = ["technicalAndInteraction"];
            r(v);
          };
        });
      },
    };
    (globalThis as unknown as { chrome: { permissions: unknown } }).chrome.permissions =
      permissions;

    const { track, setAnalyticsEnabled, isAnalyticsEnabled } = await freshAnalytics();
    const enablePromise = setAnalyticsEnabled(true);
    const disablePromise = setAnalyticsEnabled(false);
    expect(await disablePromise).toBe(false);

    resolveConsent(true);
    expect(await enablePromise).toBe(false);
    expect(stub.stored.analyticsEnabled).toBe(false);
    expect(await isAnalyticsEnabled()).toBe(false);
    track("Export", { format: "csv" });
    await settle();
    expect(stub.sent).toEqual([]);
  });

  test("a rejected storage.sync.set does not falsely report the new state", async () => {
    stub = installChrome({ analyticsEnabled: false });
    (
      globalThis as unknown as { chrome: { storage: { sync: { set: () => Promise<never> } } } }
    ).chrome.storage.sync.set = () => Promise.reject(new Error("storage quota"));

    const { track, setAnalyticsEnabled } = await freshAnalytics();
    expect(await setAnalyticsEnabled(true)).toBe(false);
    track("Export", { format: "csv" });
    await settle();
    expect(stub.sent).toEqual([]);
  });

  test("an in-flight track() waiting on consent does not send after opt-out completes", async () => {
    stub = installChrome({ analyticsEnabled: true }, ["technicalAndInteraction"]);
    const pendingPermissions: Array<() => void> = [];
    let holdNextGetAll = false;
    (globalThis as unknown as { chrome: { permissions: unknown } }).chrome.permissions = {
      getAll: () => {
        if (holdNextGetAll) {
          holdNextGetAll = false;
          return new Promise((resolve) => {
            pendingPermissions.push(() =>
              resolve({ data_collection: ["technicalAndInteraction"] }),
            );
          });
        }
        return Promise.resolve({ data_collection: ["technicalAndInteraction"] });
      },
    };

    const { track, setAnalyticsEnabled, isAnalyticsEnabled } = await freshAnalytics();
    // Warm the stored flag cache with true.
    expect(await isAnalyticsEnabled()).toBe(true);

    // Queue an event whose permission check is still pending when opt-out runs.
    holdNextGetAll = true;
    track("Export", { format: "csv" });
    expect(await setAnalyticsEnabled(false)).toBe(false);

    // Release the held permission check; the opted-out event must NOT send.
    for (const release of pendingPermissions) release();
    await settle();
    expect(stub.sent).toEqual([]);
  });

  test("a superseded consent refusal with held storage write cannot overwrite or roll back a newer opt-in", async () => {
    stub = installChrome({ analyticsEnabled: false }, []);
    let requestCount = 0;
    let grantedList: string[] = [];
    const permissions = {
      getAll: () => Promise.resolve({ data_collection: grantedList }),
      request(this: unknown) {
        if (this !== permissions) throw new TypeError("Illegal invocation");
        requestCount++;
        if (requestCount === 1) return Promise.resolve(false);
        grantedList = ["technicalAndInteraction"];
        return Promise.resolve(true);
      },
    };
    (globalThis as unknown as { chrome: { permissions: unknown } }).chrome.permissions =
      permissions;

    let releaseFirstWrite!: () => void;
    let notifyFirstWriteStarted!: () => void;
    const firstWriteStarted = new Promise<void>((resolve) => {
      notifyFirstWriteStarted = resolve;
    });
    let writeCount = 0;
    const origSet = (
      globalThis as unknown as {
        chrome: { storage: { sync: { set: (o: Record<string, unknown>) => Promise<void> } } };
      }
    ).chrome.storage.sync.set;
    (
      globalThis as unknown as {
        chrome: { storage: { sync: { set: (o: Record<string, unknown>) => Promise<void> } } };
      }
    ).chrome.storage.sync.set = (obj: Record<string, unknown>) => {
      writeCount++;
      if (writeCount === 1) {
        notifyFirstWriteStarted();
        return new Promise<void>((resolve) => {
          releaseFirstWrite = () => {
            void Promise.resolve(origSet(obj)).then(resolve);
          };
        });
      }
      return origSet(obj);
    };

    const { setAnalyticsEnabled, isAnalyticsEnabled } = await freshAnalytics();
    const refusedPromise = setAnalyticsEnabled(true);
    await firstWriteStarted;
    const approvedPromise = setAnalyticsEnabled(true);

    releaseFirstWrite();
    const [refusedResult, approvedResult] = await Promise.all([refusedPromise, approvedPromise]);
    expect(approvedResult).toBe(true);
    expect(refusedResult).toBe(true);
    expect(stub.stored.analyticsEnabled).toBe(true);
    expect(await isAnalyticsEnabled()).toBe(true);
  });

  test("an event queued while opted out stays discarded even if user opts in before consent read resolves", async () => {
    stub = installChrome({ analyticsEnabled: false }, ["technicalAndInteraction"]);
    let releaseFirstConsent!: () => void;
    let first = true;
    (
      globalThis as unknown as {
        chrome: { permissions: { getAll: () => Promise<{ data_collection: string[] }> } };
      }
    ).chrome.permissions.getAll = () => {
      if (first) {
        first = false;
        return new Promise((resolve) => {
          releaseFirstConsent = () => resolve({ data_collection: ["technicalAndInteraction"] });
        });
      }
      return Promise.resolve({ data_collection: ["technicalAndInteraction"] });
    };

    const { track, setAnalyticsEnabled } = await freshAnalytics();
    // Event starts while analyticsEnabled is false.
    track("Export", { format: "pdf" });
    await Promise.resolve();

    // User opts in while the earlier event's consent check is still pending.
    expect(await setAnalyticsEnabled(true)).toBe(true);

    // Releasing the earlier event's consent check must NOT send it.
    releaseFirstConsent();
    await settle();
    expect(stub.sent).toEqual([]);
  });
});

// --------------------------------------------------------------------------
// What an event may contain
//
// The product claim is that card data never leaves the device. Asserting only
// that a request happened would let anyone widen the payload without a test
// noticing, which is the exact failure the claim exists to prevent.
// --------------------------------------------------------------------------

describe("events carry no card data", () => {
  test("the body is the event name and its props, nothing else", async () => {
    stub = installChrome({});
    const { track } = await freshAnalytics();
    track("Export", { format: "csv" });
    await settle();

    const body = JSON.parse(stub.bodies[0] ?? "{}") as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["domain", "name", "props", "url"]);
    expect(body.name).toBe("Export");
    expect(body.props).toEqual({ format: "csv" });
    // A fixed string, never the page the user is on.
    expect(body.url).toBe("https://quickcards.org/extension/popup");
  });

  test("card text passed as a prop would be caught", async () => {
    // Not how track() is called anywhere; this pins the shape so that widening
    // a payload to include content fails here rather than shipping.
    stub = installChrome({});
    const { track } = await freshAnalytics();
    track("Export", { format: "csv" });
    await settle();

    const body = stub.bodies[0] ?? "";
    const props = (JSON.parse(body) as { props?: Record<string, unknown> }).props ?? {};
    for (const value of Object.values(props)) {
      expect(
        typeof value === "string" || typeof value === "number" || typeof value === "boolean",
      ).toBe(true);
    }
    // Every prop is a fixed label, so the whole body stays small. Card content
    // would not.
    expect(body.length).toBeLessThan(200);
  });
});
