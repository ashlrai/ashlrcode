/**
 * @ashlr/cost — unified cost/pricing/budget layer for the ashlr fleet.
 *
 * Public API surface:
 *
 *   Pricing:
 *     PRICING_TABLE, DEFAULT_PRICING_MODEL, UNKNOWN_MODEL_FALLBACK
 *     pricing(model?)           → ModelPrice
 *     pricingModel(override?)   → string (resolved model name)
 *     lookupModel(name)         → ModelPrice (no env resolution)
 *     costFor(tokens, model?)   → number (input-rate cost, for savings displays)
 *     costForModel(model, in, out, reasoning?) → number (full breakdown cost)
 *     costForLLM(provider, in, out) → number (summarizer-call cost)
 *
 *   Tracking:
 *     CostTracker               — budget enforcement + per-provider accumulation
 *
 *   Budget:
 *     getProviderContextLimit(provider) → number
 *     systemPromptBudget(provider)      → number
 *     PROVIDER_CONTEXT_LIMITS, SYSTEM_PROMPT_BUDGET_RATIO, …
 *
 *   Tokens (heuristic helpers):
 *     estimateTokens(text)   → number
 *     formatTokens(n)        → string
 *     formatCostUSD(usd)     → string
 *
 *   Types:
 *     TokenUsage, CostBreakdown, BudgetAlert, BudgetAlertLevel,
 *     ModelPrice, ProviderCostEntry, Provider
 */

export * from "./types.ts";
export * from "./pricing.ts";
export * from "./tracker.ts";
export * from "./budget.ts";
export * from "./tokens.ts";
