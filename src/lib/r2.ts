import { AwsClient } from "aws4fetch";

/**
 * Cloudflare R2 storage for photos and videos. R2 speaks the same language as Amazon S3, so a small signed request is all we need.
 *
 * Settings (all in the environment):
 *   R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY  the keys from Cloudflare
 *   R2_BUCKET                                                the bucket's name
 *   R2_PUBLIC_URL                                            the public web address of the bucket, e.g. https://media.chiquebags.com
 *   R2_ENDPOINT                                              optional: only for testing against a stand-in server
 */
export interface R2Config {
  endpoint: string;
  bucket: string;
  publicUrl: string;
  client: AwsClient;
}

let cached: R2Config | null | undefined;

export function getR2(): R2Config | null {
  if (cached !== undefined) return cached;
  // A space or line break pasted along with a value is a common slip and makes the keys fail, so every value is trimmed.
  const env = (name: string) => (process.env[name] ?? "").trim().replace(/^["\x27]|["\x27]$/g, "");
  const [R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_PUBLIC_URL, R2_ENDPOINT] = ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET", "R2_PUBLIC_URL", "R2_ENDPOINT"].map(env);
  const endpoint = R2_ENDPOINT || (R2_ACCOUNT_ID ? `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com` : "");
  if (!endpoint || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_BUCKET || !R2_PUBLIC_URL) {
    cached = null;
    return cached;
  }
  cached = {
    endpoint: endpoint.replace(/\/+$/, ""),
    bucket: R2_BUCKET,
    publicUrl: R2_PUBLIC_URL.replace(/\/+$/, ""),
    client: new AwsClient({ accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY, service: "s3", region: "auto" }),
  };
  return cached;
}

export const isR2Configured = () => getR2() !== null;

/** The public web address of a stored file. */
export function publicUrlFor(key: string): string {
  const r2 = getR2();
  if (!r2) throw new Error("Cloudflare R2 is not set up.");
  return `${r2.publicUrl}/${key.split("/").map(encodeURIComponent).join("/")}`;
}

/** Stores a file. Files never change once stored (every upload gets a new name), so browsers may keep them for a year. */
export async function putObject(key: string, body: Uint8Array | ArrayBuffer | Buffer, contentType: string): Promise<string> {
  const r2 = getR2();
  if (!r2) throw new Error("Cloudflare R2 is not set up.");
  const url = `${r2.endpoint}/${r2.bucket}/${key.split("/").map(encodeURIComponent).join("/")}`;
  // The size is stated outright: on Vercel the request was otherwise sent without it and R2 answered 411 (MissingContentLength).
  const bytes = new Uint8Array(body as ArrayBuffer);
  const res = await r2.client.fetch(url, {
    method: "PUT",
    body: bytes,
    headers: { "Content-Type": contentType, "Content-Length": String(bytes.byteLength), "Cache-Control": "public, max-age=31536000, immutable" },
  });
  if (!res.ok) throw new Error(`R2 refused ${key}: ${res.status} ${(await res.text().catch(() => "")).slice(0, 200)}`);
  return publicUrlFor(key);
}
