/**
 * budget.ts — provider-aware context-window budgeting.
 *
 * Re-exports the same constants and functions as
 * ashlr-core-efficiency/src/budget/index.ts so consumers can import
 * from a single @ashlr/cost package without taking a dependency on core-efficiency.
 *
 * Values are kept in sync. When core-efficiency updates PROVIDER_CONTEXT_LIMITS,
 * update here as well (or replace this with a thin re-export once the packages
 * share a monorepo node_modules).
 */

/** System prompt gets this fraction of the provider's context limit. */
export const SYSTEM_PROMPT_BUDGET_RATIO = 0.05;
/** Hard cap so 2M-context providers (xAI) don't give a runaway budget. */
export const SYSTEM_PROMPT_BUDGET_CAP = 50_000;
/** Fallback when the provider name isn't recognized. */
export const DEFAULT_CONTEXT_LIMIT = 100_000;

/** Known provider context limits (tokens). */
export const PROVIDER_CONTEXT_LIMITS: Record<string, number> = {
  xai: 2_000_000,
  anthropic: 200_000,
  openai: 128_000,
  ollama: 32_000,
  groq: 128_000,
  deepseek: 128_000,
};

/**
 * Look up a provider's context token limit.
 * Case-insensitive substring match — handles compound names like "xai-grok-4".
 */
export function getProviderContextLimit(providerName: string): number {
  const lower = providerName.toLowerCase();
  for (const [key, limit] of Object.entries(PROVIDER_CONTEXT_LIMITS)) {
    if (lower.includes(key)) return limit;
  }
  return DEFAULT_CONTEXT_LIMIT;
}

/**
 * Compute system-prompt token budget for a given provider.
 * Default: 5% of the provider context limit, capped at 50K.
 */
export function systemPromptBudget(
  providerName: string,
  ratio: number = SYSTEM_PROMPT_BUDGET_RATIO,
  cap: number = SYSTEM_PROMPT_BUDGET_CAP,
): number {
  const limit = getProviderContextLimit(providerName);
  return Math.min(Math.floor(limit * ratio), cap);
}
