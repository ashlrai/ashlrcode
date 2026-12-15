/**
 * @ashlr/auth — root barrel
 *
 * Tiered exports:
 *   Tier 1 — crypto primitives  (AES-256-GCM envelope, HMAC state, tier gate)
 *   Tier 2 — OAuth 2.0 PKCE     (authorize, exchange, cache, refresh)
 *   Tier 3 — framework middleware (Hono bearer, Next.js session)
 *
 * You can also import each tier directly:
 *   import { encrypt } from "@ashlr/auth/crypto";
 *   import { authorizeOAuth } from "@ashlr/auth/oauth";
 *   import { bearerMiddleware } from "@ashlr/auth/middleware";
 */

// Tier 1
export {
  decrypt,
  encrypt,
  loadMasterKeyFromEnv,
  requireTier,
  signState,
  verifyState,
} from "./crypto/index.ts";
export type { Tier } from "./crypto/index.ts";

// Tier 2
export {
  authorizeOAuth,
  authorizeWithPKCE,
  cacheToken,
  clearCachedToken,
  exchangeCodeForToken,
  generatePKCE,
  loadCachedToken,
  refreshToken,
  refreshTokenIfNeeded,
} from "./oauth/index.ts";
export type { OAuthConfig, TokenSet } from "./oauth/index.ts";

// Tier 3
export {
  bearerMiddleware,
  sessionMiddleware,
  nextSessionMiddleware,
} from "./middleware/index.ts";
export type {
  SessionMiddlewareOptions,
  NextSessionMiddlewareOptions,
  NextResponseFactory,
  NextResponseLike,
} from "./middleware/index.ts";
