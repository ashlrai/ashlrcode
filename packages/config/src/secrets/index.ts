/**
 * secrets/index.ts — phantom-vault-first secret resolution.
 *
 * SAFETY CONTRACT (mirrors ashlr-hub integrations/secrets.ts):
 *   - Never throws. Returns undefined when neither source has a value.
 *   - Never logs the resolved value.
 *   - Resolves on-demand only — no caching — so rotated secrets are always
 *     current and the plaintext is not held in memory any longer than needed.
 *
 * THE PHANTOM MODEL:
 *   `phantom init` rewrites .env real secrets into worthless opaque tokens.
 *   A local proxy swaps the real value in at the network layer for subprocesses
 *   under `phantom exec`. For in-process code that genuinely needs the plaintext
 *   (e.g. making an API call from the same Node/Bun process), we `phantom reveal`
 *   the single key. This module is the deliberate, narrow place to do that.
 *
 * ADOPTION RECOMMENDATION:
 *   Any tool that currently reads `process.env[KEY]` directly and stores the
 *   value in a config file or in-memory cache should migrate to `resolveSecret`
 *   so that phantom-managed keys are never exposed in plaintext on disk.
 */

import { spawnSync } from 'node:child_process';
import type { ResolveSecretOptions } from '../types.ts';

const PHANTOM_BIN = 'phantom';
const DEFAULT_TIMEOUT_MS = 5_000;

/**
 * Check whether the `phantom` binary is on PATH. Result is memoised for the
 * process lifetime — the binary doesn't appear/disappear mid-run and the check
 * is a side-effect-free `--version` probe.
 */
let _phantomInstalled: boolean | undefined;
export function phantomInstalled(): boolean {
  if (_phantomInstalled !== undefined) return _phantomInstalled;
  try {
    const res = spawnSync(PHANTOM_BIN, ['--version'], {
      encoding: 'utf8',
      timeout: 2_000,
      stdio: 'ignore',
      env: { ...process.env, PHANTOM_NO_UPDATE_CHECK: '1' },
    });
    _phantomInstalled = res.status === 0 && !res.error;
  } catch {
    _phantomInstalled = false;
  }
  return _phantomInstalled;
}

/** Reset the phantom-installed memo (test helper only). */
export function _resetPhantomInstalledCache(): void {
  _phantomInstalled = undefined;
}

/**
 * Reveal a single secret from the phantom vault.
 *
 * Uses `phantom reveal <name> --yes --quiet` so it never blocks on confirmation
 * prompts. Returns `null` when phantom can't provide the value (not installed,
 * key not in vault, non-zero exit, empty stdout). Never throws; never logs the
 * value.
 */
export function revealFromPhantom(name: string, timeoutMs = DEFAULT_TIMEOUT_MS): string | null {
  try {
    const res = spawnSync(PHANTOM_BIN, ['reveal', name, '--yes', '--quiet'], {
      encoding: 'utf8',
      timeout: timeoutMs,
      stdio: ['ignore', 'pipe', 'ignore'],
      env: { ...process.env, PHANTOM_NO_UPDATE_CHECK: '1' },
    });
    if (res.status !== 0 || res.error) return null;
    const value = (res.stdout ?? '').trim();
    return value.length > 0 ? value : null;
  } catch {
    return null;
  }
}

/**
 * Resolve a secret by its env-var name.
 *
 * Resolution order (highest to lowest):
 *   1. phantom vault  — when phantom is installed AND `options.phantom !== false`
 *   2. process.env    — standard environment variable
 *
 * Returns `undefined` when neither source has a non-empty value.
 *
 * @example
 * ```ts
 * const key = resolveSecret('ANTHROPIC_API_KEY');
 * // or, to skip phantom entirely in CI:
 * const key = resolveSecret('ANTHROPIC_API_KEY', { phantom: false });
 * ```
 */
export function resolveSecret(
  envKey: string,
  options: ResolveSecretOptions = {},
): string | undefined {
  if (!envKey) return undefined;

  const usePhantom = options.phantom !== false;

  if (usePhantom && phantomInstalled()) {
    const fromVault = revealFromPhantom(envKey, options.timeoutMs);
    if (fromVault) return fromVault;
  }

  const fromEnv = process.env[envKey];
  return fromEnv && fromEnv.trim().length > 0 ? fromEnv : undefined;
}
