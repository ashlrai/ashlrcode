/**
 * pricing.ts — unified pricing table for @ashlr/cost.
 *
 * Consolidates:
 *   - ashlrcode/src/providers/cost-tracker.ts PRICING (multi-provider, full model IDs)
 *   - ashlr-plugin/servers/_pricing.ts PRICING_TABLE (short-name aliases, cache)
 *
 * Strategy:
 *   1. Exact key match (full model ID or short alias).
 *   2. Prefix match — handles date-suffixed variants.
 *   3. Unknown model: warn once, fall back to UNKNOWN_MODEL_FALLBACK.
 *
 * Short aliases (e.g. "sonnet-4.6") are canonical for the plugin surfaces;
 * full IDs (e.g. "claude-sonnet-4-6-20250514") are canonical for ashlrcode.
 * Both resolve to the same pricing entry.
 *
 * All prices USD per million tokens, as of 2026-04.
 */

import type { ModelPrice } from "./types.ts";

export type { ModelPrice };

/** Full unified pricing table. */
export const PRICING_TABLE: Record<string, ModelPrice> = {
  // ── Anthropic ──────────────────────────────────────────────────────────────
  // Opus 4 family
  "opus-4":                        { inputPerMillion: 15.0,  outputPerMillion: 75.0  },
  "opus-4.7":                      { inputPerMillion: 18.0,  outputPerMillion: 90.0  },
  "claude-opus-4-6-20250514":      { inputPerMillion: 15.0,  outputPerMillion: 75.0  },

  // Sonnet 4 family
  "sonnet-4.5":                    { inputPerMillion: 3.0,   outputPerMillion: 15.0  },
  "sonnet-4.6":                    { inputPerMillion: 2.5,   outputPerMillion: 12.5  },
  "claude-sonnet-4-6-20250514":    { inputPerMillion: 3.0,   outputPerMillion: 15.0  },

  // Haiku 4 family
  "haiku-4.5":                     { inputPerMillion: 0.8,   outputPerMillion: 4.0   },
  "claude-haiku-4-5-20251001":     { inputPerMillion: 0.8,   outputPerMillion: 4.0   },

  // ── xAI / Grok ─────────────────────────────────────────────────────────────
  "grok-4.3":                      { inputPerMillion: 0.2,   outputPerMillion: 0.5   },
  "grok-4-0314":                   { inputPerMillion: 2.0,   outputPerMillion: 4.0   },
  "grok-3-fast":                   { inputPerMillion: 0.1,   outputPerMillion: 0.3   },

  // ── OpenAI ─────────────────────────────────────────────────────────────────
  "gpt-4o":                        { inputPerMillion: 2.5,   outputPerMillion: 10.0  },
  "gpt-4o-mini":                   { inputPerMillion: 0.15,  outputPerMillion: 0.6   },
  "o1":                            { inputPerMillion: 15.0,  outputPerMillion: 60.0, reasoningPerMillion: 60.0 },
  "o1-mini":                       { inputPerMillion: 3.0,   outputPerMillion: 12.0, reasoningPerMillion: 12.0 },

  // ── DeepSeek ───────────────────────────────────────────────────────────────
  "deepseek-chat":                 { inputPerMillion: 0.14,  outputPerMillion: 0.28  },
  "deepseek-reasoner":             { inputPerMillion: 0.55,  outputPerMillion: 2.19, reasoningPerMillion: 2.19 },

  // ── Groq (free tier) ───────────────────────────────────────────────────────
  "llama-3.3-70b-versatile":       { inputPerMillion: 0.0,   outputPerMillion: 0.0   },

  // ── Ollama / local ─────────────────────────────────────────────────────────
  "llama3.2":                      { inputPerMillion: 0.0,   outputPerMillion: 0.0   },
  "llama3.1":                      { inputPerMillion: 0.0,   outputPerMillion: 0.0   },
  "llama3":                        { inputPerMillion: 0.0,   outputPerMillion: 0.0   },
  "codellama":                     { inputPerMillion: 0.0,   outputPerMillion: 0.0   },
  "mistral":                       { inputPerMillion: 0.0,   outputPerMillion: 0.0   },
  "mixtral":                       { inputPerMillion: 0.0,   outputPerMillion: 0.0   },
  "deepseek-coder":                { inputPerMillion: 0.0,   outputPerMillion: 0.0   },
  "deepseek-coder-v2":             { inputPerMillion: 0.0,   outputPerMillion: 0.0   },
  "qwen2.5-coder":                 { inputPerMillion: 0.0,   outputPerMillion: 0.0   },
  "qwen2.5":                       { inputPerMillion: 0.0,   outputPerMillion: 0.0   },
  "phi3":                          { inputPerMillion: 0.0,   outputPerMillion: 0.0   },
  "gemma2":                        { inputPerMillion: 0.0,   outputPerMillion: 0.0   },
  "starcoder2":                    { inputPerMillion: 0.0,   outputPerMillion: 0.0   },

  // ── Offline/passthrough ────────────────────────────────────────────────────
  "onnx":                          { inputPerMillion: 0.0,   outputPerMillion: 0.0   },
  "local":                         { inputPerMillion: 0.0,   outputPerMillion: 0.0   },
  "none":                          { inputPerMillion: 0.0,   outputPerMillion: 0.0   },
};

/**
 * Fallback pricing for completely unknown models.
 * Deliberately conservative (mid-tier) rather than zero.
 */
export const UNKNOWN_MODEL_FALLBACK: ModelPrice = {
  inputPerMillion: 1.0,
  outputPerMillion: 3.0,
};

/** Default model key used when no override is supplied. */
export const DEFAULT_PRICING_MODEL = "sonnet-4.6";

/** Track unknown model warnings (one per process per model name). */
const _unknownWarned = new Set<string>();

/**
 * Resolve the effective model name from:
 *   1. caller-supplied override
 *   2. ASHLR_PRICING_MODEL env var
 *   3. CLAUDE_CODE_MODEL env var (strips "claude-" prefix)
 *   4. DEFAULT_PRICING_MODEL
 */
export function pricingModel(override?: string): string {
  if (override?.trim()) return override.trim();
  const explicit = process.env["ASHLR_PRICING_MODEL"];
  if (explicit?.trim()) return explicit.trim();
  const ccModel = process.env["CLAUDE_CODE_MODEL"];
  if (ccModel?.trim()) {
    return ccModel.trim().replace(/^claude-/, "");
  }
  return DEFAULT_PRICING_MODEL;
}

/**
 * Return the pricing entry for a model name.
 *
 * Resolution order:
 *   1. Exact key match.
 *   2. Prefix match (e.g. "claude-sonnet-4-6" matches "claude-sonnet-4-6-20250514").
 *   3. UNKNOWN_MODEL_FALLBACK (+ one-time stderr warning).
 */
export function lookupModel(name: string): ModelPrice {
  // 1. exact
  const exact = PRICING_TABLE[name];
  if (exact) return exact;

  // 2. prefix — either the table key starts with `name` or `name` starts with key
  for (const [key, price] of Object.entries(PRICING_TABLE)) {
    if (name.startsWith(key) || key.startsWith(name)) return price;
  }

  // 3. fallback
  if (!_unknownWarned.has(name)) {
    _unknownWarned.add(name);
    process.stderr.write(
      `@ashlr/cost: unknown model "${name}", using fallback pricing ($${UNKNOWN_MODEL_FALLBACK.inputPerMillion}/MTok in)\n`,
    );
  }
  return UNKNOWN_MODEL_FALLBACK;
}

/**
 * Resolve model (via pricingModel()) then look it up.
 * Main entry point for plugin surfaces that use the env-var-driven default.
 */
export function pricing(override?: string): ModelPrice {
  return lookupModel(pricingModel(override));
}

/**
 * Compute input-token cost at the model's input rate.
 *
 * Uses input pricing because savings reporting measures tokens *not sent*
 * into the context window — the input price is the right counterfactual.
 * Clamps non-finite / negative inputs to 0.
 */
export function costFor(tokens: number, model?: string): number {
  if (!Number.isFinite(tokens) || tokens <= 0) return 0;
  return (tokens * pricing(model).inputPerMillion) / 1_000_000;
}

/**
 * Compute cost for a specific model name without the env-var resolution.
 * Use when you have a concrete model ID (e.g. from an API response).
 */
export function costForModel(
  model: string,
  inputTokens: number,
  outputTokens = 0,
  reasoningTokens = 0,
): number {
  const p = lookupModel(model);
  const rateReasoning = p.reasoningPerMillion ?? p.outputPerMillion;
  return (
    (inputTokens * p.inputPerMillion +
      outputTokens * p.outputPerMillion +
      reasoningTokens * rateReasoning) /
    1_000_000
  );
}

/**
 * Compute the USD cost of an LLM summarization call.
 *
 * Providers "anthropic" and "cloud" use Haiku 4.5 rates.
 * All others (onnx, local, none) are $0.
 */
export function costForLLM(
  provider: "anthropic" | "cloud" | "onnx" | "local" | "none",
  inTokens: number,
  outTokens: number,
): number {
  if (provider !== "anthropic" && provider !== "cloud") return 0;
  const safeIn = Number.isFinite(inTokens) && inTokens > 0 ? inTokens : 0;
  const safeOut = Number.isFinite(outTokens) && outTokens > 0 ? outTokens : 0;
  // Haiku 4.5: $0.80/MTok in, $4.00/MTok out
  return (safeIn * 0.8 + safeOut * 4.0) / 1_000_000;
}
