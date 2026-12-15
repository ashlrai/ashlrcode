/**
 * @ashlr/auth — Tier 2: OAuth 2.0 PKCE flow + token cache
 *
 * Extracted and generalized from ashlrcode src/mcp/oauth.ts.
 * Key changes vs the original:
 *   - No dependency on ashlrcode's getConfigDir() — callers supply cacheDir.
 *   - authorizeOAuth split into composable primitives: authorizeWithPKCE,
 *     exchangeCodeForToken, cacheToken, loadCachedToken, refreshTokenIfNeeded.
 *   - Browser-open side-effect extracted to an optional onOpenUrl callback so
 *     server-side and test callers can suppress or override it.
 *   - revokeToken renamed clearCachedToken to clarify it is local-only.
 */

import { createServer } from "http";
import { createHash, randomBytes } from "crypto";
import { existsSync } from "fs";
import { mkdir, readFile, unlink, writeFile } from "fs/promises";
import { join } from "path";

// ── Types ─────────────────────────────────────────────────────────────────────

export interface OAuthConfig {
  authorizationUrl: string;
  tokenUrl: string;
  clientId: string;
  clientSecret?: string;
  scopes: string[];
  /** Localhost port for the redirect listener. Default: 8742. */
  redirectPort?: number;
  /** Called with the browser URL instead of spawning a process. Optional. */
  onOpenUrl?: (url: string) => void | Promise<void>;
}

export interface TokenSet {
  accessToken: string;
  refreshToken?: string;
  /** Unix timestamp in milliseconds. */
  expiresAt: number;
  tokenType: string;
  scope?: string;
}

// ── Token cache ───────────────────────────────────────────────────────────────

function tokenCachePath(cacheDir: string, serverId: string): string {
  // Keep existing safe cache names verbatim; never interpret an ID as a path.
  // Windows also treats ':' as a drive/alternate-stream namespace separator.
  if (typeof serverId !== "string" || serverId.length === 0 ||
    /[/\\\0]/.test(serverId) || (process.platform === "win32" && serverId.includes(":"))) {
    throw new Error("OAuth serverId must be a non-empty cache filename without path separators, NUL, or Windows colon namespaces");
  }
  return join(cacheDir, "mcp-tokens", `${serverId}.json`);
}

function isTokenSet(value: unknown): value is TokenSet {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const token = value as Record<string, unknown>;
  return (
    typeof token.accessToken === "string" && token.accessToken.length > 0 &&
    typeof token.expiresAt === "number" && Number.isFinite(token.expiresAt) &&
    typeof token.tokenType === "string" && token.tokenType.length > 0 &&
    (token.refreshToken === undefined ||
      (typeof token.refreshToken === "string" && token.refreshToken.length > 0)) &&
    (token.scope === undefined || typeof token.scope === "string")
  );
}

/**
 * Persist a TokenSet to disk under `cacheDir/mcp-tokens/<serverId>.json`.
 * File mode 0o600 — readable only by the current user.
 */
export async function cacheToken(
  cacheDir: string,
  serverId: string,
  token: TokenSet,
): Promise<void> {
  const path = tokenCachePath(cacheDir, serverId);
  const dir = join(cacheDir, "mcp-tokens");
  await mkdir(dir, { recursive: true });
  await writeFile(path, JSON.stringify(token, null, 2), {
    encoding: "utf-8",
    mode: 0o600,
  });
}

/**
 * Load a cached TokenSet. Returns `null` when:
 *   - No cache file exists.
 *   - Token is expired AND has no refresh token (can't recover).
 *   - File is unparseable or does not contain a valid TokenSet.
 *
 * A token within 60 s of expiry is considered expired for safety margin.
 */
export async function loadCachedToken(
  cacheDir: string,
  serverId: string,
): Promise<TokenSet | null> {
  const path = tokenCachePath(cacheDir, serverId);
  if (!existsSync(path)) return null;
  try {
    const raw = await readFile(path, "utf-8");
    // JSON syntax alone does not establish credential or expiry validity.
    const token: unknown = JSON.parse(raw);
    if (!isTokenSet(token)) return null;
    if (Date.now() >= token.expiresAt - 60_000) {
      if (token.refreshToken) return token; // Caller can still refresh
      return null;
    }
    return token;
  } catch {
    return null;
  }
}

/**
 * Delete the local token cache for a server. Does NOT call the provider's
 * revocation endpoint — callers that need server-side revocation must do that
 * separately before or after calling this.
 */
export async function clearCachedToken(cacheDir: string, serverId: string): Promise<void> {
  const path = tokenCachePath(cacheDir, serverId);
  if (existsSync(path)) await unlink(path);
}

// ── Token refresh ─────────────────────────────────────────────────────────────

/**
 * POST a refresh_token grant to the token endpoint.
 * Throws if the provider returns a non-2xx status.
 */
export async function refreshToken(config: OAuthConfig, refreshTokenStr: string): Promise<TokenSet> {
  const response = await fetch(config.tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshTokenStr,
      client_id: config.clientId,
      ...(config.clientSecret ? { client_secret: config.clientSecret } : {}),
    }),
  });
  if (!response.ok) {
    throw new Error(`Token refresh failed: ${response.status} ${response.statusText}`);
  }
  const data = (await response.json()) as Record<string, unknown>;
  return parseTokenResponse(data, refreshTokenStr);
}

/**
 * If the cached token is expired (or within 60 s), attempt a refresh.
 * Returns a fresh TokenSet on success; throws if refresh fails or token absent.
 * Persists the refreshed token to `cacheDir` automatically.
 */
export async function refreshTokenIfNeeded(
  cacheDir: string,
  serverId: string,
  config: OAuthConfig,
): Promise<TokenSet> {
  const cached = await loadCachedToken(cacheDir, serverId);
  if (!cached) throw new Error(`No cached token for ${serverId}`);
  if (cached.expiresAt && Date.now() < cached.expiresAt - 60_000) return cached;
  if (!cached.refreshToken) throw new Error(`Token for ${serverId} is expired and has no refresh token`);
  const refreshed = await refreshToken(config, cached.refreshToken);
  await cacheToken(cacheDir, serverId, refreshed);
  return refreshed;
}

// ── PKCE helpers ──────────────────────────────────────────────────────────────

/** Generate a PKCE (S256) code_verifier + code_challenge pair. */
export function generatePKCE(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

/**
 * Build the authorization URL for an OAuth 2.0 PKCE flow.
 * Returns `{ url, verifier, state }` — callers must store `verifier` and
 * `state` to validate the callback.
 */
export function authorizeWithPKCE(
  config: OAuthConfig,
  redirectUri: string,
): { url: string; verifier: string; state: string } {
  const { verifier, challenge } = generatePKCE();
  const state = randomBytes(16).toString("hex");
  const params = new URLSearchParams({
    response_type: "code",
    client_id: config.clientId,
    redirect_uri: redirectUri,
    scope: config.scopes.join(" "),
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  return { url: `${config.authorizationUrl}?${params}`, verifier, state };
}

// ── Code exchange ─────────────────────────────────────────────────────────────

/**
 * Exchange an authorization code for tokens (RFC 7636 code_verifier included).
 * Throws if the token endpoint returns a non-2xx status.
 */
export async function exchangeCodeForToken(
  config: OAuthConfig,
  code: string,
  verifier: string,
  redirectUri: string,
): Promise<TokenSet> {
  const response = await fetch(config.tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      client_id: config.clientId,
      ...(config.clientSecret ? { client_secret: config.clientSecret } : {}),
      code_verifier: verifier,
    }),
  });
  if (!response.ok) {
    throw new Error(`Token exchange failed: ${response.status} ${response.statusText}`);
  }
  const data = (await response.json()) as Record<string, unknown>;
  return parseTokenResponse(data);
}

// ── Full convenience flow ─────────────────────────────────────────────────────

/**
 * Complete OAuth 2.0 PKCE flow: cache-check → refresh → browser authorization.
 *
 * 1. Returns immediately if a valid cached token exists.
 * 2. Attempts a refresh if the cached token is expired but has a refresh token.
 * 3. Opens a localhost redirect listener, calls `config.onOpenUrl` (or spawns
 *    the platform browser command), and waits up to 120 s for the callback.
 *
 * Persists the final token to `cacheDir`.
 */
export async function authorizeOAuth(
  cacheDir: string,
  serverId: string,
  config: OAuthConfig,
): Promise<TokenSet> {
  // 1. Valid cache hit
  const cached = await loadCachedToken(cacheDir, serverId);
  if (cached && Date.now() < cached.expiresAt - 60_000) return cached;

  // 2. Refresh
  if (cached?.refreshToken) {
    try {
      const refreshed = await refreshToken(config, cached.refreshToken);
      await cacheToken(cacheDir, serverId, refreshed);
      return refreshed;
    } catch {
      // Fall through to full flow
    }
  }

  // 3. Full PKCE flow
  const port = config.redirectPort ?? 8742;
  const redirectUri = `http://localhost:${port}/callback`;
  const { url: authUrl, verifier, state } = authorizeWithPKCE(config, redirectUri);

  if (config.onOpenUrl) {
    await config.onOpenUrl(authUrl);
  } else {
    const openCmd =
      process.platform === "darwin" ? "open" : process.platform === "win32" ? "start" : "xdg-open";
    Bun.spawn([openCmd, authUrl], { stdout: "pipe", stderr: "pipe" });
    console.log(`\n  Opening browser for authorization...`);
    console.log(`  If browser does not open, visit: ${authUrl}\n`);
  }

  const code = await listenForCode(port, state);
  const token = await exchangeCodeForToken(config, code, verifier, redirectUri);
  await cacheToken(cacheDir, serverId, token);
  return token;
}

// ── Internal helpers ──────────────────────────────────────────────────────────

function parseTokenResponse(data: Record<string, unknown>, fallbackRefreshToken?: string): TokenSet {
  return {
    accessToken: data["access_token"] as string,
    refreshToken: (data["refresh_token"] as string | undefined) ?? fallbackRefreshToken,
    expiresAt: Date.now() + ((data["expires_in"] as number | undefined) ?? 3600) * 1000,
    tokenType: (data["token_type"] as string | undefined) ?? "Bearer",
    scope: data["scope"] as string | undefined,
  };
}

function listenForCode(port: number, expectedState: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      server.close();
      reject(new Error("OAuth timeout — no callback received within 120 s"));
    }, 120_000);

    const server = createServer((req, res) => {
      const url = new URL(req.url!, `http://localhost:${port}`);
      if (url.pathname !== "/callback") {
        res.writeHead(404);
        res.end();
        return;
      }
      const returnedState = url.searchParams.get("state");
      const returnedCode = url.searchParams.get("code");
      const error = url.searchParams.get("error");

      if (error) {
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end("<h1>Authorization Failed</h1><p>You can close this window.</p>");
        clearTimeout(timeout);
        server.close();
        reject(new Error(`OAuth error: ${error}`));
        return;
      }
      if (returnedState !== expectedState || !returnedCode) {
        res.writeHead(400);
        res.end("Invalid state or missing code");
        clearTimeout(timeout);
        server.close();
        reject(new Error("Invalid OAuth state or missing code"));
        return;
      }
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end("<h1>Authorization Complete</h1><p>You can close this window and return to AshlrCode.</p>");
      clearTimeout(timeout);
      server.close();
      resolve(returnedCode);
    });

    server.listen(port);
  });
}
