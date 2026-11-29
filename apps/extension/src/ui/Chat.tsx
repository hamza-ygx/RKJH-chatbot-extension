import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { cancelRun, sendMessage } from "../agent/loop";
import { useStore, type ChatItem } from "../agent/store";
import { sv } from "../i18n/sv";
import { FillCards } from "./FillCards";
import { Markdown } from "./Markdown";

function Item({ item }: { item: ChatItem }) {
  switch (item.kind) {
    case "user":
      return (
        <div className="ml-6 rounded-md bg-accent px-2.5 py-1.5 text-white whitespace-pre-wrap break-words">{item.text}</div>
      );
    case "assistant":
      return (
        <div className="mr-2 rounded-md border border-gray-200 bg-white px-2.5 py-1.5">
          <Markdown text={item.text} />
          {item.streaming && <span className="inline-block h-3 w-1.5 animate-pulse bg-gray-400 align-middle" />}
        </div>
      );
    case "activity":
      return (
        <p className="flex items-center gap-1.5 text-[12px] text-gray-500" aria-live="polite">
          {!item.done && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-gray-400" />}
          {item.done ? "✓ " : ""}
          {item.text}
        </p>
      );
    case "error":
      return (
        <p className="rounded border border-red-200 bg-red-50 px-2 py-1 text-[12px] text-red-800" role="alert">
          {item.text}
        </p>
      );
    case "notice":
      return <p className="text-[12px] italic text-gray-600">{item.text}</p>;
  }
}

export function ChatView() {
  const items = useStore((s) => s.items);
  const fills = useStore((s) => s.pendingFills);
  const userName = useStore((s) => s.userName?.split(" ")[0]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [items, fills]);

  return (
    <div className="flex-1 space-y-2 overflow-y-auto px-3 py-2" aria-live="polite">
      {items.length === 0 && (
        <div className="pt-6 text-center">
          <p className="text-[14px] font-semibold text-accent">{sv.greeting(userName ?? "")}</p>
          <p className="mt-1 text-[12px] text-gray-500">{sv.greetingHint}</p>
        </div>
      )}
      {items.map((i) => (
        <Item key={i.id} item={i} />
      ))}
      <FillCards />
      <div ref={end} />
    </div>
  );
}

export function Composer() {
  const running = useStore((s) => s.running);
  const readOnly = useStore((s) => s.readOnly);
  const [text, setText] = useState("");

  const submit = () => {
    const t = text.trim();
    if (!t || running) return;
    setText("");
    void sendMessage(t);
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  if (readOnly) return null;
  return (
    <div className="border-t border-gray-200 bg-white p-2">
      <textarea
        className="block w-full resize-none rounded border border-gray-300 px-2 py-1.5 focus:border-accent focus:outline-none"
        rows={3}
        placeholder={sv.composer.placeholder}
        aria-label={sv.composer.placeholder}
        value={text}
        maxLength={20000}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKey}
      />
      <div className="mt-1 flex items-center justify-between">
        <span className="text-[11px] text-gray-500">{sv.composer.hint}</span>
        {running ? (
          <button type="button" className="rounded border border-red-300 bg-red-50 px-3 py-1 text-[12px] font-semibold text-red-800 hover:bg-red-100" onClick={cancelRun}>
            {sv.composer.cancel}
          </button>
        ) : (
          <button
            type="button"
            className="rounded bg-accent px-3 py-1 text-[12px] font-semibold text-white hover:bg-accent-dark disabled:opacity-50"
            disabled={!text.trim()}
            onClick={submit}
          >
            {sv.composer.send}
          </button>
        )}
      </div>
    </div>
  );
}
