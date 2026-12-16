"use client";

import { useEffect, useRef } from "react";
import { IconCheck, IconRefresh, IconX } from "./Icons";

export interface StageView {
  id: string;
  label: string;
  state: "pending" | "active" | "done" | "skipped" | "failed";
}

export interface LogEntry {
  id: number;
  text: string;
  tone?: "normal" | "ok" | "warn" | "error";
}

export function ProgressBar({ value, running }: { value: number; running: boolean }) {
  const pct = Math.max(0, Math.min(100, Math.round(value * 100)));
  return (
    <div className="bar-track" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <div className={`bar-fill ${running ? "running" : ""}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function ProgressPanel({
  title,
  subtitle,
  value,
  running,
  status,
  stages,
  log,
  onCancel,
  onRetry,
  retryLabel,
  meta,
}: {
  title: string;
  subtitle?: string;
  value: number;
  running: boolean;
  status: string;
  stages?: StageView[];
  log?: LogEntry[];
  onCancel?: () => void;
  onRetry?: () => void;
  retryLabel?: string;
  meta?: { label: string; value: string }[];
}) {
  const logRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [log?.length]);
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);

  return (
    <section className="fade-up rounded-2xl border border-line bg-card p-4 sm:p-5" aria-live="polite">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-base font-semibold">{title}</h3>
          {subtitle && <p className="truncate text-sm text-muted" dir="auto">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-2">
          <span className="font-mono text-2xl font-semibold tabular-nums text-accent" dir="ltr">
            {pct}%
          </span>
          {running && onCancel && (
            <button type="button" onClick={onCancel} className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-sm hover:bg-paper">
              <IconX width={15} height={15} /> إلغاء
            </button>
          )}
          {!running && onRetry && (
            <button type="button" onClick={onRetry} className="inline-flex items-center gap-1 rounded-lg border border-accent px-2.5 py-1.5 text-sm text-accent hover:bg-accent-soft">
              <IconRefresh width={15} height={15} /> {retryLabel ?? "إعادة المحاولة"}
            </button>
          )}
        </div>
      </div>

      <div className="mt-3">
        <ProgressBar value={value} running={running} />
      </div>
      <p className="mt-2 flex items-center gap-2 text-sm text-ink">
        {running && <span className="pulse-dot inline-block h-2 w-2 rounded-full bg-accent" />}
        <span dir="auto">{status}</span>
      </p>

      {meta && meta.length > 0 && (
        <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
          {meta.map((m) => (
            <div key={m.label} className="flex gap-1.5">
              <dt className="text-faint">{m.label}:</dt>
              <dd className="font-medium" dir="auto">
                {m.value}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {stages && stages.length > 0 && (
        <ol className="mt-4 grid gap-1.5 sm:grid-cols-2">
          {stages.map((s, i) => (
            <li key={s.id} className="flex items-center gap-2 text-sm">
              <span
                className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[0.68rem] font-semibold ${
                  s.state === "done"
                    ? "bg-accent text-white"
                    : s.state === "active"
                      ? "bg-accent-soft text-accent ring-2 ring-accent/40"
                      : s.state === "failed"
                        ? "bg-lang-soft text-lang"
                        : "bg-paper text-faint"
                }`}
              >
                {s.state === "done" ? <IconCheck width={12} height={12} strokeWidth={3} /> : s.state === "failed" ? "!" : i + 1}
              </span>
              <span className={s.state === "pending" || s.state === "skipped" ? "text-faint" : ""}>
                {s.label}
                {s.state === "skipped" && " — غير مفعّل"}
              </span>
            </li>
          ))}
        </ol>
      )}

      {log && log.length > 0 && (
        <ol ref={logRef} className="scroll-thin mt-4 max-h-40 overflow-y-auto rounded-xl bg-paper px-3 py-2 text-[0.82rem] leading-6">
          {log.map((l) => (
            <li
              key={l.id}
              dir="auto"
              className={l.tone === "error" ? "text-lang" : l.tone === "warn" ? "text-punct" : l.tone === "ok" ? "text-accent" : "text-muted"}
            >
              {l.text}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
