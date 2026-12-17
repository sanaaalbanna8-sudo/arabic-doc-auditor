"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AuditSettings, DocMode, DocModel, Finding } from "@/lib/types";
import { DEFAULT_SETTINGS, MODE_LABEL, CATEGORY_LABEL } from "@/lib/types";
import { docStats, fromPastedText, linesToText, totalLines } from "@/lib/document";
import { runLocalAudit, sortFindings } from "@/lib/localAudit";
import { applyAll, applyFinding, canApply, initialEdited, type Edited } from "@/lib/fixes";
import { buildSegments, checkServer, userKeyFor, coverage, mergeAi, runAiText, runAiVision, type SegmentStatus } from "@/lib/ai/run";
import { AI_ERROR_TEXT, DEFAULT_MODEL, PROVIDER_ENV, PROVIDER_LABEL, providerOf, type AiErrorCode } from "@/lib/ai/protocol";
import { formatBytes, type ExtractProgress } from "@/lib/extract/common";
import type { Sample } from "@/lib/samples";
import { ModeSelector } from "./ModeSelector";
import { InputPanel, Counters } from "./InputPanel";
import { ProgressPanel, type LogEntry, type StageView } from "./ProgressPanel";
import { DocumentView } from "./DocumentView";
import { FindingsPanel, matchesFilters, type Filters } from "./FindingsPanel";
import { ApplyAllDialog, ConfirmDialog, SettingsDialog } from "./Dialogs";
import { IconEdit, IconPlay, IconRefresh, IconSettings, IconSpark } from "./Icons";

type Phase = "input" | "extracting" | "ready" | "auditing" | "done";

const SETTINGS_KEY = "arabic-auditor-settings-v1";

const STAGES: { id: string; label: string }[] = [
  { id: "index", label: "فهرسة الصفحات والسطور" },
  { id: "chars", label: "الأحرف والمسافات والإملاء والترقيم" },
  { id: "structure", label: "الترقيم والعناوين والبنية" },
  { id: "images", label: "التحقق من مواضع الصور" },
  { id: "ai", label: "التدقيق اللغوي والنحوي العميق (AI)" },
  { id: "vision", label: "الفحص البصري للصور (AI)" },
  { id: "merge", label: "دمج النتائج وإزالة التكرار" },
];

interface UploadState {
  name: string;
  size: number;
  progress: ExtractProgress;
  error?: string;
}

function download(name: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export default function AuditorApp() {
  const [mode, setMode] = useState<DocMode>("auto");
  const [settings, setSettings] = useState<AuditSettings>(DEFAULT_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [text, setText] = useState("");
  const [doc, setDoc] = useState<DocModel | null>(null);
  const [edited, setEdited] = useState<Edited>([]);
  const [findings, setFindings] = useState<Finding[]>([]);
  const [phase, setPhase] = useState<Phase>("input");
  const [upload, setUpload] = useState<UploadState | null>(null);
  const [stages, setStages] = useState<StageView[]>([]);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState("");
  const [log, setLog] = useState<LogEntry[]>([]);
  const [segments, setSegments] = useState<SegmentStatus[]>([]);
  const [summary, setSummary] = useState<{ lines: number; chars: number; covered: number; total: number; ms: number; aiSkipped?: string } | null>(null);
  const [visionNotes, setVisionNotes] = useState<{ page: number; text: string }[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [flashKey, setFlashKey] = useState(0);
  const [filters, setFilters] = useState<Filters>({ tab: "all", page: "all", search: "", showResolved: false, hideInventory: false });
  const [applyAllOpen, setApplyAllOpen] = useState(false);
  const [editConfirm, setEditConfirm] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const logId = useRef(0);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) setSettings({ ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<AuditSettings>) });
    } catch {
      /* إعدادات تالفة: تُتجاهل */
    }
  }, []);

  const saveSettings = (s: AuditSettings) => {
    setSettings(s);
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
    } catch {
      /* التخزين غير متاح */
    }
  };

  const showToast = useCallback((t: string) => {
    setToast(t);
    window.setTimeout(() => setToast(null), 2400);
  }, []);

  const addLog = useCallback((t: string, tone: LogEntry["tone"] = "normal") => {
    logId.current += 1;
    const id = logId.current;
    setLog((l) => [...l.slice(-200), { id, text: t, tone }]);
  }, []);

  const setStage = (id: string, state: StageView["state"]) => setStages((s) => s.map((x) => (x.id === id ? { ...x, state } : x)));

  const stats = useMemo(() => (doc ? docStats(doc) : docStats(null, text)), [doc, text]);
  const selected = useMemo(() => findings.find((f) => f.id === selectedId) ?? null, [findings, selectedId]);
  const correctedText = useMemo(() => (doc ? linesToText(doc, edited) : text), [doc, edited, text]);

  // ---------- الإدخال ----------
  const resetResults = () => {
    setFindings([]);
    setSegments([]);
    setSummary(null);
    setVisionNotes([]);
    setSelectedId(null);
    setLog([]);
    setStages([]);
    setProgress(0);
  };

  const onSample = (s: Sample) => {
    setMode(s.mode);
    setText(s.text);
    setDoc(null);
    resetResults();
    setPhase("input");
  };

  const onFile = async (file: File) => {
    const ext = file.name.toLowerCase().split(".").pop();
    if (!["pdf", "docx", "txt"].includes(ext ?? "")) {
      showToast("صيغة غير مدعومة. استعمل PDF أو DOCX أو TXT.");
      return;
    }
    resetResults();
    const ac = new AbortController();
    abortRef.current = ac;
    setPhase("extracting");
    setUpload({ name: file.name, size: file.size, progress: { phase: "read", fraction: 0, message: "جاري رفع الملف..." } });
    const onProgress = (p: ExtractProgress) => setUpload((u) => (u ? { ...u, progress: p } : u));
    try {
      let d: DocModel;
      if (ext === "pdf") d = await (await import("@/lib/extract/pdf")).extractPdf(file, onProgress, ac.signal);
      else if (ext === "docx") d = await (await import("@/lib/extract/docx")).extractDocx(file, onProgress, ac.signal);
      else d = await (await import("@/lib/extract/docx")).extractTxt(file, onProgress, ac.signal);
      setDoc(d);
      setEdited(initialEdited(d));
      setText("");
      setPhase("ready");
      if (totalLines(d) === 0 && d.pages.every((p) => p.images.length === 0)) showToast("لم يُعثر على نص في الملف.");
    } catch (e) {
      const cancelled = e instanceof DOMException && e.name === "AbortError";
      setUpload((u) => (u ? { ...u, error: cancelled ? "أُلغي الرفع." : `تعذرت قراءة الملف: ${e instanceof Error ? e.message : ""}` } : u));
      setPhase("input");
    }
  };

  // ---------- التدقيق ----------
  const startAudit = async (fromDoc?: DocModel) => {
    let d = fromDoc ?? doc;
    if (!d) {
      if (!text.trim()) {
        showToast("الصق نصًا أو ارفع ملفًا أولًا.");
        return;
      }
      d = fromPastedText(text);
    }
    setDoc(d);
    const ed = initialEdited(d);
    setEdited(ed);
    resetResults();
    const ac = new AbortController();
    abortRef.current = ac;
    const t0 = performance.now();
    const aiOn = settings.aiEnabled;
    const visionOn = settings.visionEnabled && d.pages.some((p) => p.render);
    setStages(
      STAGES.map((s) => ({
        ...s,
        state: (s.id === "ai" && !aiOn) || (s.id === "vision" && !visionOn) ? "skipped" : "pending",
      })),
    );
    setPhase("auditing");
    const localWeight = aiOn ? 0.18 : 0.9;
    const aiEnd = visionOn ? 0.86 : 0.97;
    const nLines = totalLines(d);
    const doc0 = d;

    try {
      setStage("index", "active");
      setStatus("فهرسة الصفحات والسطور...");
      addLog(`نوع المستند: ${MODE_LABEL[mode]} — ${d.pages.length} صفحة، ${nLines} سطرًا، ${stats.images || d.pages.reduce((n, p) => n + p.images.length, 0)} صورة`);
      setStage("index", "done");

      setStage("chars", "active");
      let structureStarted = false;
      let imagesStarted = false;
      const local = await runLocalAudit(
        d,
        mode,
        (p) => {
          setStatus(p.message);
          if (p.stage === "chars") {
            setProgress(localWeight * 0.8 * p.fraction);
            addLog(p.message);
          } else if (p.stage === "structure" && !structureStarted) {
            structureStarted = true;
            setStage("chars", "done");
            setStage("structure", "active");
            addLog("مراجعة علامات الترقيم والتنسيق والترقيم البنيوي على مستوى المستند...");
          } else if (p.stage === "images" && !imagesStarted) {
            imagesStarted = true;
            setStage("structure", "done");
            setStage("images", "active");
            setProgress(localWeight * 0.95);
            addLog("التحقق من مواضع الصور...");
          }
        },
        ac.signal,
      );
      setStage("images", "done");
      setFindings(sortFindings(local.findings));
      setProgress(localWeight);
      const openLocal = local.findings.filter((f) => f.rule !== "image.inventory").length;
      addLog(`الفحص المحلي: ${local.linesChecked} سطرًا و${local.charsChecked.toLocaleString("ar-EG")} حرفًا — ${openLocal} ملاحظة`, "ok");

      let covered = 0;
      let total = 0;
      // تحقق من توفر مفتاح قبل إرسال أي نص
      let aiSkipped: string | undefined;
      // الإعدادات المستعملة في هذا التشغيل (قد يتغير النموذج إن كان الخادم يملك مفتاح مزود آخر فقط)
      let run = settings;
      if (aiOn || visionOn) {
        const provider = providerOf(settings.model);
        if (settings.connection === "browser") {
          if (!userKeyFor(settings)) aiSkipped = `لا يوجد مفتاح ${PROVIDER_LABEL[provider]} في الإعدادات (الاتصال المباشر من المتصفح).`;
        } else if (!userKeyFor(settings)) {
          const srv = await checkServer();
          const other = provider === "claude" ? "gemini" : "claude";
          if (!srv.reachable) aiSkipped = "لا يوجد خادم API في هذا النشر: اختر «اتصال مباشر من المتصفح» وأدخل مفتاحك في الإعدادات.";
          else if (!srv.providers?.[provider] && srv.providers?.[other]) {
            run = { ...settings, model: DEFAULT_MODEL[other] };
            addLog(`الخادم لا يملك مفتاح ${PROVIDER_LABEL[provider]}؛ سيُستعمل ${PROVIDER_LABEL[other]} (${run.model}).`, "warn");
          } else if (!srv.serverKey) aiSkipped = `الخادم بلا مفتاح: أضف ${PROVIDER_ENV[provider]} إلى متغيرات البيئة أو أدخل مفتاحك في الإعدادات.`;
          if (!aiSkipped && srv.needsCode && !settings.accessCode) aiSkipped = "هذا الموقع يحتاج رمز دخول: أدخله في الإعدادات.";
        }
        if (aiSkipped) {
          addLog(`لم يُشغَّل التدقيق بالذكاء الاصطناعي — ${aiSkipped} النتائج الحالية من الفحوص المحلية الحتمية.`, "warn");
          if (aiOn) setStage("ai", "failed");
          if (visionOn) setStage("vision", "failed");
        }
      }
      if (aiOn && !aiSkipped) {
        setStage("ai", "active");
        const segs = buildSegments(d);
        const cov = coverage(d, segs);
        covered = cov.covered;
        total = cov.total;
        addLog(`تقسيم النص إلى ${segs.length} مقطعًا متداخلًا يغطي ${cov.covered} من ${cov.total} سطرًا غير فارغ`);
        const statuses: SegmentStatus[] = segs.map((s) => ({ segment: s, state: "pending" }));
        setSegments(statuses);
        await runTextSegments(doc0, statuses, ac.signal, localWeight, aiEnd, run);
      } else if (!aiOn) {
        addLog("التدقيق بالذكاء الاصطناعي غير مفعّل — تم الاكتفاء بالفحوص المحلية الحتمية.", "warn");
      }

      if (visionOn && !aiSkipped) {
        setStage("vision", "active");
        const pagesWithImages = doc0.pages.filter((p) => p.render);
        let k = 0;
        await runAiVision(
          doc0,
          mode,
          run,
          (page, found, sum, err) => {
            k++;
            setProgress(aiEnd + (0.97 - aiEnd) * (k / pagesWithImages.length));
            if (err) addLog(`الفحص البصري للصفحة ${page}: ${AI_ERROR_TEXT[err as AiErrorCode] ?? err}`, "error");
            else addLog(`الفحص البصري للصفحة ${page}: ${found.length} ملاحظة`, "ok");
            if (sum) setVisionNotes((v) => [...v, { page, text: sum }]);
            if (found.length) setFindings((prev) => sortFindings(mergeAi(prev, found)));
          },
          ac.signal,
        );
        setStage("vision", "done");
      }

      setStage("merge", "active");
      setStatus("دمج النتائج وإزالة التكرار...");
      setStage("merge", "done");
      setProgress(1);
      const ms = performance.now() - t0;
      setSummary({ lines: local.linesChecked, chars: local.charsChecked, covered, total, ms, aiSkipped });
      setStatus(`اكتمل التدقيق الشامل في ${(ms / 1000).toFixed(1)} ث`);
      addLog("اكتمل التدقيق الشامل.", "ok");
      setPhase("done");
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") {
        addLog("أُلغي التدقيق. النتائج المعروضة جزئية.", "warn");
        setStatus("أُلغي التدقيق — النتائج جزئية");
      } else {
        addLog(`خطأ: ${e instanceof Error ? e.message : String(e)}`, "error");
        setStatus("توقف التدقيق بسبب خطأ");
      }
      setStages((s) => s.map((x) => (x.state === "active" ? { ...x, state: "failed" } : x)));
      setPhase("done");
    }
  };

  const runSettingsRef = useRef<AuditSettings>(settings);
  const runTextSegments = async (d: DocModel, statuses: SegmentStatus[], signal: AbortSignal, from: number, to: number, runSettings?: AuditSettings) => {
    let lastErr: string | undefined;
    if (runSettings) runSettingsRef.current = runSettings;
    await runAiText(
      d,
      mode,
      runSettings ?? runSettingsRef.current,
      statuses,
      (st, found, p) => {
        setSegments(st);
        setStatus(p.message);
        setProgress(from + (to - from) * (p.done / Math.max(1, p.total)));
        if (found.length) setFindings((prev) => sortFindings(mergeAi(prev, found)));
        const failed = st.find((s) => s.state === "failed" && s.error && s.error !== lastErr);
        if (failed?.error) {
          lastErr = failed.error;
          addLog(`${p.message} — ${AI_ERROR_TEXT[failed.error as AiErrorCode] ?? failed.error}`, "error");
        } else if (p.message.includes("✓")) addLog(p.message, "ok");
        else addLog(p.message);
      },
      signal,
    );
    const failed = statuses.filter((s) => s.state === "failed").length;
    const reviewedMismatch = statuses.filter((s) => s.state === "ok" && s.reviewed !== undefined && s.reviewed < s.segment.lines.length);
    setStage("ai", failed ? "failed" : "done");
    if (failed) addLog(`تعذر فحص ${failed} مقطعًا بالذكاء الاصطناعي. استعمل «إعادة فحص المقاطع الفاشلة».`, "error");
    if (reviewedMismatch.length) addLog(`تنبيه: ${reviewedMismatch.length} مقطعًا أفاد النموذج بفحص أسطر أقل من المرسلة.`, "warn");
  };

  const retryFailed = async () => {
    if (!doc) return;
    const ac = new AbortController();
    abortRef.current = ac;
    setPhase("auditing");
    setStage("ai", "active");
    const statuses = segments.map((s) => (s.state === "failed" ? { ...s, state: "pending" as const, error: undefined } : s));
    setSegments(statuses);
    try {
      await runTextSegments(doc, statuses, ac.signal, 0.2, 1);
      setProgress(1);
      setStatus("اكتملت إعادة الفحص");
    } catch {
      setStatus("أُلغيت إعادة الفحص");
    }
    setPhase("done");
  };

  const cancel = () => abortRef.current?.abort();

  // ---------- التعديلات ----------
  const onSelect = useCallback((id: string) => {
    setSelectedId(id);
    setFlashKey((k) => k + 1);
  }, []);

  const onApply = useCallback(
    (id: string) => {
      const f = findings.find((x) => x.id === id);
      if (!f) return;
      const r = applyFinding(f, edited, findings);
      if (r.ok) {
        setEdited(r.edited);
        setFindings(r.findings);
      } else showToast("لم يعد النص الأصلي موجودًا في السطر.");
    },
    [findings, edited, showToast],
  );
  const onIgnore = useCallback((id: string) => setFindings((fs) => fs.map((f) => (f.id === id ? { ...f, status: "ignored" } : f))), []);
  const onRestore = useCallback((id: string) => setFindings((fs) => fs.map((f) => (f.id === id ? { ...f, status: "open" } : f))), []);
  const onCopy = useCallback(
    async (t: string) => {
      try {
        await navigator.clipboard.writeText(t);
        showToast("تم النسخ");
      } catch {
        showToast("تعذر النسخ");
      }
    },
    [showToast],
  );

  const applyTargets = useMemo(
    () => findings.filter((f) => matchesFilters(f, filters) && f.status === "open" && f.autoFix && canApply(f, edited)),
    [findings, filters, edited],
  );
  const confirmApplyAll = () => {
    const ids = new Set(applyTargets.map((f) => f.id));
    const r = applyAll(edited, findings, (f) => ids.has(f.id));
    setEdited(r.edited);
    setFindings(r.findings);
    showToast(`تم تطبيق ${r.count} تعديلًا`);
  };

  const exportCsv = () => {
    if (!doc) return;
    const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const rows = [["الصفحة", "السطر", "النوع", "الخطورة", "العنوان", "النص الحالي", "المقترح", "الشرح", "المصدر", "الحالة"].map(esc).join(",")];
    for (const f of findings) {
      rows.push(
        [
          doc.paged ? String(f.page) : "نص مباشر",
          String(f.line),
          CATEGORY_LABEL[f.category],
          f.severity,
          f.title,
          f.original,
          f.deleteLine ? "حذف السطر" : (f.suggestion ?? "مراجعة يدوية"),
          f.explanation,
          f.source,
          f.status,
        ]
          .map(esc)
          .join(","),
      );
    }
    download(`${(doc.fileName ?? "تقرير").replace(/\.[^.]+$/, "")}-ملاحظات.csv`, "﻿" + rows.join("\r\n"), "text/csv;charset=utf-8");
  };

  const backToEdit = () => {
    setText(correctedText);
    setDoc(null);
    resetResults();
    setPhase("input");
  };

  const reauditCorrected = () => {
    if (!doc) return;
    const next: DocModel = {
      ...doc,
      pages: doc.pages.map((p, i) => {
        const lines = (edited[i] ?? p.lines).filter((l): l is string => l !== null);
        return { ...p, lines, geom: lines.length === p.lines.length ? p.geom : undefined };
      }),
    };
    void startAudit(next);
  };

  // ---------- العرض ----------
  const busy = phase === "auditing" || phase === "extracting";
  const failedSegs = segments.filter((s) => s.state === "failed").length;
  const showWorkspace = doc && (phase === "ready" || phase === "auditing" || phase === "done");
  const hasResults = findings.length > 0 || phase === "done";
  const remaining = findings.filter((f) => f.status === "open" && f.rule !== "image.inventory").length;

  return (
    <div className="mx-auto flex min-h-screen max-w-[1500px] flex-col px-3 pb-10 sm:px-6">
      <header className="flex items-center justify-between gap-3 py-4">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-accent text-lg font-bold text-white shadow-sm">ت</span>
          <div>
            <h1 className="text-lg font-bold leading-6 sm:text-xl">مدقق النصوص والامتحانات والأدلة العربية</h1>
            <p className="text-xs text-muted sm:text-sm">لغوي ونحوي وإملائي · علامات الترقيم · التنسيق · مواضع الصور — مع رقم الصفحة والسطر لكل ملاحظة</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-line bg-card px-3 py-2 text-sm hover:border-line-strong"
        >
          <IconSettings />
          <span className="hidden sm:inline">الإعدادات</span>
          <span className={`h-2 w-2 rounded-full ${settings.aiEnabled ? "bg-accent" : "bg-line-strong"}`} title={settings.aiEnabled ? "الذكاء الاصطناعي مفعّل" : "فحص محلي فقط"} />
        </button>
      </header>

      <section className="rounded-2xl border border-line bg-card/60 p-3 sm:p-4">
        <div className="mb-2.5 flex items-center justify-between">
          <h2 className="text-sm font-semibold">نوع المستند</h2>
          <span className="text-xs text-faint">يكيّف قواعد التدقيق مع المادة</span>
        </div>
        <ModeSelector value={mode} onChange={setMode} disabled={busy} />
      </section>

      <main className="mt-4 flex flex-col gap-4">
        {(phase === "input" || phase === "extracting") && (
          <>
            <InputPanel text={text} onText={setText} onFile={onFile} onSample={onSample} stats={stats} disabled={busy} />
            {upload && (phase === "extracting" || upload.error) && (
              <ProgressPanel
                title={upload.error ? "تعذر رفع الملف" : "رفع الملف وتجهيزه"}
                subtitle={upload.name}
                value={upload.progress.fraction}
                running={phase === "extracting"}
                status={upload.error ?? upload.progress.message}
                onCancel={cancel}
                meta={[
                  { label: "الحجم", value: formatBytes(upload.size) },
                  ...(upload.progress.pages ? [{ label: "الصفحات", value: String(upload.progress.pages) }] : []),
                  ...(upload.progress.images !== undefined ? [{ label: "الصور", value: String(upload.progress.images) }] : []),
                ]}
              />
            )}
          </>
        )}

        {(phase === "input" || phase === "ready") && (
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void startAudit()}
              disabled={busy || (!doc && !text.trim())}
              className="inline-flex items-center gap-2 rounded-2xl bg-accent px-6 py-3.5 text-base font-semibold text-white shadow-[0_10px_24px_-12px_rgba(15,92,77,0.7)] transition hover:bg-accent-ink disabled:cursor-not-allowed disabled:opacity-40"
            >
              <IconPlay /> ابدأ التدقيق الشامل
            </button>
            <p className="text-sm text-muted">
              {settings.aiEnabled ? (
                <>
                  <IconSpark width={15} height={15} className="me-1 inline text-accent" />
                  فحص محلي لكل حرف + تدقيق لغوي عميق بالذكاء الاصطناعي
                </>
              ) : (
                "فحص محلي حتمي لكل حرف وسطر (الذكاء الاصطناعي غير مفعّل)"
              )}
            </p>
            {doc && phase === "ready" && (
              <span className="ms-auto flex items-center gap-2 text-sm text-muted">
                <Counters stats={stats} />
                <button type="button" onClick={() => { setDoc(null); setUpload(null); setPhase("input"); }} className="rounded-lg px-2 py-1 text-accent hover:bg-accent-soft">
                  ملف آخر
                </button>
              </span>
            )}
          </div>
        )}

        {phase === "auditing" && (
          <ProgressPanel
            title="التدقيق الشامل جارٍ"
            subtitle={doc?.fileName ?? (doc ? "نص مباشر" : undefined)}
            value={progress}
            running={phase === "auditing"}
            status={status}
            stages={stages}
            log={log}
            onCancel={cancel}
          />
        )}
        {phase === "done" && stages.length > 0 && (
          <details className="group rounded-2xl border border-line bg-card">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm">
              <span className="font-semibold">سجل التدقيق والمراحل</span>
              <span className="text-muted">
                {status} <span className="ms-1 inline-block transition group-open:rotate-180">▾</span>
              </span>
            </summary>
            <div className="px-2 pb-2">
              <ProgressPanel title="المراحل" value={progress} running={false} status={status} stages={stages} log={log} />
            </div>
          </details>
        )}

        {summary && phase === "done" && (
          <div className="fade-up flex flex-wrap items-center gap-x-5 gap-y-1.5 rounded-2xl border border-accent/30 bg-accent-soft/60 px-4 py-3 text-sm">
            <strong className="text-accent-ink">ضمان الشمول:</strong>
            <span>
              فُحص <b>{summary.lines}</b> سطرًا من {summary.lines} (100%) و<b>{summary.chars.toLocaleString("ar-EG")}</b> حرفًا محليًا
            </span>
            {summary.aiSkipped && (
              <span className="text-punct">
                الذكاء الاصطناعي لم يُشغَّل: {summary.aiSkipped}{" "}
                <button type="button" onClick={() => setSettingsOpen(true)} className="font-medium underline">
                  فتح الإعدادات
                </button>
              </span>
            )}
            {summary.total > 0 && (
              <span>
                الذكاء الاصطناعي: {segments.filter((s) => s.state === "ok").length} من {segments.length} مقطعًا يغطي {summary.covered} من {summary.total} سطرًا
                {failedSegs ? <b className="text-lang"> — {failedSegs} مقطعًا يحتاج إعادة فحص</b> : " ✓"}
              </span>
            )}
            <span className="text-muted">المتبقي: {remaining} ملاحظة</span>
            <span className="ms-auto flex flex-wrap gap-1.5">
              {failedSegs > 0 && (
                <button type="button" onClick={retryFailed} className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-white hover:bg-accent-ink">
                  <IconRefresh width={15} height={15} /> إعادة فحص المقاطع الفاشلة ({failedSegs})
                </button>
              )}
              <button type="button" onClick={reauditCorrected} className="inline-flex items-center gap-1 rounded-lg border border-accent/40 bg-card px-3 py-1.5 text-accent hover:bg-accent-soft">
                <IconRefresh width={15} height={15} /> أعد التدقيق على النص المصحّح
              </button>
              {(doc?.source === "paste" || doc?.source === "txt") && (
                <button type="button" onClick={() => setEditConfirm(true)} className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-3 py-1.5 hover:bg-paper">
                  <IconEdit width={15} height={15} /> تعديل النص
                </button>
              )}
            </span>
          </div>
        )}
        {visionNotes.length > 0 && (
          <details className="rounded-2xl border border-line bg-card px-4 py-3 text-sm">
            <summary className="cursor-pointer font-semibold">ملخص الفحص البصري للصفحات ({visionNotes.length})</summary>
            <ul className="mt-2 space-y-1 text-muted">
              {visionNotes.map((v) => (
                <li key={v.page}>
                  <b className="text-ink">صفحة {v.page}:</b> {v.text}
                </li>
              ))}
            </ul>
          </details>
        )}

        {showWorkspace && doc && (
          <div className={`grid gap-4 ${hasResults ? "lg:grid-cols-[minmax(0,1fr)_440px] xl:grid-cols-[minmax(0,1fr)_500px]" : ""}`}>
            <div className="min-w-0">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-semibold">المستند — عرض مرقّم بالصفحات والأسطر</h2>
                <span className="text-xs text-faint">انقر على أي علامة ملونة لفتح ملاحظتها</span>
              </div>
              <DocumentView doc={doc} edited={edited} findings={findings} selected={selected} onSelect={onSelect} flashKey={flashKey} pageFilter={filters.page} />
            </div>
            {hasResults && (
              <aside className="order-first lg:order-none lg:sticky lg:top-3 lg:h-[calc(100vh-1.5rem)]">
                <FindingsPanel
                  doc={doc}
                  edited={edited}
                  findings={findings}
                  filters={filters}
                  setFilters={setFilters}
                  selectedId={selectedId}
                  onSelect={onSelect}
                  onApply={onApply}
                  onIgnore={onIgnore}
                  onRestore={onRestore}
                  onCopy={onCopy}
                  onApplyAll={() => setApplyAllOpen(true)}
                  onCopyText={() => onCopy(correctedText)}
                  onDownload={() => download(`${(doc.fileName ?? "النص").replace(/\.[^.]+$/, "")}-مصحح.txt`, "﻿" + correctedText, "text/plain;charset=utf-8")}
                  onExportCsv={exportCsv}
                />
              </aside>
            )}
          </div>
        )}
      </main>

      <footer className="mt-auto pt-10 text-center text-xs text-faint">
        الفحوص المحلية تعمل داخل المتصفح. النص لا يغادر جهازك إلا عند تفعيل التدقيق بالذكاء الاصطناعي.
        <p dir="ltr" className="mt-1.5 font-medium text-muted">
          © {new Date().getFullYear()} Sanaa Al-Banna. All rights reserved.
        </p>
      </footer>

      {settingsOpen && <SettingsDialog open onClose={() => setSettingsOpen(false)} settings={settings} onSave={saveSettings} />}
      <ApplyAllDialog
        open={applyAllOpen}
        onClose={() => setApplyAllOpen(false)}
        items={applyTargets}
        scope={`${filters.tab === "all" ? "كل الأنواع" : CATEGORY_LABEL[filters.tab]}${filters.page === "all" ? "" : `، صفحة ${filters.page}`}`}
        onConfirm={confirmApplyAll}
      />
      <ConfirmDialog
        open={editConfirm}
        onClose={() => setEditConfirm(false)}
        title="العودة إلى تحرير النص"
        body="سيُفتح النص المصحّح الحالي في مربع التحرير وتُمسح قائمة الملاحظات. يمكنك بعدها إعادة التدقيق."
        confirmLabel="فتح للتحرير"
        onConfirm={backToEdit}
      />
      {toast && (
        <div role="status" className="fade-up fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-ink px-4 py-2.5 text-sm text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
