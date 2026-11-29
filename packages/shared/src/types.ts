export type Mode = "chat" | "risk" | "docreview" | "draft";
export const MODES: readonly Mode[] = ["chat", "risk", "docreview", "draft"];

export type SnapshotElement = {
  ref: string;
  role: string;
  name: string;
  value?: string;
  editable: boolean;
  section?: string;
};

export type PageSnapshot = {
  url: string;
  title: string;
  breadcrumbs: string[];
  headings: { level: number; text: string }[];
  elements: SnapshotElement[];
  tables: { ref: string; caption?: string; markdown: string }[];
  documents: { ref: string; label: string; kind: "pdf" | "image" | "other"; href?: string }[];
  truncated: boolean;
  capturedAt: string;
};

export type ClientToolName = "read_screen" | "scroll_page" | "read_document" | "fill_field" | "click" | "navigate" | "press_key";
export type ServerToolName = "search_knowledge" | "save_memory";
export type ToolName = ClientToolName | ServerToolName;

export const CLIENT_TOOLS: readonly ClientToolName[] = [
  "read_screen",
  "scroll_page",
  "read_document",
  "fill_field",
  "click",
  "navigate",
  "press_key",
];
export const SERVER_TOOLS: readonly ServerToolName[] = ["search_knowledge", "save_memory"];

export type FillBlockReason = "not_editable" | "denylist" | "stale_ref" | "autosave_batch_disabled";

export type FillResult =
  | { status: "filled"; ref: string; label: string; before: string; after: string }
  | { status: "approved_and_filled"; ref: string; label: string }
  | { status: "rejected_by_user"; comment?: string }
  | { status: "blocked"; reason: FillBlockReason }
  | { status: "timeout" };

export type FillProposal = {
  id: string;
  toolUseId: string;
  tabId: number;
  ref: string;
  label: string;
  section?: string;
  currentValue: string;
  proposedValue: string;
  mode: "replace" | "append";
  reason: string;
  url: string;
  editorKind: "input" | "textarea" | "contenteditable";
};


export type KbSource = "isa" | "isa_lce" | "law" | "bfn" | "firm";

export type SseEvent =
  | { event: "meta"; data: { conversationId: string; messageId: string; model: string } }
  | { event: "text_delta"; data: { text: string } }
  | { event: "tool_use"; data: { id: string; name: ClientToolName; input: unknown } }
  | { event: "server_tool"; data: { name: ServerToolName; status: "running" | "done" | "error" } }
  | {
      event: "usage";
      data: {
        input_tokens: number;
        output_tokens: number;
        cache_read_tokens: number;
        cache_write_tokens: number;
      };
    }
  | { event: "memory"; data: { saved: string[]; rejected: number } }
  | { event: "done"; data: { stop_reason: string | null } }
  | { event: "error"; data: { code: string; message_sv: string } };

export type ApiError = { error: { code: string; message_sv: string } };

export type Profile = {
  id: string;
  email: string;
  full_name: string;
  role: "admin" | "user";
  active: boolean;
  daily_token_cap: number;
};

export type MeResponse = {
  profile: Profile;
  memoryChars: number;
  usage: { day: string; input_tokens: number; output_tokens: number; cost_sek: number };
  cap: number;
  testMode: boolean;
};
