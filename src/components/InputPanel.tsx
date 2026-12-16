"use client";

import { useRef, useState } from "react";
import type { DocStats } from "@/lib/document";
import { SAMPLES, type Sample } from "@/lib/samples";
import { IconFile, IconPaste, IconUpload } from "./Icons";

const ACCEPT = ".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain";

export function Counters({ stats }: { stats: DocStats }) {
  const items = [
    { label: "حرف", value: stats.chars },
    { label: "كلمة", value: stats.words },
    { label: "سطر", value: stats.lines },
    { label: "صفحة", value: stats.pages },
    { label: "صورة", value: stats.images },
  ];
  return (
    <dl className="flex flex-wrap gap-1.5 text-xs">
      {items.map((i) => (
        <div key={i.label} className="flex items-baseline gap-1 rounded-lg bg-paper px-2.5 py-1">
          <dd className="font-semibold tabular-nums text-ink">{i.value.toLocaleString("ar-EG")}</dd>
          <dt className="text-faint">{i.label}</dt>
        </div>
      ))}
    </dl>
  );
}

export function InputPanel({
  text,
  onText,
  onFile,
  onSample,
  stats,
  disabled,
}: {
  text: string;
  onText: (t: string) => void;
  onFile: (f: File) => void;
  onSample: (s: Sample) => void;
  stats: DocStats;
  disabled?: boolean;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [pasteMsg, setPasteMsg] = useState<string | null>(null);

  const quickPaste = async () => {
    try {
      const t = await navigator.clipboard.readText();
      if (!t) {
        setPasteMsg("الحافظة فارغة.");
        return;
      }
      onText(t);
      setPasteMsg(null);
    } catch {
      setPasteMsg("المتصفح منع قراءة الحافظة؛ الصق يدويًا بـ Ctrl+V داخل المربع.");
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
      <div className="flex min-w-0 flex-col rounded-2xl border border-line bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
          <Counters stats={stats} />
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={quickPaste}
              disabled={disabled}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm font-medium hover:border-line-strong hover:bg-paper disabled:opacity-50"
            >
              <IconPaste width={16} height={16} /> لصق سريع
            </button>
            {text && (
              <button type="button" onClick={() => onText("")} disabled={disabled} className="rounded-lg px-2.5 py-1.5 text-sm text-muted hover:bg-paper">
                مسح
              </button>
            )}
          </div>
        </div>
        <label htmlFor="doc-input" className="sr-only">
          نص المستند
        </label>
        <textarea
          id="doc-input"
          value={text}
          onChange={(e) => onText(e.target.value)}
          disabled={disabled}
          dir="rtl"
          spellCheck={false}
          placeholder={"الصق نص ورقة العمل أو الامتحان أو الدليل هنا...\n\nلفصل الصفحات منطقيًا اكتب سطرًا مثل:  --- صفحة 2 ---"}
          className="doc-line min-h-[340px] flex-1 resize-y rounded-b-2xl bg-transparent px-5 py-4 outline-none placeholder:font-sans placeholder:text-faint"
        />
        {pasteMsg && <p className="border-t border-line px-4 py-2 text-sm text-punct">{pasteMsg}</p>}
      </div>

      <div className="flex flex-col gap-4">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            const f = e.dataTransfer.files?.[0];
            if (f && !disabled) onFile(f);
          }}
          className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-7 text-center transition ${
            drag ? "border-accent bg-accent-soft" : "border-line-strong bg-card"
          }`}
        >
          <span className="grid h-11 w-11 place-items-center rounded-full bg-accent-soft text-accent">
            <IconUpload width={22} height={22} />
          </span>
          <p className="mt-3 font-semibold">اسحب ملف PDF هنا</p>
          <p className="mt-0.5 text-xs text-faint">أو Word ‏(.docx) أو نص ‏(.txt)</p>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={disabled}
            className="mt-3 rounded-lg bg-ink px-4 py-2 text-sm font-medium text-white hover:bg-ink/90 disabled:opacity-50"
          >
            اختيار ملف
          </button>
          <input
            ref={fileRef}
            type="file"
            accept={ACCEPT}
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onFile(f);
              e.target.value = "";
            }}
          />
          <p className="mt-3 text-[0.72rem] leading-5 text-faint">يُقرأ الملف داخل متصفحك. لا يُرسل أي نص إلى الخارج إلا عند تفعيل التدقيق بالذكاء الاصطناعي.</p>
        </div>

        <div className="rounded-2xl border border-line bg-card p-4">
          <p className="mb-2.5 text-sm font-semibold">نماذج للتجربة الفورية</p>
          <div className="flex flex-col gap-1.5">
            {SAMPLES.map((s) => (
              <button
                key={s.id}
                type="button"
                disabled={disabled}
                onClick={() => onSample(s)}
                className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-start text-sm hover:bg-paper disabled:opacity-50"
              >
                <IconFile width={16} height={16} className="text-accent" />
                <span>{s.label}</span>
                <span className="ms-auto text-xs text-faint">فيه أخطاء مقصودة</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
