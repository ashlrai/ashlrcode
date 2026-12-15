/**
 * tokens.ts — thin token-counting re-exports.
 *
 * @ashlr/cost does not own token counting; that lives in @ashlr/core-efficiency.
 * This module provides the heuristic estimators (no external dep) so consumers
 * that only need cost calculations don't need to pull in tiktoken.
 *
 * For accurate tiktoken-backed counting, import directly from
 * @ashlr/core-efficiency/tokens.
 */

/**
 * Estimate token count from a plain string (chars / 4 heuristic).
 * Fast, zero-dependency, good enough for cost estimates.
 */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/**
 * Format a token count for display (e.g. 1200 → "1K", 2500000 → "2.5M").
 */
export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`;
  return `${n}`;
}

/**
 * Format a USD amount with 4 decimal places (e.g. 0.001234 → "$0.0012").
 */
export function formatCostUSD(usd: number): string {
  return `$${usd.toFixed(4)}`;
}
