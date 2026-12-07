import { describe, expect, test } from "bun:test";
import { createHash, createHmac } from "node:crypto";
import type { MediaDownloader } from "@qcards/core";
import { detectImageFormat, signS3PutHeaders } from "./aws-sigv4";
import { importToKnowt, type KnowtSession } from "./knowt-api";
import type { FlashcardSet } from "./types";

const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const GIF_BYTES = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0, 0]);
const WEBP_BYTES = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);

describe("detectImageFormat", () => {
  test("detects JPEG, PNG, GIF, and WebP from magic bytes and rejects non-images", () => {
    expect(detectImageFormat(JPEG_BYTES)).toEqual({ mime: "image/jpeg", ext: "jpeg" });
    expect(detectImageFormat(PNG_BYTES)).toEqual({ mime: "image/png", ext: "png" });
    expect(detectImageFormat(GIF_BYTES)).toEqual({ mime: "image/gif", ext: "gif" });
    expect(detectImageFormat(WEBP_BYTES)).toEqual({ mime: "image/webp", ext: "webp" });
    expect(detectImageFormat(new TextEncoder().encode("<html>403</html>"))).toBeNull();
    expect(detectImageFormat(new Uint8Array([0xff, 0xd8]))).toBeNull();
  });
});

describe("signS3PutHeaders", () => {
  test("produces an exact AWS SigV4 signature matching node:crypto reference", async () => {
    const url = new URL("https://knowt-user-attachments.s3.us-east-1.amazonaws.com/test-key.jpeg");
    const body = new TextEncoder().encode("hello image");
    const now = new Date("2026-05-01T12:34:56Z");
    const credentials = {
      accessKeyId: "ASIAEXAMPLEACCESSKEY",
      secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
      sessionToken: "FwoGZXIvYXdzEXAMPLETOKEN",
    };

    const headers = await signS3PutHeaders({
      url,
      body,
      contentType: "image/jpeg",
      credentials,
      region: "us-east-1",
      now,
    });

    const sha256 = (data: Uint8Array | string): string =>
      createHash("sha256").update(data).digest("hex");
    const hmac = (key: Buffer | string, msg: string): Buffer =>
      createHmac("sha256", key).update(msg).digest();

    const payloadHash = sha256(body);
    const canonical = [
      "PUT",
      "/test-key.jpeg",
      "",
      "content-type:image/jpeg",
      "host:knowt-user-attachments.s3.us-east-1.amazonaws.com",
      `x-amz-content-sha256:${payloadHash}`,
      "x-amz-date:20260501T123456Z",
      `x-amz-security-token:${credentials.sessionToken}`,
      "",
      "content-type;host;x-amz-content-sha256;x-amz-date;x-amz-security-token",
      payloadHash,
    ].join("\n");
    const scope = "20260501/us-east-1/s3/aws4_request";
    const stringToSign = `AWS4-HMAC-SHA256\n20260501T123456Z\n${scope}\n${sha256(canonical)}`;
    const kDate = hmac(`AWS4${credentials.secretAccessKey}`, "20260501");
    const kRegion = hmac(kDate, "us-east-1");
    const kService = hmac(kRegion, "s3");
    const kSigning = hmac(kService, "aws4_request");
    const expectedSig = hmac(kSigning, stringToSign).toString("hex");

    expect(headers["host"]).toBeUndefined();
    expect(headers["content-type"]).toBe("image/jpeg");
    expect(headers["x-amz-date"]).toBe("20260501T123456Z");
    expect(headers["x-amz-content-sha256"]).toBe(payloadHash);
    expect(headers["x-amz-security-token"]).toBe(credentials.sessionToken);
    expect(headers["authorization"]).toBe(
      `AWS4-HMAC-SHA256 Credential=${credentials.accessKeyId}/${scope}, ` +
        `SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date;x-amz-security-token, ` +
        `Signature=${expectedSig}`,
    );
  });
});

describe("importToKnowt image support", () => {
  function makeFakeSession(
    onUpload?: (bytes: Uint8Array, mime: string, ext: string) => Promise<string>,
  ): {
    session: KnowtSession;
    posts: Array<{ query: string; variables: Record<string, unknown> }>;
    uploads: Array<{ mime: string; ext: string; size: number }>;
  } {
    const posts: Array<{ query: string; variables: Record<string, unknown> }> = [];
    const uploads: Array<{ mime: string; ext: string; size: number }> = [];
    let counter = 0;

    const session: KnowtSession = {
      userId: "user-123",
      async post<T>(query: string, variables: Record<string, unknown>): Promise<T> {
        posts.push({ query, variables });
        return {} as T;
      },
      async uploadImage(bytes: Uint8Array, mime: string, ext: string): Promise<string> {
        uploads.push({ mime, ext, size: bytes.byteLength });
        if (onUpload) return onUpload(bytes, mime, ext);
        counter++;
        return `https://assets.knowt.com/user-attachments/img-${counter}.${ext}`;
      },
    };
    return { session, posts, uploads };
  }

  test("text-only sets skip media download and omit image fields", async () => {
    const { session, posts, uploads } = makeFakeSession();
    let downloaded = false;
    const downloadMedia: MediaDownloader = async () => {
      downloaded = true;
      return { files: new Map(), failedUrls: [], blockedHosts: [] };
    };

    const set: FlashcardSet = {
      title: "Plain",
      description: "",
      cards: [{ term: "hello", definition: "world" }],
    };

    const res = await importToKnowt(set, {
      openSession: async () => ({ ok: true, session }),
      downloadMedia,
    });

    expect(res.ok).toBe(true);
    if (res.ok) expect(res.failedImages).toBeUndefined();
    expect(downloaded).toBe(false);
    expect(uploads).toHaveLength(0);
    const batchItems = (posts[1]?.variables.input as { items: Record<string, unknown>[] }).items;
    expect(batchItems[0]?.image).toBeUndefined();
    expect(batchItems[0]?.secondaryImage).toBeUndefined();
  });

  test("uploads distinct term and definition images and maps them to secondaryImage and image", async () => {
    const { session, posts, uploads } = makeFakeSession();
    const downloadMedia: MediaDownloader = async (entries) => {
      const files = new Map<string, Uint8Array>();
      for (const e of entries) {
        files.set(e.filename, e.url.endsWith(".png") ? PNG_BYTES : JPEG_BYTES);
      }
      return { files, failedUrls: [], blockedHosts: [] };
    };

    const set: FlashcardSet = {
      title: "Illustrated",
      description: "with pics",
      cards: [
        {
          term: "list",
          definition: "shopping cart",
          termMedia: { image: "https://o.quizlet.com/term.png" },
          definitionMedia: { image: "https://o.quizlet.com/def.jpg" },
        },
        {
          term: "list 2",
          definition: "reuses same def image",
          definitionMedia: { image: "https://o.quizlet.com/def.jpg" },
        },
      ],
    };

    const res = await importToKnowt(set, {
      openSession: async () => ({ ok: true, session }),
      downloadMedia,
    });

    expect(res.ok).toBe(true);
    if (res.ok) expect(res.failedImages).toBeUndefined();
    // Two unique image URLs across 3 card references -> only 2 uploads.
    expect(uploads).toHaveLength(2);

    const batchItems = (posts[1]?.variables.input as { items: Record<string, unknown>[] }).items;
    expect(batchItems[0]?.secondaryImage).toMatch(
      /^https:\/\/assets\.knowt\.com\/user-attachments\/img-\d+\.png$/,
    );
    expect(batchItems[0]?.image).toMatch(
      /^https:\/\/assets\.knowt\.com\/user-attachments\/img-\d+\.jpeg$/,
    );
    expect(batchItems[1]?.image).toBe(batchItems[0]?.image);
    expect(batchItems[1]?.secondaryImage).toBeUndefined();
  });

  test("degrades gracefully when an image fails to download or upload", async () => {
    const { session, posts } = makeFakeSession(async (_bytes, _mime, ext) => {
      if (ext === "png") throw new Error("S3 upload HTTP 403");
      return `https://assets.knowt.com/user-attachments/ok.${ext}`;
    });
    const downloadMedia: MediaDownloader = async (entries) => {
      const files = new Map<string, Uint8Array>();
      const failedUrls: string[] = [];
      for (const e of entries) {
        if (e.url.includes("missing")) {
          failedUrls.push(e.url);
        } else {
          files.set(e.filename, e.url.endsWith(".png") ? PNG_BYTES : JPEG_BYTES);
        }
      }
      return { files, failedUrls, blockedHosts: [] };
    };

    const set: FlashcardSet = {
      title: "Partial",
      description: "",
      cards: [
        {
          term: "ok",
          definition: "works",
          definitionMedia: { image: "https://o.quizlet.com/ok.jpg" },
        },
        {
          term: "bad upload",
          definition: "fails s3",
          definitionMedia: { image: "https://o.quizlet.com/bad.png" },
        },
        {
          term: "bad download",
          definition: "fails quizlet",
          definitionMedia: { image: "https://o.quizlet.com/missing.jpg" },
        },
      ],
    };

    const res = await importToKnowt(set, {
      openSession: async () => ({ ok: true, session }),
      downloadMedia,
    });

    expect(res.ok).toBe(true);
    if (res.ok) expect(res.failedImages).toBe(2);
    const batchItems = (posts[1]?.variables.input as { items: Record<string, unknown>[] }).items;
    expect(batchItems[0]?.image).toBe("https://assets.knowt.com/user-attachments/ok.jpeg");
    expect(batchItems[1]?.image).toBeUndefined();
    expect(batchItems[2]?.image).toBeUndefined();
  });

  test("downloads images under DEFAULT_MEDIA_BUDGET rather than the tighter PDF budget", async () => {
    const { session } = makeFakeSession();
    let seenBudget: { maxFileBytes?: number; maxTotalBytes?: number } | undefined;
    const downloadMedia: MediaDownloader = async (entries, _onProgress, budget) => {
      seenBudget = budget;
      const files = new Map<string, Uint8Array>();
      for (const e of entries) files.set(e.filename, JPEG_BYTES);
      return { files, failedUrls: [], blockedHosts: [] };
    };

    const set: FlashcardSet = {
      title: "Big pics",
      description: "",
      cards: [
        {
          term: "a",
          definition: "b",
          definitionMedia: { image: "https://o.quizlet.com/large.jpg" },
        },
      ],
    };

    const res = await importToKnowt(set, {
      openSession: async () => ({ ok: true, session }),
      downloadMedia,
    });

    expect(res.ok).toBe(true);
    expect(seenBudget).toEqual({
      maxFileBytes: 10 * 1024 * 1024,
      maxTotalBytes: 100 * 1024 * 1024,
    });
  });
});
