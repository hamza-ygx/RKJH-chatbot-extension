function req(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable ${name}`);
  return v;
}

function num(name: string, fallback: number): number {
  const v = process.env[name];
  if (!v) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export const env = {
  get anthropicApiKey() {
    return req("ANTHROPIC_API_KEY");
  },
  get supabaseUrl() {
    return req("SUPABASE_URL");
  },
  get supabaseServiceRoleKey() {
    return req("SUPABASE_SERVICE_ROLE_KEY");
  },
  get allowedOrigin() {
    return process.env.ALLOWED_EXTENSION_ORIGIN ?? "";
  },
  get defaultModel() {
    return process.env.DEFAULT_MODEL ?? "claude-sonnet-5-5";
  },
  get heavyModel() {
    return process.env.HEAVY_MODEL ?? "claude-opus-5-5";
  },
  get maxServerToolRounds() {
    return num("MAX_SERVER_TOOL_ROUNDS", 5);
  },
  get rateLimitPerMin() {
    return num("RATE_LIMIT_PER_MIN", 30);
  },
  get retentionDaysMedia() {
    return num("RETENTION_DAYS_MEDIA", 90);
  },
  get retentionDaysText() {
    return num("RETENTION_DAYS_TEXT", 3650);
  },
  get usdToSek() {
    return num("USD_TO_SEK", 10.5);
  },
  get cronSecret() {
    return process.env.CRON_SECRET ?? "";
  },
  get fallbacksEnabled() {
    return (process.env.MODEL_FALLBACKS ?? "default") !== "off";
  },
};
