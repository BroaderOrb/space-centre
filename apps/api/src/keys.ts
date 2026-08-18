import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const API_KEY_PREFIX_LEN = 12;
export const API_KEY_SECRET_LEN = 22;
export const LIVE_KEY_HEAD = "sc_live_";
export const TEST_KEY_HEAD = "sc_test_";

export type ApiKeyKind = "live" | "test";

/** HMAC-SHA256(API_KEY_HASH_PEPPER, raw_key). Hex so later verify is a byte compare. */
export function hashApiKey(pepper: string, raw: string): string {
  return createHmac("sha256", pepper).update(raw, "utf8").digest("hex");
}

export function apiKeyPrefix(raw: string): string {
  return raw.slice(0, API_KEY_PREFIX_LEN);
}

/**
 * sc_live_ / sc_test_ + 22 url-safe chars (≥128 bits).
 * Prefix shown in logs is the first 12 characters of this string.
 */
export function generateApiKey(kind: ApiKeyKind): string {
  const head = kind === "live" ? LIVE_KEY_HEAD : TEST_KEY_HEAD;
  const rest = randomBytes(16).toString("base64url").slice(0, API_KEY_SECRET_LEN);
  if (rest.length !== API_KEY_SECRET_LEN) {
    throw new Error("failed to generate 128-bit key secret");
  }
  return `${head}${rest}`;
}

export function verifyApiKey(pepper: string, raw: string, keyHash: string): boolean {
  const digest = Buffer.from(hashApiKey(pepper, raw), "hex");
  const expected = Buffer.from(keyHash, "hex");
  return digest.length === expected.length && timingSafeEqual(digest, expected);
}

export function mintAdminKey(
  pepper: string,
  kind: ApiKeyKind,
): {
  raw: string;
  prefix: string;
  keyHash: string;
  kind: ApiKeyKind;
  scopes: ["admin"];
} {
  const raw = generateApiKey(kind);
  return {
    raw,
    prefix: apiKeyPrefix(raw),
    keyHash: hashApiKey(pepper, raw),
    kind,
    scopes: ["admin"],
  };
}
