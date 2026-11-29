import { MAX_MODEL_TURNS_PER_MESSAGE, type ChatRequest, type ClientToolResult } from "@rkjh/shared";
import { ApiError, streamChat } from "../api/client";
import { sv } from "../i18n/sv";
import { cancelAllDecisions, getState, newId, pushItem, setState, updateItem } from "./store";
import { activeSenseworksTab, executeTools, type ToolUse } from "./tools";

let controller: AbortController | null = null;

export function cancelRun() {
  controller?.abort();
  cancelAllDecisions();
}

export async function sendMessage(text: string) {
  const s = getState();
  if (s.running || s.readOnly || !text.trim()) return;
  controller = new AbortController();
  const signal = controller.signal;
  setState({ running: true });
  pushItem({ id: newId("u"), kind: "user", text });

  const tabUrl = await activeSenseworksTab()
    .then((t) => t.url)
    .catch(() => undefined);

  let input: ChatRequest["input"] = { type: "user_text", text };
  try {
    for (let round = 0; round <= MAX_MODEL_TURNS_PER_MESSAGE; round++) {
      const { mode, useOpus, conversationId } = getState();
      const req: ChatRequest = { conversationId, mode, useOpus, senseworksUrl: tabUrl, input };
      const toolUses: ToolUse[] = [];
      let stop: string | null = null;
      let assistantId: string | null = null;
      let serverActivity: string | null = null;
      const thinkingId = newId("a");
      pushItem({ id: thinkingId, kind: "activity", text: sv.activity.thinking, done: false });
      let thinkingShown = true;
      const hideThinking = () => {
        if (thinkingShown) {
          setState((st) => ({ items: st.items.filter((i) => i.id !== thinkingId) }));
          thinkingShown = false;
        }
      };

      await streamChat(
        req,
        (ev) => {
          switch (ev.event) {
            case "meta":
              setState({ conversationId: ev.data.conversationId });
              break;
            case "text_delta": {
              hideThinking();
              if (!assistantId) {
                assistantId = newId("a");
                pushItem({ id: assistantId, kind: "assistant", text: ev.data.text, streaming: true });
              } else {
                const id = assistantId;
                setState((st) => ({
                  items: st.items.map((i) => (i.id === id && i.kind === "assistant" ? { ...i, text: i.text + ev.data.text } : i)),
                }));
              }
              break;
            }
            case "server_tool":
              hideThinking();
              if (ev.data.status === "running") {
                serverActivity = newId("s");
                pushItem({ id: serverActivity, kind: "activity", text: sv.activity[ev.data.name] ?? ev.data.name, done: false });
              } else if (serverActivity) {
                updateItem(serverActivity, { done: true });
                serverActivity = null;
              }
              break;
            case "tool_use":
              toolUses.push({ id: ev.data.id, name: ev.data.name, input: (ev.data.input ?? {}) as Record<string, unknown> });
              break;
            case "memory":
              if (ev.data.saved.length) pushItem({ id: newId("m"), kind: "notice", text: sv.memory.saved(ev.data.saved) });
              if (ev.data.rejected) pushItem({ id: newId("m"), kind: "notice", text: sv.memory.rejected(ev.data.rejected) });
              break;
            case "usage":
              setState((st) => ({ usageVersion: st.usageVersion + 1 }));
              break;
            case "done":
              stop = ev.data.stop_reason;
              break;
            case "error":
              hideThinking();
              pushItem({ id: newId("e"), kind: "error", text: ev.data.message_sv });
              break;
          }
        },
        signal,
      );
      hideThinking();
      if (assistantId) updateItem(assistantId, { streaming: false });
      if (stop === "refusal") pushItem({ id: newId("n"), kind: "notice", text: sv.errors.refusal });
      if (stop === "max_tokens") pushItem({ id: newId("n"), kind: "notice", text: sv.errors.maxTokens });
      if (stop !== "tool_use" || toolUses.length === 0) return;
      if (round === MAX_MODEL_TURNS_PER_MESSAGE) {
        pushItem({ id: newId("e"), kind: "error", text: sv.errors.turnCap });
        return;
      }

      const activityIds = new Map<string, string>();
      const results: ClientToolResult[] = await executeTools(toolUses, (name, done) => {
        if (!done) {
          const id = newId("t");
          activityIds.set(name, id);
          pushItem({ id, kind: "activity", text: sv.activity[name as keyof typeof sv.activity] ?? name, done: false });
        } else {
          const id = activityIds.get(name);
          if (id) updateItem(id, { done: true });
        }
      });
      if (signal.aborted) throw new DOMException("aborted", "AbortError");
      input = { type: "tool_results", results };
    }
  } catch (err) {
    if ((err as Error)?.name === "AbortError") {
      pushItem({ id: newId("n"), kind: "notice", text: sv.errors.cancelled });
    } else if (err instanceof ApiError) {
      pushItem({ id: newId("e"), kind: "error", text: err.messageSv });
    } else {
      console.error(err);
      pushItem({ id: newId("e"), kind: "error", text: sv.errors.generic });
    }
  } finally {
    setState((st) => ({
      running: false,
      items: st.items.map((i) => (i.kind === "assistant" && i.streaming ? { ...i, streaming: false } : i.kind === "activity" && !i.done ? { ...i, done: true } : i)),
    }));
    controller = null;
  }
}
