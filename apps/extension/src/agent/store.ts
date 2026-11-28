import type { FillBlockReason, FillProposal, Mode, PageSnapshot } from "@rkjh/shared";
import { useSyncExternalStore } from "react";

export type ChatItem =
  | { id: string; kind: "user"; text: string }
  | { id: string; kind: "assistant"; text: string; streaming: boolean }
  | { id: string; kind: "activity"; text: string; done: boolean }
  | { id: string; kind: "error"; text: string }
  | { id: string; kind: "notice"; text: string };

export type FillDecision =
  | { status: "approved" }
  | { status: "rejected"; comment?: string }
  | { status: "timeout" };

export type PendingFill = FillProposal & {
  status: "pending" | "approved" | "rejected" | "blocked" | "timeout" | "failed";
  blockReason?: FillBlockReason;
  comment?: string;
  snapshotId: string;
};

export type FilledField = {
  fillId: string;
  fillEventId?: string;
  tabId: number;
  label: string;
  section?: string;
  url: string;
  undone: boolean;
};

export type State = {
  items: ChatItem[];
  running: boolean;
  conversationId?: string;
  mode: Mode;
  useOpus: boolean;
  pendingFills: PendingFill[];
  filled: FilledField[];
  lastSnapshot?: PageSnapshot;
  lastScreenshotUrl?: string;
  usageVersion: number;
  readOnly: boolean;
};

let state: State = {
  items: [],
  running: false,
  mode: "chat",
  useOpus: false,
  pendingFills: [],
  filled: [],
  usageVersion: 0,
  readOnly: false,
};

const listeners = new Set<() => void>();

export function getState(): State {
  return state;
}

export function setState(patch: Partial<State> | ((s: State) => Partial<State>)) {
  const p = typeof patch === "function" ? patch(state) : patch;
  state = { ...state, ...p };
  for (const l of listeners) l();
}

export function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useStore<T>(selector: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state));
}

let idCounter = 0;
export function newId(prefix = "i"): string {
  return `${prefix}${Date.now().toString(36)}${(++idCounter).toString(36)}`;
}

export function pushItem(item: ChatItem) {
  setState((s) => ({ items: [...s.items, item] }));
}

export function updateItem(id: string, patch: Partial<ChatItem>) {
  setState((s) => ({ items: s.items.map((i) => (i.id === id ? ({ ...i, ...patch } as ChatItem) : i)) }));
}

// Fill decisions: the UI resolves these; the agent loop awaits them.
const resolvers = new Map<string, (d: FillDecision) => void>();

export function awaitDecision(id: string, timeoutMs: number): Promise<FillDecision> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      resolvers.delete(id);
      resolve({ status: "timeout" });
    }, timeoutMs);
    resolvers.set(id, (d) => {
      clearTimeout(timer);
      resolvers.delete(id);
      resolve(d);
    });
  });
}

export function decide(id: string, d: FillDecision) {
  resolvers.get(id)?.(d);
}

export function cancelAllDecisions() {
  for (const [id, r] of resolvers) {
    r({ status: "rejected", comment: "Avbrutet av användaren" });
    resolvers.delete(id);
  }
}

export function resetConversation() {
  cancelAllDecisions();
  setState({ items: [], conversationId: undefined, pendingFills: [], readOnly: false });
}
