/**
 * @ashlr/config — public barrel.
 *
 * Consumers should prefer subpath imports for tree-shaking:
 *   @ashlr/config/loader   — loadConfig, toolConfigPath
 *   @ashlr/config/secrets  — resolveSecret, revealFromPhantom, phantomInstalled
 *   @ashlr/config/env      — loadDotenv, parseDotenv, expandEnvPrefix
 *   @ashlr/config/write    — writeConfigAtomic
 *
 * The root barrel re-exports everything for convenience.
 */

export * from './types.ts';
export * from './loader/index.ts';
export * from './secrets/index.ts';
export * from './env/index.ts';
export * from './write/index.ts';
