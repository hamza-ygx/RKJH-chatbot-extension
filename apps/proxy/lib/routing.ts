import type { Mode } from "@rkjh/shared";
import { env } from "./env.js";

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export const ALLOWED_MODELS = ["claude-sonnet-5-5", "claude-opus-5-5"] as const;
export type AllowedModel = (typeof ALLOWED_MODELS)[number];

// max_tokens includes adaptive thinking tokens on these models, so the values
// are higher than the spec's text-only budgets (see docs/deviations.md).
const MODE_CONFIG: Record<Mode, { heavy: boolean; maxTokens: number; effort: Effort }> = {
  chat: { heavy: false, maxTokens: 8192, effort: "low" },
  draft: { heavy: false, maxTokens: 12288, effort: "medium" },
  risk: { heavy: true, maxTokens: 16384, effort: "high" },
  docreview: { heavy: true, maxTokens: 16384, effort: "high" },
};

function allowed(model: string, fallback: AllowedModel): AllowedModel {
  return (ALLOWED_MODELS as readonly string[]).includes(model) ? (model as AllowedModel) : fallback;
}

export function selectModel(mode: Mode, useOpus: boolean | undefined) {
  const cfg = MODE_CONFIG[mode];
  const heavy = useOpus === true || cfg.heavy;
  const model = heavy
    ? allowed(env.heavyModel, "claude-opus-5-5")
    : allowed(env.defaultModel, "claude-sonnet-5-5");
  return { model, maxTokens: cfg.maxTokens, effort: cfg.effort };
}

// USD per million tokens. UPDATE HERE when Anthropic changes prices.
// Source: platform.claude.com pricing, checked 2026-11-28.
type Price = { input: number; output: number; cacheRead: number; cacheWrite: number };
const PRICES_USD: Record<string, Price> = {
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-opus-5": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  "claude-sonnet-5": { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
  "claude-opus-4-8": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
};
const UNKNOWN_PRICE: Price = { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 };

export type Usage = {
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_write_tokens: number;
};

export function costSek(model: string, u: Usage): number {
  const p = PRICES_USD[model] ?? UNKNOWN_PRICE;
  const usd =
    (u.input_tokens * p.input +
      u.output_tokens * p.output +
      u.cache_read_tokens * p.cacheRead +
      u.cache_write_tokens * p.cacheWrite) /
    1_000_000;
  return Math.round(usd * env.usdToSek * 10_000) / 10_000;
}
