/**
 * write/index.ts — atomic config file writer.
 *
 * writeConfigAtomic:
 *   Writes `obj` to `path` via a tmp-file + rename pattern, which is
 *   crash-safe on all POSIX systems (rename is atomic within a filesystem).
 *   The tmp file is written in the same directory as the target so that
 *   rename never crosses filesystem boundaries.
 *
 *   Supports .json and .toml output (inferred from `path` extension).
 *   Directories are created as needed (mkdirSync recursive).
 *
 * Never throws on permission errors — returns `{ ok: false, error }` instead,
 * consistent with the never-throw contract of this package.
 */

import { writeFileSync, renameSync, mkdirSync, unlinkSync, existsSync } from 'node:fs';
import { dirname, extname, join, basename } from 'node:path';
import { stringify as stringifyToml } from 'smol-toml';
import type { JsonObject } from '../types.ts';

export type WriteResult =
  | { ok: true }
  | { ok: false; error: unknown };

/**
 * Serialise `obj` to a string in the format implied by `path`'s extension.
 * `.toml` → TOML; anything else → pretty-printed JSON.
 */
function serialise(obj: JsonObject, path: string): string {
  const ext = extname(path).toLowerCase();
  if (ext === '.toml') {
    return stringifyToml(obj as Parameters<typeof stringifyToml>[0]);
  }
  return JSON.stringify(obj, null, 2) + '\n';
}

/**
 * Write `obj` to `path` atomically (tmp → rename).
 *
 * @param path   Absolute or relative destination path (.json or .toml).
 * @param obj    Plain JSON-serialisable object to write.
 * @returns      `{ ok: true }` on success; `{ ok: false, error }` on failure.
 */
export function writeConfigAtomic(path: string, obj: JsonObject): WriteResult {
  try {
    const dir = dirname(path);
    mkdirSync(dir, { recursive: true });

    const tmp = join(dir, `.${basename(path)}.tmp.${process.pid}`);
    const content = serialise(obj, path);

    writeFileSync(tmp, content, { encoding: 'utf8', mode: 0o600 });

    try {
      renameSync(tmp, path);
    } catch (renameErr) {
      // Clean up the tmp file if rename fails
      try { if (existsSync(tmp)) unlinkSync(tmp); } catch { /* ignore */ }
      throw renameErr;
    }

    return { ok: true };
  } catch (error) {
    return { ok: false, error };
  }
}
