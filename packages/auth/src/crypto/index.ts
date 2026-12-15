/**
 * @ashlr/auth — Tier 1: Crypto primitives
 *
 * AES-256-GCM envelope encryption + HMAC-SHA256 state signing.
 *
 * Wire format (base64url-encoded envelope):
 *   [ version(1 byte) | nonce(12 bytes) | authTag(16 bytes) | ciphertext(N) ]
 *
 * KEY ROTATION WARNING:
 *   Rotating ASHLR_MASTER_KEY (or the masterKey argument) makes ALL previously
 *   encrypted envelopes permanently unrecoverable. There is no migration path
 *   for ciphertext once the key changes — you must re-encrypt all stored values
 *   under the new key BEFORE retiring the old key. See MIGRATION.md for a
 *   step-by-step rotation procedure.
 *
 * Key generation:
 *   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
 */

import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "crypto";

// ── Constants ────────────────────────────────────────────────────────────────

const VERSION = 0x01;
const NONCE_BYTES = 12;
const AUTH_TAG_BYTES = 16;
/** Minimum valid envelope length: version + nonce + authTag (ciphertext may be 0 bytes for empty plaintext) */
const MIN_ENVELOPE_BYTES = 1 + NONCE_BYTES + AUTH_TAG_BYTES;

// ── Codec helpers ─────────────────────────────────────────────────────────────

function toBase64Url(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(s: string): Buffer {
  const padded = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4);
  return Buffer.from(padded, "base64");
}

// ── Encryption ────────────────────────────────────────────────────────────────

/**
 * Encrypt `plaintext` with AES-256-GCM using `masterKey` (32 raw bytes).
 *
 * Returns a base64url-encoded envelope safe for TEXT columns and JSON.
 * A fresh random nonce is generated per call — identical plaintexts produce
 * different envelopes.
 *
 * @param plaintext  UTF-8 string to encrypt.
 * @param masterKey  32-byte Buffer (raw key bytes, not base64).
 *
 * KEY ROTATION: changing `masterKey` makes existing envelopes unrecoverable.
 */
export function encrypt(plaintext: string, masterKey: Buffer): string {
  if (masterKey.length !== 32) {
    throw new Error(
      `encrypt: masterKey must be 32 bytes (got ${masterKey.length}). ` +
        "Generate with: node -e \"console.log(require('crypto').randomBytes(32).toString('base64'))\"",
    );
  }
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv("aes-256-gcm", masterKey, nonce);
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const envelope = Buffer.concat([Buffer.from([VERSION]), nonce, authTag, ct]);
  return toBase64Url(envelope);
}

/**
 * Decrypt a base64url envelope produced by {@link encrypt}.
 *
 * Throws on version mismatch, truncation, or auth-tag failure (tampered/wrong key).
 * Callers in auth hot-paths should treat ANY exception as "token unusable" and
 * force re-authentication — never surface the raw error to clients.
 *
 * @param envelope   base64url string from {@link encrypt}.
 * @param masterKey  32-byte Buffer — must match the key used during encryption.
 */
export function decrypt(envelope: string, masterKey: Buffer): string {
  if (masterKey.length !== 32) {
    throw new Error(`decrypt: masterKey must be 32 bytes (got ${masterKey.length})`);
  }
  const buf = fromBase64Url(envelope);
  if (buf.length < MIN_ENVELOPE_BYTES) {
    throw new Error("decrypt: envelope truncated");
  }
  if (buf[0] !== VERSION) {
    throw new Error(`decrypt: unsupported envelope version ${buf[0]}`);
  }
  const nonce = buf.subarray(1, 1 + NONCE_BYTES);
  const authTag = buf.subarray(1 + NONCE_BYTES, 1 + NONCE_BYTES + AUTH_TAG_BYTES);
  const ct = buf.subarray(1 + NONCE_BYTES + AUTH_TAG_BYTES);
  const decipher = createDecipheriv("aes-256-gcm", masterKey, nonce);
  decipher.setAuthTag(authTag);
  const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
  return pt.toString("utf8");
}

// ── HMAC state signing ────────────────────────────────────────────────────────

/**
 * Sign an OAuth state token with HMAC-SHA256.
 *
 * Format: `{id}.{expiresAtMs}.{hmac_base64url}`
 *
 * The token is opaque to clients. Generate on /start, verify on /callback.
 * Default TTL is 10 minutes — enough for a human to complete the browser flow.
 *
 * @param id      Session/request identifier to embed (must not contain ".").
 * @param secret  HMAC secret — can be the master key bytes or a dedicated secret.
 * @param ttlMs   Time-to-live in milliseconds (default: 10 minutes).
 */
export function signState(id: string, secret: Buffer | string, ttlMs = 10 * 60_000): string {
  const expiresAt = Date.now() + ttlMs;
  const payload = `${id}.${expiresAt}`;
  const mac = createHmac("sha256", secret).update(payload).digest();
  return `${payload}.${toBase64Url(mac)}`;
}

/**
 * Verify a state token produced by {@link signState}.
 *
 * Returns `{ id }` on success, `null` on any failure (expired, tampered, malformed).
 * Uses constant-time comparison to defeat timing side-channels.
 *
 * @param state   Token string from the OAuth callback.
 * @param secret  Must match the secret used in {@link signState}.
 */
export function verifyState(state: string, secret: Buffer | string): { id: string } | null {
  const parts = state.split(".");
  if (parts.length !== 3) return null;
  const [id, expiresStr, macPart] = parts as [string, string, string];
  const expiresAt = Number.parseInt(expiresStr, 10);
  if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) return null;
  const payload = `${id}.${expiresStr}`;
  const expected = createHmac("sha256", secret).update(payload).digest();
  let given: Buffer;
  try {
    given = fromBase64Url(macPart);
  } catch {
    return null;
  }
  if (expected.length !== given.length) return null;
  if (!timingSafeEqual(expected, given)) return null;
  return { id };
}

// ── Tier gate ─────────────────────────────────────────────────────────────────

export type Tier = "free" | "pro" | "team" | "admin";

const TIER_RANK: Record<Tier, number> = { free: 0, pro: 1, team: 2, admin: 3 };

/**
 * Check that `user.tier` meets the minimum required tier.
 *
 * Returns `true` when access is allowed, `false` when it should be denied.
 * Framework-agnostic — callers produce their own 403 response.
 *
 * @example
 *   if (!requireTier(user, "pro")) return c.json({ error: "upgrade required" }, 403);
 */
export function requireTier(user: { tier: Tier }, minimum: Tier): boolean {
  return (TIER_RANK[user.tier] ?? -1) >= (TIER_RANK[minimum] ?? Infinity);
}

// ── Key loader helper ─────────────────────────────────────────────────────────

/**
 * Load a 32-byte master key from a base64 environment variable.
 *
 * Pass `{ dev: true }` or set `ASHLR_MASTER_KEY_DEV=1` to allow an ephemeral
 * random key in dev/test (logs a warning). Production must provide a stable key.
 *
 * KEY ROTATION: see module-level docblock above.
 */
export function loadMasterKeyFromEnv(
  envVar = "ASHLR_MASTER_KEY",
  opts: { dev?: boolean } = {},
): Buffer {
  const raw = process.env[envVar];
  if (raw) {
    const key = Buffer.from(raw, "base64");
    if (key.length !== 32) {
      throw new Error(
        `${envVar} must decode to 32 bytes (got ${key.length}). ` +
          "Generate with: node -e \"console.log(require('crypto').randomBytes(32).toString('base64'))\"",
      );
    }
    return key;
  }
  const isDev = opts.dev === true || process.env["ASHLR_MASTER_KEY_DEV"] === "1";
  const isTesting = process.env["TESTING"] === "1";
  if (isDev || isTesting) {
    console.warn(
      `[ashlr/auth] ${envVar} not set — using ephemeral dev key. ` +
        "Data encrypted in this process cannot survive a restart.",
    );
    return randomBytes(32);
  }
  throw new Error(
    `${envVar} is required in production. Set a base64-encoded 32-byte key, ` +
      "or set ASHLR_MASTER_KEY_DEV=1 for a non-persistent dev key.",
  );
}
