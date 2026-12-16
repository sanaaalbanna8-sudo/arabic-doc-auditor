"use client";

import { memo } from "react";
import type { DocModel, Finding } from "@/lib/types";
import { CATEGORY_LABEL, SEVERITY_LABEL } from "@/lib/types";
import { locate } from "@/lib/fixes";
import { visualize } from "@/lib/arabic";
import { IconCheck, IconCopy, IconX } from "./Icons";

const CAT_STYLE: Record<Finding["category"], string> = {
  language: "bg-lang-soft text-lang",
  punctuation: "bg-punct-soft text-punct",
  formatting: "bg-fmt-soft text-fmt",
  images: "bg-img-soft text-img",
};
const SEV_DOT: Record<Finding["severity"], string> = {
  error: "bg-lang",
  warning: "bg-punct",
  info: "bg-faint",
};
const SOURCE_LABEL: Record<Finding["source"], string> = { local: "فحص محلي", ai: "ذكاء اصطناعي", vision: "فحص بصري" };

function snippet(line: string, f: Finding): { before: string; hit: string; after: string } {
  const at = f.col >= 0 ? locate(line, f.original, f.col) : -1;
  if (at < 0) return { before: "", hit: f.original, after: "" };
  const s = Math.max(0, at - 28);
  const e = Math.min(line.length, at + f.original.length + 28);
  return {
    before: (s > 0 ? "…" : "") + line.slice(s, at),
    hit: line.slice(at, at + f.original.length),
    after: line.slice(at + f.original.length, e) + (e < line.length ? "…" : ""),
  };
}

export const FindingCard = memo(function FindingCard({
  f,
  doc,
  currentLine,
  selected,
  applicable,
  onSelect,
  onApply,
  onIgnore,
  onRestore,
  onCopy,
}: {
  f: Finding;
  doc: DocModel;
  currentLine: string | null;
  selected: boolean;
  applicable: boolean;
  onSelect: (id: string) => void;
  onApply: (id: string) => void;
  onIgnore: (id: string) => void;
  onRestore: (id: string) => void;
  onCopy: (text: string) => void;
}) {
  const page = doc.pages[f.page - 1];
  const pageLabel = doc.paged ? `صفحة ${f.page}` : page?.label.split(" — ")[0].split(" /")[0] ?? "نص مباشر";
  const isImage = f.category === "images";
  const img = isImage && f.imageId ? page?.images.find((i) => i.id === f.imageId) : undefined;
  const sn = !isImage && currentLine !== null ? snippet(currentLine, f) : null;
  const done = f.status !== "open";
  const showOriginal = !isImage && (f.original.trim() !== "" || f.deleteLine);

  return (
    <article
      onClick={() => onSelect(f.id)}
      className={`finding-card cursor-pointer rounded-xl border bg-card p-3.5 transition ${
        selected ? "border-ink shadow-[0_6px_20px_-12px_rgba(28,34,48,0.5)]" : "border-line hover:border-line-strong"
      } ${done ? "opacity-60" : ""}`}
    >
      <header className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 rounded-md bg-ink px-2 py-0.5 text-[0.78rem] font-semibold text-white">
          {pageLabel}
          <span className="text-white/50">·</span>
          السطر {f.line}
        </span>
        <span className={`rounded-md px-2 py-0.5 text-[0.75rem] font-medium ${CAT_STYLE[f.category]}`}>{CATEGORY_LABEL[f.category]}</span>
        <span className="inline-flex items-center gap-1 text-[0.72rem] text-muted">
          <span className={`h-1.5 w-1.5 rounded-full ${SEV_DOT[f.severity]}`} />
          {SEVERITY_LABEL[f.severity]}
        </span>
        <span className="ms-auto text-[0.7rem] text-faint">{SOURCE_LABEL[f.source]}</span>
      </header>

      <h4 className="mt-2 text-[0.95rem] font-semibold leading-6">{f.title}</h4>

      {img && (
        <div className="mt-2 flex items-center gap-3">
          {img.thumb && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={img.thumb} alt={`الصورة ${img.index}`} className="h-14 w-20 rounded-md border border-line bg-paper object-contain" />
          )}
          <p className="text-xs text-muted">{f.original}</p>
        </div>
      )}

      {showOriginal && (
        <div className="mt-2 grid gap-1.5 text-sm">
          <div className="rounded-lg bg-paper px-2.5 py-1.5">
            <span className="me-1.5 text-[0.72rem] font-semibold text-faint">النص الحالي</span>
            {f.deleteLine ? (
              <span className="text-muted">سطر فارغ</span>
            ) : sn ? (
              <span className="font-[family-name:var(--font-doc)]" dir="auto">
                {visualize(sn.before)}
                <mark className={`mark mark-${f.category} text-inherit`}>{visualize(sn.hit) || "␣"}</mark>
                {visualize(sn.after)}
              </span>
            ) : (
              <span className="font-[family-name:var(--font-doc)]">{visualize(f.original)}</span>
            )}
          </div>
          <div className="rounded-lg bg-accent-soft/60 px-2.5 py-1.5">
            <span className="me-1.5 text-[0.72rem] font-semibold text-accent">المقترح</span>
            {f.deleteLine ? (
              <span>حذف السطر</span>
            ) : f.suggestion === null ? (
              <span className="text-muted">مراجعة يدوية</span>
            ) : f.suggestion === "" ? (
              <span>حذف «{visualize(f.original)}»</span>
            ) : (
              <span className="font-[family-name:var(--font-doc)] font-medium text-accent-ink" dir="auto">
                {visualize(f.suggestion)}
              </span>
            )}
          </div>
        </div>
      )}
      {isImage && f.suggestion && (
        <p className="mt-2 rounded-lg bg-accent-soft/60 px-2.5 py-1.5 text-sm">
          <span className="me-1.5 text-[0.72rem] font-semibold text-accent">الإجراء</span>
          {f.suggestion}
        </p>
      )}

      <p className="mt-2 text-[0.82rem] leading-6 text-muted">{f.explanation}</p>

      <footer className="mt-2.5 flex flex-wrap items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
        {f.status === "open" ? (
          <>
            {applicable && (
              <button
                type="button"
                onClick={() => onApply(f.id)}
                className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-[0.82rem] font-medium text-white hover:bg-accent-ink"
              >
                <IconCheck width={14} height={14} strokeWidth={2.4} /> اعتماد التعديل
              </button>
            )}
            <button type="button" onClick={() => onIgnore(f.id)} className="inline-flex items-center gap-1 rounded-lg border border-line px-3 py-1.5 text-[0.82rem] hover:bg-paper">
              <IconX width={14} height={14} /> تجاهل
            </button>
            <button
              type="button"
              onClick={() => onCopy(f.suggestion ?? f.original)}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[0.82rem] text-muted hover:bg-paper"
              title="نسخ المقترح"
            >
              <IconCopy width={14} height={14} /> نسخ
            </button>
          </>
        ) : (
          <>
            <span className="text-[0.8rem] font-medium text-muted">
              {f.status === "applied" ? "✓ تم اعتماد التعديل" : f.status === "ignored" ? "تم التجاهل" : "انتهت بتعديل آخر على السطر"}
            </span>
            {f.status === "ignored" && (
              <button type="button" onClick={() => onRestore(f.id)} className="rounded-lg px-2 py-1 text-[0.8rem] text-accent hover:bg-accent-soft">
                تراجع
              </button>
            )}
          </>
        )}
      </footer>
    </article>
  );
});
