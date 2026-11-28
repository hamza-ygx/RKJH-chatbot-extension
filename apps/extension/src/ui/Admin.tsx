import type { KbSource } from "@rkjh/shared";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "../api/client";
import { supabase } from "../auth/supabase";
import { sv } from "../i18n/sv";

type UsageUser = {
  id: string;
  email: string;
  full_name: string;
  role: string;
  active: boolean;
  daily_token_cap: number;
  usage: { input_tokens: number; output_tokens: number; cost_sek: number };
};
type UsageResp = { from: string; to: string; users: UsageUser[]; total: { input_tokens: number; output_tokens: number; cost_sek: number } };

const fmt = new Intl.NumberFormat("sv-SE");
const KB_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  md: "text/markdown",
  txt: "text/plain",
};

function KbUpload() {
  const [title, setTitle] = useState("");
  const [source, setSource] = useState<KbSource>("firm");
  const [prefix, setPrefix] = useState("");
  const [version, setVersion] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [licensed, setLicensed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!file || !licensed) return;
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    const media_type = KB_TYPES[ext];
    if (!media_type) {
      setMsg({ ok: false, text: "Filtypen stöds inte." });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const slot = await api<{ bucket: string; path: string; token: string }>("/api/admin/kb-upload", {
        body: { action: "url", filename: file.name, media_type, bytes: file.size },
      });
      const { error } = await supabase().storage.from(slot.bucket).uploadToSignedUrl(slot.path, slot.token, file, { contentType: media_type });
      if (error) throw new Error(error.message);
      const r = await api<{ chunks: number }>("/api/admin/kb-upload", {
        body: { action: "ingest", path: slot.path, media_type, source, title, citationPrefix: prefix, version: version || undefined, licensed: true },
      });
      setMsg({ ok: true, text: sv.admin.kbDone(r.chunks) });
      setFile(null);
      setLicensed(false);
    } catch (err) {
      setMsg({ ok: false, text: (err as { messageSv?: string }).messageSv ?? (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const input = "w-full rounded border border-gray-300 px-2 py-1";
  return (
    <form onSubmit={submit} className="space-y-1.5 rounded border border-gray-200 bg-white p-2">
      <h3 className="font-semibold">{sv.admin.kb}</h3>
      <label className="block text-[12px]">
        {sv.admin.kbTitle}
        <input className={input} required value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} />
      </label>
      <label className="block text-[12px]">
        {sv.admin.kbSource}
        <select className={input} value={source} onChange={(e) => setSource(e.target.value as KbSource)}>
          {(Object.keys(sv.admin.sources) as KbSource[]).map((s) => (
            <option key={s} value={s}>
              {sv.admin.sources[s]}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-[12px]">
        {sv.admin.kbPrefix}
        <input className={input} required value={prefix} onChange={(e) => setPrefix(e.target.value)} maxLength={100} />
      </label>
      <label className="block text-[12px]">
        {sv.admin.kbVersion}
        <input className={input} value={version} onChange={(e) => setVersion(e.target.value)} maxLength={50} />
      </label>
      <label className="block text-[12px]">
        {sv.admin.kbFile}
        <input className="block w-full text-[12px]" type="file" accept=".pdf,.docx,.md,.txt" required onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </label>
      <label className="flex items-start gap-1.5 text-[12px] font-medium">
        <input type="checkbox" checked={licensed} onChange={(e) => setLicensed(e.target.checked)} required />
        {sv.admin.kbLicensed}
      </label>
      <button type="submit" disabled={busy || !licensed || !file} className="rounded bg-accent px-3 py-1 text-[12px] font-semibold text-white disabled:opacity-50">
        {busy ? sv.admin.kbBusy : sv.admin.kbUpload}
      </button>
      {msg && <p className={`text-[12px] ${msg.ok ? "text-green-700" : "text-red-700"}`}>{msg.text}</p>}
    </form>
  );
}

export function AdminView({ selfId }: { selfId: string }) {
  const [data, setData] = useState<UsageResp | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () =>
    api<UsageResp>("/api/admin/usage").then(setData, (e: { messageSv?: string }) => setError(e.messageSv ?? sv.errors.generic));
  useEffect(() => {
    void load();
  }, []);

  const toggle = async (u: UsageUser) => {
    try {
      await api("/api/admin/users", { method: "PATCH", body: { userId: u.id, active: !u.active } });
      await load();
    } catch (e) {
      setError((e as { messageSv?: string }).messageSv ?? sv.errors.generic);
    }
  };

  return (
    <section className="flex-1 space-y-3 overflow-y-auto p-3">
      <h2 className="font-semibold">{sv.admin.title}</h2>
      {error && <p className="text-[12px] text-red-700">{error}</p>}
      {data && (
        <div className="rounded border border-gray-200 bg-white p-2">
          <h3 className="mb-1 font-semibold">
            {sv.admin.usage} <span className="font-normal text-gray-500">({data.from} – {data.to})</span>
          </h3>
          <table className="w-full text-[12px]">
            <thead>
              <tr className="text-left text-gray-500">
                <th className="py-0.5">{sv.admin.user}</th>
                <th className="text-right">{sv.admin.tokens}</th>
                <th className="text-right">{sv.admin.cost}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.users.map((u) => (
                <tr key={u.id} className="border-t border-gray-100">
                  <td className="py-1">
                    <p className={u.active ? "" : "text-gray-400 line-through"}>{u.full_name}</p>
                    <p className="text-[10px] text-gray-500">{u.email}</p>
                  </td>
                  <td className="text-right tabular-nums">{fmt.format(u.usage.input_tokens + u.usage.output_tokens)}</td>
                  <td className="text-right tabular-nums">{u.usage.cost_sek.toFixed(2)}</td>
                  <td className="pl-1 text-right">
                    {u.id !== selfId && (
                      <button type="button" className="rounded border border-gray-300 px-1.5 py-0.5 text-[11px] hover:bg-gray-100" onClick={() => void toggle(u)}>
                        {u.active ? sv.admin.deactivate : sv.admin.activate}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              <tr className="border-t border-gray-300 font-semibold">
                <td className="py-1">Totalt</td>
                <td className="text-right tabular-nums">{fmt.format(data.total.input_tokens + data.total.output_tokens)}</td>
                <td className="text-right tabular-nums">{data.total.cost_sek.toFixed(2)}</td>
                <td />
              </tr>
            </tbody>
          </table>
        </div>
      )}
      <KbUpload />
    </section>
  );
}
