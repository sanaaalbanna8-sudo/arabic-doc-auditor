import { inSpans, isArabicLetter, isArabicLine, AR_LETTER, countWords } from "../arabic";
import { eachMatch, type LineCtx, type RawFinding } from "./common";

const punct = (r: Omit<RawFinding, "category">): RawFinding => ({ ...r, category: "punctuation" });

const INTERROGATIVE =
  /^(?:هل|ماذا|لماذا|لمَ|لم\s+(?=[ء-ي]+\s)|كيف|متى|أين|اين|كم|أي|أيّ|أيهما|ايهما|أيها|بم|بماذا|لمن|ممّ|عمّ|علامَ|إلامَ|ما\s+(?=(?:هو|هي|هم|المقصود|الفرق|أهمية|اهمية|معنى|نوع|وظيفة|دور|سبب|أسباب|أنواع|انواع|مفهوم|تعريف|ناتج|قيمة|عدد|مخرجات|العلاقة|الهدف|فائدة|الذي|التي|اسم|مزايا|عيوب|خصائص)(?:\s|$|؟))|من\s+(?=(?:هو|هي|هم|الذي|التي|اخترع|اكتشف|مؤلف)(?:\s|$|؟)))/;

const IMPERATIVE =
  /^(?:اذكر|اذكري|اذكروا|عرّف|عرف|عرفي|علل|عللي|وضح|وضحي|وضّح|اشرح|اشرحي|قارن|قارني|صحح|صححي|ضع|ضعي|أكمل|اكمل|أكملي|اختر|اختاري|اكتب|اكتبي|حدد|حددي|بيّن|بين|بيني|استخرج|استخرجي|رتب|رتبي|صنف|صنفي|أعرب|اعرب|أعربي|ارسم|ارسمي|املأ|صل|صلي|اربط|اربطي|عدد|عددي|لخص|لخصي|ناقش|ناقشي|فسر|فسري|احسب|احسبي|جد|أوجد|اوجد|طبق|طبقي|لاحظ|لاحظي|تأمل|انقل|انقلي|ميز|ميزي)\b/;

/** يزيل رقم السؤال أو رمز التعداد من بداية السطر. */
export function stripMarker(line: string): string {
  return line
    .replace(/^\s*(?:\(?[0-9٠-٩]+[).\-–ـ/]|\(?هـ\s*[).\-–]|\(?[أابتثجحخدذرزسشصضطظعغفقكلمنهوي]\s*[).\-–ـ]|[•●○▪■◦\-*–·])\s*/, "")
    .replace(/^\s*(?:السؤال|سؤال|س)\s*[0-9٠-٩]*\s*[:.\-–)]\s*/, "")
    .trim();
}

function isOptionLine(line: string): boolean {
  return /^\s*\(?(?:[أابتثجحخدذرزسشصضطظعغفقكلمنهوي]|هـ)\s*[).\-–ـ]\s/.test(line) || /^\s*\(\s*\)/.test(line) || /^\s*[□☐○◯]/.test(line);
}

function isHeadingLike(line: string): boolean {
  const t = line.trim();
  if (countWords(t) <= 4) return true;
  if (/^(?:السؤال|سؤال|النشاط|التمرين|الدرس|الوحدة|الفصل|القسم|المحور|الجزء|أولًا|أولاً|ثانيًا|ثانياً|ثالثًا|ثالثاً|رابعًا|رابعاً|خامسًا|ملاحظة|تعليمات|المطلوب)/.test(t))
    return countWords(t) <= 8;
  return false;
}

function paragraphEnds(ctx: LineCtx): boolean {
  if (ctx.next === null) return true;
  const n = ctx.next.trim();
  if (!n) return true;
  return /^\s*(?:\(?[0-9٠-٩]+[).\-–ـ]|\(?[أابتثجحخد]\s*[).\-–ـ]|[•●○▪■◦\-*–·]|السؤال|سؤال)/.test(ctx.next);
}

export function punctuationRules(ctx: LineCtx): RawFinding[] {
  const out: RawFinding[] = [];
  const t = ctx.text;
  if (ctx.isCode || !t.trim()) return out;
  const arabic = isArabicLine(t);

  // 1) مسافة قبل علامة الترقيم
  eachMatch(/(\S)([  ]+)([،؛:.؟!,;?)\]»])/g, t, (m) => {
    const spaceStart = m.index + m[1].length;
    const markPos = spaceStart + m[2].length;
    const mark = m[3];
    if (inSpans(ctx.prot, markPos, markPos + 1) || inSpans(ctx.prot, spaceStart - 1, spaceStart)) return;
    if (mark === "." && /\.{2}/.test(t.slice(markPos, markPos + 3))) return;
    if ((mark === ")" || mark === "]") && /[([]\s*$/.test(t.slice(0, spaceStart))) return;
    out.push(
      punct({
        col: spaceStart,
        original: m[2] + mark,
        suggestion: mark,
        severity: "warning",
        rule: "punct.space-before",
        title: `مسافة قبل «${mark}»`,
        explanation: "علامات الترقيم تلتصق بالكلمة التي قبلها مباشرة، وتأتي المسافة بعدها لا قبلها.",
      }),
    );
  });

  // 2) غياب المسافة بعد علامة الترقيم
  eachMatch(new RegExp(`([،؛؟!])(?=[${AR_LETTER}A-Za-z0-9\\u0660-\\u0669(«])`, "g"), t, (m) => {
    if (inSpans(ctx.prot, m.index)) return;
    if (m[1] === "!" && t[m.index + 1] === "؟") return;
    out.push(
      punct({
        col: m.index,
        original: m[1],
        suggestion: m[1] + " ",
        severity: "warning",
        rule: "punct.space-after",
        title: `لا توجد مسافة بعد «${m[1]}»`,
        explanation: "تأتي مسافة واحدة بعد علامة الترقيم لتفصلها عن الكلمة التالية.",
      }),
    );
  });
  eachMatch(new RegExp(`([.:])(?=[${AR_LETTER}])`, "g"), t, (m) => {
    if (inSpans(ctx.prot, m.index)) return;
    if (m[1] === "." && /\.\s*$/.test(t.slice(0, m.index))) return;
    out.push(
      punct({
        col: m.index,
        original: m[1],
        suggestion: m[1] + " ",
        severity: "warning",
        rule: "punct.space-after",
        title: `لا توجد مسافة بعد «${m[1]}»`,
        explanation: "تأتي مسافة واحدة بعد النقطة والنقطتين قبل الكلمة التالية.",
      }),
    );
  });
  eachMatch(new RegExp(`([)\\]»])(?=[${AR_LETTER}])`, "g"), t, (m) => {
    if (inSpans(ctx.prot, m.index)) return;
    out.push(
      punct({
        col: m.index,
        original: m[1],
        suggestion: m[1] + " ",
        severity: "info",
        autoFix: true,
        rule: "punct.space-after-close",
        title: `لا توجد مسافة بعد «${m[1]}»`,
        explanation: "يُفصل القوس أو علامة التنصيص المغلقة عن الكلمة التالية بمسافة.",
      }),
    );
  });
  eachMatch(new RegExp(`([${AR_LETTER}])([(«])`, "g"), t, (m) => {
    const pos = m.index + 1;
    if (inSpans(ctx.prot, pos)) return;
    out.push(
      punct({
        col: pos,
        original: m[2],
        suggestion: " " + m[2],
        severity: "info",
        autoFix: true,
        rule: "punct.space-before-open",
        title: `لا توجد مسافة قبل «${m[2]}»`,
        explanation: "يُفصل القوس أو علامة التنصيص المفتوحة عن الكلمة السابقة بمسافة.",
      }),
    );
  });

  // 3) مسافة بعد القوس المفتوح
  eachMatch(/([([«])([  ]+)(?=\S)/g, t, (m) => {
    if (inSpans(ctx.prot, m.index)) return;
    out.push(
      punct({
        col: m.index,
        original: m[0],
        suggestion: m[1],
        severity: "warning",
        rule: "punct.space-inside-open",
        title: `مسافة بعد «${m[1]}»`,
        explanation: "يلتصق ما داخل الأقواس وعلامات التنصيص بها دون مسافة.",
      }),
    );
  });

  // 4) تكرار علامات الترقيم
  eachMatch(/([،؛:!؟?,;])\1+|(?<!\.)\.\.(?!\.)/g, t, (m) => {
    if (inSpans(ctx.prot, m.index, m.index + m[0].length)) return;
    const single = m[0][0];
    out.push(
      punct({
        col: m.index,
        original: m[0],
        suggestion: single,
        severity: single === "!" || single === "؟" ? "info" : "warning",
        autoFix: single !== "!" && single !== "؟",
        rule: "punct.repeated",
        title: "علامة ترقيم مكررة",
        explanation:
          m[0] === ".." ? "نقطتان متتاليتان: إما نقطة واحدة لإنهاء الجملة وإما ثلاث نقاط (…) للحذف." : "تكرار علامة الترقيم غير مستحسن في النصوص التعليمية؛ تكفي علامة واحدة.",
      }),
    );
  });

  // 5) علامات ترقيم لاتينية داخل نص عربي
  if (arabic) {
    eachMatch(/[,;?]/g, t, (m) => {
      const i = m.index;
      if (inSpans(ctx.prot, i)) return;
      const before = t.slice(0, i).trimEnd().slice(-1);
      const after = t.slice(i + 1).trimStart()[0];
      const nearArabic = isArabicLetter(before) || isArabicLetter(after) || (m[0] === "?" && isArabicLetter(t.slice(0, i).replace(/[\s)»"]+$/, "").slice(-1)));
      if (!nearArabic) return;
      if (/[0-9]/.test(before) && /[0-9]/.test(after ?? "")) return;
      const map: Record<string, string> = { ",": "،", ";": "؛", "?": "؟" };
      out.push(
        punct({
          col: i,
          original: m[0],
          suggestion: map[m[0]],
          severity: "warning",
          rule: "punct.latin-mark",
          title: `علامة لاتينية «${m[0]}» في نص عربي`,
          explanation: `في النص العربي تُستعمل «${map[m[0]]}» بدل «${m[0]}».`,
        }),
      );
    });
  }

  // 6) فاصلة في بداية السطر
  eachMatch(/^(\s*)([،,])\s*/g, t, (m) => {
    out.push(
      punct({
        col: m[1].length,
        original: m[0].slice(m[1].length),
        suggestion: "",
        severity: "warning",
        rule: "punct.leading-comma",
        title: "فاصلة في بداية السطر",
        explanation: "لا يبدأ السطر بفاصلة؛ الغالب أنها تخص نهاية السطر السابق (أثر التفاف أو نسخ).",
      }),
    );
  });

  // 7) الأقواس وعلامات التنصيص غير المتوازنة (داخل السطر)
  const pairs: [string, string][] = [
    ["(", ")"],
    ["[", "]"],
    ["«", "»"],
    ["“", "”"],
  ];
  // «1)» و«أ)» و«هـ)» في بداية السطر أو بعد مسافة: رموز تعداد لا أقواس
  const markerClose = new Set<number>();
  eachMatch(/(?:^|\s)(?:[0-9\u0660-\u0669]{1,3}|هـ|[أابتثجحخدذرزسشصضطظعغفقكلمنهوي])\)/g, t, (m) => markerClose.add(m.index + m[0].length - 1));
  for (const [open, close] of pairs) {
    const stack: number[] = [];
    const unmatchedClose: number[] = [];
    for (let i = 0; i < t.length; i++) {
      if (inSpans(ctx.prot, i)) continue;
      if (t[i] === open) stack.push(i);
      else if (t[i] === close) {
        if (stack.length) stack.pop();
        else if (!(close === ")" && markerClose.has(i))) unmatchedClose.push(i);
      }
    }
    for (const i of stack) {
      out.push(
        punct({
          col: i,
          original: open,
          suggestion: null,
          severity: "error",
          rule: "punct.unmatched",
          title: `«${open}» بلا إغلاق`,
          explanation: `فُتح «${open}» في هذا السطر ولم يُغلق بـ«${close}». تأكد من موضع الإغلاق أو احذف الزائد.`,
        }),
      );
    }
    for (const i of unmatchedClose) {
      out.push(
        punct({
          col: i,
          original: close,
          suggestion: null,
          severity: "error",
          rule: "punct.unmatched",
          title: `«${close}» بلا فتح`,
          explanation: `أُغلق «${close}» دون «${open}» مقابل في السطر نفسه. قد يكون الفتح في سطر سابق (التفاف) أو أن العلامة زائدة.`,
        }),
      );
    }
  }
  const straight = [...t].map((c, i) => (c === '"' && !inSpans(ctx.prot, i) ? i : -1)).filter((i) => i >= 0);
  if (straight.length % 2 === 1) {
    const i = straight[straight.length - 1];
    out.push(
      punct({
        col: i,
        original: '"',
        suggestion: null,
        severity: "warning",
        rule: "punct.unmatched-quote",
        title: "علامة تنصيص مفردة",
        explanation: "عدد علامات التنصيص في السطر فردي، فإحداها بلا مقابل.",
      }),
    );
  }

  // 8) نهاية الجملة: الاستفهام والأمر
  const body = stripMarker(t);
  const trimmedEnd = t.replace(/[\s ]+$/, "");
  const endsWithBlank = /(?:_{2,}|\.{3,}|…|ـ{3,}|\(\s*\))\s*$/.test(trimmedEnd);
  const lastChar = trimmedEnd.slice(-1);
  const lastPos = trimmedEnd.length - 1;
  if (arabic && body && !endsWithBlank) {
    if (INTERROGATIVE.test(body) && !/[؟?]/.test(body) && !/(?:يلي|يأتي|سبق|الآتي|الآتية|التالي|التالية)\s*:?$/.test(body)) {
      if (lastChar === "." || lastChar === ":") {
        out.push(
          punct({
            col: lastPos,
            original: lastChar,
            suggestion: "؟",
            severity: "warning",
            rule: "punct.question-mark",
            title: "جملة استفهامية تنتهي بغير علامة استفهام",
            explanation: "الجملة تبدأ بأداة استفهام، فتنتهي بعلامة الاستفهام «؟».",
          }),
        );
      } else if (paragraphEnds(ctx) && isArabicLetter(lastChar)) {
        out.push(
          punct({
            col: lastPos,
            original: lastChar,
            suggestion: lastChar + "؟",
            severity: "warning",
            rule: "punct.question-mark",
            title: "علامة استفهام ناقصة",
            explanation: "الجملة تبدأ بأداة استفهام ولم تُختم بـ«؟».",
          }),
        );
      }
    } else if (IMPERATIVE.test(body) && lastChar === "؟") {
      out.push(
        punct({
          col: lastPos,
          original: "؟",
          suggestion: ".",
          severity: "warning",
          autoFix: false,
          rule: "punct.imperative-question",
          title: "علامة استفهام بعد جملة أمر",
          explanation: "الجملة طلبية تبدأ بفعل أمر (اذكر، علل، وضح...) وليست استفهامًا، فتُختم بنقطة أو نقطتين «:» إن تبعها تفصيل.",
        }),
      );
    } else if (
      paragraphEnds(ctx) &&
      isArabicLetter(lastChar) &&
      countWords(body) >= 6 &&
      !isHeadingLike(t) &&
      !isOptionLine(t) &&
      ctx.mode !== "guide"
    ) {
      out.push(
        punct({
          col: lastPos,
          original: lastChar,
          suggestion: lastChar + (IMPERATIVE.test(body) ? ":" : "."),
          severity: "info",
          autoFix: false,
          rule: "punct.missing-end",
          title: "نهاية جملة بلا علامة ترقيم",
          explanation: "انتهت الجملة أو الفقرة دون نقطة أو علامة مناسبة. إن كانت عنوانًا أو بندًا في قائمة فتجاهل الملاحظة.",
        }),
      );
    }
  }

  return out;
}
