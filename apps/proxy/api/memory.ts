import { MemoryUpdateSchema } from "@rkjh/shared";
import { z } from "zod";
import { authenticate } from "../lib/auth.js";
import { json, readJson, route } from "../lib/http.js";
import { getMemory, MEMORY_MAX_CHARS, setMemory } from "../lib/memory.js";
import { enforceRateLimit } from "../lib/ratelimit.js";

export default route({
  async GET(request) {
    const auth = await authenticate(request);
    const m = await getMemory(auth.userId);
    return json({ ...m, max: MEMORY_MAX_CHARS }, 200, request);
  },
  async PATCH(request) {
    const auth = await authenticate(request);
    await enforceRateLimit(auth.userId, "memory");
    const body = await readJson(request, MemoryUpdateSchema);
    const content = await setMemory(auth.userId, body.content);
    return json({ content }, 200, request);
  },
  async POST(request) {
    const auth = await authenticate(request);
    await enforceRateLimit(auth.userId, "memory");
    await readJson(request, z.object({ action: z.literal("clear") }));
    await setMemory(auth.userId, "");
    return json({ content: "" }, 200, request);
  },
});
