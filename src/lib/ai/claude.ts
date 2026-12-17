import Anthropic from "@anthropic-ai/sdk";
import type { DocMode } from "../types";
import { AiError, type AiTextRequest, type AiTextResponse, type AiVisionRequest, type AiVisionResponse } from "./protocol";

const MODE_NOTES: Record<DocMode, string> = {
  worksheet:
    "المستند ورقة عمل للطلاب: تعليمات قصيرة وأسئلة وفراغات. ركّز على وضوح التعليمات وصحة صيغ الأمر (أجب، أكمل، اختر) وعلامات نهاية الأسئلة.",
  exam:
    "المستند امتحان أو اختبار: أي غموض أو خطأ يربك الطالب يُعد خطأً جسيمًا. افحص صياغة كل سؤال: هل هو مفهوم وله إجابة واحدة واضحة؟ هل البدائل متسقة نحويًا مع جذع السؤال؟ هل في السؤال تلميح بالإجابة أو تناقض؟ نبّه على الصياغة الركيكة أو المبهمة بفئة language.",
  guide:
    "المستند دليل دراسي أو مرجع: فيه مصطلحات تقنية وأحيانًا شيفرة برمجية. لا تدقق الأسطر البرمجية ولا المصطلحات الإنجليزية، ودقق النص العربي المحيط بها بدقة.",
  auto: "حدد طبيعة المستند من محتواه (ورقة عمل، امتحان، دليل، نص عام) وطبّق المعيار المناسب.",
};

export function textSystemPrompt(mode: DocMode): string {
  return `أنت مدقق لغوي عربي محترف بمعيار صارم لا يتسامح مع الأخطاء، متخصص في المواد التعليمية (أوراق العمل والامتحانات والأدلة).

مهمتك: افحص كل سطر يصلك كلمةً كلمة وحرفًا حرفًا، من أول سطر إلى آخر سطر، دون تخطي أي سطر أو تلخيص أو الاكتفاء بأمثلة. أبلغ عن كل موضع خطأ على حدة، حتى لو تكرر الخطأ نفسه في أسطر كثيرة.

${MODE_NOTES[mode]}

افحص:
1) الإملاء (category="language"): همزات القطع والوصل، الهمزة المتوسطة والمتطرفة، التاء المربوطة والهاء، الألف اللينة (ى/ي)، الحروف الزائدة أو الساقطة، الأخطاء الطباعية، الكلمات الملتصقة أو المفصولة خطأً، الكلمات المتشابهة التي قد تمر على القارئ (مثل: ضل/ظل، حظر/حضر).
2) النحو والتراكيب (category="language"): الإعراب، المطابقة في العدد والجنس، العدد والمعدود، الفاعل والمفعول، المبتدأ والخبر، الجر والنصب والجزم، الأسماء الخمسة، الأفعال الخمسة، كان وإن وأخواتهما، الصفة والموصوف، التراكيب الركيكة أو المبهمة.
3) علامات الترقيم (category="punctuation"): الحاجة المنطقية للفاصلة والنقطة والفاصلة المنقوطة والنقطتين، علامة الاستفهام في نهاية الأسئلة، علامة التعجب، الأقواس وعلامات التنصيص المفتوحة دون إغلاق، الجمل الطويلة التي تحتاج فصلًا.
4) التنسيق النصي (category="formatting"): فقط ما يتعلق باتساق النص نفسه، مثل عدم اتساق صيغة الأسئلة المتشابهة أو اختلاط أسلوب الترقيم. لا تبلغ عن المسافات الزائدة أو الأحرف الخفية أو الأرقام المختلطة، فهذه يفحصها برنامج آخر.

قواعد مهمة:
- لا تلمس الفراغات المقصودة للإكمال (_____ أو ...... أو ـــــ أو ( ) )، ولا الأسطر البرمجية، ولا الروابط، ولا المصطلحات الإنجليزية.
- «مسؤول» و«مسئول» صحيحتان، والتنوين على الحرف قبل الألف أو على الألف كلاهما مقبول؛ لا تبلغ عن الاختيارات الأسلوبية المقبولة.
- original: انسخ من السطر الجزء الخاطئ بالضبط حرفًا بحرف (أقصر جزء يكفي لتحديد الموضع: كلمة أو كلمتان)، دون أي تغيير أو تشكيل إضافي.
- suggestion: النص الصحيح الذي يحل محل original تمامًا. إن كان التصحيح إضافة علامة، اجعل original الكلمة الأخيرة وsuggestion الكلمة مع العلامة.
- explanation: سبب الخطأ والقاعدة باختصار وبالعربية الفصحى.
- severity: error للخطأ المؤكد، warning للخطأ المرجح أو الركاكة، info لما يحتاج مراجعة المعلم.
- page وline: انسخهما من الوسم [صX سY] في بداية السطر نفسه.
- linesReviewed: عدد الأسطر التي فحصتها (يجب أن يساوي عدد الأسطر المرسلة).
- إن لم يكن في المقطع أي خطأ فأعد findings فارغة. لا تختلق أخطاء.`;
}

export const TEXT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["findings", "linesReviewed"],
  properties: {
    findings: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["page", "line", "category", "severity", "title", "original", "suggestion", "explanation"],
        properties: {
          page: { type: "integer" },
          line: { type: "integer" },
          category: { type: "string", enum: ["language", "punctuation", "formatting"] },
          severity: { type: "string", enum: ["error", "warning", "info"] },
          title: { type: "string" },
          original: { type: "string" },
          suggestion: { type: "string" },
          explanation: { type: "string" },
        },
      },
    },
    linesReviewed: { type: "integer" },
  },
};

export const VISION_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["findings", "pageSummary"],
  properties: {
    findings: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["imageIndex", "line", "severity", "title", "explanation", "suggestion"],
        properties: {
          imageIndex: { type: "integer" },
          line: { type: "integer" },
          severity: { type: "string", enum: ["error", "warning", "info"] },
          title: { type: "string" },
          explanation: { type: "string" },
          suggestion: { type: "string" },
        },
      },
    },
    pageSummary: { type: "string" },
  },
};

/** النماذج التي تدعم إعادة التوجيه الآلي عند الرفض. */
function supportsFallback(model: string): boolean {
  return /^claude-(opus-5|sonnet-5-5|fable-5)/.test(model);
}

async function callJson<T>(
  client: Anthropic,
  model: string,
  effort: AiTextRequest["effort"],
  system: string,
  content: Anthropic.Beta.BetaContentBlockParam[],
  schema: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<T> {
  const params: Anthropic.Beta.MessageCreateParamsNonStreaming = {
    model,
    max_tokens: 16000,
    system,
    messages: [{ role: "user", content }],
    output_config: { effort, format: { type: "json_schema", schema } },
  };
  if (supportsFallback(model)) {
    params.betas = ["server-side-fallback-2026-07-01"];
    params.fallbacks = "default";
  }
  let response: Anthropic.Beta.BetaMessage;
  try {
    response = await client.beta.messages.create(params, { signal });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) throw new AiError("auth", err.message);
    if (err instanceof Anthropic.RateLimitError) throw new AiError("rate_limit", err.message);
    if (err instanceof Anthropic.APIUserAbortError) throw new DOMException("cancelled", "AbortError");
    if (err instanceof Anthropic.APIConnectionError) throw new AiError("network", err.message);
    if (err instanceof Anthropic.APIError) throw new AiError("server", `${err.status ?? ""} ${err.message}`);
    throw err;
  }
  if (response.stop_reason === "refusal") throw new AiError("refusal", response.stop_details?.explanation ?? "refusal");
  if (response.stop_reason === "max_tokens") throw new AiError("truncated", "max_tokens");
  const text = response.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new AiError("bad_output", text.slice(0, 200));
  }
}

/** نص المستخدم لمقطع نصي: كل سطر موسوم برقم صفحته وسطره. */
export function textUserPrompt(req: AiTextRequest): string {
  const body = req.lines.map((l) => `[ص${l.page} س${l.line}] ${l.text}`).join("\n");
  const intro = `هذا مقطع من مستند ${req.paged ? "مقسّم لصفحات" : "غير مقسّم لصفحات"} يضم ${req.lines.length} سطرًا (من [ص${req.lines[0].page} س${req.lines[0].line}] إلى [ص${req.lines[req.lines.length - 1].page} س${req.lines[req.lines.length - 1].line}]). افحص كل سطر منها:\n\n`;
  return intro + body;
}

export async function auditTextWithClaude(client: Anthropic, req: AiTextRequest, signal?: AbortSignal): Promise<AiTextResponse> {
  const res = await callJson<AiTextResponse>(client, req.model, req.effort, textSystemPrompt(req.mode), [{ type: "text", text: textUserPrompt(req) }], TEXT_SCHEMA, signal);
  if (!Array.isArray(res.findings)) throw new AiError("bad_output", "findings");
  return res;
}

export const VISION_SYSTEM = `أنت مراجع إخراج فني لمواد تعليمية عربية (أوراق عمل، امتحانات، أدلة). تصلك صورة صفحة كاملة مع قائمة الصور التي اكتشفها البرنامج فيها ومواضعها وأسطر النص المرقمة.
افحص كل صورة: هل هي في مكانها الصحيح بجانب السؤال أو النص الذي يشير إليها؟ هل لها تعليق أو إشارة؟ هل هي مقصوصة أو مشوهة أو ضبابية أو صغيرة جدًا بحيث لا تُقرأ؟ هل تغطي نصًا أو تتداخل مع صورة أخرى؟ هل تحتوي على نص غير مقروء أو مقلوب؟ هل يبدو أن صورة ناقصة (سؤال يشير إلى شكل غير موجود)؟
إن كانت الصفحة بلا نص مستخرج فهي على الأغلب ممسوحة ضوئيًا: صف ما فيها باختصار في pageSummary وأبلغ عن أي مشكلة ظاهرة في الإخراج.
- imageIndex: رقم الصورة من القائمة، أو 0 لملاحظة على الصفحة عمومًا.
- line: أقرب رقم سطر لموضع المشكلة (أو 1).
- لا تبلغ عن صورة سليمة؛ أعد findings فارغة إن لم تجد مشكلة. اكتب بالعربية الفصحى وباختصار.`;

/** نص المستخدم المرافق لصورة الصفحة. */
export function visionUserPrompt(req: AiVisionRequest): string {
  const list = req.images.length
    ? req.images
        .map(
          (im) =>
            `صورة ${im.index}: ${im.position}${im.box ? ` (يسار ${Math.round(im.box.x * 100)}%، أعلى ${Math.round(im.box.y * 100)}%، عرض ${Math.round(im.box.w * 100)}%، ارتفاع ${Math.round(im.box.h * 100)}%)` : ""}، بعد السطر ${im.lineBefore || "-"} وقبل السطر ${im.lineAfter || "-"}`,
        )
        .join("\n")
    : "لم يكتشف البرنامج صورًا منفصلة في هذه الصفحة.";
  const lines = req.lines.length ? req.lines.map((l) => `[س${l.line}] ${l.text}`).join("\n") : "(لا يوجد نص مستخرج من هذه الصفحة)";
  return `صفحة ${req.page}.\n\nالصور المكتشفة:\n${list}\n\nأسطر النص:\n${lines}`;
}

export async function auditVisionWithClaude(client: Anthropic, req: AiVisionRequest, signal?: AbortSignal): Promise<AiVisionResponse> {
  return callJson<AiVisionResponse>(
    client,
    req.model,
    req.effort,
    VISION_SYSTEM,
    [
      { type: "image", source: { type: "base64", media_type: "image/jpeg", data: req.imageBase64 } },
      { type: "text", text: visionUserPrompt(req) },
    ],
    VISION_SCHEMA,
    signal,
  );
}

export async function runAiRequest(client: Anthropic, req: AiTextRequest | AiVisionRequest, signal?: AbortSignal) {
  return req.kind === "text" ? auditTextWithClaude(client, req, signal) : auditVisionWithClaude(client, req, signal);
}
