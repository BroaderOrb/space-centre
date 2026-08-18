import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const API_KEY_KINDS = ["live", "test"] as const;
export type ApiKeyKind = (typeof API_KEY_KINDS)[number];

export const API_KEY_SCOPES = ["launches:read", "launches:write", "admin"] as const;
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

/** First 12 of the *full* raw key (`sc_live_ab12`), not 12 after the type prefix. */
export const KEY_DISPLAY_PREFIX_LENGTH = 12;

const LIVE_PREFIX = "sc_live_";
const TEST_PREFIX = "sc_test_";
/** 128 bits; base64url is 22 url-safe characters with no padding. */
const SECRET_BYTES = 16;
const SECRET_CHARS = 22;
const RAW_KEY_RE = /^(sc_live_|sc_test_)[A-Za-z0-9_-]{22}$/;
const HMAC_HEX_RE = /^[0-9a-f]{64}$/i;

export function generateRawApiKey(kind: ApiKeyKind): string {
  const typePrefix = kind === "live" ? LIVE_PREFIX : TEST_PREFIX;
  const secret = randomBytes(SECRET_BYTES).toString("base64url");
  // Contract is sc_*_ + 22 url-safe chars (128 bits). Fail loud if encoding drifts.
  if (secret.length !== SECRET_CHARS) {
    throw new Error(`api key secret length ${secret.length} != ${SECRET_CHARS}`);
  }
  return `${typePrefix}${secret}`;
}

export function isRawApiKey(value: string): boolean {
  return RAW_KEY_RE.test(value);
}

export function kindFromRaw(raw: string): ApiKeyKind | null {
  if (!isRawApiKey(raw)) return null;
  return raw.startsWith(LIVE_PREFIX) ? "live" : "test";
}

export function keyDisplayPrefix(raw: string): string {
  return raw.slice(0, KEY_DISPLAY_PREFIX_LENGTH);
}

/** HMAC-SHA256(pepper, raw). Persist this hex, never the raw secret. */
export function hashApiKey(pepper: string, raw: string): string {
  return createHmac("sha256", pepper).update(raw, "utf8").digest("hex");
}

/** Constant-time compare of HMAC digests. */
export function verifyApiKey(pepper: string, raw: string, storedHex: string): boolean {
  const computed = hashApiKey(pepper, raw);
  if (!HMAC_HEX_RE.test(storedHex)) return false;
  const a = Buffer.from(computed, "hex");
  const b = Buffer.from(storedHex, "hex");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function isApiKeyScope(value: unknown): value is ApiKeyScope {
  return typeof value === "string" && (API_KEY_SCOPES as readonly string[]).includes(value);
}

export function isApiKeyKind(value: unknown): value is ApiKeyKind {
  return value === "live" || value === "test";
}

export function parseBearer(header: string | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
  return match?.[1] ?? null;
}
