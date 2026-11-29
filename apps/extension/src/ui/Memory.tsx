import { useEffect, useState } from "react";
import { api } from "../api/client";
import { sv } from "../i18n/sv";
import { Markdown } from "./Markdown";

type MemoryResp = { content: string; updated_at: string | null; max: number };

export function MemoryView() {
  const [data, setData] = useState<MemoryResp | null>(null);
  const [draft, setDraft] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<MemoryResp>("/api/memory").then(
      (r) => {
        setData(r);
        setDraft(r.content);
      },
      (e: { messageSv?: string }) => setMsg({ ok: false, text: e.messageSv ?? sv.errors.generic }),
    );
  }, []);

  const save = async (content: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ content: string }>("/api/memory", { method: "PATCH", body: { content } });
      setData((d) => (d ? { ...d, content: r.content } : d));
      setDraft(r.content);
      setMsg({ ok: true, text: sv.memory.savedOk });
    } catch (e) {
      setMsg({ ok: false, text: (e as { messageSv?: string }).messageSv ?? sv.errors.generic });
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    if (!window.confirm(sv.memory.confirmClear)) return;
    setBusy(true);
    try {
      await api("/api/memory", { body: { action: "clear" } });
      setData((d) => (d ? { ...d, content: "" } : d));
      setDraft("");
      setMsg({ ok: true, text: sv.memory.savedOk });
    } catch (e) {
      setMsg({ ok: false, text: (e as { messageSv?: string }).messageSv ?? sv.errors.generic });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="flex-1 space-y-2 overflow-y-auto p-3">
      <h2 className="font-semibold">{sv.memory.title}</h2>
      <p className="text-[12px] text-gray-600">{sv.memory.intro}</p>
      {data && !data.content && <p className="rounded border border-dashed border-gray-300 bg-white p-2 text-[12px] text-gray-500">{sv.memory.empty}</p>}
      {data?.content && (
        <div className="rounded border border-gray-200 bg-white p-2">
          <Markdown text={data.content} />
        </div>
      )}
      {data && (
        <>
          <textarea
            className="block w-full rounded border border-gray-300 px-2 py-1.5 font-mono text-[12px] focus:border-accent focus:outline-none"
            rows={8}
            maxLength={data.max}
            value={draft}
            aria-label={sv.memory.title}
            onChange={(e) => setDraft(e.target.value)}
          />
          <div className="flex items-center gap-2">
            <button type="button" disabled={busy || draft === data.content} onClick={() => void save(draft)} className="rounded bg-accent px-3 py-1 text-[12px] font-semibold text-white disabled:opacity-50">
              {sv.memory.save}
            </button>
            <button type="button" disabled={busy || !data.content} onClick={() => void clear()} className="rounded border border-gray-300 bg-white px-3 py-1 text-[12px] hover:bg-gray-100 disabled:opacity-50">
              {sv.memory.clear}
            </button>
            <span className="ml-auto text-[11px] text-gray-500">{sv.memory.chars(draft.length, data.max)}</span>
          </div>
          <p className="text-[11px] text-gray-500">{sv.memory.note}</p>
        </>
      )}
      {msg && <p className={`text-[12px] ${msg.ok ? "text-green-700" : "text-red-700"}`}>{msg.text}</p>}
    </section>
  );
}
