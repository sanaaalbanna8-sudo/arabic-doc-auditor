import { createHash, timingSafeEqual } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { runAiRequest } from "@/lib/ai/claude";
import { runGeminiRequest } from "@/lib/ai/gemini";
import { AiError, providerOf, type AiRequest } from "@/lib/ai/protocol";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * رمز الدخول يحمي مفتاح الخادم: من دونه يستطيع أي شخص يعرف الرابط استهلاك رصيد صاحب المفتاح.
 * في الإنتاج لا يُستعمل مفتاح الخادم إلا إذا ضُبط AUDITOR_ACCESS_CODE وأرسل المستخدم الرمز نفسه.
 */
function accessState(request: Request): "ok" | "missing_config" | "denied" {
  const expected = process.env.AUDITOR_ACCESS_CODE ?? "";
  if (!expected) return process.env.NODE_ENV === "production" ? "missing_config" : "ok";
  const given = request.headers.get("x-access-code") ?? "";
  const h = (v: string) => createHash("sha256").update(v).digest();
  return timingSafeEqual(h(given), h(expected)) ? "ok" : "denied";
}

const serverKeyFor = (model: string) => (providerOf(model) === "gemini" ? process.env.GEMINI_API_KEY : process.env.ANTHROPIC_API_KEY) ?? "";

/** أي المزودين لهم مفتاح على الخادم؟ وهل يحتاج رمز دخول؟ (لا يُعاد المفتاح ولا الرمز أبدًا) */
export async function GET() {
  const protectedByCode = Boolean(process.env.AUDITOR_ACCESS_CODE);
  const usable = protectedByCode || process.env.NODE_ENV !== "production";
  const claude = usable && Boolean(process.env.ANTHROPIC_API_KEY);
  const gemini = usable && Boolean(process.env.GEMINI_API_KEY);
  return Response.json({ serverKey: claude || gemini, providers: { claude, gemini }, needsCode: protectedByCode });
}

const STATUS: Record<string, number> = { access: 403, no_key: 401, auth: 401, rate_limit: 429, refusal: 422, truncated: 413, bad_output: 502, network: 502, server: 502 };

export async function POST(request: Request) {
  // مفتاح المستخدم المرسل في الترويسة أولًا (يدفع هو، فلا يحتاج رمزًا؛ لا يُخزن ولا يُسجل)،
  // وإلا فمفتاح الخادم بشرط رمز الدخول.
  let body: AiRequest;
  try {
    body = (await request.json()) as AiRequest;
  } catch {
    return Response.json({ error: "bad_request" }, { status: 400 });
  }
  const provider = providerOf(String(body.model ?? ""));
  const userKey = request.headers.get("x-user-api-key") || "";
  let apiKey = userKey;
  if (!apiKey && serverKeyFor(body.model)) {
    const access = accessState(request);
    if (access === "missing_config")
      return Response.json({ error: "access", message: "مفتاح الخادم معطل: يجب ضبط AUDITOR_ACCESS_CODE في متغيرات البيئة أولًا." }, { status: 403 });
    if (access === "denied") return Response.json({ error: "access" }, { status: 403 });
    apiKey = serverKeyFor(body.model);
  }
  if (!apiKey) return Response.json({ error: "no_key" }, { status: 401 });
  if (body.kind === "text" && (!Array.isArray(body.lines) || body.lines.length === 0 || body.lines.length > 400)) {
    return Response.json({ error: "bad_request" }, { status: 400 });
  }
  try {
    const result = provider === "gemini" ? await runGeminiRequest(apiKey, body, request.signal) : await runAiRequest(new Anthropic({ apiKey }), body, request.signal);
    return Response.json(result);
  } catch (err) {
    if (err instanceof AiError) return Response.json({ error: err.code, message: err.message }, { status: STATUS[err.code] ?? 500 });
    return Response.json({ error: "server", message: err instanceof Error ? err.message : "unknown" }, { status: 500 });
  }
}
