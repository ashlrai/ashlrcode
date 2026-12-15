# @ashlr/auth

One auditable auth/crypto layer for the Ashlr toolchain. Replaces four
independent implementations across ashlr-plugin, ashlrcode, and webfetch.

## Install

```sh
bun add @ashlr/auth
```

## Tiers

### Tier 1 — Crypto (`@ashlr/auth/crypto`)

| Export | Purpose |
|--------|---------|
| `encrypt(plaintext, masterKey)` | AES-256-GCM base64url envelope |
| `decrypt(envelope, masterKey)` | Decrypts + verifies auth tag |
| `signState(id, secret, ttlMs?)` | HMAC-SHA256 state token with TTL |
| `verifyState(state, secret)` | Constant-time verify, returns `{ id }` or `null` |
| `requireTier(user, minimum)` | Boolean tier gate |
| `loadMasterKeyFromEnv(envVar?)` | Load 32-byte key from env var |

**Key rotation warning:** changing `masterKey` makes existing envelopes
unrecoverable. See `MIGRATION.md` for the safe rotation procedure.

### Tier 2 — OAuth 2.0 PKCE (`@ashlr/auth/oauth`)

| Export | Purpose |
|--------|---------|
| `authorizeOAuth(cacheDir, serverId, config)` | Full flow: cache → refresh → browser |
| `authorizeWithPKCE(config, redirectUri)` | Build auth URL + PKCE params |
| `exchangeCodeForToken(config, code, verifier, redirectUri)` | Code → TokenSet |
| `refreshToken(config, refreshToken)` | Refresh grant |
| `refreshTokenIfNeeded(cacheDir, serverId, config)` | Auto-refresh if near expiry |
| `cacheToken(cacheDir, serverId, token)` | Persist TokenSet (mode 0o600) |
| `loadCachedToken(cacheDir, serverId)` | Load; null if expired/absent |
| `clearCachedToken(cacheDir, serverId)` | Delete local cache (not server revoke) |
| `generatePKCE()` | `{ verifier, challenge }` pair |

Token-cache `serverId` values must be non-empty filename components. Cache
read, write, and clear operations reject non-string IDs, `/`, `\`, and NUL
before filesystem access; Windows also rejects `:`. Ordinary IDs retain their
existing filenames, without trimming, decoding, or normalization. Invalid IDs
throw rather than reading, overwriting, or deleting another path.
Cache-directory trust (including existing symlinks) and provider/account binding
remain the caller's responsibility.

### Tier 3 — Middleware (`@ashlr/auth/middleware`)

**Hono bearer:**
```ts
import { bearerMiddleware } from "@ashlr/auth/middleware";
app.use("/api/*", bearerMiddleware(masterKey, (tok) => db.getUserByToken(tok)));
```

**Next.js session:**
```ts
// middleware.ts
import { NextResponse } from "next/server";
import { nextSessionMiddleware } from "@ashlr/auth/middleware";

export default nextSessionMiddleware({
  NextResponse,
  workerFn: (sessionId) => resolveSession(sessionId),
  publicPaths: ["/login"],
});

export const config = { matcher: ["/dashboard/:path*", "/api/:path*"] };
```

## Environment variables

| Variable | Purpose |
|----------|---------|
| `ASHLR_MASTER_KEY` | Base64-encoded 32-byte AES key (required in production) |
| `ASHLR_MASTER_KEY_DEV=1` | Allow ephemeral dev key when `ASHLR_MASTER_KEY` is absent |
| `TESTING=1` | Same as `ASHLR_MASTER_KEY_DEV=1` (for test runners) |

Generate a key:
```sh
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

## Migration

See `MIGRATION.md` for step-by-step instructions for each repo.
