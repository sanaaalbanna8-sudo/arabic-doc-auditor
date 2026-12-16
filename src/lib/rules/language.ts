import { arabicWords, inSpans, AR_LETTER } from "../arabic";
import { DICTIONARY, ROOT_HA_WORDS } from "./dictionary";
import { eachMatch, type LineCtx, type RawFinding } from "./common";

const lang = (r: Omit<RawFinding, "category">): RawFinding => ({ ...r, category: "language" });

/** يبحث في القاموس مع إزالة حروف السوابق (و، ف، ب، ل، ك). */
function lookup(word: string): { prefix: string; fixWord: string; sure: boolean; note: string } | null {
  const direct = DICTIONARY[word];
  if (direct) return { prefix: "", fixWord: direct.fix, sure: direct.sure, note: direct.note };
  const candidates: { prefix: string; rest: string; restore?: (fix: string) => string }[] = [];
  for (const p of ["وب", "ول", "وك", "فب", "فل", "فك", "و", "ف", "ب", "ك", "ل"]) {
    const restLen = word.length - p.length;
    // بعد الباء والكاف نشترط «ال» أو طولًا كافيًا حتى لا تُفهم «كان» على أنها «ك + ان»
    const minLen = /[بكل]$/.test(p) ? 3 : 2;
    if (word.startsWith(p) && restLen >= minLen) candidates.push({ prefix: p, rest: word.slice(p.length) });
  }
  // «لل» = لام الجر + «ال» بعد حذف ألفها
  const lil = word.match(/^([وف]?)لل(.{2,})$/);
  if (lil) candidates.push({ prefix: lil[1] + "ل", rest: "ال" + lil[2], restore: (fix) => fix.replace(/^ال/, "ل") });
  for (const c of candidates) {
    const e = DICTIONARY[c.rest];
    if (!e) continue;
    return { prefix: c.prefix, fixWord: c.restore ? c.restore(e.fix) : e.fix, sure: e.sure, note: e.note };
  }
  return null;
}

function stemOf(bare: string): string {
  const m = bare.match(/^([وف]?)([بكل]?)(ال|لل)(.+)$/);
  if (!m) return bare;
  return "ال" + m[4];
}

const WEAK_JUSSIVE: Record<string, string> = {
  يأتي: "يأتِ", تأتي: "تأتِ", ينتهي: "ينتهِ", تنتهي: "تنتهِ", يمشي: "يمشِ", يجري: "يجرِ", يبقى: "يبقَ", تبقى: "تبقَ",
  يسعى: "يسعَ", ينسى: "ينسَ", تنسى: "تنسَ", يرى: "يرَ", ترى: "ترَ", يدعو: "يدعُ", يرجو: "يرجُ", ينمو: "ينمُ",
  يبدو: "يبدُ", يعطي: "يعطِ", يبني: "يبنِ", يقضي: "يقضِ", يلقي: "يلقِ", يعطى: "يعطَ", يكون: "يكن", تكون: "تكن",
  يستطيع: "يستطع", تستطيع: "تستطع", يقول: "يقل", تقول: "تقل", يعود: "يعد", يقوم: "يقم", يزال: "يزل",
};

const ORDINAL_PREP = /(^|[\s(«"“])(من|إلى|الى|على|عن|في|مع)\s+(أبو|ابو|أخو|اخو|ذو)(?=[\s،.؛:!؟)]|$)/g;
const GENITIVE: Record<string, string> = { أبو: "أبي", ابو: "أبي", أخو: "أخي", اخو: "أخي", ذو: "ذي" };

export function languageRules(ctx: LineCtx): RawFinding[] {
  const out: RawFinding[] = [];
  const t = ctx.text;
  if (ctx.isCode) return out;
  const words = arabicWords(t);

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (inSpans(ctx.prot, w.start, w.end)) continue;
    const bare = w.word.replace(/[ً-ٰٟـ]/g, "");
    if (bare !== w.word) continue; // كلمات مشكولة أو فيها تطويل: لا نقارنها بالقاموس

    // 1) القاموس
    const hit = lookup(bare);
    if (hit) {
      const suggestion = hit.prefix + hit.fixWord;
      if (suggestion !== w.word) {
        out.push(
          lang({
            col: w.start,
            original: w.word,
            suggestion,
            severity: hit.sure ? "error" : "info",
            autoFix: hit.sure,
            rule: hit.sure ? "spelling.dictionary" : "spelling.ambiguous",
            title: hit.sure ? "خطأ إملائي" : "كلمة تحتمل أكثر من رسم — راجعها",
            explanation: hit.note,
          }),
        );
        continue;
      }
    }

    // 2) همزة الوصل في مصادر وأفعال الاستفعال والافتعال
    const prefixM = bare.match(/^(وال|فال|بال|لل|ال|و|ف|ب)?(إ)(.)(.)/);
    if (prefixM) {
      const [, pre = "", , c1, c2] = prefixM;
      const rest = bare.slice(pre.length);
      let wasl = false;
      if (rest.startsWith("إست") && rest.length >= 5) wasl = true;
      else if (c2 === "ت" && !/[نيت]/.test(c1) && rest.length >= 5) wasl = true;
      else if ((c2 === "ط" && /[صضطظ]/.test(c1)) || (c2 === "د" && /[زدذ]/.test(c1))) wasl = true;
      if (wasl) {
        const fixed = pre + "ا" + rest.slice(1);
        out.push(
          lang({
            col: w.start,
            original: w.word,
            suggestion: fixed,
            severity: c1 === "ف" ? "info" : "warning",
            autoFix: c1 !== "ف",
            rule: "spelling.hamzat-wasl",
            title: "همزة وصل كُتبت همزة قطع",
            explanation:
              "مصادر الفعل الخماسي والسداسي وأمرهما وماضيهما (مثل: استخدام، اختبار، اضطراب) تبدأ بهمزة وصل تُكتب ألفًا دون همزة.",
          }),
        );
        continue;
      }
    }

    // 3) تاء مربوطة كُتبت هاءً بعد «ال»
    const taM = bare.match(/^([وف]?[بكل]?)(ال|لل)([ء-ي]{2,})ه$/);
    if (taM && !ROOT_HA_WORDS.has(stemOf(bare))) {
      out.push(
        lang({
          col: w.start,
          original: w.word,
          suggestion: bare.slice(0, -1) + "ة",
          severity: "warning",
          autoFix: false,
          rule: "spelling.ta-marbuta",
          title: "هاء في آخر اسم معرّف — هل هي تاء مربوطة؟",
          explanation:
            "الاسم المعرّف بـ«ال» لا يتصل به ضمير، فالهاء في آخره إما أصلية (مثل: الوجه، الاتجاه) وإما تاء مربوطة كُتبت خطأً هاءً.",
        }),
      );
      continue;
    }

    // 4) ألف مقصورة أو تاء مربوطة في وسط الكلمة
    const midM = bare.match(/[ىة](?=[ء-ي])/);
    if (midM && midM.index !== undefined) {
      const ch = midM[0];
      const fixed = ch === "ى" ? bare.slice(0, midM.index) + "ي" + bare.slice(midM.index + 1) : null;
      out.push(
        lang({
          col: w.start,
          original: w.word,
          suggestion: fixed,
          severity: "error",
          autoFix: fixed !== null,
          rule: "spelling.mid-letter",
          title: ch === "ى" ? "ألف مقصورة في وسط الكلمة" : "تاء مربوطة في وسط الكلمة",
          explanation:
            ch === "ى"
              ? "الألف المقصورة (ى) لا تقع إلا في آخر الكلمة؛ إذا اتصل بها ضمير أو لاحقة تُكتب ياءً (مثل: على ← عليه)."
              : "التاء المربوطة لا تقع إلا في آخر الاسم؛ إذا اتصل بها ضمير تُكتب تاءً مفتوحة (مثل: مدرسة ← مدرستي). قد تكون كلمتان ملتصقتان.",
        }),
      );
      continue;
    }

    // 5) تكرار حرف ثلاث مرات فأكثر
    const rep = bare.match(/([ء-ي])\1\1+/);
    if (rep && rep.index !== undefined) {
      const keep = rep[1] === "ل" ? 2 : 1;
      out.push(
        lang({
          col: w.start,
          original: w.word,
          suggestion: bare.slice(0, rep.index) + rep[1].repeat(keep) + bare.slice(rep.index + rep[0].length),
          severity: "error",
          autoFix: false,
          rule: "spelling.repeated-letter",
          title: "حرف مكرر (خطأ طباعي)",
          explanation: "تكرار الحرف نفسه ثلاث مرات متتالية لا يقع في الكتابة العربية، والغالب أنه خطأ طباعي.",
        }),
      );
      continue;
    }

    // 6) تكرار الكلمة مرتين متتاليتين
    const nx = words[i + 1];
    if (nx && nx.word === w.word && w.word.length >= 2 && /^\s+$/.test(t.slice(w.end, nx.start))) {
      out.push(
        lang({
          col: w.start,
          original: t.slice(w.start, nx.end),
          suggestion: w.word,
          severity: "warning",
          autoFix: true,
          rule: "spelling.duplicate-word",
          title: "كلمة مكررة",
          explanation: "تكررت الكلمة نفسها مرتين متتاليتين، والغالب أنه سهو في الكتابة.",
        }),
      );
    }
  }

  // 7) واو العطف منفصلة عما بعدها
  eachMatch(new RegExp(`(^|[\\s(«])(و)\\s+(?=[${AR_LETTER}])`, "g"), t, (m) => {
    const start = m.index + m[1].length;
    const end = m.index + m[0].length;
    if (inSpans(ctx.prot, start, end)) return;
    out.push(
      lang({
        col: start,
        original: t.slice(start, end),
        suggestion: "و",
        severity: "warning",
        autoFix: true,
        rule: "spacing.detached-waw",
        title: "واو العطف منفصلة",
        explanation: "واو العطف حرف واحد يتصل بالكلمة التي بعده ولا يُفصل عنها بمسافة.",
      }),
    );
  });

  // 8) «ال» التعريف منفصلة
  eachMatch(new RegExp(`(^|[\\s(«])(ال)\\s+(?=[${AR_LETTER}]{2,})`, "g"), t, (m) => {
    const start = m.index + m[1].length;
    const end = m.index + m[0].length;
    out.push(
      lang({
        col: start,
        original: t.slice(start, end),
        suggestion: "ال",
        severity: "warning",
        autoFix: true,
        rule: "spacing.detached-al",
        title: "«ال» التعريف منفصلة",
        explanation: "«ال» التعريف تتصل بالاسم بعدها مباشرة.",
      }),
    );
  });

  // 9) «إن شاء الله»
  eachMatch(/(^|[\s(«])((?:إ|ا)نشاء الله)/g, t, (m) => {
    const start = m.index + m[1].length;
    out.push(
      lang({
        col: start,
        original: m[2],
        suggestion: "إن شاء الله",
        severity: "error",
        autoFix: true,
        rule: "spelling.inshallah",
        title: "«إن شاء الله» تُكتب مفصولة",
        explanation: "«إنْ» أداة شرط و«شاء» فعل، فتُكتبان كلمتين؛ أما «إنشاء» فمصدر بمعنى الإيجاد.",
      }),
    );
  });

  // 10) الجزم والنصب: الأفعال الخمسة بعد لم/لن/كي/لكي/أن
  eachMatch(/(^|[\s(«"“])(لم|لن|كي|لكي|أن|ولم|ولن|فلن|فلم)\s+([يت][ء-ي]{3,})(ون|ين)(?=[\s،.؛:!؟)]|$)/g, t, (m) => {
    const verb = m[3] + m[4];
    if (m[4] === "ين" && !m[3].startsWith("ت")) return;
    if (verb.length < 6) return; // مثل «يكون» أصلية النون
    const start = m.index + m[0].length - verb.length;
    const fixed = m[4] === "ون" ? m[3] + "وا" : m[3] + "ي";
    out.push(
      lang({
        col: start,
        original: verb,
        suggestion: fixed,
        severity: "warning",
        autoFix: false,
        rule: "grammar.five-verbs",
        title: `فعل من الأفعال الخمسة بعد «${m[2]}»`,
        explanation: `الأفعال الخمسة تُجزم وتُنصب بحذف النون، فبعد «${m[2]}» يُقال «${fixed}». تحقق أن النون ليست من أصل الفعل.`,
      }),
    );
  });

  // 11) الفعل المعتل الآخر بعد «لم»
  eachMatch(/(^|[\s(«"“])(لم|ولم|فلم)\s+([ء-ي]+)(?=[\s،.؛:!؟)]|$)/g, t, (m) => {
    const fix = WEAK_JUSSIVE[m[3]];
    if (!fix) return;
    const start = m.index + m[0].length - m[3].length;
    out.push(
      lang({
        col: start,
        original: m[3],
        suggestion: fix,
        severity: "error",
        autoFix: true,
        rule: "grammar.jussive",
        title: "فعل مضارع مجزوم بعد «لم»",
        explanation:
          "«لم» تجزم المضارع؛ فالمعتل الآخر يُجزم بحذف حرف العلة، والأجوف يُحذف وسطه عند السكون (لم يكن، لم يقل).",
      }),
    );
  });

  // 12) الأسماء الخمسة بعد حرف جر
  eachMatch(ORDINAL_PREP, t, (m) => {
    const start = m.index + m[0].length - m[3].length;
    out.push(
      lang({
        col: start,
        original: m[3],
        suggestion: GENITIVE[m[3]],
        severity: "warning",
        autoFix: false,
        rule: "grammar.five-nouns",
        title: "اسم من الأسماء الخمسة بعد حرف جر",
        explanation: `الأسماء الخمسة تُجر بالياء، فبعد «${m[2]}» يُقال «${GENITIVE[m[3]]}». (تُستثنى الأعلام المحكية مثل أسماء المدن.)`,
      }),
    );
  });

  // 13) «سوف لن»
  eachMatch(/سوف\s+لن\s/g, t, (m) => {
    out.push(
      lang({
        col: m.index,
        original: m[0].trimEnd(),
        suggestion: "لن",
        severity: "warning",
        autoFix: true,
        rule: "style.sawfa-lan",
        title: "تركيب ركيك: «سوف لن»",
        explanation: "«سوف» للإثبات في المستقبل و«لن» للنفي في المستقبل، فلا يجتمعان؛ يكفي «لن».",
      }),
    );
  });

  return out;
}
