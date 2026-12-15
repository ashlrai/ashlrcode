/**
 * @ashlr/auth — Tier 3: Framework middleware
 *
 * bearerMiddleware  — Hono middleware that decrypts an AES-256-GCM bearer token,
 *                     looks up the user, and attaches it to the Hono context.
 *
 * sessionMiddleware — Next.js (Edge/Node) middleware factory that reads a session
 *                     cookie, resolves a user via a caller-supplied workerFn, and
 *                     attaches results to response headers for downstream use.
 *
 * Both pieces are intentionally minimal — they handle the auth handshake only.
 * Authorization (tier checks, admin gates) belongs in route handlers using
 * requireTier from @ashlr/auth/crypto.
 *
 * NOTE: Hono and Next are optional peer dependencies. The file compiles fine
 * without them — unused middleware just won't type-check if the peer is absent.
 */

// ── Hono bearer middleware ─────────────────────────────────────────────────────
//
// We define minimal ambient types for Hono's Context/Next/MiddlewareHandler so
// that this file compiles cleanly without hono installed.  If the caller has
// hono in their project the real types are compatible (same structural shape).

/** @internal Minimal structural stand-in for Hono's Context. */
interface HonoContext {
  req: {
    header(name: string): string | undefined;
  };
  json(data: unknown, status?: number): Response;
  set(key: string, value: never): void;
}

/** @internal Minimal structural stand-in for Hono's Next function. */
type HonoNext = () => Promise<void>;

/** @internal Minimal structural stand-in for Hono's MiddlewareHandler. */
type HonoMiddlewareHandler = (
  c: HonoContext,
  next: HonoNext,
) => Promise<Response | void>;

import { decrypt } from "../crypto/index.ts";

/**
 * Hono middleware: reads `Authorization: Bearer <envelope>`, decrypts the
 * envelope with `masterKey`, and calls `lookupUser` to resolve it to a typed
 * user object, which is stored via `c.set("user", user)`.
 *
 * Returns 401 on missing/malformed header or unknown token.
 * Any decrypt exception is swallowed and treated as 401 — never leaks key material.
 *
 * @param masterKey   32-byte Buffer used by {@link decrypt}.
 * @param lookupUser  Pure function: decrypted token string → user | null.
 *
 * @example
 *   app.use("/api/*", bearerMiddleware(masterKey, (tok) => db.getUserByToken(tok)));
 */
export function bearerMiddleware<TUser>(
  masterKey: Buffer,
  lookupUser: (token: string) => TUser | null | Promise<TUser | null>,
): HonoMiddlewareHandler {
  return async (c: HonoContext, next: HonoNext): Promise<Response | void> => {
    const header = c.req.header("Authorization");
    if (!header?.startsWith("Bearer ")) {
      return c.json({ error: "Missing or malformed Authorization header" }, 401);
    }
    const envelope = header.slice(7).trim();
    if (!envelope) {
      return c.json({ error: "Empty bearer token" }, 401);
    }
    let token: string;
    try {
      token = decrypt(envelope, masterKey);
    } catch {
      return c.json({ error: "Invalid or expired token" }, 401);
    }
    const user = await lookupUser(token);
    if (!user) {
      return c.json({ error: "Invalid or expired token" }, 401);
    }
    c.set("user", user as unknown as never);
    await next();
  };
}

// ── Next.js session middleware ────────────────────────────────────────────────

export interface SessionMiddlewareOptions<TUser> {
  /** Name of the session cookie. Default: "ashlr_session". */
  cookieName?: string;
  /**
   * Resolve a session cookie value to a user (or null).
   * Called on every request — keep it fast (use a KV edge cache).
   */
  workerFn: (sessionId: string) => TUser | null | Promise<TUser | null>;
  /** Header name where the serialized user is written. Default: "x-ashlr-user". */
  userHeader?: string;
  /** Path patterns that are exempted from auth (e.g. public pages). */
  publicPaths?: string[];
}

/**
 * Next.js middleware factory (compatible with the Edge Runtime).
 *
 * Usage in `middleware.ts`:
 *
 *   import { sessionMiddleware } from "@ashlr/auth/middleware";
 *   export default sessionMiddleware({ workerFn: resolveSession });
 *   export const config = { matcher: ["/api/:path*", "/dashboard/:path*"] };
 *
 * The resolved user is serialized to JSON and placed in the `x-ashlr-user`
 * response header (or the header named by `userHeader`). Downstream Server
 * Components / Route Handlers read it from `headers()`.
 *
 * Returns a 401 JSON response for missing/unresolvable sessions.
 * Public paths listed in `publicPaths` are passed through without auth.
 */
export function sessionMiddleware<TUser>(
  options: SessionMiddlewareOptions<TUser>,
): (req: Request) => Response | Promise<Response> {
  const {
    cookieName = "ashlr_session",
    workerFn,
    userHeader = "x-ashlr-user",
    publicPaths = [],
  } = options;

  return async (req: Request): Promise<Response> => {
    const url = new URL(req.url);

    // Pass through public paths
    if (publicPaths.some((p) => url.pathname.startsWith(p))) {
      return new Response(null, { status: 200 });
    }

    // Parse cookie header
    const cookieHeader = req.headers.get("cookie") ?? "";
    const sessionId = parseCookie(cookieHeader, cookieName);

    if (!sessionId) {
      return new Response(JSON.stringify({ error: "Not authenticated" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }

    let user: TUser | null;
    try {
      user = await workerFn(sessionId);
    } catch {
      return new Response(JSON.stringify({ error: "Session resolution failed" }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (!user) {
      return new Response(JSON.stringify({ error: "Invalid or expired session" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }

    // Attach serialized user for downstream consumption
    const responseHeaders = new Headers();
    responseHeaders.set(userHeader, JSON.stringify(user));
    return new Response(null, { status: 200, headers: responseHeaders });
  };
}

// ── Next.js-compatible session middleware ─────────────────────────────────────

/**
 * Minimal structural type that matches both the real `NextResponse` and a
 * test double.  We never import from `next/server` at the module level so the
 * package continues to build cleanly when `next` is not installed.
 */
export interface NextResponseLike {
  headers: Headers;
}

/**
 * A factory object that mirrors the static surface of `NextResponse` we need.
 * Pass the real `NextResponse` from `next/server` in production; pass a mock
 * in tests.
 *
 * @example
 *   import { NextResponse } from "next/server";
 *   nextSessionMiddleware({ ..., NextResponse });
 */
export interface NextResponseFactory {
  /** Produce a "continue" response, optionally rewriting request headers. */
  next(init?: { request?: { headers?: Headers } }): NextResponseLike;
  /** Produce a redirect response. */
  redirect(url: URL | string, init?: number | ResponseInit): NextResponseLike;
}

export interface NextSessionMiddlewareOptions<TUser> {
  /**
   * The `NextResponse` class from `next/server`.  Must be supplied so the
   * package avoids a hard compile-time dependency on Next.js.
   *
   * @example
   *   import { NextResponse } from "next/server";
   *   export default nextSessionMiddleware({ NextResponse, workerFn });
   */
  NextResponse: NextResponseFactory;
  /**
   * Resolve a session cookie value to a user (or null).
   * Called on every matched request — keep it fast (edge KV cache recommended).
   */
  workerFn: (sessionId: string) => TUser | null | Promise<TUser | null>;
  /** Name of the session cookie. Default: "ashlr_session". */
  cookieName?: string;
  /**
   * Path prefixes that bypass auth.
   * The login page itself should always be listed here.
   */
  publicPaths?: string[];
  /**
   * The path to redirect unauthenticated requests to.
   * Default: "/login".
   */
  loginPath?: string;
  /**
   * Dynamic alternative to `loginPath`. When supplied, called with the
   * incoming request and its return value is used as the redirect target.
   * Takes precedence over the static `loginPath` option.
   *
   * @example
   *   loginPathFn: (req) => `/login?next=${encodeURIComponent(new URL(req.url).pathname)}`
   */
  loginPathFn?: (req: Request) => string;
  /**
   * Request header name where the serialized user is forwarded.
   * Downstream Server Components read it via `headers()`.
   * Default: "x-ashlr-user".
   */
  userHeader?: string;
}

/**
 * Next.js middleware factory — returns a standard `(req) => NextResponse`
 * function compatible with Next.js Edge Middleware.
 *
 * Semantics:
 *   - Public path  → `NextResponse.next()`  (pass-through, no auth required)
 *   - Valid session → `NextResponse.next()` with the resolved user forwarded
 *                     in a request header for downstream Server Components
 *   - No/invalid session → `NextResponse.redirect(loginPath)`
 *
 * Because this function accepts `NextResponse` as a parameter instead of
 * importing it, `@ashlr/auth` itself never imports `next/server`.  The package
 * builds and tests cleanly without `next` installed.
 *
 * Usage in `middleware.ts`:
 * ```ts
 * import { NextResponse } from "next/server";
 * import { nextSessionMiddleware } from "@ashlr/auth/middleware";
 *
 * export default nextSessionMiddleware({
 *   NextResponse,
 *   workerFn:    (id) => resolveSession(id),
 *   publicPaths: ["/login", "/api/webhooks"],
 * });
 *
 * export const config = { matcher: ["/((?!_next/static|favicon.ico).*)"] };
 * ```
 */
export function nextSessionMiddleware<TUser>(
  options: NextSessionMiddlewareOptions<TUser>,
): (req: Request) => NextResponseLike | Promise<NextResponseLike> {
  const {
    NextResponse,
    workerFn,
    cookieName = "ashlr_session",
    publicPaths = [],
    loginPath = "/login",
    loginPathFn,
    userHeader = "x-ashlr-user",
  } = options;

  return async (req: Request): Promise<NextResponseLike> => {
    const url = new URL(req.url);

    // Public path — pass through without auth check
    if (publicPaths.some((p) => url.pathname.startsWith(p))) {
      return NextResponse.next();
    }

    // Parse session cookie
    const cookieHeader = req.headers.get("cookie") ?? "";
    const sessionId = parseCookie(cookieHeader, cookieName);

    if (!sessionId) {
      const target = loginPathFn ? loginPathFn(req) : loginPath;
      return NextResponse.redirect(new URL(target, req.url));
    }

    let user: TUser | null;
    try {
      user = await workerFn(sessionId);
    } catch {
      const target = loginPathFn ? loginPathFn(req) : loginPath;
      return NextResponse.redirect(new URL(target, req.url));
    }

    if (!user) {
      const target = loginPathFn ? loginPathFn(req) : loginPath;
      return NextResponse.redirect(new URL(target, req.url));
    }

    // Forward the resolved user as a request header for Server Components
    const forwardedHeaders = new Headers(req.headers);
    forwardedHeaders.set(userHeader, JSON.stringify(user));
    return NextResponse.next({ request: { headers: forwardedHeaders } });
  };
}

// ── Cookie parser (no dependencies) ──────────────────────────────────────────

function parseCookie(header: string, name: string): string | null {
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k?.trim() === name) return rest.join("=").trim() || null;
  }
  return null;
}
