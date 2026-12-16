import Anthropic from "@anthropic-ai/sdk";
import { runAiRequest } from "@/lib/ai/claude";
import { AiError, type AiRequest } from "@/lib/ai/protocol";

export const runtime = "nodejs";
export const maxDuration = 300;

/** هل في الخادم مفتاح مضبوط؟ (لا يُعاد المفتاح نفسه أبدًا) */
export async function GET() {
  return Response.json({ serverKey: Boolean(process.env.ANTHROPIC_API_KEY) });
}

const STATUS: Record<string, number> = { no_key: 401, auth: 401, rate_limit: 429, refusal: 422, truncated: 413, bad_output: 502, network: 502, server: 502 };

export async function POST(request: Request) {
  // مفتاح الخادم أولًا؛ وإن لم يوجد يُقبل مفتاح المستخدم المرسل في الترويسة (لا يُخزن ولا يُسجل)
  const apiKey = process.env.ANTHROPIC_API_KEY || request.headers.get("x-user-api-key") || "";
  if (!apiKey) return Response.json({ error: "no_key" }, { status: 401 });
  let body: AiRequest;
  try {
    body = (await request.json()) as AiRequest;
  } catch {
    return Response.json({ error: "bad_request" }, { status: 400 });
  }
  if (body.kind === "text" && (!Array.isArray(body.lines) || body.lines.length === 0 || body.lines.length > 400)) {
    return Response.json({ error: "bad_request" }, { status: 400 });
  }
  const client = new Anthropic({ apiKey });
  try {
    const result = await runAiRequest(client, body, request.signal);
    return Response.json(result);
  } catch (err) {
    if (err instanceof AiError) return Response.json({ error: err.code, message: err.message }, { status: STATUS[err.code] ?? 500 });
    return Response.json({ error: "server", message: err instanceof Error ? err.message : "unknown" }, { status: 500 });
  }
}
