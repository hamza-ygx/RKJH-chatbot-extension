import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

let cached: string | null = null;

export function systemPrompt(): string {
  if (cached) return cached;
  const candidates = [
    path.join(process.cwd(), "lib/prompts/system.sv.md"),
    path.join(process.cwd(), "apps/proxy/lib/prompts/system.sv.md"),
    path.join(path.dirname(fileURLToPath(import.meta.url)), "system.sv.md"),
  ];
  for (const p of candidates) {
    try {
      cached = readFileSync(p, "utf8").trim();
      return cached;
    } catch {
      continue;
    }
  }
  throw new Error("system.sv.md not found");
}
