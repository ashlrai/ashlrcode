# @ashlr/config — Migration Guide

How each tool in the ashlr ecosystem adopts `@ashlr/config` and moves secrets
out of plaintext storage.

---

## Why migrate?

**ashlrcode today** stores tokens (ANTHROPIC_API_KEY, etc.) in plaintext in
`~/.ashlrcode/config.json`. Anyone who reads that file — a malicious package,
a misconfigured backup, a carelessly-shared dotfile — gets the key.

`@ashlr/config` + phantom solves this in two steps:

1. `phantom init` rewrites `.env` real values into worthless opaque tokens.
   The real values live in the phantom vault (encrypted on disk), not in any
   config file.
2. `resolveSecret('ANTHROPIC_API_KEY')` checks the vault first, then falls back
   to `process.env`. Code that called `process.env.ANTHROPIC_API_KEY` directly
   now never sees the worthless token — it gets the real value from the vault,
   or `undefined` when the key truly isn't set.

---

## 1. ashlr-hub

**Current state:** `src/core/config.ts` implements `loadConfig()` and
`saveConfig()` directly; `src/core/integrations/secrets.ts` has its own
`revealSecret` + `resolveProviderKey`.

**Migration steps:**

```ts
// Before
import { loadConfig } from './core/config.js';
import { resolveProviderKey } from './core/integrations/secrets.js';

// After
import { loadConfig, toolConfigPath } from '@ashlr/config/loader';
import { resolveSecret } from '@ashlr/config/secrets';

// loadConfig now accepts paths + envPrefix; wire up the existing ~/.ashlr path:
const cfg = loadConfig({
  paths: [toolConfigPath('ashlr')],
  envPrefix: 'ASHLR',
  schema: (raw) => mergeWithDefaults(raw),   // keep existing defaultConfig() logic
});

// resolveProviderKey(envKey, cfg) → resolveSecret(envKey, { phantom: cfg.phantom?.enabled !== false })
const key = resolveSecret('ANTHROPIC_API_KEY');
```

`writeConfigAtomic` replaces the current `writeFileSync` in `saveConfig` —
swap the body of `saveConfig` to call it and you get crash-safe writes for free.

**Phantom adoption:** run `phantom init` in the hub repo. The hub's
`cfg.phantom.enabled` flag maps to `resolveSecret`'s `phantom` option;
no behaviour change when phantom is disabled.

---

## 2. ashlr-plugin

**Current state:** reads tokens from env vars directly in plugin bootstrap code.

**Migration steps:**

```ts
// Before
const token = process.env.ANTHROPIC_API_KEY;

// After
import { resolveSecret } from '@ashlr/config';
const token = resolveSecret('ANTHROPIC_API_KEY');
// phantom: true by default — falls through to process.env when phantom absent
```

For config loading (plugin settings JSON):

```ts
import { loadConfig, toolConfigPath } from '@ashlr/config';

const cfg = loadConfig({
  paths: [
    toolConfigPath('ashlr'),                  // shared ~/.ashlr/config.json
    '.ashlrcode/settings.json',               // project override
  ],
  envPrefix: 'ASHLR',
});
```

---

## 3. ashlrcode

**Current state:** caches tokens in `~/.ashlrcode/config.json` (plaintext) and
reads them back via a bespoke file-based cache.

**Migration steps:**

1. Replace the token-cache write with `writeConfigAtomic`:

```ts
// Before (simplified)
import { writeFileSync } from 'node:fs';
writeFileSync(configPath, JSON.stringify({ token: apiKey }));

// After
import { writeConfigAtomic } from '@ashlr/config/write';
// Store only non-secret metadata here; secrets live in phantom
writeConfigAtomic(configPath, { lastUsed: new Date().toISOString() });
```

2. Replace the token-read with `resolveSecret`:

```ts
// Before
const token = JSON.parse(readFileSync(configPath)).token;

// After
import { resolveSecret } from '@ashlr/config/secrets';
const token = resolveSecret('ASHLRCODE_TOKEN');
// Secret stored via: phantom add ASHLRCODE_TOKEN
```

3. Run `phantom init` in the ashlrcode working tree to move existing `.env`
   secrets into the vault, then delete the token field from config.json.

**Result:** `~/.ashlrcode/config.json` no longer contains any secret values.

---

## 4. stack

**Current state:** `.stack.toml` already has `secrets = [...]` slots. Secret
*values* are meant to live in phantom, but the stack CLI currently reads some
directly from env.

**Migration steps:**

```ts
// In stack's service provisioning:
import { resolveSecret } from '@ashlr/config/secrets';

// For each service.secrets entry:
const value = resolveSecret(secretName);  // vault-first, env fallback
```

For loading `.stack.toml` + `.stack.local.toml` via `@ashlr/config`:

```ts
import { loadConfig } from '@ashlr/config/loader';

const cfg = loadConfig({
  paths: ['.stack.toml', '.stack.local.toml'],
  // No envPrefix needed — stack uses explicit secret slots, not env expansion
});
```

Stack's existing `smol-toml` dependency is shared — `@ashlr/config` uses the
same library, so no duplication in the final bundle.

---

## Phantom adoption checklist

For any tool in the ecosystem:

- [ ] `npm install -g @ashlr/phantom` (or `brew install ashlrai/ashlr/phantom`)
- [ ] `phantom init` in the repo — rewrites `.env` tokens to opaque refs
- [ ] Replace `process.env[KEY]` reads with `resolveSecret(KEY)`
- [ ] Replace ad-hoc config file writes with `writeConfigAtomic`
- [ ] Remove plaintext secret values from any committed or user config files
- [ ] Add `.env` to `.gitignore` if not already present

The phantom proxy (`phantom exec <cmd>`) handles CLI subprocesses automatically;
`resolveSecret` handles in-process API calls. Together they close both paths.
