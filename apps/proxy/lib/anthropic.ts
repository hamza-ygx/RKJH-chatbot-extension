import Anthropic from "@anthropic-ai/sdk";
import { env } from "./env.js";
import { systemPrompt } from "./prompts/system.js";
import { toolDefinitions } from "./tools.js";

let client: Anthropic | null = null;

// The SDK retries 408/409/429/5xx (incl. 529 overloaded) twice with backoff
// before any streaming starts and never retries once a stream is open.
export function anthropic(): Anthropic {
  if (!client) client = new Anthropic({ apiKey: env.anthropicApiKey, maxRetries: 2, timeout: 10 * 60 * 1000 });
  return client;
}

const BETAS: Anthropic.Beta.AnthropicBeta[] = [
  "thinking-binding-controls-2026-08-01",
  "mid-conversation-output-config-2026-07-01",
];

export function buildParams(opts: {
  model: string;
  maxTokens: number;
  messages: Anthropic.Beta.BetaMessageParam[];
  noTools?: boolean;
}): Anthropic.Beta.MessageCreateParamsStreaming {
  const betas = [...BETAS];
  const params: Anthropic.Beta.MessageCreateParamsStreaming = {
    model: opts.model,
    max_tokens: opts.maxTokens,
    stream: true,
    system: [{ type: "text", text: systemPrompt(), cache_control: { type: "ephemeral" } }],
    tools: toolDefinitions(),
    tool_choice: opts.noTools ? { type: "none" } : { type: "auto" },
    thinking: { type: "adaptive", block_binding: { prefix_mismatch_behavior: "drop_block" } },
    cache_control: { type: "ephemeral" },
    messages: opts.messages,
    betas,
  };
  if (env.fallbacksEnabled) {
    betas.push("server-side-fallback-2026-07-01");
    params.fallbacks = "default";
  }
  return params;
}
