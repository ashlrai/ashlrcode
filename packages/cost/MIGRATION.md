# Migration Guide — @ashlr/cost

This document shows how the two existing cost/pricing implementations collapse
onto `@ashlr/cost`.

---

## 1. ashlrcode — `src/providers/cost-tracker.ts`

### Before

```ts
// ashlrcode/src/providers/cost-tracker.ts
import { CostTracker } from "./cost-tracker.ts";

const tracker = new CostTracker();
tracker.budgetUSD = 5.0;
tracker.onBudgetWarning = (w) => console.warn(w.message);

tracker.record("anthropic", "claude-sonnet-4-6-20250514", {
  inputTokens: 1000,
  outputTokens: 500,
  reasoningTokens: 0,
});

console.log(tracker.totalCostUSD);
console.log(tracker.formatSummary());
```

### After

```ts
import { CostTracker } from "@ashlr/cost";

const tracker = new CostTracker();
tracker.budgetUSD = 5.0;
tracker.onBudgetAlert = (a) => console.warn(a.message); // renamed; onBudgetWarning still works via compat setter

tracker.record("anthropic", "claude-sonnet-4-6-20250514", {
  inputTokens: 1000,
  outputTokens: 500,
  // reasoningTokens optional — same as before
});

console.log(tracker.totalCostUSD);   // unchanged
console.log(tracker.formatSummary()); // unchanged
```

### What changed

| Old | New | Notes |
|-----|-----|-------|
| `onBudgetWarning` | `onBudgetAlert` | `onBudgetWarning` still works via a deprecated setter |
| `BudgetWarning` type | `BudgetAlert` type | adds `totalCostUSD` and `budgetUSD` fields |
| `TokenUsageTotals` | `TokenUsage` | fields identical; `reasoningTokens` now optional |
| `ProviderCostEntry.usage` | `ProviderCostEntry.usage` | adds `cacheReadTokens`, `cacheWriteTokens` |
| `ProviderCostEntry.costUSD` | `ProviderCostEntry.cost.totalCostUSD` | richer `CostBreakdown` object |
| Internal `PRICING` constant | `PRICING_TABLE` (exported) | same data, now publicly accessible |

Backward-compatible: `record()`, `totalCostUSD`, `getBreakdown()`, `formatSummary()`,
`isBudgetExceeded()`, `getBudgetPercent()`, `totalInputTokens`, `totalOutputTokens`,
`totalReasoningTokens` all have identical signatures.

---

## 2. ashlr-plugin — `servers/_pricing.ts`

### Before

```ts
// ashlr-plugin/servers/_pricing.ts (or any importer)
import {
  costFor,
  costForLLM,
  pricing,
  pricingModel,
  PRICING_TABLE,
  DEFAULT_PRICING_MODEL,
  ModelPrice,
  getActiveSummarizerModel,
  costForSummarizer,
} from "./_pricing.ts";

const p = pricing("sonnet-4.6");          // { inUsd, outUsd }
const cost = costFor(50_000);             // input-rate cost
```

### After

```ts
import {
  costFor,
  costForLLM,
  pricing,
  pricingModel,
  PRICING_TABLE,
  DEFAULT_PRICING_MODEL,
} from "@ashlr/cost";

// pricing() returns ModelPrice with renamed fields:
const p = pricing("sonnet-4.6");          // { inputPerMillion, outputPerMillion }
const cost = costFor(50_000);             // unchanged behaviour
```

### What changed

| Old | New | Notes |
|-----|-----|-------|
| `ModelPrice.inUsd` | `ModelPrice.inputPerMillion` | renamed for clarity |
| `ModelPrice.outUsd` | `ModelPrice.outputPerMillion` | renamed for clarity |
| `getActiveSummarizerModel()` | not included | plugin-internal env heuristic; keep in plugin or move to a future `@ashlr/plugin-utils` |
| `costForSummarizer()` | not included | depends on `getActiveSummarizerModel`; same migration path |

`costFor()`, `costForLLM()`, `pricingModel()`, `PRICING_TABLE`, `DEFAULT_PRICING_MODEL`
all have identical call signatures.

---

## 3. One-line install

```sh
bun add @ashlr/cost
```

Then replace the import paths:

```diff
- import { CostTracker } from "./providers/cost-tracker.ts";
+ import { CostTracker } from "@ashlr/cost";

- import { costFor, pricing } from "./_pricing.ts";
+ import { costFor, pricing } from "@ashlr/cost";
```

---

## 4. Provider pricing coverage

`@ashlr/cost` unifies both tables. Models available:

| Provider | Models |
|----------|--------|
| Anthropic | opus-4, opus-4.7, sonnet-4.5, sonnet-4.6, haiku-4.5 + full versioned IDs |
| xAI | grok-4.3, grok-4-0314, grok-3-fast |
| OpenAI | gpt-4o, gpt-4o-mini, o1, o1-mini |
| DeepSeek | deepseek-chat, deepseek-reasoner |
| Groq | llama-3.3-70b-versatile |
| Ollama/local | llama3, llama3.1, llama3.2, mistral, mixtral, codellama, deepseek-coder, deepseek-coder-v2, qwen2.5, qwen2.5-coder, phi3, gemma2, starcoder2 |
| Offline | onnx, local, none |

Unknown models fall back to `UNKNOWN_MODEL_FALLBACK` ($1.00/$3.00 MTok) with a
one-time stderr warning — pricing lookups never throw.
