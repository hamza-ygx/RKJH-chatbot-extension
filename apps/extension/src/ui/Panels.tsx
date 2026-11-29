import { MODES, type MeResponse, type Mode } from "@rkjh/shared";
import { useEffect, useState } from "react";
import { api } from "../api/client";
import { newId, resetConversation, setState, useStore, type ChatItem } from "../agent/store";
import { showFilled, undoFilled } from "../agent/tools";
import { sv } from "../i18n/sv";

const fmt = new Intl.NumberFormat("sv-SE");

export function TestBanner() {
  return (
    <div className="bg-yellow-300 px-3 py-1 text-center text-[11px] font-bold tracking-wide text-yellow-950" role="status">
      {sv.testBanner}
    </div>
  );
}

export type View = "chat" | "conversations" | "filled" | "memory" | "admin" | "debug";

export function Header({
  me,
  view,
  setView,
  onLogout,
  showDebug,
}: {
  me: MeResponse | null;
  view: View;
  setView: (v: View) => void;
  onLogout: () => void;
  showDebug: boolean;
}) {
  const used = me ? me.usage.input_tokens + me.usage.output_tokens : 0;
  const pct = me ? Math.min(100, Math.round((used / Math.max(1, me.cap)) * 100)) : 0;
  const filledCount = useStore((s) => s.filled.filter((f) => !f.undone).length);
  const tab = (v: View, label: string) => (
    <button
      type="button"
      onClick={() => setView(view === v ? "chat" : v)}
      className={`rounded px-1.5 py-0.5 text-[11px] ${view === v ? "bg-white text-accent" : "text-white/90 hover:bg-white/15"}`}
      aria-pressed={view === v}
    >
      {label}
    </button>
  );
  return (
    <header className="bg-accent px-3 py-2 text-white">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-[14px] font-semibold leading-tight">{sv.appName}</h1>
          <p className="truncate text-[11px] text-white/80">{me?.profile.full_name ?? ""}</p>
        </div>
        <button type="button" onClick={onLogout} className="rounded border border-white/40 px-2 py-0.5 text-[11px] hover:bg-white/15">
          {sv.header.logout}
        </button>
      </div>
      {me && (
        <div className="mt-1.5" title={sv.header.usage(fmt.format(used), fmt.format(me.cap))}>
          <div className="h-1 w-full rounded bg-white/25">
            <div className={`h-1 rounded ${pct > 90 ? "bg-red-300" : "bg-white"}`} style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-0.5 text-[10px] text-white/80">{sv.header.usage(fmt.format(used), fmt.format(me.cap))}</p>
        </div>
      )}
      <nav className="mt-1.5 flex flex-wrap gap-1" aria-label="Vyer">
        <button
          type="button"
          onClick={() => {
            resetConversation();
            setView("chat");
          }}
          className="rounded px-1.5 py-0.5 text-[11px] text-white/90 hover:bg-white/15"
        >
          + {sv.header.newConversation}
        </button>
        {tab("conversations", sv.header.conversations)}
        {tab("filled", `${sv.header.filled}${filledCount ? ` (${filledCount})` : ""}`)}
        {tab("memory", sv.header.memory)}
        {me?.profile.role === "admin" && tab("admin", sv.header.admin)}
        {showDebug && tab("debug", sv.header.debug)}
      </nav>
    </header>
  );
}

export function ModeBar() {
  const mode = useStore((s) => s.mode);
  const useOpus = useStore((s) => s.useOpus);
  const running = useStore((s) => s.running);
  return (
    <div className="flex flex-wrap items-center gap-1 border-b border-gray-200 bg-white px-3 py-1.5" role="radiogroup" aria-label="Läge">
      {MODES.map((m: Mode) => (
        <button
          key={m}
          type="button"
          role="radio"
          aria-checked={mode === m}
          disabled={running}
          onClick={() => setState({ mode: m })}
          className={`rounded px-2 py-0.5 text-[12px] ${mode === m ? "bg-accent text-white" : "border border-gray-300 text-gray-700 hover:bg-gray-100"} disabled:opacity-60`}
        >
          {sv.modes[m]}
        </button>
      ))}
      <label className="ml-auto flex items-center gap-1 text-[12px] text-gray-700">
        <input type="checkbox" checked={useOpus} disabled={running} onChange={(e) => setState({ useOpus: e.target.checked })} />
        {sv.useOpus}
      </label>
    </div>
  );
}

export function FilledDrawer() {
  const filled = useStore((s) => s.filled);
  const [error, setError] = useState<string | null>(null);
  return (
    <section className="flex-1 overflow-y-auto p-3">
      <h2 className="mb-2 font-semibold">{sv.filled.title}</h2>
      {error && <p className="mb-2 text-[12px] text-red-700">{error}</p>}
      {filled.length === 0 && <p className="text-[12px] text-gray-500">{sv.filled.none}</p>}
      <ul className="space-y-1.5">
        {filled.map((f) => (
          <li key={f.fillId} className="flex items-center justify-between gap-2 rounded border border-gray-200 bg-white px-2 py-1.5">
            <div className="min-w-0">
              <p className="truncate font-medium">{f.label}</p>
              {f.section && <p className="truncate text-[11px] text-gray-500">{f.section}</p>}
            </div>
            {f.undone ? (
              <span className="text-[11px] text-gray-500">{sv.filled.undone}</span>
            ) : (
              <div className="flex shrink-0 gap-1">
                <button type="button" className="rounded border border-gray-300 px-2 py-0.5 text-[11px] hover:bg-gray-100" onClick={() => void showFilled(f.fillId)}>
                  {sv.filled.show}
                </button>
                <button
                  type="button"
                  className="rounded border border-gray-300 px-2 py-0.5 text-[11px] hover:bg-gray-100"
                  onClick={() => undoFilled(f.fillId).then(() => setError(null), (e: Error) => setError(e.message))}
                >
                  {sv.filled.undo}
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

type ConvRow = { id: string; title: string | null; updated_at: string };
type ConvDetail = {
  conversation: { id: string };
  readOnly: boolean;
  messages: { id: string; role: string; blocks: { kind: "text" | "tool"; text: string }[] }[];
};

export function ConversationList({ onOpen }: { onOpen: () => void }) {
  const [rows, setRows] = useState<ConvRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ conversations: ConvRow[] }>("/api/conversations").then((r) => setRows(r.conversations), (e: Error & { messageSv?: string }) => setError(e.messageSv ?? e.message));
  }, []);

  const open = async (id: string) => {
    try {
      const d = await api<ConvDetail>(`/api/conversations/${id}`);
      const items: ChatItem[] = [];
      for (const m of d.messages) {
        for (const b of m.blocks) {
          if (b.kind === "tool") {
            const label = sv.activity[b.text as keyof typeof sv.activity] ?? b.text;
            items.push({ id: newId("h"), kind: "activity", text: label, done: true });
          } else if (m.role === "user") items.push({ id: newId("h"), kind: "user", text: b.text });
          else items.push({ id: newId("h"), kind: "assistant", text: b.text, streaming: false });
        }
      }
      resetConversation();
      setState({ items, conversationId: d.conversation.id, readOnly: d.readOnly });
      onOpen();
    } catch (e) {
      setError((e as { messageSv?: string }).messageSv ?? sv.errors.generic);
    }
  };

  return (
    <section className="flex-1 overflow-y-auto p-3">
      <h2 className="mb-2 font-semibold">{sv.conversations.title}</h2>
      {error && <p className="text-[12px] text-red-700">{error}</p>}
      {rows?.length === 0 && <p className="text-[12px] text-gray-500">{sv.conversations.none}</p>}
      <ul className="space-y-1">
        {rows?.map((r) => (
          <li key={r.id}>
            <button type="button" className="w-full rounded border border-gray-200 bg-white px-2 py-1.5 text-left hover:border-accent" onClick={() => void open(r.id)}>
              <p className="truncate">{r.title || sv.conversations.untitled}</p>
              <p className="text-[11px] text-gray-500">{new Date(r.updated_at).toLocaleString("sv-SE")}</p>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function DebugView() {
  const snapshot = useStore((s) => s.lastSnapshot);
  const shot = useStore((s) => s.lastScreenshotUrl);
  return (
    <section className="flex-1 overflow-y-auto p-3 space-y-2">
      <h2 className="font-semibold">{sv.debug.title}</h2>
      {!snapshot && <p className="text-[12px] text-gray-500">{sv.debug.none}</p>}
      {shot && <img src={shot} alt="Senaste skärmdump" className="w-full rounded border border-gray-300" />}
      {snapshot && (
        <pre className="max-h-[60vh] overflow-auto rounded bg-gray-900 p-2 text-[10px] text-green-200">
          {JSON.stringify(snapshot, null, 2)}
        </pre>
      )}
    </section>
  );
}
