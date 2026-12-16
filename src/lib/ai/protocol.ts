import type { DocMode } from "../types";

/** شكل الطلب المشترك بين المتصفح ومسار الخادم /api/audit. */
export interface AiTextRequest {
  kind: "text";
  mode: DocMode;
  model: string;
  effort: "low" | "medium" | "high" | "xhigh";
  /** الأسطر بترتيبها، مع رقم الصفحة والسطر لكل منها. */
  lines: { page: number; line: number; text: string }[];
  paged: boolean;
}

export interface AiVisionRequest {
  kind: "vision";
  mode: DocMode;
  model: string;
  effort: "low" | "medium" | "high" | "xhigh";
  page: number;
  /** صورة الصفحة JPEG بصيغة base64 (دون بادئة data:). */
  imageBase64: string;
  images: { index: number; position: string; box?: { x: number; y: number; w: number; h: number }; lineBefore: number; lineAfter: number }[];
  lines: { line: number; text: string }[];
}

export type AiRequest = AiTextRequest | AiVisionRequest;

export interface AiTextFinding {
  page: number;
  line: number;
  category: "language" | "punctuation" | "formatting";
  severity: "error" | "warning" | "info";
  title: string;
  original: string;
  suggestion: string;
  explanation: string;
}

export interface AiTextResponse {
  findings: AiTextFinding[];
  linesReviewed: number;
}

export interface AiVisionFinding {
  imageIndex: number;
  line: number;
  severity: "error" | "warning" | "info";
  title: string;
  explanation: string;
  suggestion: string;
}

export interface AiVisionResponse {
  findings: AiVisionFinding[];
  pageSummary: string;
}

export type AiErrorCode = "access" | "no_key" | "auth" | "rate_limit" | "refusal" | "truncated" | "bad_output" | "network" | "server";

export class AiError extends Error {
  constructor(
    public code: AiErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export const AI_ERROR_TEXT: Record<AiErrorCode, string> = {
  access: "رمز الدخول ناقص أو غير صحيح: أدخل الرمز الذي أعطاك إياه صاحب الموقع في الإعدادات.",
  no_key: "لا يوجد مفتاح API: أضفه في الإعدادات أو في متغير البيئة ANTHROPIC_API_KEY على الخادم.",
  auth: "مفتاح API غير صالح أو منتهي.",
  rate_limit: "تم تجاوز حد الطلبات مؤقتًا. أعد المحاولة بعد قليل.",
  refusal: "رفض النموذج معالجة هذا المقطع.",
  truncated: "استجابة النموذج طويلة جدًا لهذا المقطع.",
  bad_output: "استجابة غير صالحة من النموذج.",
  network: "تعذر الاتصال بالخدمة.",
  server: "خطأ في الخدمة.",
};

export const MODEL_OPTIONS = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5 — الأدق (افتراضي)" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5 — أسرع وأقل تكلفة" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 — الأسرع للمسودات" },
];
