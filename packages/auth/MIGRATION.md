# @ashlr/auth — Migration Guide

## Overview

`@ashlr/auth` consolidates four independent auth/crypto implementations across
the Ashlr toolchain into one auditable package:

| Repo | File(s) | What collapses in |
|------|---------|-------------------|
| ashlr-plugin | `server/src/lib/crypto.ts` | Tier 1: `encrypt`, `decrypt`, `signState`, `verifyState` |
| ashlr-plugin | `server/src/lib/auth.ts` | Tier 1: `requireTier`; Tier 3: `bearerMiddleware` |
| ashlrcode | `src/mcp/oauth.ts` | Tier 2: all OAuth primitives |
| webfetch | `cloud/dashboard/src/lib/auth.ts` | Tier 3: `sessionMiddleware` |

---

## Migrating ashlr-plugin (crypto.ts + auth.ts)

### `encrypt` / `decrypt`

**Before (crypto.ts):**
```ts
import { encrypt, decrypt } from "./lib/crypto.js";
// Key loaded from ASHLR_MASTER_KEY env var at module import time
const envelope = encrypt(plaintext);
const token   = decrypt(envelope);
```

**After (@ashlr/auth):**
```ts
import { encrypt, decrypt, loadMasterKeyFromEnv } from "@ashlr/auth/crypto";
// Key is explicit — callers own when and how it is loaded
const masterKey = loadMasterKeyFromEnv(); // reads ASHLR_MASTER_KEY
const envelope  = encrypt(plaintext, masterKey);
const token     = decrypt(envelope, masterKey);
```

Key difference: the key is now a parameter, not a module-level singleton.
This makes testing easier (pass any key, no env var mocking) and makes key
rotation explicit.

### `signState` / `verifyState`

**Before:**
```ts
signState(sid, ttlMs?)           // secret implicit (uses module key)
verifyState(state) → { sid } | null
```

**After:**
```ts
signState(id, secret, ttlMs?)   // secret explicit
verifyState(state, secret) → { id } | null
```

The return shape changes from `{ sid }` to `{ id }` — update all destructuring.

### `requireTier`

**Before (Hono-coupled):**
```ts
const deny = requireTier(c, user, "pro");
if (deny) return deny; // Returns a Hono Response
```

**After (framework-agnostic):**
```ts
if (!requireTier(user, "pro")) {
  return c.json({ error: "upgrade required", upgrade_url: "/billing/checkout" }, 403);
}
```

The check is now a plain boolean. Callers produce their own error responses.

### `bearerMiddleware` (auth.ts → middleware/index.ts)

**Before:**
```ts
// Middleware called getUserByToken internally — DB was hardcoded
app.use("/api/*", authMiddleware);
```

**After:**
```ts
import { bearerMiddleware } from "@ashlr/auth/middleware";
app.use("/api/*", bearerMiddleware(masterKey, (tok) => db.getUserByToken(tok)));
```

The `lookupUser` function is now injected. This eliminates the direct DB
dependency from the auth package and makes the middleware testable in isolation.

---

## Migrating ashlrcode (oauth.ts)

### `authorizeOAuth`

**Before:**
```ts
import { authorizeOAuth } from "./mcp/oauth.ts";
const token = await authorizeOAuth(serverId, config);
// cacheDir resolved internally from getConfigDir()
```

**After:**
```ts
import { authorizeOAuth } from "@ashlr/auth/oauth";
const token = await authorizeOAuth(cacheDir, serverId, config);
// cacheDir is explicit — call getConfigDir() at the call site
```

### `loadCachedToken` / `revokeToken`

**Before:**
```ts
loadCachedToken(serverId)   // cacheDir implicit
revokeToken(serverId)       // named "revoke" but is local-only
```

**After:**
```ts
loadCachedToken(cacheDir, serverId)
clearCachedToken(cacheDir, serverId)  // renamed — local delete only, no server revoke
```

### Browser-open side effect

The original `authorizeOAuth` always spawned a browser process. Supply
`config.onOpenUrl` to override:

```ts
const token = await authorizeOAuth(cacheDir, serverId, {
  ...config,
  onOpenUrl: (url) => console.log("Visit:", url), // for headless/test environments
});
```

---

## Migrating webfetch (dashboard/src/lib/auth.ts)

Use `nextSessionMiddleware` — it produces `NextResponse.next()` / `NextResponse.redirect()`
so Next.js middleware continuation semantics work correctly.  The resolved user is
forwarded as a request header (`x-ashlr-user` by default) for downstream Server
Components to read via `headers()`.

**Before:**
```ts
// Ad-hoc session middleware wired to a specific cookie/header scheme
```

**After (`middleware.ts` in the Next.js app root):**
```ts
import { NextResponse } from "next/server";
import { nextSessionMiddleware } from "@ashlr/auth/middleware";
import { resolveSession } from "@/lib/session";

export default nextSessionMiddleware({
  NextResponse,                                 // pass in — keeps @ashlr/auth next-free
  workerFn:    (id) => resolveSession(id),      // your KV/DB lookup
  publicPaths: ["/login", "/api/webhooks"],
  loginPath:   "/login",
  userHeader:  "x-ashlr-user",
});

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
```

**Reading the user in a Server Component:**
```ts
import { headers } from "next/headers";

export default async function DashboardPage() {
  const raw = headers().get("x-ashlr-user");
  const user = raw ? JSON.parse(raw) : null;
  // ...
}
```

> **Why `nextSessionMiddleware` instead of `sessionMiddleware`?**
>
> `sessionMiddleware` returns a generic `new Response(null, {status:200})` for
> authenticated requests.  Next.js middleware needs `NextResponse.next()` to
> continue the request pipeline — returning a plain 200 Response blanks protected
> pages.  `nextSessionMiddleware` solves this by accepting `NextResponse` as a
> parameter and using its `.next()` / `.redirect()` factory methods.

---

## KEY ROTATION — read before rotating ASHLR_MASTER_KEY

**Rotating the master key makes ALL existing AES-256-GCM envelopes permanently
unrecoverable.** The auth tag binds plaintext to the key — there is no migration
path once the old key is gone.

### Safe rotation procedure

1. Generate the new key:
   ```
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   ```

2. **While the old key is still deployed**, run a re-encryption pass over every
   stored envelope in your database:
   ```ts
   const newEnvelope = encrypt(decrypt(oldEnvelope, OLD_KEY), NEW_KEY);
   ```

3. Deploy the new key (`ASHLR_MASTER_KEY=<new>`) only after the re-encryption
   pass is complete and verified.

4. Retire the old key.

If you skip step 2, all stored encrypted tokens (GitHub OAuth access tokens,
API keys, etc.) become garbage. Users will need to re-authenticate.

---

## Changelog

### 0.1.0 (initial release)
- Tier 1: `encrypt`, `decrypt`, `signState`, `verifyState`, `requireTier`, `loadMasterKeyFromEnv`
- Tier 2: `authorizeWithPKCE`, `exchangeCodeForToken`, `cacheToken`, `loadCachedToken`,
  `clearCachedToken`, `refreshToken`, `refreshTokenIfNeeded`, `generatePKCE`, `authorizeOAuth`
- Tier 3: `bearerMiddleware` (Hono), `sessionMiddleware` (Next.js)
