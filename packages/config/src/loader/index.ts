/**
 * loader/index.ts — layered config loader.
 *
 * loadConfig({ paths, schema?, envPrefix?, dotenvPaths? }):
 *   Loads and deep-merges config from an ordered list of files (lowest
 *   precedence first). Supports .json and .toml. Missing files are silently
 *   skipped. Optional env-prefix expansion and .env file loading are applied
 *   as the highest-precedence layer. An optional schema validator/transformer
 *   is run on the final merged object.
 *
 * Precedence (lowest → highest):
 *   1. files[0]       (e.g. package default / built-in config)
 *   2. files[1]       (e.g. ~/.<tool>/config.json user config)
 *   3. files[2] …     (e.g. project-local config)
 *   4. env vars       (expandEnvPrefix, if envPrefix provided)
 *
 * Never throws on missing files or parse errors — bad files are skipped with
 * a console.warn. Throws only when `schema` explicitly throws (validation
 * errors are the caller's responsibility to handle).
 *
 * Convention: ~/.<tool>/config.json is the standard path for per-user config.
 * Use `toolConfigPath(toolName)` to compute it.
 */

import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { extname } from 'node:path';
import { parse as parseToml } from 'smol-toml';
import type { JsonObject, LoadConfigOptions } from '../types.ts';
import { loadDotenv, expandEnvPrefix } from '../env/index.ts';

/**
 * Returns the conventional per-user config path for a tool:
 * `~/.<toolName>/config.json`.
 *
 * @example
 * toolConfigPath('ashlr')  // → /Users/you/.ashlr/config.json
 * toolConfigPath('myapp')  // → /Users/you/.myapp/config.json
 */
export function toolConfigPath(toolName: string): string {
  return join(homedir(), `.${toolName}`, 'config.json');
}

function isPlainObject(value: unknown): value is JsonObject {
  if (value === null || typeof value !== 'object') return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * Recursively merge `override` on top of `base`.
 * - Plain objects are merged recursively.
 * - Arrays and all other values from `override` replace the corresponding
 *   value in `base` entirely (no array concat).
 */
function deepMerge(base: JsonObject, override: JsonObject): JsonObject {
  const result: JsonObject = { ...base };
  for (const [key, val] of Object.entries(override)) {
    // Only config data participates in a merge, never inherited properties.
    const existing = Object.hasOwn(result, key) ? result[key] : undefined;
    let value = val;
    if (isPlainObject(val) && isPlainObject(existing)) {
      value = deepMerge(existing, val);
    }
    // Defining an own property preserves JSON keys such as __proto__ without
    // invoking Object.prototype setters or changing the result's prototype.
    Object.defineProperty(result, key, {
      value,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  return result;
}

/**
 * Parse a single config file. Returns `null` when the file is missing or
 * unparseable (with a console.warn for parse errors).
 */
function parseFile(path: string): JsonObject | null {
  if (!existsSync(path)) return null;

  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return null; // unreadable — skip silently
  }

  const ext = extname(path).toLowerCase();
  try {
    if (ext === '.toml') {
      return parseToml(text) as JsonObject;
    }
    // Default: JSON (covers .json and extension-less files)
    return JSON.parse(text) as JsonObject;
  } catch (err) {
    console.warn(`[ashlr/config] Failed to parse ${path}: ${String(err)}`);
    return null;
  }
}

/**
 * Load and merge config from an ordered list of files + optional env layer.
 *
 * @example
 * ```ts
 * // Basic — load user config with env overrides
 * const cfg = loadConfig({
 *   paths: [toolConfigPath('ashlr')],
 *   envPrefix: 'ASHLR',
 * });
 *
 * // Layered — defaults → user → project-local → env
 * const cfg = loadConfig({
 *   paths: [
 *     '/usr/share/myapp/config.json',     // built-in defaults
 *     toolConfigPath('myapp'),             // user overrides
 *     '.myapp.json',                       // project-local
 *   ],
 *   envPrefix: 'MYAPP',
 *   dotenvPaths: ['.env', '.env.local'],
 *   schema: MySchema.parse,               // e.g. zod
 * });
 * ```
 */
export function loadConfig<T = JsonObject>(options: LoadConfigOptions<T>): T {
  // 1. Load .env files into process.env (env wins over .env files)
  if (options.dotenvPaths && options.dotenvPaths.length > 0) {
    loadDotenv(options.dotenvPaths);
  }

  // 2. Merge config files in order (lowest precedence first)
  let merged: JsonObject = {};
  for (const path of options.paths) {
    const parsed = parseFile(path);
    if (parsed !== null) {
      merged = deepMerge(merged, parsed);
    }
  }

  // 3. Merge env-prefix overrides as highest-precedence layer
  if (options.envPrefix) {
    const envOverrides = expandEnvPrefix(options.envPrefix);
    merged = deepMerge(merged, envOverrides);
  }

  // 4. Validate / transform with optional schema
  if (options.schema) {
    return options.schema(merged);
  }

  return merged as T;
}
