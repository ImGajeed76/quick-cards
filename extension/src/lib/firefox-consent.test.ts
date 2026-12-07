import { afterEach, describe, expect, test } from "bun:test";
import { hasDataCollectionConsent, requestDataCollectionConsent } from "./firefox-consent";

const originalChrome = (globalThis as unknown as { chrome?: unknown }).chrome;

afterEach(() => {
  (globalThis as unknown as { chrome?: unknown }).chrome = originalChrome;
});

describe("firefox-consent", () => {
  test("hasDataCollectionConsent fails closed when Firefox manifest is present but getAll omits data_collection", async () => {
    (globalThis as unknown as { chrome: unknown }).chrome = {
      runtime: {
        getManifest: () => ({
          browser_specific_settings: {
            gecko: {
              data_collection_permissions: { required: ["none"], optional: ["websiteContent"] },
            },
          },
        }),
      },
      permissions: {
        getAll: () => Promise.resolve({ permissions: ["storage"] }),
      },
    };
    expect(await hasDataCollectionConsent("websiteContent")).toBe(false);
  });

  test("requestDataCollectionConsent calls permissions.request synchronously on Firefox manifest without calling getAll first", async () => {
    let getAllCalled = false;
    let requestCalledSync = false;
    const permissions = {
      getAll: () => {
        getAllCalled = true;
        return Promise.resolve({ data_collection: [] });
      },
      request(this: unknown, arg: unknown) {
        if (this !== permissions) throw new TypeError("Illegal invocation");
        requestCalledSync = true;
        expect(arg).toEqual({ data_collection: ["websiteContent"] });
        return Promise.resolve(true);
      },
    };
    (globalThis as unknown as { chrome: unknown }).chrome = {
      runtime: {
        getManifest: () => ({
          browser_specific_settings: {
            gecko: {
              data_collection_permissions: { required: ["none"], optional: ["websiteContent"] },
            },
          },
        }),
      },
      permissions,
    };

    const promise = requestDataCollectionConsent("websiteContent");
    // Must be called before the first microtask so transient user activation holds.
    expect(requestCalledSync).toBe(true);
    expect(getAllCalled).toBe(false);
    expect(await promise).toBe(true);
  });

  test("Chrome (no data_collection_permissions) returns true without calling permissions.request", async () => {
    let requestCalled = false;
    (globalThis as unknown as { chrome: unknown }).chrome = {
      runtime: { getManifest: () => ({ manifest_version: 3 }) },
      permissions: {
        getAll: () => Promise.resolve({ permissions: ["storage"] }),
        request: () => {
          requestCalled = true;
          return Promise.resolve(true);
        },
      },
    };
    expect(await hasDataCollectionConsent("websiteContent")).toBe(true);
    expect(await requestDataCollectionConsent("websiteContent")).toBe(true);
    expect(requestCalled).toBe(false);
  });
});
