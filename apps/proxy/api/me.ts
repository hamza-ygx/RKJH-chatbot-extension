import type { MeResponse } from "@rkjh/shared";
import { authenticate } from "../lib/auth.js";
import { json, route } from "../lib/http.js";
import { getMemory } from "../lib/memory.js";
import { usageToday } from "../lib/ratelimit.js";

export default route({
  async GET(request) {
    const auth = await authenticate(request);
    const [usage, memory] = await Promise.all([usageToday(auth.userId), getMemory(auth.userId)]);
    const body: MeResponse = {
      profile: auth.profile,
      memoryChars: memory.content.length,
      usage,
      cap: auth.profile.daily_token_cap,
      testMode: true,
    };
    return json(body, 200, request);
  },
});
