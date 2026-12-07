/**
 * Firefox MV3 `data_collection_permissions` helpers.
 *
 * Chrome does not have a `data_collection` permission field (and rejects it in
 * `permissions.request`). Firefox 140+ exposes `data_collection` in
 * `permissions.getAll()` and prompts via `permissions.request({ data_collection })`.
 * Every failure path fails closed so missing/errored consent never silently
 * transmits data.
 */

export type DataCollectionPermission = "technicalAndInteraction" | "websiteContent";

interface PermissionsWithDataCollection {
  data_collection?: string[];
}

function hasFirefoxDataCollectionManifest(): boolean {
  try {
    const manifest = chrome.runtime?.getManifest?.() as
      | {
          browser_specific_settings?: {
            gecko?: { data_collection_permissions?: unknown };
          };
        }
      | undefined;
    return Boolean(manifest?.browser_specific_settings?.gecko?.data_collection_permissions);
  } catch {
    // Not in an extension context (dev preview or test without runtime).
    return false;
  }
}

/**
 * True when the browser does not require Firefox data-collection consent (e.g.
 * Chrome), or when Firefox has granted `permission`. Fails closed on error.
 */
export async function hasDataCollectionConsent(
  permission: DataCollectionPermission,
): Promise<boolean> {
  try {
    const granted = (await chrome.permissions.getAll()) as PermissionsWithDataCollection;
    if (Array.isArray(granted?.data_collection)) {
      return granted.data_collection.includes(permission);
    }
    // Firefox builds declare data_collection_permissions in the manifest; if
    // getAll() omitted the field anyway, refuse rather than bypass consent.
    return !hasFirefoxDataCollectionManifest();
  } catch {
    // Failing to verify browser consent is never permission to send.
    return false;
  }
}

async function callPermissionsRequest(permission: DataCollectionPermission): Promise<boolean> {
  try {
    const permissions = chrome.permissions as unknown as {
      request?: (p: { data_collection: string[] }) => Promise<boolean>;
    };
    if (typeof permissions?.request !== "function") return false;
    // Call as a method on chrome.permissions, never detached, so browser
    // WebIDL receiver checks do not throw Illegal invocation.
    return (await permissions.request({ data_collection: [permission] })) === true;
  } catch {
    // Refused, no user gesture, or API failure. Fail closed.
    return false;
  }
}

/**
 * Requests optional Firefox data-collection consent when running on a browser
 * that supports `data_collection_permissions`. Must be called synchronously
 * from a user gesture so Firefox preserves transient user activation.
 */
export async function requestDataCollectionConsent(
  permission: DataCollectionPermission,
): Promise<boolean> {
  // On Firefox builds, call permissions.request immediately before any await
  // so transient user activation is not dropped before the prompt opens.
  if (hasFirefoxDataCollectionManifest()) {
    return callPermissionsRequest(permission);
  }

  try {
    const granted = (await chrome.permissions.getAll()) as PermissionsWithDataCollection;
    if (!Array.isArray(granted?.data_collection)) {
      // Chrome and other browsers without Firefox data_collection_permissions.
      return true;
    }
    if (granted.data_collection.includes(permission)) return true;
    return callPermissionsRequest(permission);
  } catch {
    // Failing to check browser consent fails closed.
    return false;
  }
}
