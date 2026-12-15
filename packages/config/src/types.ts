/**
 * @ashlr/config — shared types.
 */

/** A JSON-serialisable plain object (recursive). */
export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

export type JsonObject = Record<string, JsonValue>;

/**
 * Options for `loadConfig`.
 *
 * @param paths   Ordered list of config file paths to layer, lowest precedence
 *                first. Supports `.json` and `.toml`. Missing files are silently
 *                skipped. Environment variables (loaded via `loadDotenv`) are
 *                always the HIGHEST precedence layer and are applied last.
 * @param schema  Optional validator. Receives the merged object and must return
 *                it (possibly cast/transformed) or throw. Use zod's `.parse`,
 *                a hand-written guard, etc.
 * @param envPrefix  When set, env vars matching `<PREFIX>_<KEY>` (upper-cased,
 *                   underscores for dots) are merged on top of file config.
 *                   Example: prefix "ASHLR" + env ASHLR_LOG_LEVEL → sets
 *                   config.log.level via dotted-path expansion.
 * @param dotenvPaths  .env files to load before merging env vars. Loaded in
 *                     order; later files do NOT override already-set env vars
 *                     (standard dotenv semantics — `process.env` wins).
 */
export interface LoadConfigOptions<T = JsonObject> {
  paths: string[];
  schema?: (raw: JsonObject) => T;
  envPrefix?: string;
  dotenvPaths?: string[];
}

/**
 * Options for `resolveSecret`.
 *
 * @param phantom  When `true` (default), attempt `phantom reveal` first before
 *                 falling back to `process.env`. Set to `false` to skip phantom
 *                 entirely (useful in environments where phantom is absent, e.g.
 *                 CI with real env vars already injected).
 * @param timeoutMs  Phantom reveal subprocess timeout. Default 5 000 ms.
 */
export interface ResolveSecretOptions {
  phantom?: boolean;
  timeoutMs?: number;
}
