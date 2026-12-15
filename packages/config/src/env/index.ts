/**
 * env/index.ts — .env file loading and env-prefix → object expansion helpers.
 *
 * loadDotenv:
 *   Parses one or more .env files and populates `process.env` for keys that are
 *   NOT already set. Standard dotenv semantics: the real environment always wins.
 *   Does not use any third-party dotenv library to keep the dependency surface
 *   minimal — the parser handles the common subset (quoted values, inline
 *   comments, blank lines, export prefix).
 *
 * expandEnvPrefix:
 *   Given a prefix (e.g. "ASHLR") and the current process.env, returns a nested
 *   object built from matching variables. ASHLR_LOG_LEVEL → { log: { level: V } }.
 *   Used by loadConfig to merge env overrides on top of file config.
 */

import { readFileSync, existsSync } from 'node:fs';
import type { JsonObject } from '../types.ts';

/**
 * Parse a single .env file text into a key→value map.
 * Handles:
 *   - `KEY=value`
 *   - `export KEY=value`
 *   - Single/double-quoted values (strips quotes, no escape sequences)
 *   - Inline comments after unquoted values (`KEY=val # comment`)
 *   - Blank lines and full-line comments (`# ...`)
 */
export function parseDotenv(text: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    // Strip optional `export ` prefix
    const stripped = line.startsWith('export ') ? line.slice(7).trimStart() : line;

    const eqIdx = stripped.indexOf('=');
    if (eqIdx < 1) continue; // no `=` or empty key

    const key = stripped.slice(0, eqIdx).trim();
    let raw = stripped.slice(eqIdx + 1); // everything after `=`

    // Quoted value — strip surrounding quotes (single or double)
    if ((raw.startsWith('"') && raw.endsWith('"')) ||
        (raw.startsWith("'") && raw.endsWith("'"))) {
      raw = raw.slice(1, -1);
    } else {
      // Unquoted — strip inline comment
      const commentIdx = raw.indexOf(' #');
      if (commentIdx !== -1) raw = raw.slice(0, commentIdx);
      raw = raw.trim();
    }

    if (key) result[key] = raw;
  }
  return result;
}

/**
 * Load one or more .env files into `process.env`. Missing files are silently
 * skipped. Existing env vars are NOT overridden (environment wins).
 *
 * @returns The set of keys that were actually injected (i.e. were absent before).
 */
export function loadDotenv(paths: string[]): Set<string> {
  const injected = new Set<string>();
  for (const p of paths) {
    if (!existsSync(p)) continue;
    let text: string;
    try {
      text = readFileSync(p, 'utf8');
    } catch {
      continue; // unreadable — skip silently
    }
    for (const [k, v] of Object.entries(parseDotenv(text))) {
      if (process.env[k] === undefined) {
        process.env[k] = v;
        injected.add(k);
      }
    }
  }
  return injected;
}

/**
 * Build a nested object from env vars that match `<PREFIX>_...`.
 *
 * Segment separator is `_`. Each segment becomes a nested key in the result
 * object, lower-cased. Examples (prefix = "ASHLR"):
 *
 *   ASHLR_MODEL          → { model: "..." }
 *   ASHLR_LOG_LEVEL      → { log: { level: "..." } }
 *   ASHLR_BACKEND_URL    → { backend: { url: "..." } }
 *
 * Only variables with non-empty values are included.
 */
export function expandEnvPrefix(
  prefix: string,
  env: NodeJS.ProcessEnv = process.env,
): JsonObject {
  const result: JsonObject = {};
  const needle = prefix.toUpperCase() + '_';

  for (const [k, v] of Object.entries(env)) {
    if (!k.startsWith(needle) || !v) continue;
    const rest = k.slice(needle.length);
    if (!rest) continue;

    // Split on `_` and build nested path. Empty segments are collapsed.
    const segments = rest
      .split('_')
      .map((s) => s.toLowerCase())
      .filter(Boolean);

    if (segments.length === 0) continue;

    // Walk/create nested objects
    let cursor: JsonObject = result;
    for (let i = 0; i < segments.length - 1; i++) {
      const seg = segments[i]!;
      if (cursor[seg] === undefined || typeof cursor[seg] !== 'object' || cursor[seg] === null || Array.isArray(cursor[seg])) {
        cursor[seg] = {} as JsonObject;
      }
      cursor = cursor[seg] as JsonObject;
    }
    cursor[segments[segments.length - 1]!] = v;
  }

  return result;
}
