# @ashlr/cost

Unified pricing, token, and budget primitives for the Ashlr fleet. This package gives agents and tools one shared place to estimate spend, track usage, format summaries, and enforce budget alerts.

## Install

```sh
bun add @ashlr/cost
```

## API

Prefer extensionless subpath imports for focused consumers:

```ts
import { costForModel, pricingModel } from "@ashlr/cost/pricing";
import { CostTracker } from "@ashlr/cost/tracker";
import { estimateTokens, formatCostUSD } from "@ashlr/cost/tokens";
import { systemPromptBudget } from "@ashlr/cost/budget";
```

The root barrel re-exports the full public surface:

```ts
import { CostTracker, costForModel, formatTokens } from "@ashlr/cost";
```

### Pricing

- `pricingModel(override?)` resolves the active model from an override, `ASHLR_PRICING_MODEL`, `CLAUDE_CODE_MODEL`, then the default.
- `lookupModel(name)` resolves exact and date-suffixed model IDs, then falls back to conservative unknown-model pricing.
- `costFor(tokens, model?)` estimates input-token savings.
- `costForModel(model, inputTokens, outputTokens, reasoningTokens?)` computes full request cost.
- `costForLLM(provider, inTokens, outTokens)` estimates summarizer-call cost.

### Tracking

```ts
const tracker = new CostTracker();
tracker.budgetUSD = 5;
tracker.onBudgetAlert = (alert) => console.warn(alert.message);
tracker.record("anthropic", "sonnet-4.6", {
  inputTokens: 20_000,
  outputTokens: 2_000,
});

console.log(tracker.totalCostUSD);
console.log(tracker.formatSummary());
```

### Tokens and Budgets

Use `estimateTokens`, `formatTokens`, and `formatCostUSD` for consistent CLI output. Use `getProviderContextLimit` and `systemPromptBudget` to keep shared prompts under provider-specific limits.

## Development

```sh
bun test
bun run typecheck
bun run build
```
