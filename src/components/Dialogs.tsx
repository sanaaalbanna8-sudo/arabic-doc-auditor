"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { AuditSettings, Finding } from "@/lib/types";
import { DEFAULT_MODEL, MODEL_OPTIONS, PROVIDER_ENV, PROVIDER_LABEL, providerOf } from "@/lib/ai/protocol";
import { checkServer, type ServerInfo } from "@/lib/ai/run";
import { visualize } from "@/lib/arabic";
import { IconShield, IconX } from "./Icons";

function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className={`m-auto w-[calc(100%-2rem)] ${wide ? "max-w-2xl" : "max-w-lg"} rounded-2xl border border-line bg-card p-0 text-ink shadow-2xl backdrop:bg-ink/40 backdrop:backdrop-blur-[2px]`}
      dir="rtl"
    >
      <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
        <h2 className="text-base font-semibold">{title}</h2>
        <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-muted hover:bg-paper" aria-label="إغلاق">
          <IconX />
        </button>
      </div>
      <div className="max-h-[75vh] overflow-y-auto px-5 py-4">{children}</div>
    </dialog>
  );
}

function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-3 py-2">
      <span>
        <span className="block text-sm font-medium">{label}</span>
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
      <span className="relative mt-0.5 inline-flex shrink-0">
        <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="h-6 w-11 rounded-full bg-line-strong transition peer-checked:bg-accent" />
        <span className="absolute start-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition peer-checked:-translate-x-5" />
      </span>
    </label>
  );
}

export function SettingsDialog({
  open,
  onClose,
  settings,
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  settings: AuditSettings;
  onSave: (s: AuditSettings) => void;
}) {
  const [s, setS] = useState(settings);
  const [server, setServer] = useState<ServerInfo | null>(null);
  const provider = providerOf(s.model);
  const keyField = provider === "gemini" ? "geminiKey" : "apiKey";
  useEffect(() => {
    // يُركَّب الحوار عند فتحه فقط، فتُقرأ الإعدادات الحالية في useState مباشرة
    if (!open) return;
    let alive = true;
    checkServer().then((r) => alive && setServer(r));
    return () => {
      alive = false;
    };
  }, [open]);

  return (
    <Modal open={open} onClose={onClose} title="إعدادات التدقيق بالذكاء الاصطناعي">
      <div className="divide-y divide-line">
        <Toggle
          checked={s.aiEnabled}
          onChange={(v) => setS({ ...s, aiEnabled: v })}
          label="التدقيق اللغوي والنحوي العميق بالذكاء الاصطناعي"
          hint="يُرسل النص على مقاطع مرتبة إلى Claude أو Gemini. الفحوص المحلية تعمل دائمًا حتى دون مفتاح."
        />
        <Toggle
          checked={s.visionEnabled}
          onChange={(v) => setS({ ...s, visionEnabled: v })}
          label="الفحص البصري للصور والصفحات الممسوحة"
          hint="تُرسل صورة كل صفحة فيها صور (أو بلا نص) لمراجعة موضع الصور وجودتها."
        />
        <div className="py-3">
          <p className="mb-2 text-sm font-medium">مزود الذكاء الاصطناعي</p>
          <div className="grid grid-cols-2 gap-2">
            {(["claude", "gemini"] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setS({ ...s, model: p === provider ? s.model : DEFAULT_MODEL[p] })}
                className={`rounded-xl border px-3 py-2.5 text-sm font-medium ${p === provider ? "border-accent bg-accent-soft/50 text-accent-ink" : "border-line hover:border-line-strong"}`}
              >
                {PROVIDER_LABEL[p]}
                {server?.providers?.[p] && <span className="ms-1 text-xs font-normal text-accent">· مفتاح على الخادم</span>}
              </button>
            ))}
          </div>
        </div>
        <div className="py-3">
          <p className="mb-2 text-sm font-medium">طريقة الاتصال</p>
          <div className="grid gap-2">
            {(
              [
                ["server", "عبر خادم التطبيق (موصى به عند النشر)", `المفتاح في متغير البيئة ${PROVIDER_ENV[provider]} على الخادم ولا يصل إلى المتصفح.`],
                ["browser", "اتصال مباشر من المتصفح", "للنسخة الثابتة (GitHub Pages) أو الاستعمال الشخصي: يُحفظ المفتاح في هذا المتصفح فقط (localStorage)."],
              ] as const
            ).map(([id, label, hint]) => (
              <label key={id} className={`flex cursor-pointer gap-2.5 rounded-xl border px-3 py-2.5 ${s.connection === id ? "border-accent bg-accent-soft/50" : "border-line"}`}>
                <input type="radio" name="conn" checked={s.connection === id} onChange={() => setS({ ...s, connection: id })} className="mt-1 accent-[#0f5c4d]" />
                <span>
                  <span className="block text-sm font-medium">{label}</span>
                  <span className="block text-xs text-muted">{hint}</span>
                </span>
              </label>
            ))}
          </div>
          {server && (
            <p className={`mt-2 text-xs ${server.reachable && server.serverKey ? "text-accent" : "text-punct"}`}>
              {server.reachable
                ? server.serverKey
                  ? `✓ الخادم متاح وفيه مفتاح: ${(["claude", "gemini"] as const).filter((p) => server.providers?.[p]).map((p) => PROVIDER_LABEL[p]).join("، ")}.`
                  : "الخادم متاح لكن بلا مفتاح: أضف ANTHROPIC_API_KEY أو GEMINI_API_KEY، أو أدخل مفتاحك أدناه."
                : "لا يوجد خادم API في هذا النشر (نسخة ثابتة): اختر الاتصال المباشر من المتصفح."}
            </p>
          )}
          {server?.needsCode && s.connection === "server" && (
            <div className="mt-3">
              <label className="block text-sm font-medium" htmlFor="access-code">
                رمز الدخول
              </label>
              <input
                id="access-code"
                type="password"
                autoComplete="off"
                dir="ltr"
                value={s.accessCode}
                onChange={(e) => setS({ ...s, accessCode: e.target.value.trim() })}
                className="mt-1.5 w-full rounded-lg border border-line bg-paper px-3 py-2 font-mono text-sm outline-none focus:border-accent"
              />
              <p className="mt-1.5 text-xs text-muted">الرمز الذي أعطاك إياه صاحب الموقع. يحمي مفتاح الخادم من الاستعمال دون إذن.</p>
            </div>
          )}
        </div>
        <div className="py-3">
          <label className="block text-sm font-medium" htmlFor="api-key">
            مفتاح {provider === "gemini" ? "Google Gemini API" : "Anthropic API"} (اختياري)
          </label>
          <input
            id="api-key"
            type="password"
            autoComplete="off"
            dir="ltr"
            value={s[keyField]}
            onChange={(e) => setS({ ...s, [keyField]: e.target.value.trim() })}
            placeholder={provider === "gemini" ? "AIza..." : "sk-ant-..."}
            className="mt-1.5 w-full rounded-lg border border-line bg-paper px-3 py-2 font-mono text-sm outline-none focus:border-accent"
          />
          <p className="mt-1.5 flex gap-1.5 text-xs leading-5 text-muted">
            <IconShield width={15} height={15} className="mt-0.5 shrink-0 text-accent" />
            يُحفظ في متصفحك فقط ولا يُكتب في أي ملف. لا تضع المفاتيح في الشيفرة ولا ترفعها إلى Git أبدًا؛ عند النشر استعمل متغيرات البيئة.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3 py-3">
          <label className="text-sm">
            <span className="mb-1 block font-medium">النموذج</span>
            <select value={s.model} onChange={(e) => setS({ ...s, model: e.target.value })} className="w-full rounded-lg border border-line bg-paper px-2 py-2 text-sm">
              {MODEL_OPTIONS.filter((m) => m.provider === provider).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium">عمق التدقيق</span>
            <select value={s.effort} onChange={(e) => setS({ ...s, effort: e.target.value as AuditSettings["effort"] })} className="w-full rounded-lg border border-line bg-paper px-2 py-2 text-sm">
              <option value="low">سريع</option>
              <option value="medium">متوسط</option>
              <option value="high">صارم (موصى به)</option>
              <option value="xhigh">صارم جدًا (أبطأ)</option>
            </select>
          </label>
        </div>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        {s[keyField] && (
          <button type="button" onClick={() => setS({ ...s, [keyField]: "" })} className="me-auto rounded-lg px-3 py-2 text-sm text-lang hover:bg-lang-soft">
            حذف المفتاح
          </button>
        )}
        <button type="button" onClick={onClose} className="rounded-lg border border-line px-4 py-2 text-sm hover:bg-paper">
          إلغاء
        </button>
        <button
          type="button"
          onClick={() => {
            onSave(s);
            onClose();
          }}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-ink"
        >
          حفظ
        </button>
      </div>
    </Modal>
  );
}

export function ApplyAllDialog({
  open,
  onClose,
  items,
  scope,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  items: Finding[];
  scope: string;
  onConfirm: () => void;
}) {
  return (
    <Modal open={open} onClose={onClose} title="تطبيق جميع التعديلات المقترحة" wide>
      <p className="text-sm text-muted">
        سيُطبَّق <strong className="text-ink">{items.length}</strong> تعديلًا مؤكدًا ({scope}). ملاحظات «المراجعة» والإجراءات اليدوية لا تُطبَّق تلقائيًا. يمكنك مراجعة
        النص بعدها، وأرقام الصفحات والأسطر تبقى كما هي.
      </p>
      <ol className="scroll-thin mt-3 max-h-80 divide-y divide-line overflow-y-auto rounded-xl border border-line text-sm">
        {items.slice(0, 200).map((f) => (
          <li key={f.id} className="grid grid-cols-[auto_1fr] gap-x-3 px-3 py-2">
            <span className="text-xs font-semibold text-muted tabular-nums">
              ص{f.page} · س{f.line}
            </span>
            <span className="min-w-0 truncate" dir="auto">
              {f.deleteLine ? (
                "حذف سطر فارغ زائد"
              ) : (
                <>
                  <span className="text-lang line-through">{visualize(f.original) || "␣"}</span>
                  <span className="mx-1.5 text-faint">←</span>
                  <span className="font-medium text-accent">{f.suggestion === "" ? "(حذف)" : visualize(f.suggestion ?? "")}</span>
                </>
              )}
              <span className="ms-2 text-xs text-faint">{f.title}</span>
            </span>
          </li>
        ))}
        {items.length > 200 && <li className="px-3 py-2 text-xs text-muted">و{items.length - 200} تعديلًا آخر...</li>}
      </ol>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="rounded-lg border border-line px-4 py-2 text-sm hover:bg-paper">
          إلغاء
        </button>
        <button
          type="button"
          onClick={() => {
            onConfirm();
            onClose();
          }}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-ink"
        >
          تطبيق {items.length} تعديلًا
        </button>
      </div>
    </Modal>
  );
}

export function ConfirmDialog({ open, onClose, title, body, confirmLabel, onConfirm }: { open: boolean; onClose: () => void; title: string; body: string; confirmLabel: string; onConfirm: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title={title}>
      <p className="text-sm text-muted">{body}</p>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="rounded-lg border border-line px-4 py-2 text-sm hover:bg-paper">
          إلغاء
        </button>
        <button
          type="button"
          onClick={() => {
            onConfirm();
            onClose();
          }}
          className="rounded-lg bg-ink px-4 py-2 text-sm font-medium text-white"
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
