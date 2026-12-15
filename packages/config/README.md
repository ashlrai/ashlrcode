# @ashlr/config

Layered config loading + phantom-vault-first secret resolution for the ashlr toolchain.

## Install

```sh
bun add @ashlr/config
# or
npm install @ashlr/config
```

## API

### `loadConfig(options)`

Loads and deep-merges config from an ordered list of `.json`/`.toml` files
(lowest precedence first), then applies env-prefix overrides as the highest
layer. Returns the merged object, optionally validated/transformed by a schema.

```ts
import { loadConfig, toolConfigPath } from '@ashlr/config/loader';

const cfg = loadConfig({
  paths: [
    toolConfigPath('myapp'),   // ~/.myapp/config.json — per-user
    '.myapp.json',             // project-local override
  ],
  envPrefix: 'MYAPP',          // MYAPP_LOG_LEVEL → { log: { level } }
  dotenvPaths: ['.env'],
  schema: MySchema.parse,      // optional — zod, arktype, hand-written guard…
});
```

Precedence (lowest → highest): files[0] → files[1] → … → env vars.
Missing files are skipped silently. Bad JSON/TOML files emit a `console.warn`
and are skipped (never throw).

### `resolveSecret(envKey, options?)`

Phantom-vault-first secret resolution. Checks the phantom vault first, then
falls back to `process.env`. Never throws; never logs the value; resolves
on-demand (no caching so rotated secrets are always current).

```ts
import { resolveSecret } from '@ashlr/config/secrets';

const key = resolveSecret('ANTHROPIC_API_KEY');
// → string | undefined

// Skip phantom in CI where real env vars are already injected:
const key = resolveSecret('ANTHROPIC_API_KEY', { phantom: false });
```

### `writeConfigAtomic(path, obj)`

Write `obj` to `path` via tmp-file + rename (crash-safe on all POSIX systems).
Supports `.json` (pretty-printed) and `.toml` output. Creates directories as
needed. Never throws — returns `{ ok: true }` or `{ ok: false, error }`.

```ts
import { writeConfigAtomic } from '@ashlr/config/write';

const result = writeConfigAtomic('~/.myapp/config.json', { model: 'sonnet' });
if (!result.ok) console.error(result.error);
```

### `loadDotenv(paths)` / `parseDotenv(text)` / `expandEnvPrefix(prefix)`

```ts
import { loadDotenv, expandEnvPrefix } from '@ashlr/config/env';

loadDotenv(['.env', '.env.local']);          // injects into process.env
expandEnvPrefix('ASHLR', process.env);       // → nested object
```

### `toolConfigPath(toolName)`

Returns `~/.<toolName>/config.json`.

## Subpath imports

Prefer subpath imports for tree-shaking:

```ts
import { loadConfig }        from '@ashlr/config/loader';
import { resolveSecret }     from '@ashlr/config/secrets';
import { loadDotenv }        from '@ashlr/config/env';
import { writeConfigAtomic } from '@ashlr/config/write';
```

## Migration

See [MIGRATION.md](./MIGRATION.md) for how hub, plugin, ashlrcode, and stack
adopt this package and move secrets out of plaintext storage.
