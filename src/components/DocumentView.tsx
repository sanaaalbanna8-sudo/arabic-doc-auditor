"use client";

import { memo, useEffect, useMemo, useRef, type ReactNode } from "react";
import type { DocImage, DocModel, Finding } from "@/lib/types";
import type { Edited } from "@/lib/fixes";
import { locate } from "@/lib/fixes";
import { invisibleName } from "@/lib/arabic";
import { positionLabel } from "@/lib/rules/images";
import { IconImage } from "./Icons";

const INV_RE = /([​-‏‪-‮⁦-⁩﻿­؜\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]| |\t)/;

/** يعرض النص مع إظهار الأحرف الخفية والمسافات الخاصة بشارات صغيرة. */
function renderVisible(s: string, key: string): ReactNode[] {
  const parts = s.split(INV_RE);
  return parts.map((p, i) => {
    if (i % 2 === 0) return p;
    if (p === " ") return <span key={`${key}-${i}`} className="ws" title="مسافة غير منكسرة">{" "}</span>;
    if (p === "\t") return <span key={`${key}-${i}`} className="ws" title="Tab">{"    "}</span>;
    return (
      <span key={`${key}-${i}`} className="inv" title={invisibleName(p)}>
        {invisibleName(p).split(" ").pop()}
      </span>
    );
  });
}

interface LineProps {
  page: number;
  line: number;
  text: string | null;
  original: string;
  marks: Finding[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  flash: boolean;
}

const Line = memo(function Line({ page, line, text, original, marks, selectedId, onSelect, flash }: LineProps) {
  const deleted = text === null;
  const changed = !deleted && text !== original;
  const content = deleted ? original : text;

  const nodes = useMemo(() => {
    if (deleted) return renderVisible(content, "d");
    const spans: { start: number; end: number; f: Finding }[] = [];
    for (const f of marks) {
      if (f.col < 0) continue;
      const at = locate(content, f.original, f.col);
      if (at < 0) continue;
      const end = Math.max(at + f.original.length, at + 1);
      spans.push({ start: at, end: Math.min(end, Math.max(content.length, at + 1)), f });
    }
    spans.sort((a, b) => a.start - b.start || b.end - a.end);
    const out: ReactNode[] = [];
    let pos = 0;
    for (const s of spans) {
      if (s.start < pos) continue;
      if (s.start > pos) out.push(...renderVisible(content.slice(pos, s.start), `t${pos}`));
      const piece = content.slice(s.start, s.end) || " ";
      out.push(
        <mark
          key={s.f.id}
          role="button"
          tabIndex={0}
          title={s.f.title}
          onClick={(e) => {
            e.stopPropagation();
            onSelect(s.f.id);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") onSelect(s.f.id);
          }}
          className={`mark mark-${s.f.category} text-inherit ${selectedId === s.f.id ? "active" : ""}`}
        >
          {/^\s+$/.test(piece) ? <span className="ws">{piece}</span> : renderVisible(piece, s.f.id)}
        </mark>,
      );
      pos = s.end;
    }
    if (pos < content.length) out.push(...renderVisible(content.slice(pos), `t${pos}`));
    return out;
  }, [content, deleted, marks, selectedId, onSelect]);

  const hasMarks = marks.length > 0;
  return (
    <div
      id={`ln-${page}-${line}`}
      data-line={line}
      className={`group grid grid-cols-[3.2rem_1fr] items-start rounded-md ${flash ? "flash" : ""} ${changed ? "bg-accent-soft/40" : ""}`}
    >
      <span
        className={`select-none pt-[0.42rem] text-center font-mono text-[0.72rem] tabular-nums ${hasMarks ? "font-semibold text-lang" : "text-faint"}`}
        dir="ltr"
      >
        {line}
      </span>
      <div
        className={`doc-line min-h-[2.05em] border-s-2 ps-3 ${deleted ? "border-lang/40 text-faint line-through" : changed ? "border-accent" : hasMarks ? "border-lang/30" : "border-transparent"}`}
        dir="auto"
      >
        {content === "" && !deleted ? <span className="text-xs text-line-strong">¶</span> : nodes}
      </div>
    </div>
  );
});

function ImageChip({ im, findings, onSelect }: { im: DocImage; findings: Finding[]; onSelect: (id: string) => void }) {
  const issues = findings.filter((f) => f.imageId === im.id && f.rule !== "image.inventory" && f.status === "open");
  const inventory = findings.find((f) => f.imageId === im.id && f.rule === "image.inventory");
  const target = issues[0] ?? inventory;
  return (
    <button
      type="button"
      id={`img-${im.id}`}
      onClick={() => target && onSelect(target.id)}
      className={`my-1.5 ms-[3.2rem] flex max-w-md items-center gap-3 rounded-xl border bg-card p-2 text-start shadow-sm transition hover:shadow ${
        issues.length ? "border-img" : "border-line"
      }`}
    >
      {im.thumb ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={im.thumb} alt={`معاينة الصورة ${im.index}`} className="h-16 w-20 shrink-0 rounded-md border border-line bg-paper object-contain" />
      ) : (
        <span className="grid h-16 w-20 shrink-0 place-items-center rounded-md bg-img-soft text-img">
          <IconImage width={22} height={22} />
        </span>
      )}
      <span className="min-w-0 text-sm">
        <span className="block font-semibold text-img">
          صورة {im.index} — {positionLabel(im)}
        </span>
        <span className="block text-xs text-muted">
          {im.lineBefore ? `بعد السطر ${im.lineBefore}` : "في بداية الصفحة"}
          {im.lineAfter ? ` · قبل السطر ${im.lineAfter}` : ""}
          {im.box ? ` · ${Math.round(im.box.w * im.box.h * 100)}% من الصفحة` : ""}
        </span>
        <span className={`mt-0.5 block text-xs ${issues.length ? "text-lang" : "text-accent"}`}>
          {issues.length ? `${issues.length} ملاحظة على الصورة` : "لا ملاحظات على الموضع"}
        </span>
      </span>
    </button>
  );
}

export function DocumentView({
  doc,
  edited,
  findings,
  selected,
  onSelect,
  flashKey,
  pageFilter,
}: {
  doc: DocModel;
  edited: Edited;
  findings: Finding[];
  selected: Finding | null;
  onSelect: (id: string) => void;
  flashKey: number;
  pageFilter: number | "all";
}) {
  const byLine = useMemo(() => {
    const m = new Map<string, Finding[]>();
    for (const f of findings) {
      if (f.status !== "open" || f.category === "images") continue;
      const k = `${f.page}:${f.line}`;
      const arr = m.get(k);
      if (arr) arr.push(f);
      else m.set(k, [f]);
    }
    return m;
  }, [findings]);

  const containerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!selected) return;
    const id = selected.imageId && selected.category === "images" ? `img-${selected.imageId}` : `ln-${selected.page}-${selected.line}`;
    const el = document.getElementById(id);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [selected, flashKey]);

  const pages = pageFilter === "all" ? doc.pages : doc.pages.filter((p) => p.number === pageFilter);

  return (
    <div ref={containerRef} className="flex flex-col gap-5">
      {doc.notes.length > 0 && (
        <ul className="rounded-xl border border-line bg-card px-4 py-3 text-sm text-muted">
          {doc.notes.map((n) => (
            <li key={n} className="list-inside list-disc">
              {n}
            </li>
          ))}
        </ul>
      )}
      {pages.map((page) => {
        const pi = page.number - 1;
        const lines = edited[pi] ?? page.lines;
        const imagesAt = new Map<number, DocImage[]>();
        for (const im of page.images) {
          const k = im.lineBefore;
          imagesAt.set(k, [...(imagesAt.get(k) ?? []), im]);
        }
        const pageIssues = findings.filter((f) => f.page === page.number && f.status === "open" && f.rule !== "image.inventory").length;
        return (
          <section key={page.number} className="doc-page rounded-2xl border border-line bg-card shadow-[0_1px_0_rgba(0,0,0,0.02)]">
            <header className="sticky top-0 z-10 flex items-center justify-between gap-2 rounded-t-2xl border-b border-line bg-card/95 px-4 py-2 backdrop-blur">
              <h3 className="text-sm font-semibold">{page.label}</h3>
              <span className="text-xs text-muted">
                {page.lines.length} سطرًا{page.images.length ? ` · ${page.images.length} صورة` : ""} ·{" "}
                <span className={pageIssues ? "font-semibold text-lang" : "text-accent"}>{pageIssues ? `${pageIssues} ملاحظة` : "سليمة"}</span>
              </span>
            </header>
            <div className="px-2 py-3 sm:px-3">
              {(imagesAt.get(0) ?? []).map((im) => (
                <ImageChip key={im.id} im={im} findings={findings} onSelect={onSelect} />
              ))}
              {page.lines.length === 0 && (
                <div className="px-4 py-6 text-center text-sm text-muted">
                  لا يوجد نص قابل للاستخراج في هذه الصفحة.
                  {page.render && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={page.render} alt={`صورة ${page.label}`} className="mx-auto mt-3 max-h-80 rounded-lg border border-line" />
                  )}
                </div>
              )}
              {page.lines.map((orig, li) => (
                <div key={li}>
                  <Line
                    page={page.number}
                    line={li + 1}
                    text={lines[li] === undefined ? orig : lines[li]}
                    original={orig}
                    marks={byLine.get(`${page.number}:${li + 1}`) ?? []}
                    selectedId={selected?.id ?? null}
                    onSelect={onSelect}
                    flash={!!selected && selected.page === page.number && selected.line === li + 1 && flashKey > 0}
                  />
                  {(imagesAt.get(li + 1) ?? []).map((im) => (
                    <ImageChip key={im.id} im={im} findings={findings} onSelect={onSelect} />
                  ))}
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
