"use client";

import type { DocMode } from "@/lib/types";

const MODES: { id: DocMode; label: string; hint: string }[] = [
  { id: "worksheet", label: "ورقة عمل", hint: "تعليمات وأسئلة وفراغات" },
  { id: "exam", label: "امتحان / اختبار", hint: "وضوح كل سؤال وتسلسله" },
  { id: "guide", label: "دليل / مرجع", hint: "مصطلحات وشيفرة محمية" },
  { id: "auto", label: "تلقائي / عام", hint: "يُستدل من المحتوى" },
];

export function ModeSelector({ value, onChange, disabled }: { value: DocMode; onChange: (m: DocMode) => void; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-label="نوع المستند" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {MODES.map((m) => {
        const active = m.id === value;
        return (
          <button
            key={m.id}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            onClick={() => onChange(m.id)}
            className={`group rounded-xl border px-3.5 py-2.5 text-start transition disabled:opacity-60 ${
              active ? "border-accent bg-accent text-white shadow-[0_6px_16px_-8px_rgba(15,92,77,0.6)]" : "border-line bg-card hover:border-line-strong"
            }`}
          >
            <span className="block text-[0.95rem] font-semibold">{m.label}</span>
            <span className={`block text-xs ${active ? "text-white/80" : "text-faint"}`}>{m.hint}</span>
          </button>
        );
      })}
    </div>
  );
}
