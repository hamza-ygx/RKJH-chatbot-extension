import { AUTOSAVE_DETECTED } from "@rkjh/shared";
import { diffWordsWithSpace } from "diff";
import { useState } from "react";
import { decide, useStore, type PendingFill } from "../agent/store";
import { sv } from "../i18n/sv";

function Diff({ before, after }: { before: string; after: string }) {
  const parts = diffWordsWithSpace(before, after);
  return (
    <div className="max-h-48 overflow-auto whitespace-pre-wrap rounded border border-gray-200 bg-white p-2 text-[12px] leading-5">
      {parts.map((p, i) =>
        p.added ? (
          <ins key={i} className="bg-green-100 text-green-900 no-underline">{p.value}</ins>
        ) : p.removed ? (
          <del key={i} className="bg-red-100 text-red-900">{p.value}</del>
        ) : (
          <span key={i}>{p.value}</span>
        ),
      )}
    </div>
  );
}

function StatusLine({ f }: { f: PendingFill }) {
  const map: Record<string, [string, string]> = {
    approved: [sv.fill.approved, "text-green-700"],
    rejected: [sv.fill.rejected + (f.comment ? ` — ${f.comment}` : ""), "text-gray-600"],
    timeout: [sv.fill.timeout, "text-gray-600"],
    failed: [sv.fill.failed, "text-red-700"],
    blocked: [f.blockReason ? sv.fill.blockedReason[f.blockReason] : sv.fill.blocked, "text-red-700"],
  };
  const v = map[f.status];
  return v ? <p className={`text-[12px] font-medium ${v[1]}`}>{v[0]}</p> : null;
}

function FillCard({ f }: { f: PendingFill }) {
  const [comment, setComment] = useState("");
  const [showReject, setShowReject] = useState(false);
  const pending = f.status === "pending";
  const overwrites = f.mode === "replace" && f.currentValue.trim().length > 0;
  return (
    <div className="rounded-md border border-accent/30 bg-accent-light/50 p-2.5 space-y-2" role="group" aria-label={sv.fill.title}>
      <div className="flex items-baseline justify-between gap-2">
        <p className="font-semibold text-accent">{sv.fill.title}</p>
        <span className="text-[11px] text-gray-500">{sv.fill.mode[f.mode]}</span>
      </div>
      {f.status !== "blocked" && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-2 text-[12px]">
          <dt className="text-gray-500">{sv.fill.field}</dt>
          <dd className="font-medium">{f.label}</dd>
          {f.section && (
            <>
              <dt className="text-gray-500">{sv.fill.section}</dt>
              <dd>{f.section}</dd>
            </>
          )}
          <dt className="text-gray-500">{sv.fill.reason}</dt>
          <dd>{f.reason || "—"}</dd>
        </dl>
      )}
      {f.status !== "blocked" && <Diff before={f.currentValue} after={f.proposedValue} />}
      {overwrites && pending && <p className="text-[12px] font-medium text-amber-700">{sv.fill.overwriteWarning}</p>}
      {pending ? (
        <div className="space-y-1.5">
          {showReject && (
            <input
              className="w-full rounded border border-gray-300 px-2 py-1 text-[12px]"
              placeholder={sv.fill.commentPlaceholder}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              maxLength={500}
            />
          )}
          <div className="flex gap-2">
            <button
              type="button"
              className="rounded bg-accent px-3 py-1 text-[12px] font-semibold text-white hover:bg-accent-dark"
              onClick={() => decide(f.id, { status: "approved" })}
            >
              {sv.fill.approve}
            </button>
            <button
              type="button"
              className="rounded border border-gray-300 bg-white px-3 py-1 text-[12px] hover:bg-gray-100"
              onClick={() => (showReject ? decide(f.id, { status: "rejected", comment: comment.trim() || undefined }) : setShowReject(true))}
            >
              {sv.fill.reject}
            </button>
          </div>
        </div>
      ) : (
        <StatusLine f={f} />
      )}
    </div>
  );
}

export function FillCards() {
  const fills = useStore((s) => s.pendingFills);
  const pending = fills.filter((f) => f.status === "pending");
  if (fills.length === 0) return null;
  return (
    <div className="space-y-2">
      {AUTOSAVE_DETECTED && pending.length > 0 && (
        <p className="rounded border border-amber-400 bg-amber-50 px-2 py-1 text-[12px] font-semibold text-amber-900" role="alert">
          {sv.autosaveWarning}
        </p>
      )}
      {!AUTOSAVE_DETECTED && pending.length > 1 && (
        <button
          type="button"
          className="w-full rounded bg-accent px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-accent-dark"
          onClick={() => pending.forEach((f) => decide(f.id, { status: "approved" }))}
        >
          {sv.fill.approveAll(pending.length)}
        </button>
      )}
      {[...fills.filter((f) => f.status !== "pending").slice(-3), ...pending].map((f) => (
        <FillCard key={f.id} f={f} />
      ))}
    </div>
  );
}
