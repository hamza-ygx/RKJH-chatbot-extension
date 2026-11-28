import type { PageSnapshot } from "@rkjh/shared";
import { Component, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { flashRef } from "../agent/tools";
import { getState } from "../agent/store";

const CITATION_RE =
  /\[((?:Skärm|Dok|ISA|ÅRL|ABL|BFL|BFNAR|K2|K3|RL|Revisorslagen|Byrå|BFN)[^\]\n]{0,200})\](?!\()/g;

function linkifyCitations(md: string): string {
  return md.replace(CITATION_RE, (_m, inner: string) => `[${inner}](#cite:${encodeURIComponent(inner)})`);
}

function findRefForScreenCitation(snapshot: PageSnapshot | undefined, citation: string): string | null {
  if (!snapshot) return null;
  const body = citation.replace(/^Skärm:\s*/i, "");
  const parts = body.split("›").map((p) => p.trim().toLowerCase()).filter(Boolean);
  const field = parts[parts.length - 1];
  const section = parts.length > 1 ? parts[0] : undefined;
  if (!field) return null;
  const candidates = snapshot.elements.filter((e) => e.name.toLowerCase().includes(field));
  const best =
    candidates.find((e) => section && e.section?.toLowerCase().includes(section)) ??
    candidates.find((e) => e.name.toLowerCase() === field) ??
    candidates[0];
  if (best) return best.ref;
  const table = snapshot.tables.find((t) => t.markdown.toLowerCase().includes(field));
  return table?.ref ?? null;
}

function CitationChip({ text }: { text: string }) {
  const isScreen = /^Skärm:/i.test(text);
  const cls =
    "inline-flex items-center rounded border px-1 py-0 text-[11px] leading-4 align-baseline mx-0.5 " +
    (isScreen
      ? "border-accent/40 bg-accent-light text-accent hover:bg-accent hover:text-white cursor-pointer"
      : "border-gray-300 bg-gray-100 text-gray-700");
  if (!isScreen) return <span className={cls}>{text}</span>;
  return (
    <button
      type="button"
      className={cls}
      title="Visa i Senseworks"
      onClick={() => {
        const ref = findRefForScreenCitation(getState().lastSnapshot, text);
        if (ref) void flashRef(ref);
      }}
    >
      {text}
    </button>
  );
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

class Boundary extends Component<{ fallback: string; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? <p className="whitespace-pre-wrap">{this.props.fallback}</p> : this.props.children;
  }
}

export function Markdown({ text }: { text: string }) {
  return (
    <Boundary fallback={text}>
      <MarkdownInner text={text} />
    </Boundary>
  );
}

function MarkdownInner({ text }: { text: string }) {
  return (
    <div className="md break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        urlTransform={(url) => (url.startsWith("#cite:") || /^https?:/i.test(url) ? url : "")}
        components={{
          a({ href, children }) {
            if (href?.startsWith("#cite:")) return <CitationChip text={safeDecode(href.slice(6))} />;
            if (!href) return <span>{children}</span>;
            let host: string;
            try {
              host = new URL(href).hostname;
            } catch {
              return <span>{children}</span>;
            }
            return (
              <a
                href={href}
                target="_blank"
                rel="noreferrer noopener"
                className="text-gray-700 underline decoration-dotted"
                onClick={(e) => {
                  if (!window.confirm(`Öppna extern länk?\n\n${href}\n\nKontrollera att adressen inte innehåller klientdata.`)) e.preventDefault();
                }}
              >
                {children} <span className="text-[10px] text-gray-500">({host} ↗)</span>
              </a>
            );
          },
          img() {
            return null;
          },
        }}
      >
        {linkifyCitations(text)}
      </ReactMarkdown>
    </div>
  );
}
