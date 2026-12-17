/** نوع المستند الذي يكيّف قواعد التدقيق. */
export type DocMode = "worksheet" | "exam" | "guide" | "auto";

/** محاور التدقيق الأربعة. */
export type Category = "language" | "punctuation" | "formatting" | "images";

export type Severity = "error" | "warning" | "info";

export type FindingSource = "local" | "ai" | "vision";

export type FindingStatus = "open" | "applied" | "ignored" | "obsolete";

/** مربع إحداثيات كنسبة من أبعاد الصفحة (0..1)، y من أعلى الصفحة. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DocImage {
  id: string;
  /** رقم الصفحة المعروض (يبدأ من 1). */
  page: number;
  /** ترتيب الصورة داخل الصفحة (يبدأ من 1). */
  index: number;
  /** الموضع على الصفحة كنسبة. غير متوفر لملفات Word. */
  box?: Box;
  /** أبعاد الصورة الأصلية بالبكسل إن توفرت. */
  intrinsicWidth?: number;
  intrinsicHeight?: number;
  position: "top" | "middle" | "bottom" | "unknown";
  /** رقم السطر السابق للصورة (يبدأ من 1) أو 0 إن لم يوجد. */
  lineBefore: number;
  /** رقم السطر التالي للصورة أو 0 إن لم يوجد. */
  lineAfter: number;
  /** معاينة مصغرة (data URL). */
  thumb?: string;
  /** نص قريب من الصورة للسياق. */
  context: string;
  altText?: string;
}

/** هندسة سطر مستخرج من PDF كنسبة من الصفحة. */
export interface LineGeom {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface DocPage {
  /** رقم الصفحة المعروض (يبدأ من 1). */
  number: number;
  label: string;
  lines: string[];
  geom?: LineGeom[];
  images: DocImage[];
  /** سطر الفاصل الأصلي في النص الملصوق (لإعادة إخراجه كما هو). */
  breakMarker?: string;
  /** نسبة عرض الصفحة إلى ارتفاعها. */
  aspect?: number;
  /** صورة الصفحة كاملة (JPEG data URL) للفحص البصري، للصفحات التي فيها صور أو بلا نص. */
  render?: string;
}

export type DocSource = "paste" | "pdf" | "docx" | "txt";

export interface DocModel {
  source: DocSource;
  fileName?: string;
  fileSize?: number;
  /** هل للمستند صفحات حقيقية أو فواصل صفحات منطقية؟ */
  paged: boolean;
  pages: DocPage[];
  /** ملاحظات من مرحلة الاستخراج (مثل تطبيع أشكال العرض). */
  notes: string[];
}

export interface Finding {
  id: string;
  /** رقم الصفحة المعروض (يبدأ من 1). */
  page: number;
  /** رقم السطر داخل الصفحة (يبدأ من 1). */
  line: number;
  /** موضع بداية النص داخل السطر، أو -1 إن كان الموضع تقريبيًا. */
  col: number;
  category: Category;
  severity: Severity;
  /** معرّف القاعدة. */
  rule: string;
  title: string;
  explanation: string;
  /** النص الحالي كما هو في السطر. */
  original: string;
  /** النص المقترح بدلًا منه، أو null إن كان الإجراء يدويًا. */
  suggestion: string | null;
  /** حذف السطر كاملًا (مثل الأسطر الفارغة الزائدة). */
  deleteLine?: boolean;
  /** هل يُطبَّق ضمن "تطبيق جميع التعديلات"؟ */
  autoFix: boolean;
  source: FindingSource;
  imageId?: string;
  status: FindingStatus;
}

export interface AuditSettings {
  aiEnabled: boolean;
  visionEnabled: boolean;
  /** server: عبر مسار /api/audit. browser: اتصال مباشر بمفتاح محفوظ محليًا. */
  connection: "server" | "browser";
  /** مفتاح Anthropic (Claude). */
  apiKey: string;
  /** مفتاح Google Gemini. */
  geminiKey: string;
  /** رمز الدخول لاستعمال مفتاح الخادم في النسخة المنشورة (يُحفظ محليًا فقط). */
  accessCode: string;
  model: string;
  effort: "low" | "medium" | "high" | "xhigh";
}

export const DEFAULT_SETTINGS: AuditSettings = {
  aiEnabled: true,
  visionEnabled: true,
  // النسخة الثابتة (GitHub Pages) بلا خادم، فالاتصال المباشر هو الافتراضي فيها
  connection: process.env.NEXT_PUBLIC_STATIC_EXPORT === "1" ? "browser" : "server",
  apiKey: "",
  geminiKey: "",
  accessCode: "",
  model: "claude-opus-5-5",
  effort: "high",
};

export const CATEGORY_LABEL: Record<Category, string> = {
  language: "لغوي ونحوي وإملائي",
  punctuation: "علامات الترقيم",
  formatting: "التنسيق",
  images: "الصور",
};

export const MODE_LABEL: Record<DocMode, string> = {
  worksheet: "ورقة عمل",
  exam: "امتحان / اختبار",
  guide: "دليل / مرجع",
  auto: "تلقائي / عام",
};

export const SEVERITY_LABEL: Record<Severity, string> = {
  error: "خطأ",
  warning: "تنبيه",
  info: "مراجعة",
};
