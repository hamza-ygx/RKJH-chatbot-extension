import type { MeResponse } from "@rkjh/shared";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, setUnauthorizedHandler } from "../../src/api/client";
import { cancelRun } from "../../src/agent/loop";
import { resetConversation, setState, useStore } from "../../src/agent/store";
import { signOut, supabase } from "../../src/auth/supabase";
import { config } from "../../src/config";
import { sv } from "../../src/i18n/sv";
import { AdminView } from "../../src/ui/Admin";
import { ChatView, Composer } from "../../src/ui/Chat";
import { MemoryView } from "../../src/ui/Memory";
import { ConversationList, DebugView, FilledDrawer, Header, ModeBar, TestBanner, type View } from "../../src/ui/Panels";
import { StatusBar } from "../../src/ui/Status";

function Login({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error: err } = await supabase().auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (err) {
      setError(/banned/i.test(err.message) ? sv.login.inactive : sv.login.failed);
      return;
    }
    setPassword("");
    onDone();
  };

  return (
    <form onSubmit={submit} className="mx-auto mt-8 w-full max-w-xs space-y-2 px-4">
      <h2 className="text-[15px] font-semibold text-accent">{sv.login.title}</h2>
      <label className="block text-[12px]">
        {sv.login.email}
        <input className="mt-0.5 w-full rounded border border-gray-300 px-2 py-1.5" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label className="block text-[12px]">
        {sv.login.password}
        <input className="mt-0.5 w-full rounded border border-gray-300 px-2 py-1.5" type="password" autoComplete="current-password" required minLength={12} value={password} onChange={(e) => setPassword(e.target.value)} />
      </label>
      {error && (
        <p className="text-[12px] text-red-700" role="alert">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy} className="w-full rounded bg-accent px-3 py-1.5 font-semibold text-white hover:bg-accent-dark disabled:opacity-60">
        {busy ? sv.login.busy : sv.login.submit}
      </button>
    </form>
  );
}

export default function App() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [view, setView] = useState<View>("chat");
  const [meError, setMeError] = useState<string | null>(null);
  const usageVersion = useStore((s) => s.usageVersion);

  const logout = useCallback(async () => {
    cancelRun();
    await signOut();
    resetConversation();
    setState({ filled: [], lastSnapshot: undefined, lastScreenshotUrl: undefined });
    setMe(null);
    setAuthed(false);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => void logout());
    void supabase()
      .auth.getSession()
      .then(({ data }) => setAuthed(!!data.session));
    const { data: sub } = supabase().auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") setAuthed(false);
      else if (session) setAuthed(true);
    });
    return () => sub.subscription.unsubscribe();
  }, [logout]);

  useEffect(() => {
    if (!authed) return;
    api<MeResponse>("/api/me").then(
      (r) => {
        setMe(r);
        setState({ userName: r.profile.full_name });
        setMeError(null);
      },
      (e: { messageSv?: string }) => setMeError(e.messageSv ?? sv.errors.generic),
    );
  }, [authed, usageVersion]);

  if (authed === null) return null;

  return (
    <div className="flex h-full flex-col">
      {authed ? (
        <Header me={me} view={view} setView={setView} onLogout={() => void logout()} showDebug={config.isDev} />
      ) : (
        <header className="bg-accent px-3 py-2 text-[14px] font-semibold text-white">{sv.appName}</header>
      )}
      <TestBanner />
      {!authed ? (
        <Login onDone={() => setAuthed(true)} />
      ) : (
        <>
          {meError && <p className="bg-red-50 px-3 py-1 text-[12px] text-red-800">{meError}</p>}
          {view === "chat" && (
            <>
              <ModeBar />
              <StatusBar />
              <ChatView />
              <Composer />
            </>
          )}
          {view === "conversations" && <ConversationList onOpen={() => setView("chat")} />}
          {view === "filled" && <FilledDrawer />}
          {view === "memory" && <MemoryView />}
          {view === "admin" && me?.profile.role === "admin" && <AdminView selfId={me.profile.id} />}
          {view === "debug" && config.isDev && <DebugView />}
        </>
      )}
    </div>
  );
}
