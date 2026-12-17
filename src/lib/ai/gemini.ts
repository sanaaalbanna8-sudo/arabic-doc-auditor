import { AiError, type AiTextRequest, type AiTextResponse, type AiVisionRequest, type AiVisionResponse } from "./protocol";
import { TEXT_SCHEMA, VISION_SCHEMA, VISION_SYSTEM, textSystemPrompt, textUserPrompt, visionUserPrompt } from "./claude";

/**
 * Google Gemini عبر REST (generateContent) دون مكتبة إضافية، فيعمل على الخادم وفي المتصفح.
 * عند ضغط الحصة أو تعطل النموذج يُجرَّب النموذج التالي في السلسلة.
 */
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";
const CHAIN = ["gemini-3.1-pro-preview", "gemini-3.8-flash", "gemini-3.1-flash-lite"];

type Part = { text: string } | { inlineData: { mimeType: string; data: string } };

/** يحول مخطط JSON Schema إلى صيغة responseSchema في Gemini (أنواع بأحرف كبيرة، دون additionalProperties). */
function toGeminiSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(toGeminiSchema);
  if (!schema || typeof schema !== "object") return schema;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(schema as Record<string, unknown>)) {
    if (k === "additionalProperties") continue;
    if (k === "type" && typeof v === "string") out.type = v.toUpperCase();
    else if (k === "properties" && v && typeof v === "object")
      out.properties = Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([pk, pv]) => [pk, toGeminiSchema(pv)]));
    else out[k] = toGeminiSchema(v);
  }
  return out;
}

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  error?: { code?: number; message?: string; status?: string };
}

async function callOnce<T>(
  apiKey: string,
  model: string,
  system: string,
  parts: Part[],
  schema: Record<string, unknown> | null,
  signal?: AbortSignal,
): Promise<T> {
  const generationConfig: Record<string, unknown> = { responseMimeType: "application/json", maxOutputTokens: 32768 };
  if (schema) generationConfig.responseSchema = toGeminiSchema(schema);
  let res: Response;
  try {
    res = await fetch(`${ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: "user", parts }], generationConfig }),
      signal,
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new AiError("network", e instanceof Error ? e.message : "fetch failed");
  }
  const data = (await res.json().catch(() => ({}))) as GeminiResponse;
  if (!res.ok) {
    const msg = `${res.status} ${data.error?.status ?? ""} ${data.error?.message ?? ""}`.trim();
    if (res.status === 401 || res.status === 403 || /API_KEY_INVALID|API key not valid/i.test(msg)) throw new AiError("auth", msg);
    if (res.status === 429) throw new AiError("rate_limit", msg);
    if (res.status === 400 && schema && /schema/i.test(msg)) throw new AiError("bad_output", `schema:${msg}`);
    throw new AiError("server", msg);
  }
  if (data.promptFeedback?.blockReason) throw new AiError("refusal", data.promptFeedback.blockReason);
  const cand = data.candidates?.[0];
  const reason = cand?.finishReason ?? "";
  if (reason === "MAX_TOKENS") throw new AiError("truncated", "MAX_TOKENS");
  if (/SAFETY|PROHIBITED|BLOCKLIST|RECITATION|SPII/.test(reason)) throw new AiError("refusal", reason);
  const text = (cand?.content?.parts ?? [])
    .filter((p) => !p.thought && typeof p.text === "string")
    .map((p) => p.text)
    .join("")
    .trim()
    .replace(/^```(?:json)?\s*|\s*```$/g, "");
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new AiError("bad_output", text.slice(0, 200));
  }
}

async function callGemini<T>(apiKey: string, model: string, system: string, parts: Part[], schema: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const models = [model, ...CHAIN.slice(Math.max(0, CHAIN.indexOf(model)) + 1)].filter((m, i, a) => a.indexOf(m) === i);
  let last: unknown;
  for (const m of models) {
    try {
      try {
        return await callOnce<T>(apiKey, m, system, parts, schema, signal);
      } catch (e) {
        // بعض النماذج ترفض صيغة المخطط: نعيد الطلب بـ JSON فقط ونتحقق من الشكل بأنفسنا
        if (e instanceof AiError && e.message.startsWith("schema:")) return await callOnce<T>(apiKey, m, system, parts, null, signal);
        throw e;
      }
    } catch (e) {
      last = e;
      // ننتقل للنموذج التالي عند ضغط الحصة أو تعطل الخدمة أو نموذج غير متاح؛ غير ذلك نوقف
      const retry = e instanceof AiError && (e.code === "rate_limit" || (e.code === "server" && /^(404|500|503|504)/.test(e.message)));
      if (!retry) throw e;
    }
  }
  throw last;
}

export async function auditTextWithGemini(apiKey: string, req: AiTextRequest, signal?: AbortSignal): Promise<AiTextResponse> {
  const res = await callGemini<AiTextResponse>(apiKey, req.model, textSystemPrompt(req.mode), [{ text: textUserPrompt(req) }], TEXT_SCHEMA, signal);
  if (!res || !Array.isArray(res.findings)) throw new AiError("bad_output", "findings");
  res.findings = res.findings.filter((f) => f && typeof f.original === "string" && typeof f.line === "number");
  if (typeof res.linesReviewed !== "number") res.linesReviewed = req.lines.length;
  return res;
}

export async function auditVisionWithGemini(apiKey: string, req: AiVisionRequest, signal?: AbortSignal): Promise<AiVisionResponse> {
  const res = await callGemini<AiVisionResponse>(
    apiKey,
    req.model,
    VISION_SYSTEM,
    [{ inlineData: { mimeType: "image/jpeg", data: req.imageBase64 } }, { text: visionUserPrompt(req) }],
    VISION_SCHEMA,
    signal,
  );
  if (!res || !Array.isArray(res.findings)) throw new AiError("bad_output", "findings");
  return { findings: res.findings, pageSummary: typeof res.pageSummary === "string" ? res.pageSummary : "" };
}

export async function runGeminiRequest(apiKey: string, req: AiTextRequest | AiVisionRequest, signal?: AbortSignal) {
  return req.kind === "text" ? auditTextWithGemini(apiKey, req, signal) : auditVisionWithGemini(apiKey, req, signal);
}
