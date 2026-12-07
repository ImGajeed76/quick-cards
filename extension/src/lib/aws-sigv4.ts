/**
 * Minimal Web Crypto AWS Signature Version 4 signer for S3 PUT uploads, plus
 * magic-byte image sniffing. Zero dependencies so the extension bundle stays
 * lean.
 */

export interface AwsCredentials {
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly sessionToken?: string;
}

export interface DetectedImage {
  readonly mime: string;
  readonly ext: string;
}

const encoder = new TextEncoder();

function toArrayBuffer(data: Uint8Array | string): Uint8Array<ArrayBuffer> {
  if (typeof data === "string") {
    return encoder.encode(data);
  }
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  return copy;
}

function toHex(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes);
  let out = "";
  for (let i = 0; i < view.length; i++) {
    out += (view[i] ?? 0).toString(16).padStart(2, "0");
  }
  return out;
}

export async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", toArrayBuffer(data));
  return toHex(digest);
}

async function hmacSha256(key: Uint8Array | string, message: string): Promise<Uint8Array> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", cryptoKey, toArrayBuffer(message));
  return new Uint8Array(sig);
}

export function formatAmzDate(date: Date): { amzDate: string; dateStamp: string } {
  const pad = (n: number): string => String(n).padStart(2, "0");
  const dateStamp = `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}`;
  const amzDate = `${dateStamp}T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
  return { amzDate, dateStamp };
}

function encodeUriPath(pathname: string): string {
  return pathname
    .split("/")
    .map((segment) =>
      encodeURIComponent(decodeURIComponent(segment)).replace(
        /[!'()*]/g,
        (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
      ),
    )
    .join("/");
}

/**
 * Produce SigV4-signed headers for an S3 PUT request. `host` is included in
 * the canonical signature and omitted from the returned object because Fetch
 * supplies the Host header itself.
 */
export async function signS3PutHeaders(params: {
  url: URL;
  body: Uint8Array;
  contentType: string;
  credentials: AwsCredentials;
  region: string;
  now?: Date;
}): Promise<Record<string, string>> {
  const { url, body, contentType, credentials, region, now = new Date() } = params;
  const service = "s3";
  const { amzDate, dateStamp } = formatAmzDate(now);
  const payloadHash = await sha256Hex(body);

  const canonicalMap: Record<string, string> = {
    "content-type": contentType,
    host: url.host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
  };
  if (credentials.sessionToken) {
    canonicalMap["x-amz-security-token"] = credentials.sessionToken;
  }

  const headerNames = Object.keys(canonicalMap).sort();
  const canonicalHeaders = headerNames.map((k) => `${k}:${canonicalMap[k]}\n`).join("");
  const signedHeaders = headerNames.join(";");

  const canonicalRequest = [
    "PUT",
    encodeUriPath(url.pathname),
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = await hmacSha256(`AWS4${credentials.secretAccessKey}`, dateStamp);
  const kRegion = await hmacSha256(kDate, region);
  const kService = await hmacSha256(kRegion, service);
  const kSigning = await hmacSha256(kService, "aws4_request");
  const signature = toHex(toArrayBuffer(await hmacSha256(kSigning, stringToSign)).buffer);

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${credentials.accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const out: Record<string, string> = {
    "content-type": contentType,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
    authorization,
  };
  if (credentials.sessionToken) {
    out["x-amz-security-token"] = credentials.sessionToken;
  }
  return out;
}

/** Sniff common web image formats from magic bytes rather than trusting URLs. */
export function detectImageFormat(bytes: Uint8Array): DetectedImage | null {
  if (bytes.byteLength < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: "image/jpeg", ext: "jpeg" };
  }
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { mime: "image/png", ext: "png" };
  }
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return { mime: "image/gif", ext: "gif" };
  }
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { mime: "image/webp", ext: "webp" };
  }
  return null;
}
