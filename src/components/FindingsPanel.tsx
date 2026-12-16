"use client";

import { useMemo } from "react";
import type { Category, DocModel, Finding } from "@/lib/types";
import { CATEGORY_LABEL } from "@/lib/types";
import { canApply, type Edited } from "@/lib/fixes";
import { FindingCard } from "./FindingCard";
import { IconCopy, IconDownload, IconSearch, IconWand } from "./Icons";

export type Tab = "all" | Category;

export interface Filters {
  tab: Tab;
  page: number | "all";
  search: string;
  showResolved: boolean;
  hideInventory: boolean;
}

const KPI: { id: Tab; label: string; tone: string }[] = [
  { id: "all", label: "إجمالي الملاحظات", tone: "text-ink" },
  { id: "language", label: "لغوية ونحوية وإملائية", tone: "text-lang" },
  { id: "punctuation", label: "علامات الترقيم", tone: "text-punct" },
  { id: "formatting", label: "مشاكل التنسيق", tone: "text-fmt" },
  { id: "images", label: "ملاحظات الصور", tone: "text-img" },
];

export function matchesFilters(f: Finding, filters: Filters): boolean {
  if (!filters.showResolved && f.status !== "open") return false;
  if (filters.hideInventory && f.rule === "image.inventory") return false;
  if (filters.tab !== "all" && f.category !== filters.tab) return false;
  if (filters.page !== "all" && f.page !== filters.page) return false;
  if (filters.search) {
    const q = filters.search.trim();
    if (q && !`${f.title} ${f.original} ${f.suggestion ?? ""} ${f.explanation}`.includes(q)) return false;
  }
  return true;
}

export function FindingsPanel({
  doc,
  edited,
  findings,
  filters,
  setFilters,
  selectedId,
  onSelect,
  onApply,
  onIgnore,
  onRestore,
  onCopy,
  onApplyAll,
  onCopyText,
  onDownload,
  onExportCsv,
}: {
  doc: DocModel;
  edited: Edited;
  findings: Finding[];
  filters: Filters;
  setFilters: (f: Filters) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onApply: (id: string) => void;
  onIgnore: (id: string) => void;
  onRestore: (id: string) => void;
  onCopy: (t: string) => void;
  onApplyAll: () => void;
  onCopyText: () => void;
  onDownload: () => void;
  onExportCsv: () => void;
}) {
  const counted = findings.filter((f) => f.status === "open" && f.rule !== "image.inventory");
  const counts = useMemo(() => {
    const c: Record<Tab, number> = { all: 0, language: 0, punctuation: 0, formatting: 0, images: 0 };
    for (const f of counted) {
      c.all++;
      c[f.category]++;
    }
    return c;
  }, [counted]);

  const pageCounts = useMemo(() => {
    const m = new Map<number, number>();
    for (const f of counted) m.set(f.page, (m.get(f.page) ?? 0) + 1);
    return m;
  }, [counted]);

  const visible = useMemo(() => findings.filter((f) => matchesFilters(f, filters)), [findings, filters]);
  const autoCount = visible.filter((f) => f.status === "open" && f.autoFix && canApply(f, edited)).length;
  const applied = findings.filter((f) => f.status === "applied").length;

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 xl:grid-cols-5">
        {KPI.map((k) => (
          <button
            key={k.id}
            type="button"
            onClick={() => setFilters({ ...filters, tab: k.id })}
            className={`rounded-xl border bg-card px-3 py-2.5 text-start transition ${filters.tab === k.id ? "border-ink" : "border-line hover:border-line-strong"} ${
              k.id === "all" ? "col-span-2 sm:col-span-1" : ""
            }`}
          >
            <span className={`block text-2xl font-semibold tabular-nums ${k.tone}`}>{counts[k.id].toLocaleString("ar-EG")}</span>
            <span className="block text-[0.72rem] leading-4 text-muted">{k.label}</span>
          </button>
        ))}
      </div>

      <div role="tablist" aria-label="تصنيف الملاحظات" className="flex gap-1 overflow-x-auto rounded-xl bg-card p-1 ring-1 ring-line">
        {(["all", "language", "punctuation", "formatting", "images"] as Tab[]).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={filters.tab === t}
            type="button"
            onClick={() => setFilters({ ...filters, tab: t })}
            className={`shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium transition ${filters.tab === t ? "bg-ink text-white" : "text-muted hover:bg-paper"}`}
          >
            {t === "all" ? "الكل" : CATEGORY_LABEL[t]}
            <span className={`ms-1.5 text-xs tabular-nums ${filters.tab === t ? "text-white/70" : "text-faint"}`}>{counts[t]}</span>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">بحث في الملاحظات</span>
          <IconSearch width={16} height={16} className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-faint" />
          <input
            value={filters.search}
            onChange={(e) => setFilters({ ...filters, search: e.target.value })}
            placeholder="بحث في الملاحظات..."
            className="w-full rounded-lg border border-line bg-card py-1.5 ps-8 pe-3 text-sm outline-none focus:border-accent"
          />
        </label>
        <label className="flex items-center gap-1.5 text-sm">
          <span className="text-muted">الصفحة</span>
          <select
            value={filters.page === "all" ? "all" : String(filters.page)}
            onChange={(e) => setFilters({ ...filters, page: e.target.value === "all" ? "all" : Number(e.target.value) })}
            className="rounded-lg border border-line bg-card px-2 py-1.5 text-sm outline-none focus:border-accent"
          >
            <option value="all">كل الصفحات</option>
            {doc.pages.map((p) => (
              <option key={p.number} value={p.number}>
                {doc.paged ? `صفحة ${p.number}` : p.label.split(" — ")[0].split(" /")[0]} ({pageCounts.get(p.number) ?? 0})
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={filters.showResolved} onChange={(e) => setFilters({ ...filters, showResolved: e.target.checked })} className="accent-[#0f5c4d]" />
          إظهار المعتمدة والمتجاهلة {applied ? `(${applied} معتمدة)` : ""}
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={filters.hideInventory} onChange={(e) => setFilters({ ...filters, hideInventory: e.target.checked })} className="accent-[#0f5c4d]" />
          إخفاء جرد الصور السليمة
        </label>
      </div>

      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={onApplyAll}
          disabled={autoCount === 0}
          className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-sm font-medium text-white hover:bg-accent-ink disabled:cursor-not-allowed disabled:opacity-40"
        >
          <IconWand width={16} height={16} /> تطبيق جميع التعديلات المقترحة ({autoCount})
        </button>
        <button type="button" onClick={onCopyText} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-2 text-sm hover:bg-paper">
          <IconCopy width={16} height={16} /> نسخ النص المصحّح
        </button>
        <button type="button" onClick={onDownload} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-2 text-sm hover:bg-paper">
          <IconDownload width={16} height={16} /> تحميل النص المصحّح (.txt)
        </button>
        <button type="button" onClick={onExportCsv} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm text-muted hover:bg-card">
          <IconDownload width={16} height={16} /> تقرير الملاحظات (.csv)
        </button>
      </div>

      <h3 className="mt-1 text-sm font-semibold">
        قائمة الأخطاء والملاحظات <span className="font-normal text-faint">({visible.length})</span>
      </h3>
      <div className="scroll-thin flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pe-1 pb-4">
        {visible.length === 0 && (
          <p className="rounded-xl border border-dashed border-line-strong bg-card px-4 py-8 text-center text-sm text-muted">
            {counts.all === 0 ? "لا توجد ملاحظات مفتوحة. المستند سليم حسب الفحوص المفعّلة." : "لا توجد ملاحظات تطابق التصفية الحالية."}
          </p>
        )}
        {visible.map((f) => (
          <FindingCard
            key={f.id}
            f={f}
            doc={doc}
            currentLine={edited[f.page - 1]?.[f.line - 1] ?? null}
            selected={f.id === selectedId}
            applicable={canApply(f, edited)}
            onSelect={onSelect}
            onApply={onApply}
            onIgnore={onIgnore}
            onRestore={onRestore}
            onCopy={onCopy}
          />
        ))}
      </div>
    </div>
  );
}
