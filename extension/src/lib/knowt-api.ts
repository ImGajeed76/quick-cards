// Knowt import: uses the user's existing Knowt session (cookies on knowt.com)
// to create a new flashcard set on their account via Knowt's AppSync GraphQL API
// and upload any card images to Knowt's S3 attachment bucket.

import {
  DEFAULT_MEDIA_BUDGET,
  egressFetch,
  escapeHtml,
  imageUrls,
  type MediaDownloader,
} from "@qcards/core";
import { downloadMedia } from "./anki-media";
import { detectImageFormat, signS3PutHeaders, type AwsCredentials } from "./aws-sigv4";
import type { FlashcardSet } from "./types";

const ENDPOINT = "https://3gso5evnnzbr7l4ubazdtfa4wq.appsync-api.us-east-1.amazonaws.com/graphql";
const AWS_REGION = "us-east-1";
const COGNITO_CLIENT_ID = "2nd76e1v5lva4r1nfi3vku56rj";
const COGNITO_USER_POOL_ID = "us-east-1_m3PConctR";
const COGNITO_IDENTITY_POOL_ID = "us-east-1:df33b2c7-a06b-46eb-b8d6-dd2972608bb0";
const COGNITO_LOGIN_PROVIDER = `cognito-idp.${AWS_REGION}.amazonaws.com/${COGNITO_USER_POOL_ID}`;
const COGNITO_IDENTITY_ENDPOINT = `https://cognito-identity.${AWS_REGION}.amazonaws.com/`;
const S3_HOST = `knowt-user-attachments.s3.${AWS_REGION}.amazonaws.com`;
const CDN_BASE = "https://assets.knowt.com/user-attachments";

// Chunk size for BatchUpdateFlashcard. Keeps payloads small for very large sets.
const BATCH_SIZE = 100;
// Bounded concurrency for S3 image uploads so we do not hammer Knowt's bucket.
const UPLOAD_CONCURRENCY = 4;

export type KnowtImportResult =
  | { ok: true; url: string; failedImages?: number }
  | { ok: false; needsAuth: true }
  | { ok: false; error: string };

// ── Auth ──────────────────────────────────────────────────

/**
 * An authenticated Knowt session.
 *
 * The ID token and any temporary AWS upload credentials are deliberately NOT
 * properties here. They stay captured inside the closures built by
 * `openSession`, so no caller can read them, log them, put them in an error
 * message, or attach them to a request of their own.
 */
export interface KnowtSession {
  readonly userId: string;
  post<T = unknown>(query: string, variables: Record<string, unknown>): Promise<T>;
  uploadImage(bytes: Uint8Array, mime: string, ext: string): Promise<string>;
}

export type SessionResult = { ok: true; session: KnowtSession } | { ok: false; needsAuth: true };

async function cognitoIdentityCall<T>(target: string, body: Record<string, unknown>): Promise<T> {
  const res = await egressFetch(COGNITO_IDENTITY_ENDPOINT, {
    method: "POST",
    headers: {
      "content-type": "application/x-amz-json-1.1",
      "x-amz-target": `AWSCognitoIdentityService.${target}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Cognito ${target} HTTP ${res.status}`);
  return (await res.json()) as T;
}

/**
 * Open a session from the cookie Knowt already set on the user's browser.
 *
 * This is the only place in the extension that reads cookies, enforced by an
 * ESLint rule rather than by convention.
 */
async function openSession(): Promise<SessionResult> {
  const cookies = await chrome.cookies.getAll({ domain: "knowt.com" });
  const match = cookies.find(
    (c) => c.name.includes(COGNITO_CLIENT_ID) && c.name.endsWith(".idToken"),
  );
  if (!match) return { ok: false, needsAuth: true };

  let idToken: string;
  try {
    idToken = decodeURIComponent(match.value);
  } catch {
    idToken = match.value;
  }

  let userId: string;
  try {
    const payload = decodeJwt(idToken);
    if (isExpired(payload)) return { ok: false, needsAuth: true };
    const id = payload["custom:ID"];
    if (!id) return { ok: false, needsAuth: true };
    userId = id;
  } catch {
    return { ok: false, needsAuth: true };
  }

  let credsPromise: Promise<AwsCredentials> | null = null;
  function getUploadCredentials(): Promise<AwsCredentials> {
    if (!credsPromise) {
      credsPromise = (async () => {
        const logins = { [COGNITO_LOGIN_PROVIDER]: idToken };
        const { IdentityId } = await cognitoIdentityCall<{ IdentityId?: string }>("GetId", {
          IdentityPoolId: COGNITO_IDENTITY_POOL_ID,
          Logins: logins,
        });
        if (!IdentityId) throw new Error("Cognito GetId returned no IdentityId");

        const { Credentials } = await cognitoIdentityCall<{
          Credentials?: { AccessKeyId?: string; SecretKey?: string; SessionToken?: string };
        }>("GetCredentialsForIdentity", {
          IdentityId,
          Logins: logins,
        });
        if (!Credentials?.AccessKeyId || !Credentials.SecretKey) {
          throw new Error("Cognito GetCredentialsForIdentity returned no credentials");
        }
        return {
          accessKeyId: Credentials.AccessKeyId,
          secretAccessKey: Credentials.SecretKey,
          sessionToken: Credentials.SessionToken,
        };
      })();
    }
    return credsPromise;
  }

  return {
    ok: true,
    session: {
      userId,
      async post<T>(query: string, variables: Record<string, unknown>): Promise<T> {
        const res = await egressFetch(ENDPOINT, {
          method: "POST",
          headers: { authorization: idToken, "content-type": "application/json" },
          body: JSON.stringify({ query, variables }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as { data: T; errors?: { message?: string }[] };
        if (json.errors?.length) {
          throw new Error(json.errors[0]?.message ?? "GraphQL error");
        }
        return json.data;
      },
      async uploadImage(bytes: Uint8Array, mime: string, ext: string): Promise<string> {
        const credentials = await getUploadCredentials();
        const key = `${crypto.randomUUID()}.${ext}`;
        const url = new URL(`https://${S3_HOST}/${key}`);
        const payload = new Uint8Array(bytes.byteLength);
        payload.set(bytes);
        const headers = await signS3PutHeaders({
          url,
          body: payload,
          contentType: mime,
          credentials,
          region: AWS_REGION,
        });
        const res = await egressFetch(url.toString(), {
          method: "PUT",
          headers,
          body: payload,
          signal: AbortSignal.timeout(20_000),
        });
        if (!res.ok) throw new Error(`S3 upload HTTP ${res.status}`);
        return `${CDN_BASE}/${key}`;
      },
    },
  };
}

interface JwtPayload {
  "custom:ID"?: string;
  exp?: number;
}

function decodeJwt(token: string): JwtPayload {
  const payload = token.split(".")[1];
  if (!payload) throw new Error("Invalid JWT: missing payload segment");
  const b64 = payload.replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64.padEnd(Math.ceil(b64.length / 4) * 4, "=");
  return JSON.parse(atob(padded));
}

function isExpired(payload: JwtPayload): boolean {
  return typeof payload.exp !== "number" || Date.now() >= payload.exp * 1000;
}

// ── GraphQL ───────────────────────────────────────────────

const CREATE_SET = `
  mutation($input: CreateFlashcardSetInput!) {
    createFlashcardSetV2(input: $input) { item { flashcardSetId } }
  }`;

const BATCH_UPDATE = `
  mutation($input: FlashcardListInput!) {
    batchUpdateFlashcard(input: $input) { items { flashcardId } }
  }`;

// ── Content formatting ────────────────────────────────────

// Knowt stores term/definition as HTML. Plain text goes inside <p>, with
// HTML-special chars escaped and newlines mapped to <br>. The escaping is the
// shared one, so scraped Quizlet text is neutralised the same way on every path
// it can reach.
function wrapP(text: string): string {
  return `<p>${escapeHtml(text).replace(/\r?\n/g, "<br>")}</p>`;
}

// ── Image upload pipeline ─────────────────────────────────

async function uploadSetImages(
  set: FlashcardSet,
  session: KnowtSession,
  mediaDownloader: MediaDownloader,
): Promise<{ uploaded: Map<string, string>; failedCount: number }> {
  const urls = imageUrls(set);
  if (urls.length === 0) {
    return { uploaded: new Map(), failedCount: 0 };
  }

  const entries = urls.map((url) => ({ url, filename: url }));
  const { files, failedUrls } = await mediaDownloader(entries, undefined, DEFAULT_MEDIA_BUDGET);
  const failed = new Set<string>(failedUrls);
  const uploaded = new Map<string, string>();
  const queue: Array<[string, Uint8Array]> = [];
  let totalBytes = 0;
  for (const [url, bytes] of files) {
    if (
      bytes.byteLength === 0 ||
      bytes.byteLength > DEFAULT_MEDIA_BUDGET.maxFileBytes ||
      totalBytes + bytes.byteLength > DEFAULT_MEDIA_BUDGET.maxTotalBytes
    ) {
      failed.add(url);
      continue;
    }
    totalBytes += bytes.byteLength;
    queue.push([url, bytes]);
  }
  let cursor = 0;

  async function worker(): Promise<void> {
    while (cursor < queue.length) {
      const entry = queue[cursor++];
      if (!entry) break;
      const [sourceUrl, bytes] = entry;
      const detected = detectImageFormat(bytes);
      if (!detected) {
        failed.add(sourceUrl);
        continue;
      }
      try {
        const cdnUrl = await session.uploadImage(bytes, detected.mime, detected.ext);
        uploaded.set(sourceUrl, cdnUrl);
      } catch {
        failed.add(sourceUrl);
      }
    }
  }

  const workers = Array.from({ length: Math.min(UPLOAD_CONCURRENCY, queue.length) }, () =>
    worker(),
  );
  await Promise.all(workers);

  return { uploaded, failedCount: failed.size };
}

// ── Public API ────────────────────────────────────────────

export interface KnowtImportDeps {
  openSession?: () => Promise<SessionResult>;
  downloadMedia?: MediaDownloader;
}

export async function importToKnowt(
  set: FlashcardSet,
  deps: KnowtImportDeps = {},
): Promise<KnowtImportResult> {
  if (!set.cards?.length) return { ok: false, error: "No cards to import." };

  const opened = await (deps.openSession ?? openSession)();
  if (!opened.ok) return { ok: false, needsAuth: true };
  const { session } = opened;
  const userId = session.userId;

  const setId = crypto.randomUUID();
  const cardIds = set.cards.map(() => crypto.randomUUID());
  const nowSec = Math.floor(Date.now() / 1000);
  const nowStr = String(nowSec);

  try {
    // Download + upload any referenced images before creating the set so an
    // interrupted run never leaves an empty set behind on Knowt. Individual
    // image failures fall back to text-only rather than blocking the import.
    const { uploaded, failedCount } = await uploadSetImages(
      set,
      session,
      deps.downloadMedia ?? downloadMedia,
    );

    // Mutation 1: create the set + reserve card IDs. Title/description inline
    // (verified against Knowt's schema: skips their 2nd-step UpdateFlashcardSetV2).
    await session.post(CREATE_SET, {
      input: {
        userId,
        flashcardSetId: setId,
        flashcards: cardIds.map((id) => ({ flashcardId: id })),
        position: 0,
        trash: false,
        draft: false,
        classPublic: false,
        sort: nowSec,
        created: nowSec,
        updated: nowSec,
        quizletUrl: "MANUAL_IMPORT",
        size: set.cards.length,
        public: false,
        password: null,
        title: set.title || "Untitled set",
        description: set.description || "",
      },
    });

    // Mutation 2: populate each card's term/definition and uploaded images.
    // On Knowt, `image` renders on the definition side and `secondaryImage`
    // renders on the term side.
    const items = set.cards.map((card, i) => {
      const defImg = card.definitionMedia?.image
        ? uploaded.get(card.definitionMedia.image)
        : undefined;
      const termImg = card.termMedia?.image ? uploaded.get(card.termMedia.image) : undefined;
      return {
        flashcardId: cardIds[i],
        flashcardSetId: setId,
        userId,
        term: wrapP(card.term),
        definition: wrapP(card.definition),
        ...(defImg ? { image: defImg } : {}),
        ...(termImg ? { secondaryImage: termImg } : {}),
        trash: false,
        edited: true,
        disabled: false,
        quality: 5,
        created: nowStr,
        updated: nowStr,
      };
    });

    for (let i = 0; i < items.length; i += BATCH_SIZE) {
      await session.post(BATCH_UPDATE, {
        input: { userId, items: items.slice(i, i + BATCH_SIZE) },
      });
    }

    return {
      ok: true,
      url: `https://knowt.com/flashcards/${setId}`,
      ...(failedCount > 0 ? { failedImages: failedCount } : {}),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, error: msg };
  }
}
