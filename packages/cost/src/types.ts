/**
 * Shared types for @ashlr/cost.
 */

/** Raw token counts from a single LLM API call. */
export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  /** Reasoning/thinking tokens; charged separately on models that support it. */
  reasoningTokens?: number;
  /** Cache-read tokens (Anthropic prompt caching); cheaper than regular input. */
  cacheReadTokens?: number;
  /** Cache-write tokens (Anthropic prompt caching); priced at 1.25x input. */
  cacheWriteTokens?: number;
}

/** Per-currency cost breakdown for a single usage record. */
export interface CostBreakdown {
  inputCostUSD: number;
  outputCostUSD: number;
  reasoningCostUSD: number;
  cacheReadCostUSD: number;
  cacheWriteCostUSD: number;
  /** Sum of all components. */
  totalCostUSD: number;
}

/** Pricing entry for a single model (all values USD per million tokens). */
export interface ModelPrice {
  /** USD per 1M input tokens. */
  inputPerMillion: number;
  /** USD per 1M output tokens. */
  outputPerMillion: number;
  /** USD per 1M reasoning/thinking tokens. Defaults to outputPerMillion when absent. */
  reasoningPerMillion?: number;
  /** USD per 1M cache-read tokens (Anthropic). Defaults to inputPerMillion * 0.1. */
  cacheReadPerMillion?: number;
  /** USD per 1M cache-write tokens (Anthropic). Defaults to inputPerMillion * 1.25. */
  cacheWritePerMillion?: number;
}

/** Aggregated entry per (provider, model) pair in CostTracker. */
export interface ProviderCostEntry {
  provider: string;
  model: string;
  usage: Required<TokenUsage>;
  cost: CostBreakdown;
  calls: number;
}

/** Budget alert severity levels. */
export type BudgetAlertLevel = "warning" | "critical" | "exceeded";

/** Emitted by CostTracker when a budget threshold is crossed. */
export interface BudgetAlert {
  level: BudgetAlertLevel;
  message: string;
  percentUsed: number;
  totalCostUSD: number;
  budgetUSD: number;
}

/** Supported provider identifiers. */
export type Provider =
  | "anthropic"
  | "openai"
  | "xai"
  | "deepseek"
  | "groq"
  | "ollama"
  | "local"
  | string;
