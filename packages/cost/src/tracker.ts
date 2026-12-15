/**
 * tracker.ts — CostTracker: per-(provider, model) usage accumulation
 * with budget enforcement and 75/90/100% alerts.
 *
 * Consolidates ashlrcode/src/providers/cost-tracker.ts CostTracker.
 * The class API is backward-compatible: existing consumers that import
 * CostTracker and call record() / totalCostUSD / getBreakdown() / formatSummary()
 * need no changes.
 */

import { lookupModel } from "./pricing.ts";
import type {
  BudgetAlert,
  BudgetAlertLevel,
  CostBreakdown,
  ProviderCostEntry,
  TokenUsage,
} from "./types.ts";

export type { BudgetAlert, BudgetAlertLevel, CostBreakdown, ProviderCostEntry };

const TOKEN_FIELDS = [
  "inputTokens",
  "outputTokens",
  "reasoningTokens",
  "cacheReadTokens",
  "cacheWriteTokens",
] as const;

function computeCost(
  usage: Required<TokenUsage>,
  model: string,
): CostBreakdown {
  const p = lookupModel(model);
  const rateReasoning = p.reasoningPerMillion ?? p.outputPerMillion;
  // Anthropic cache pricing defaults: read = 10% of input, write = 125% of input
  const rateCacheRead = p.cacheReadPerMillion ?? p.inputPerMillion * 0.1;
  const rateCacheWrite = p.cacheWritePerMillion ?? p.inputPerMillion * 1.25;

  const inputCostUSD = ((usage.inputTokens ?? 0) * p.inputPerMillion) / 1_000_000;
  const outputCostUSD = ((usage.outputTokens ?? 0) * p.outputPerMillion) / 1_000_000;
  const reasoningCostUSD = ((usage.reasoningTokens ?? 0) * rateReasoning) / 1_000_000;
  const cacheReadCostUSD = ((usage.cacheReadTokens ?? 0) * rateCacheRead) / 1_000_000;
  const cacheWriteCostUSD = ((usage.cacheWriteTokens ?? 0) * rateCacheWrite) / 1_000_000;

  return {
    inputCostUSD,
    outputCostUSD,
    reasoningCostUSD,
    cacheReadCostUSD,
    cacheWriteCostUSD,
    totalCostUSD:
      inputCostUSD + outputCostUSD + reasoningCostUSD + cacheReadCostUSD + cacheWriteCostUSD,
  };
}

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`;
  return `${n}`;
}

export class CostTracker {
  private _entries = new Map<string, ProviderCostEntry>();

  /** Maximum spend in USD. Infinity = no limit. */
  budgetUSD: number = Infinity;

  /** Fired when budget crosses 75%, 90%, or 100%. Each level fires at most once. */
  onBudgetAlert?: (alert: BudgetAlert) => void;

  private _lastAlertLevel: BudgetAlertLevel | null = null;

  /**
   * Record token usage for a single API call.
   * Throws RangeError for negative/non-finite counts or overflow, without
   * changing recorded usage, cost, call counts, or budget alert state.
   */
  record(provider: string, model: string, usage: TokenUsage): void {
    // Either name can contain a colon, so encode the pair without a delimiter.
    const key = JSON.stringify([provider, model]);
    const entry = this._entries.get(key) ?? {
      provider,
      model,
      usage: {
        inputTokens: 0,
        outputTokens: 0,
        reasoningTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
      cost: {
        inputCostUSD: 0,
        outputCostUSD: 0,
        reasoningCostUSD: 0,
        cacheReadCostUSD: 0,
        cacheWriteCostUSD: 0,
        totalCostUSD: 0,
      },
      calls: 0,
    };

    // Stage every field before mutating the ledger: one malformed component
    // must not partially record a call or lower the spend used by budget checks.
    const nextUsage = { ...entry.usage };
    const totalUsage = this.totalUsage;
    for (const field of TOKEN_FIELDS) {
      const count = usage[field] ?? 0;
      if (!Number.isFinite(count) || count < 0) {
        throw new RangeError(`${field} must be a finite, non-negative number`);
      }
      nextUsage[field] += count;
      if (!Number.isFinite(nextUsage[field]) || !Number.isFinite(totalUsage[field] + count)) {
        throw new RangeError(`${field} accumulation overflow`);
      }
    }

    // Recalculate from totals to avoid floating-point drift.
    const nextCost = computeCost(nextUsage, model);
    if (!Number.isFinite(nextCost.totalCostUSD)) {
      throw new RangeError("Cost accumulation overflow");
    }

    entry.usage = nextUsage;
    entry.cost = nextCost;
    entry.calls++;

    this._entries.set(key, entry);
    this._checkBudget();
  }

  /** Total cost across all (provider, model) pairs. */
  get totalCostUSD(): number {
    let total = 0;
    for (const e of this._entries.values()) total += e.cost.totalCostUSD;
    return total;
  }

  /** Aggregate token counts across all entries. */
  get totalUsage(): Required<TokenUsage> {
    const agg: Required<TokenUsage> = {
      inputTokens: 0,
      outputTokens: 0,
      reasoningTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    };
    for (const e of this._entries.values()) {
      agg.inputTokens += e.usage.inputTokens;
      agg.outputTokens += e.usage.outputTokens;
      agg.reasoningTokens += e.usage.reasoningTokens;
      agg.cacheReadTokens += e.usage.cacheReadTokens;
      agg.cacheWriteTokens += e.usage.cacheWriteTokens;
    }
    return agg;
  }

  /** Per-(provider, model) breakdown. */
  getBreakdown(): ProviderCostEntry[] {
    return Array.from(this._entries.values());
  }

  /** True when budgetUSD is set and totalCostUSD >= budgetUSD. */
  isBudgetExceeded(): boolean {
    return this.budgetUSD !== Infinity && this.totalCostUSD >= this.budgetUSD;
  }

  /** 0–100 percentage of budget consumed. 0 when no budget set. */
  getBudgetPercent(): number {
    if (this.budgetUSD === Infinity) return 0;
    return (this.totalCostUSD / this.budgetUSD) * 100;
  }

  /** Human-readable cost summary. */
  formatSummary(): string {
    const usage = this.totalUsage;
    const entries = this.getBreakdown();
    const budgetStr =
      this.budgetUSD !== Infinity
        ? ` / $${this.budgetUSD.toFixed(2)} budget (${this.getBudgetPercent().toFixed(0)}%)`
        : "";
    const lines: string[] = [
      `Cost: $${this.totalCostUSD.toFixed(4)}${budgetStr}`,
    ];
    const reasoningNote =
      usage.reasoningTokens > 0
        ? ` / ${formatTokens(usage.reasoningTokens)} reasoning`
        : "";
    const cacheNote =
      usage.cacheReadTokens + usage.cacheWriteTokens > 0
        ? ` / ${formatTokens(usage.cacheReadTokens)}r+${formatTokens(usage.cacheWriteTokens)}w cache`
        : "";
    lines.push(
      `Tokens: ${formatTokens(usage.inputTokens)} in / ${formatTokens(usage.outputTokens)} out${reasoningNote}${cacheNote}`,
    );
    if (entries.length > 1) {
      lines.push("Per provider:");
      for (const e of entries) {
        lines.push(
          `  ${e.provider}:${e.model} — $${e.cost.totalCostUSD.toFixed(4)} (${e.calls} calls)`,
        );
      }
    }
    return lines.join("\n");
  }

  // ── Legacy-compat getters (matches old ashlrcode CostTracker interface) ────

  /** @deprecated Use totalUsage.inputTokens */
  get totalInputTokens(): number {
    return this.totalUsage.inputTokens;
  }
  /** @deprecated Use totalUsage.outputTokens */
  get totalOutputTokens(): number {
    return this.totalUsage.outputTokens;
  }
  /** @deprecated Use totalUsage.reasoningTokens */
  get totalReasoningTokens(): number {
    return this.totalUsage.reasoningTokens;
  }

  /** @deprecated Use onBudgetAlert */
  set onBudgetWarning(cb: ((alert: BudgetAlert) => void) | undefined) {
    this.onBudgetAlert = cb;
  }

  // ── Private ────────────────────────────────────────────────────────────────

  private _checkBudget(): void {
    if (this.budgetUSD === Infinity || !this.onBudgetAlert) return;
    const percent = this.getBudgetPercent();

    if (percent >= 100 && this._lastAlertLevel !== "exceeded") {
      this._lastAlertLevel = "exceeded";
      this.onBudgetAlert({
        level: "exceeded",
        message: `Budget exceeded: $${this.totalCostUSD.toFixed(4)} / $${this.budgetUSD.toFixed(2)} (${percent.toFixed(0)}%)`,
        percentUsed: percent,
        totalCostUSD: this.totalCostUSD,
        budgetUSD: this.budgetUSD,
      });
    } else if (
      percent >= 90 &&
      this._lastAlertLevel !== "critical" &&
      this._lastAlertLevel !== "exceeded"
    ) {
      this._lastAlertLevel = "critical";
      this.onBudgetAlert({
        level: "critical",
        message: `90% of budget used: $${this.totalCostUSD.toFixed(4)} / $${this.budgetUSD.toFixed(2)}`,
        percentUsed: percent,
        totalCostUSD: this.totalCostUSD,
        budgetUSD: this.budgetUSD,
      });
    } else if (percent >= 75 && this._lastAlertLevel === null) {
      this._lastAlertLevel = "warning";
      this.onBudgetAlert({
        level: "warning",
        message: `75% of budget used: $${this.totalCostUSD.toFixed(4)} / $${this.budgetUSD.toFixed(2)}`,
        percentUsed: percent,
        totalCostUSD: this.totalCostUSD,
        budgetUSD: this.budgetUSD,
      });
    }
  }
}
