import { inSpans, invisibleName, isArabicLine, AR_LETTER } from "../arabic";
import { eachMatch, type LineCtx, type RawFinding } from "./common";

const fmt = (r: Omit<RawFinding, "category">): RawFinding => ({ ...r, category: "formatting" });

export interface LineFormatOptions {
  /** هل السطر من مستند PDF (لا معنى لبعض قواعد المسافات البادئة). */
  fromPdf: boolean;
  /** هل المستند نادرًا ما يستعمل المسافة البادئة (فتصبح البادئة عرضية). */
  flagLeadingSpace: boolean;
  /** هل النص الأصلي ملصوق (فتُفحص أشكال العرض العربية). */
  checkPresentationForms: boolean;
}

export function formattingRules(ctx: LineCtx, opts: LineFormatOptions): RawFinding[] {
  const out: RawFinding[] = [];
  const t = ctx.text;

  // 1) أحرف خفية وأحرف تحكم
  eachMatch(/[​-‏‪-‮⁦-⁩﻿­؜\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, t, (m) => {
    const ch = m[0];
    const zwnj = ch === "‌";
    out.push(
      fmt({
        col: m.index,
        original: ch,
        suggestion: "",
        severity: zwnj ? "info" : "error",
        autoFix: !zwnj,
        rule: "format.invisible-char",
        title: `حرف خفي: ${invisibleName(ch)}`,
        explanation:
          "حرف غير مرئي يُدرَج غالبًا عند النسخ من المواقع أو برامج التنسيق، وقد يكسر اتجاه النص أو البحث أو الطباعة. احذفه.",
      }),
    );
  });

  // 2) مسافة غير منكسرة داخل النص
  eachMatch(/ +/g, t, (m) => {
    out.push(
      fmt({
        col: m.index,
        original: m[0],
        suggestion: " ",
        severity: "info",
        autoFix: true,
        rule: "format.nbsp",
        title: "مسافة غير منكسرة (NBSP)",
        explanation: "مسافة خاصة من برامج التنسيق تختلف عن المسافة العادية وقد تسبب التفافًا غير متوقع.",
      }),
    );
  });

  // 3) مسافات زائدة في نهاية السطر
  const trail = t.match(/[ \t]+$/);
  if (trail && trail.index !== undefined && t.trim()) {
    out.push(
      fmt({
        col: trail.index,
        original: trail[0],
        suggestion: "",
        severity: "info",
        autoFix: true,
        rule: "format.trailing-space",
        title: "مسافات زائدة في نهاية السطر",
        explanation: "مسافات لا تظهر في نهاية السطر؛ حذفها يحافظ على نظافة النص ومحاذاته.",
      }),
    );
  }

  // 4) مسافات متعددة بين الكلمات
  const bigGaps = (t.match(/\S {3,}\S/g) || []).length;
  const optionMarkers = (t.match(/(?:^|\s)\(?(?:هـ|[أابتثجحخد])\s*[)\-]\s/g) || []).length;
  const tableLike = bigGaps >= 2 || t.includes("\t") || (bigGaps >= 1 && optionMarkers >= 2);
  if (!ctx.isCode) {
    eachMatch(/(?<=\S) {2,}(?=\S)/g, t, (m) => {
      if (inSpans(ctx.prot, m.index - 1, m.index + m[0].length + 1)) return;
      if (tableLike) return;
      const wide = m[0].length >= 4;
      out.push(
        fmt({
          col: m.index,
          original: m[0],
          suggestion: " ",
          severity: wide ? "info" : "warning",
          autoFix: !wide,
          rule: wide ? "format.space-gap" : "format.multi-space",
          title: wide ? `فراغ واسع بالمسافات (${m[0].length})` : `مسافات متعددة (${m[0].length})`,
          explanation: wide
            ? "فراغ كبير مصنوع بالمسافات، غالبًا لمحاذاة عنصرين في السطر نفسه. هذه المحاذاة تختل مع تغيير الخط أو الطابعة؛ استعمل جدولًا أو علامة جدولة."
            : "يُفصل بين الكلمات بمسافة واحدة فقط.",
        }),
      );
    });
  }
  if (tableLike && t.trim() && !ctx.isCode) {
    const firstTab = t.search(/\S\t|\S {3,}/);
    if (firstTab >= 0) {
      out.push(
        fmt({
          col: firstTab + 1,
          original: t.slice(firstTab + 1).match(/^(\t+| {3,})/)?.[0] ?? " ",
          suggestion: null,
          severity: "info",
          autoFix: false,
          rule: "format.space-alignment",
          title: "محاذاة بالمسافات أو علامات الجدولة",
          explanation: "يبدو السطر صفًا في جدول مصفوف بالمسافات أو Tab؛ في المستند النهائي استعمل جدولًا حقيقيًا حتى لا تختل المحاذاة.",
        }),
      );
    }
  }

  // 5) مسافة بادئة عرضية
  if (opts.flagLeadingSpace && !opts.fromPdf) {
    const lead = t.match(/^[ \t]+(?=\S)/);
    if (lead) {
      out.push(
        fmt({
          col: 0,
          original: lead[0],
          suggestion: "",
          severity: "info",
          autoFix: true,
          rule: "format.leading-space",
          title: "مسافة في بداية السطر",
          explanation: "بقية الأسطر بلا مسافة بادئة، فهذه المسافة غالبًا عرضية وتسبب عدم اتساق في المحاذاة.",
        }),
      );
    }
  }

  // 6) التطويل (الكشيدة) داخل الكلمات
  eachMatch(new RegExp(`(?<=[${AR_LETTER}])ـ{1,2}(?=[${AR_LETTER}])|(?<=[${AR_LETTER}])ـ{1,2}(?=\\s|$)`, "g"), t, (m) => {
    // «الـ» قبل لفظ لاتيني مقبول
    const before = t.slice(Math.max(0, m.index - 3), m.index);
    if (/(?:^|\s)(?:ال|بال|وال|لل|ب|و|ل|ك|ف)$/.test(before) || /هـ$/.test(t.slice(0, m.index + 1))) return;
    out.push(
      fmt({
        col: m.index,
        original: m[0],
        suggestion: "",
        severity: "info",
        autoFix: true,
        rule: "format.tatweel",
        title: "تطويل (كشيدة) داخل الكلمة",
        explanation: "التطويل حلية شكلية تعيق البحث والنسخ وقد تختلف بين الخطوط؛ يُفضَّل حذفه في المستندات التعليمية.",
      }),
    );
  });

  // 7) أشكال العرض العربية (Presentation Forms)
  if (opts.checkPresentationForms) {
    eachMatch(/[ﭐ-﷿ﹰ-﻾]+/g, t, (m) => {
      out.push(
        fmt({
          col: m.index,
          original: m[0],
          suggestion: m[0].normalize("NFKC"),
          severity: "warning",
          autoFix: true,
          rule: "format.presentation-forms",
          title: "أحرف عربية بأشكال العرض (منسوخة من PDF)",
          explanation: "هذه رموز «أشكال عرض» تبدو كالحروف العربية لكنها مختلفة عنها، فتفشل في البحث والتدقيق. حوّلها إلى الحروف العادية.",
        }),
      );
    });
  }

  // 8) أرقام فارسية
  eachMatch(/[۰-۹]+/g, t, (m) => {
    out.push(
      fmt({
        col: m.index,
        original: m[0],
        suggestion: m[0].replace(/[۰-۹]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0x06f0 + 0x0660)),
        severity: "warning",
        autoFix: true,
        rule: "format.persian-digits",
        title: "أرقام فارسية",
        explanation: "الأرقام الفارسية (۴، ۵، ۶) تختلف في شكلها وترميزها عن الأرقام العربية المشرقية (٤، ٥، ٦).",
      }),
    );
  });

  // 9) لصق لفظ لاتيني أو رقم بحرف عربي
  if (!ctx.isCode) {
    eachMatch(new RegExp(`([${AR_LETTER}]+)(?=[A-Za-z])|([A-Za-z])(?=[${AR_LETTER}])`, "g"), t, (m) => {
      if (inSpans(ctx.prot, m.index)) return;
      const word = m[1] ?? "";
      const at = m[1] ? m.index + word.length : m.index + 1;
      const proclitic = /^(?:ال|بال|وال|فال|كال|لل|ب|و|ل|ك|ف)$/.test(word);
      out.push(
        fmt({
          col: at - 1,
          original: t.slice(at - 1, at + 1),
          suggestion: t[at - 1] + (proclitic ? "ـ" : " ") + t[at],
          severity: proclitic ? "info" : "warning",
          autoFix: !proclitic,
          rule: "format.mixed-direction",
          title: proclitic ? "سابقة عربية ملتصقة بلفظ لاتيني" : "كلمة عربية ملتصقة بلفظ لاتيني",
          explanation: proclitic
            ? "يُفصل بين السابقة العربية واللفظ اللاتيني بتطويل (مثل: الـCPU، بـPython) حتى لا يختلط اتجاه النص."
            : "التصاق العربي باللاتيني دون مسافة يربك اتجاه السطر (RTL/LTR) ويغيّر ترتيب الكلمات عند العرض.",
        }),
      );
    });
    eachMatch(new RegExp(`([0-9\\u0660-\\u0669])(?=[${AR_LETTER}]{2,})|([${AR_LETTER}]{2,})(?=[0-9\\u0660-\\u0669])`, "g"), t, (m) => {
      if (inSpans(ctx.prot, m.index)) return;
      const at = m.index + m[0].length;
      const tail = t.slice(at).match(new RegExp(`^[${AR_LETTER}]+`))?.[0] ?? "";
      if (m[1] && /^(?:م|هـ|ه|ق|ص|س|ج|د|ث|كم|سم|مم|كغ|غم|مل|ل)$/.test(tail)) return;
      out.push(
        fmt({
          col: at - 1,
          original: t.slice(at - 1, at + 1),
          suggestion: t[at - 1] + " " + t[at],
          severity: "warning",
          autoFix: true,
          rule: "format.digit-attached",
          title: "رقم ملتصق بكلمة",
          explanation: "يُفصل الرقم عن الكلمة المجاورة بمسافة (مثل: 5 علامات، السؤال 3).",
        }),
      );
    });
  }

  // 10) أقواس معكوسة محتملة (أثر استخراج من PDF أو نسخ ثنائي الاتجاه)
  if (isArabicLine(t) && /^\s*\)[^(]*$/.test(t)) {
    out.push(
      fmt({
        col: t.indexOf(")"),
        original: ")",
        suggestion: null,
        severity: "info",
        autoFix: false,
        rule: "format.mirrored-bracket",
        title: "قوس مغلق في بداية سطر عربي",
        explanation: "قد يكون القوس معكوسًا بسبب خلط اتجاهي RTL/LTR أو استخراج النص من PDF. تحقق منه في المستند الأصلي.",
      }),
    );
  }

  // 11) كلمة مقطوعة بواصلة في آخر السطر
  const hy = t.match(new RegExp(`([${AR_LETTER}A-Za-z])-\\s*$`));
  if (hy && hy.index !== undefined && ctx.next && ctx.next.trim()) {
    out.push(
      fmt({
        col: hy.index + 1,
        original: "-",
        suggestion: null,
        severity: "info",
        autoFix: false,
        rule: "format.broken-hyphen",
        title: "كلمة مقطوعة بواصلة في آخر السطر",
        explanation: "يبدو أن كلمة قُسمت بين سطرين بواصلة؛ العربية لا تُقسم كلماتها هكذا، والغالب أنه أثر التفاف أو استخراج.",
      }),
    );
  }

  // 12) سطر قصير جدًا يبدو جزءًا مقطوعًا (PDF)
  if (opts.fromPdf) {
    const core = t.trim();
    if (/^[ء-ي]{1,2}$/.test(core) && !/^(?:أ|ب|ج|د|هـ|و|ز|ح|ط|ي|في|من|عن|أو|لا|ما|إن|أن|قد|لم|لن|هل|كم|يا)$/.test(core)) {
      out.push(
        fmt({
          col: t.indexOf(core),
          original: core,
          suggestion: null,
          severity: "info",
          autoFix: false,
          rule: "format.fragment-line",
          title: "سطر قصير جدًا (جزء مقطوع محتمل)",
          explanation: "سطر من حرف أو حرفين فقط؛ قد يكون جزءًا من كلمة انقطع بسبب تخطيط الأعمدة أو الاستخراج من PDF.",
        }),
      );
    }
  }

  return out;
}
