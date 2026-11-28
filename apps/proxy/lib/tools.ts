import type Anthropic from "@anthropic-ai/sdk";
import { CLIENT_TOOLS, SERVER_TOOLS, TOOL_SPECS, toolInputJsonSchema } from "@rkjh/shared";

let cached: Anthropic.Beta.BetaToolUnion[] | null = null;

export function toolDefinitions(): Anthropic.Beta.BetaToolUnion[] {
  if (cached) return cached;
  cached = TOOL_SPECS.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: toolInputJsonSchema(t.schema),
  }));
  return cached;
}

export function isClientTool(name: string): boolean {
  return (CLIENT_TOOLS as readonly string[]).includes(name);
}

export function isServerTool(name: string): boolean {
  return (SERVER_TOOLS as readonly string[]).includes(name);
}
