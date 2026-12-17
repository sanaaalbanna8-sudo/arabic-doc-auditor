import type { AuditSettings, DocMode, DocModel, Finding } from "../types";
import { looseNormalize } from "../arabic";
import { newId } from "../rules/common";
import { locate } from "../fixes";
import { BASE_PATH } from "../extract/common";
import { AiError, providerOf, type Provider, type AiRequest, type AiTextRequest, type AiTextResponse, type AiVisionRequest, type AiVisionResponse } from "./protocol";

export interface Segment {
  id: string;
  page: number;
  from: number;
  to: number;
  lines: { page: number; line: number; text: string }[];
}

export interface SegmentStatus {
  segment: Segment;
  state: "pending" | "running" | "ok" | "failed";
  error?: string;
  /** عدد الأسطر التي أكد النموذج أنه فحصها. */
  reviewed?: number;
  found?: number;
}

const MAX_LINES = 60;
const MAX_CHARS = 5200;
const OVERLAP = 3;

/**
 * تقطيع مرتب ومتداخل: كل صفحة تُقسم إلى مقاطع لا تتجاوز 60 سطرًا أو 5200 حرف،
 * ويتداخل كل مقطع مع سابقه بثلاثة أسطر حتى لا يضيع سياق الجمل الممتدة بين المقاطع.
 * كل سطر غير فارغ يظهر في مقطع واحد على الأقل (يُتحقق منه في coverage).
 */
export function buildSegments(doc: DocModel): Segment[] {
  const segs: Segment[] = [];
  for (const page of doc.pages) {
    const rows = page.lines.map((text, i) => ({ page: page.number, line: i + 1, text })).filter((r) => r.text.trim());
    let i = 0;
    while (i < rows.length) {
      let chars = 0;
      let j = i;
      while (j < rows.length && j - i < MAX_LINES && (chars + rows[j].text.length <= MAX_CHARS || j === i)) {
        chars += rows[j].text.length;
        j++;
      }
      const lines = rows.slice(i, j);
      segs.push({ id: newId("s"), page: page.number, from: lines[0].line, to: lines[lines.length - 1].line, lines });
      if (j >= rows.length) break;
      i = Math.max(i + 1, j - OVERLAP);
    }
  }
  return segs;
}

export function coverage(doc: DocModel, segs: Segment[]): { total: number; covered: number } {
  const covered = new Set(segs.flatMap((s) => s.lines.map((l) => `${l.page}:${l.line}`)));
  let total = 0;
  for (const p of doc.pages) p.lines.forEach((t) => t.trim() && total++);
  return { total, covered: covered.size };
}

/** الاتصال: عبر الخادم (المفتاح محفوظ هناك) أو مباشرة من المتصفح بمفتاح المستخدم. */
/** مفتاح المستخدم المحفوظ محليًا للمزود الذي ينتمي إليه النموذج المختار. */
export function userKeyFor(settings: AuditSettings): string {
  return providerOf(settings.model) === "gemini" ? settings.geminiKey : settings.apiKey;
}

async function send<T>(req: AiRequest, settings: AuditSettings, signal?: AbortSignal): Promise<T> {
  const userKey = userKeyFor(settings);
  if (settings.connection === "browser") {
    if (!userKey) throw new AiError("no_key", "no key");
    if (providerOf(req.model) === "gemini") {
      const { runGeminiRequest } = await import("./gemini");
      return (await runGeminiRequest(userKey, req, signal)) as T;
    }
    const [{ default: Anthropic }, { runAiRequest }] = await Promise.all([import("@anthropic-ai/sdk"), import("./claude")]);
    const client = new Anthropic({ apiKey: userKey, dangerouslyAllowBrowser: true });
    return (await runAiRequest(client, req, signal)) as T;
  }
  let res: Response;
  try {
    res = await fetch(`${BASE_PATH}/api/audit`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(userKey ? { "x-user-api-key": userKey } : {}),
        ...(settings.accessCode ? { "x-access-code": settings.accessCode } : {}),
      },
      body: JSON.stringify(req),
      signal,
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new AiError("network", "fetch failed");
  }
  if (res.status === 404 || res.status === 405) throw new AiError("network", "لا يوجد خادم API في هذا النشر (نسخة ثابتة). استعمل «اتصال مباشر من المتصفح» في الإعدادات.");
  const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
  if (!res.ok) throw new AiError((data.error as AiError["code"]) ?? "server", data.message ?? String(res.status));
  return data as T;
}

export interface ServerInfo {
  reachable: boolean;
  serverKey: boolean;
  providers?: Record<Provider, boolean>;
  needsCode?: boolean;
}

export async function checkServer(): Promise<ServerInfo> {
  if (process.env.NEXT_PUBLIC_STATIC_EXPORT === "1") return { reachable: false, serverKey: false };
  try {
    const r = await fetch(`${BASE_PATH}/api/audit`, { method: "GET" });
    if (!r.ok) return { reachable: false, serverKey: false };
    const d = (await r.json()) as { serverKey?: boolean; providers?: Record<Provider, boolean>; needsCode?: boolean };
    return { reachable: true, serverKey: !!d.serverKey, providers: d.providers ?? { claude: !!d.serverKey, gemini: false }, needsCode: !!d.needsCode };
  } catch {
    return { reachable: false, serverKey: false };
  }
}

/** يفحص مقطعًا واحدًا؛ إذا طالت الاستجابة يُقسم المقطع إلى نصفين ويُعاد فحصهما. */
async function auditSegment(seg: Segment, mode: DocMode, paged: boolean, settings: AuditSettings, signal?: AbortSignal): Promise<AiTextResponse> {
  const req: AiTextRequest = { kind: "text", mode, model: settings.model, effort: settings.effort, lines: seg.lines, paged };
  try {
    return await send<AiTextResponse>(req, settings, signal);
  } catch (e) {
    if (e instanceof AiError && e.code === "truncated" && seg.lines.length > 6) {
      const mid = Math.ceil(seg.lines.length / 2);
      const a = { ...seg, lines: seg.lines.slice(0, mid) };
      const b = { ...seg, lines: seg.lines.slice(mid) };
      const [ra, rb] = [await auditSegment(a, mode, paged, settings, signal), await auditSegment(b, mode, paged, settings, signal)];
      return { findings: [...ra.findings, ...rb.findings], linesReviewed: ra.linesReviewed + rb.linesReviewed };
    }
    throw e;
  }
}

/** يحوّل ملاحظة النموذج إلى ملاحظة موثقة بموضعها الفعلي في السطر. */
function anchor(doc: DocModel, seg: Segment, f: AiTextResponse["findings"][number]): Finding | null {
  if (!f.original || f.original === f.suggestion) return null;
  const candidates = [0, -1, 1, -2, 2].map((d) => f.line + d);
  for (const ln of candidates) {
    const text = doc.pages[f.page - 1]?.lines[ln - 1];
    if (text === undefined) continue;
    const col = locate(text, f.original, -1);
    if (col >= 0) return make(f.page, ln, col, f, true);
  }
  // بحث تقريبي داخل المقطع (تجاهل التشكيل والهمزات)
  const target = looseNormalize(f.original);
  if (target.length >= 2) {
    for (const l of seg.lines) {
      if (looseNormalize(l.text).includes(target)) return make(l.page, l.line, -1, f, false);
    }
  }
  const page = doc.pages[f.page - 1];
  if (!page || f.line < 1 || f.line > page.lines.length) return null;
  return make(f.page, f.line, -1, f, false);
}

function make(page: number, line: number, col: number, f: AiTextResponse["findings"][number], exact: boolean): Finding {
  return {
    id: newId("a"),
    page,
    line,
    col,
    category: f.category,
    severity: f.severity,
    rule: `ai.${f.category}`,
    title: f.title || "ملاحظة لغوية",
    explanation: exact ? f.explanation : `${f.explanation} (الموضع تقريبي: لم يُعثر على النص حرفيًا في السطر)`,
    original: f.original,
    suggestion: f.suggestion,
    autoFix: exact && f.severity !== "info",
    source: "ai",
    status: "open",
  };
}

export interface AiProgress {
  done: number;
  total: number;
  message: string;
}

export async function runAiText(
  doc: DocModel,
  mode: DocMode,
  settings: AuditSettings,
  statuses: SegmentStatus[],
  onUpdate: (statuses: SegmentStatus[], newFindings: Finding[], p: AiProgress) => void,
  signal?: AbortSignal,
  concurrency = 2,
): Promise<void> {
  const queue = statuses.filter((s) => s.state !== "ok");
  let done = statuses.length - queue.length;
  const total = statuses.length;
  const label = (s: Segment) => (doc.paged ? `فحص الصفحة ${s.page} — السطور ${s.from} إلى ${s.to}...` : `فحص السطور ${s.from} إلى ${s.to}...`);

  const worker = async () => {
    while (queue.length) {
      if (signal?.aborted) throw new DOMException("cancelled", "AbortError");
      const st = queue.shift()!;
      st.state = "running";
      onUpdate([...statuses], [], { done, total, message: label(st.segment) });
      try {
        const res = await auditSegment(st.segment, mode, doc.paged, settings, signal);
        const found = res.findings.map((f) => anchor(doc, st.segment, f)).filter((x): x is Finding => !!x);
        st.state = "ok";
        st.reviewed = res.linesReviewed;
        st.found = found.length;
        st.error = undefined;
        done++;
        onUpdate([...statuses], found, { done, total, message: `${label(st.segment)} ✓ ${found.length} ملاحظة` });
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") throw e;
        st.state = "failed";
        st.error = e instanceof AiError ? e.code : "server";
        done++;
        onUpdate([...statuses], [], { done, total, message: `${label(st.segment)} تعذر الفحص` });
        if (e instanceof AiError && (e.code === "no_key" || e.code === "auth")) {
          // لا فائدة من بقية المقاطع بالمفتاح نفسه
          for (const q of queue) {
            q.state = "failed";
            q.error = e.code;
          }
          queue.length = 0;
          onUpdate([...statuses], [], { done: total, total, message: "توقف التدقيق بالذكاء الاصطناعي: مشكلة في مفتاح API" });
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length || 1) }, worker));
}

export async function runAiVision(
  doc: DocModel,
  mode: DocMode,
  settings: AuditSettings,
  onPage: (page: number, findings: Finding[], summary: string | null, error?: string) => void,
  signal?: AbortSignal,
): Promise<void> {
  for (const page of doc.pages) {
    if (!page.render) continue;
    if (signal?.aborted) throw new DOMException("cancelled", "AbortError");
    const req: AiVisionRequest = {
      kind: "vision",
      mode,
      model: settings.model,
      effort: settings.effort === "xhigh" ? "high" : settings.effort,
      page: page.number,
      imageBase64: page.render.replace(/^data:image\/\w+;base64,/, ""),
      images: page.images.map((im) => ({ index: im.index, position: im.position, box: im.box, lineBefore: im.lineBefore, lineAfter: im.lineAfter })),
      lines: page.lines.slice(0, 120).map((text, i) => ({ line: i + 1, text })),
    };
    try {
      const res = await send<AiVisionResponse>(req, settings, signal);
      const out: Finding[] = res.findings.map((f) => {
        const im = page.images.find((x) => x.index === f.imageIndex);
        const line = Math.min(Math.max(1, f.line || im?.lineAfter || im?.lineBefore || 1), Math.max(1, page.lines.length));
        return {
          id: newId("v"),
          page: page.number,
          line,
          col: -1,
          category: "images",
          severity: f.severity,
          rule: "vision.image",
          title: f.title,
          explanation: f.explanation,
          original: im ? `الصورة ${im.index}` : `صفحة ${page.number}`,
          suggestion: f.suggestion || null,
          autoFix: false,
          source: "vision",
          imageId: im?.id,
          status: "open",
        };
      });
      onPage(page.number, out, res.pageSummary || null);
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") throw e;
      onPage(page.number, [], null, e instanceof AiError ? e.code : "server");
      if (e instanceof AiError && (e.code === "no_key" || e.code === "auth")) return;
    }
  }
}

/** دمج ملاحظات الذكاء الاصطناعي مع المحلية وحذف المكرر بينها. */
export function mergeAi(existing: Finding[], incoming: Finding[]): Finding[] {
  const out = [...existing];
  for (const f of incoming) {
    const dup = out.some(
      (x) =>
        x.page === f.page &&
        x.line === f.line &&
        x.category !== "images" &&
        (x.original === f.original || (x.col >= 0 && f.col >= 0 && x.col < f.col + f.original.length && f.col < x.col + x.original.length)) &&
        (x.suggestion ?? "").replace(/\s/g, "") === (f.suggestion ?? "").replace(/\s/g, ""),
    );
    const sameOverlap = out.some((x) => x.source !== "local" && x.page === f.page && x.line === f.line && x.original === f.original && x.suggestion === f.suggestion);
    if (!dup && !sameOverlap) out.push(f);
  }
  return out;
}
