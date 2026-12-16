import type { DocModel, DocMode, Finding } from "../types";
import { isArabicLine, parseNumber, protectedSpans, inSpans, toArabicIndic, toWestern, isCodeLine } from "../arabic";
import { toFinding, type RawFinding } from "./common";

interface Loc {
  page: number;
  line: number;
  text: string;
}

function allLines(doc: DocModel): Loc[] {
  const out: Loc[] = [];
  for (const p of doc.pages) p.lines.forEach((text, i) => out.push({ page: p.number, line: i + 1, text }));
  return out;
}

const fmt = (r: Omit<RawFinding, "category">): RawFinding => ({ ...r, category: "formatting" });

const ORDINALS: [RegExp, number][] = [
  [/^(?:الأول|الاول|الأولى|الاولى)$/, 1],
  [/^(?:الثاني|الثانية)$/, 2],
  [/^(?:الثالث|الثالثة)$/, 3],
  [/^(?:الرابع|الرابعة)$/, 4],
  [/^(?:الخامس|الخامسة)$/, 5],
  [/^(?:السادس|السادسة)$/, 6],
  [/^(?:السابع|السابعة)$/, 7],
  [/^(?:الثامن|الثامنة)$/, 8],
  [/^(?:التاسع|التاسعة)$/, 9],
  [/^(?:العاشر|العاشرة)$/, 10],
];
const ORDINAL_WORD = ["", "الأول", "الثاني", "الثالث", "الرابع", "الخامس", "السادس", "السابع", "الثامن", "التاسع", "العاشر"];

function ordinalValue(w: string, next?: string): number {
  if (next && /^(?:عشر|عشرة)$/.test(next)) {
    if (/^(?:الحادي|الحادية)$/.test(w)) return 11;
    for (const [re, n] of ORDINALS) if (re.test(w)) return 10 + n;
  }
  for (const [re, n] of ORDINALS) if (re.test(w)) return n;
  return 0;
}

const HEADING_KEYS = ["السؤال", "النشاط", "التمرين", "الدرس", "الوحدة", "الفصل", "القسم", "المحور", "الجزء", "المهمة", "الموقف"];

/** فحوص بنيوية على مستوى المستند كله: الترقيم، العناوين، الرموز، الأرقام، الأسطر الفارغة. */
export function structureRules(doc: DocModel, mode: DocMode): Finding[] {
  const findings: Finding[] = [];
  const lines = allLines(doc);
  const push = (l: Loc, r: RawFinding) => findings.push(toFinding({ page: l.page, line: l.line }, r));

  // --- 1) الترقيم الرقمي في بداية الأسطر ---
  interface NumItem {
    loc: Loc;
    n: number;
    style: string;
    marker: string;
    col: number;
  }
  const numRe = /^(\s*)(\(?)([0-9]{1,3}|[٠-٩]{1,3})(\)|\.|-|–|ـ|\/)(?![0-9٠-٩])\s*/;
  /** قوائم متداخلة: كل قائمة تبدأ من 1، ويمكن أن تُستأنف قائمة خارجية بعد انتهاء قائمة فرعية. */
  interface Run {
    items: NumItem[];
  }
  const finished: Run[] = [];
  const stack: Run[] = [];
  const last = (r: Run) => r.items[r.items.length - 1];
  for (const l of lines) {
    if (isCodeLine(l.text)) continue;
    const m = l.text.match(numRe);
    if (!m) continue;
    const n = parseNumber(m[3]);
    if (n > 200) continue;
    const marker = m[2] + m[3] + m[4];
    const item: NumItem = { loc: l, n, style: `${m[2]}|${m[4]}|${/[\u0660-\u0669]/.test(m[3]) ? "ar" : "en"}`, marker, col: m[1].length };
    if (n === 1 || stack.length === 0) {
      stack.push({ items: [item] });
      continue;
    }
    // ابحث عن قائمة مفتوحة يكمّلها هذا الرقم (الأحدث أولًا، مع تفضيل النمط نفسه)
    let idx = -1;
    for (let i = stack.length - 1; i >= 0; i--) {
      if (last(stack[i]).n + 1 === n && last(stack[i]).style === item.style) {
        idx = i;
        break;
      }
    }
    if (idx < 0) for (let i = stack.length - 1; i >= 0; i--) if (last(stack[i]).n + 1 === n) { idx = i; break; }
    if (idx >= 0) {
      while (stack.length - 1 > idx) finished.push(stack.pop()!);
      stack[idx].items.push(item);
      continue;
    }
    const cur = stack[stack.length - 1];
    const prev = last(cur);
    if (n === prev.n) {
      push(l, fmt({
        col: item.col, original: marker, suggestion: null, severity: "error", autoFix: false,
        rule: "structure.numbering-duplicate", title: `رقم مكرر (${n})`,
        explanation: `تكرر الرقم ${n} في القائمة نفسها (السابق في صفحة ${prev.loc.page}، سطر ${prev.loc.line}).`,
      }));
    } else if (n > prev.n + 1) {
      const missing = n - prev.n - 1 === 1 ? "البند " + (prev.n + 1) + " مفقود" : "البنود من " + (prev.n + 1) + " إلى " + (n - 1) + " مفقودة";
      push(l, fmt({
        col: item.col, original: marker, suggestion: null, severity: "error", autoFix: false,
        rule: "structure.numbering-jump", title: `قفزة في الترقيم: من ${prev.n} إلى ${n}`,
        explanation: `بعد البند ${prev.n} (صفحة ${prev.loc.page}، سطر ${prev.loc.line}) جاء البند ${n}؛ ${missing} أو أن الترقيم خاطئ.`,
      }));
    } else {
      push(l, fmt({
        col: item.col, original: marker, suggestion: null, severity: "warning", autoFix: false,
        rule: "structure.numbering-order", title: `ترقيم غير متسلسل: ${n} بعد ${prev.n}`,
        explanation: "عاد الترقيم إلى رقم أصغر دون أن يبدأ من 1؛ تحقق من ترتيب البنود.",
      }));
    }
    cur.items.push(item);
  }
  finished.push(...stack);
  for (const r of finished) {
    if (r.items.length < 2) continue;
    const styleCount = new Map<string, number>();
    r.items.forEach((it) => styleCount.set(it.style, (styleCount.get(it.style) ?? 0) + 1));
    if (styleCount.size < 2) continue;
    const major = [...styleCount.entries()].sort((x, y) => y[1] - x[1])[0][0];
    const sample = r.items.find((it) => it.style === major)!;
    for (const it of r.items) {
      if (it.style === major) continue;
      const digitsArabic = /[\u0660-\u0669]/.test(sample.marker);
      const num = digitsArabic ? toArabicIndic(String(it.n)) : String(it.n);
      const open = sample.marker.startsWith("(") ? "(" : "";
      const close = sample.marker.replace(/^\(?[0-9\u0660-\u0669]+/, "");
      push(it.loc, fmt({
        col: it.col, original: it.marker, suggestion: open + num + close, severity: "info", autoFix: true,
        rule: "structure.numbering-style", title: "نمط ترقيم مختلف عن بقية القائمة",
        explanation: `بنود هذه القائمة مرقمة بنمط «${sample.marker}»، وهذا البند بنمط «${it.marker}». وحّد نمط الترقيم.`,
      }));
    }
  }

  // --- 2) الترقيم بالحروف (أ، ب، ج...) ---
  const ABJAD = ["أ", "ب", "ج", "د", "هـ", "و", "ز", "ح", "ط", "ي"];
  const ALPHA = ["أ", "ب", "ت", "ث", "ج", "ح", "خ", "د", "ذ", "ر"];
  const letRe = /^(\s*)(\(?)(هـ|[أابتثجحخدذرزطي])(\s*[).\-–ـ])\s+/;
  let letRun: { loc: Loc; letter: string; col: number; marker: string }[] = [];
  const flushLetters = () => {
    if (letRun.length >= 2) {
      const seq = letRun.map((r) => (r.letter === "ا" ? "أ" : r.letter === "ه" ? "هـ" : r.letter));
      const order = seq.includes("ت") || seq.includes("ث") ? ALPHA : ABJAD;
      for (let i = 1; i < letRun.length; i++) {
        const expected = order[order.indexOf(seq[i - 1]) + 1];
        if (order.indexOf(seq[i - 1]) < 0 || !expected) continue;
        if (seq[i] !== expected) {
          push(
            letRun[i].loc,
            fmt({
              col: letRun[i].col,
              original: letRun[i].marker,
              suggestion: letRun[i].marker.replace(letRun[i].letter, expected),
              severity: "warning",
              autoFix: false,
              rule: "structure.letter-order",
              title: `ترتيب البدائل: «${seq[i]}» بعد «${seq[i - 1]}»`,
              explanation: `البدائل مرتبة بالترتيب ${order === ABJAD ? "الأبجدي (أ ب ج د)" : "الهجائي (أ ب ت ث)"}، فالمتوقع بعد «${seq[i - 1]}» هو «${expected}».`,
            }),
          );
        }
      }
    }
    letRun = [];
  };
  // البدائل قد تأتي في بداية السطر أو في وسطه بعد فراغ واسع: «أ) ...      ب) ...»
  const midRe = /(\s{2,})(\(?)(هـ|[أابتثجحخدذرزطي])(\s*[).\-–])\s+/g;
  for (const l of lines) {
    const m = l.text.match(letRe);
    if (!m) {
      if (l.text.trim() && letRun.length && !/^\s/.test(l.text)) {
        // سطر عادي بين البدائل يُنهي المجموعة فقط إن كان سؤالًا جديدًا
        if (numRe.test(l.text) || /^(?:السؤال|سؤال)/.test(l.text.trim())) flushLetters();
      }
      continue;
    }
    const found = [{ letter: m[3], col: m[1].length, marker: m[2] + m[3] + m[4].trim() }];
    midRe.lastIndex = 0;
    let mm: RegExpExecArray | null;
    while ((mm = midRe.exec(l.text))) found.push({ letter: mm[3], col: mm.index + mm[1].length, marker: mm[2] + mm[3] + mm[4].trim() });
    for (const f of found) {
      if ((f.letter === "أ" || f.letter === "ا") && letRun.length) flushLetters();
      letRun.push({ loc: l, ...f });
    }
  }
  flushLetters();

  // --- 3) عناوين مرقمة بالكلمات أو الأرقام (السؤال الأول، النشاط 2...) ---
  for (const key of HEADING_KEYS) {
    const items: { loc: Loc; n: number; form: "word" | "digit"; endsColon: boolean; token: string; col: number }[] = [];
    const re = new RegExp(`^(\\s*)${key}\\s+(?:رقم\\s+)?(\\(?([0-9\\u0660-\\u0669]{1,2})\\)?|([\\u0621-\\u064A]+)(?:\\s+([\\u0621-\\u064A]+))?)`);
    for (const l of lines) {
      const m = l.text.match(re);
      if (!m) continue;
      let n = 0;
      let form: "word" | "digit" = "digit";
      if (m[3]) n = parseNumber(m[3]);
      else if (m[4]) {
        n = ordinalValue(m[4], m[5]);
        form = "word";
      }
      if (!n) continue;
      items.push({ loc: l, n, form, endsColon: /:\s*$/.test(l.text), token: m[2], col: m[1].length + key.length + 1 });
    }
    if (items.length < 2) continue;
    for (let i = 1; i < items.length; i++) {
      const a = items[i - 1];
      const b = items[i];
      if (b.n === 1) continue;
      if (b.n !== a.n + 1) {
        const exp = b.form === "word" ? (ORDINAL_WORD[a.n + 1] ?? String(a.n + 1)) : String(a.n + 1);
        push(
          b.loc,
          fmt({
            col: b.col,
            original: b.token,
            suggestion: null,
            severity: b.n === a.n ? "error" : "error",
            autoFix: false,
            rule: "structure.heading-sequence",
            title: b.n === a.n ? `«${key}» مكرر بالترتيب نفسه` : `تسلسل «${key}»: ${b.n} بعد ${a.n}`,
            explanation:
              b.n === a.n
                ? `تكرر «${key} ${b.token}» (السابق في صفحة ${a.loc.page}، سطر ${a.loc.line}).`
                : `جاء «${key} ${b.token}» بعد «${key} ${a.token}» (صفحة ${a.loc.page}، سطر ${a.loc.line})؛ المتوقع «${key} ${exp}».`,
          }),
        );
      }
    }
    const forms = new Set(items.map((i) => i.form));
    if (forms.size > 1) {
      const wordCount = items.filter((i) => i.form === "word").length;
      const minority = wordCount >= items.length / 2 ? "digit" : "word";
      for (const it of items.filter((i) => i.form === minority)) {
        push(
          it.loc,
          fmt({
            col: it.col,
            original: it.token,
            suggestion: minority === "digit" ? (ORDINAL_WORD[it.n] ?? null) : String(it.n),
            severity: "info",
            autoFix: false,
            rule: "structure.heading-form",
            title: `صيغة ترقيم «${key}» غير موحدة`,
            explanation: `أغلب العناوين تكتب «${key}» ${minority === "digit" ? "بالكلمات (الأول، الثاني)" : "بالأرقام"}، وهذا العنوان بصيغة مختلفة.`,
          }),
        );
      }
    }
    const colonCount = items.filter((i) => i.endsColon).length;
    if (colonCount > 0 && colonCount < items.length) {
      const majorityColon = colonCount >= items.length / 2;
      for (const it of items.filter((i) => i.endsColon !== majorityColon)) {
        const trimmed = it.loc.text.replace(/\s+$/, "");
        if (trimmed.split(/\s+/).length > 5) continue; // ليس عنوانًا قصيرًا
        push(
          it.loc,
          fmt({
            col: majorityColon ? trimmed.length - 1 : trimmed.length - 1,
            original: trimmed.slice(-1),
            suggestion: majorityColon ? trimmed.slice(-1) + ":" : "",
            severity: "info",
            autoFix: true,
            rule: "structure.heading-colon",
            title: `علامة نهاية عنوان «${key}» غير موحدة`,
            explanation: majorityColon ? "أغلب العناوين المماثلة تنتهي بنقطتين «:»، وهذا العنوان لا." : "أغلب العناوين المماثلة لا تنتهي بنقطتين، وهذا العنوان ينتهي بهما.",
          }),
        );
      }
    }
  }

  // --- 3ب) أقسام مرتبة بالظروف: أولًا، ثانيًا، ثالثًا ---
  const ADV = ["أول", "ثاني", "ثالث", "رابع", "خامس", "سادس", "سابع", "ثامن", "تاسع", "عاشر"];
  const advRe = /^(\s*)((?:أ|ا)?(أول|اول|ثاني|ثالث|رابع|خامس|سادس|سابع|ثامن|تاسع|عاشر)(?:اً|ًا|ا))(?=\s*[:.\-–]|\s|$)/;
  const advItems: { loc: Loc; n: number; token: string; col: number }[] = [];
  for (const l of lines) {
    const m = l.text.match(advRe);
    if (!m) continue;
    const base = m[3] === "اول" ? "أول" : m[3];
    advItems.push({ loc: l, n: ADV.indexOf(base) + 1, token: m[2], col: m[1].length });
  }
  for (let i = 1; i < advItems.length; i++) {
    const a = advItems[i - 1];
    const b = advItems[i];
    if (b.n === 1 || b.n === a.n + 1) continue;
    push(
      b.loc,
      fmt({
        col: b.col,
        original: b.token,
        suggestion: null,
        severity: "error",
        autoFix: false,
        rule: "structure.section-sequence",
        title: `تسلسل الأقسام: «${b.token}» بعد «${a.token}»`,
        explanation: `القسم السابق «${a.token}» (صفحة ${a.loc.page}، سطر ${a.loc.line})، فالمتوقع «${ADV[a.n] ?? ""}ًا». قد يكون قسم مفقود أو ترقيم خاطئ.`,
      }),
    );
  }

  // --- 4) رموز التعداد المختلطة ---
  const bulletRe = /^(\s*)([•●○▪■◦*–·-])\s+/;
  const bullets = lines
    .map((l) => ({ l, m: l.text.match(bulletRe) }))
    .filter((x): x is { l: Loc; m: RegExpMatchArray } => !!x.m && !/^-{2,}/.test(x.l.text.trim()));
  if (bullets.length >= 2) {
    const count = new Map<string, number>();
    bullets.forEach((b) => count.set(b.m[2], (count.get(b.m[2]) ?? 0) + 1));
    if (count.size > 1) {
      const major = [...count.entries()].sort((a, b) => b[1] - a[1])[0][0];
      for (const b of bullets.filter((x) => x.m[2] !== major)) {
        push(
          b.l,
          fmt({
            col: b.m[1].length,
            original: b.m[2],
            suggestion: major,
            severity: "info",
            autoFix: true,
            rule: "structure.bullets",
            title: "رمز تعداد مختلف",
            explanation: `أغلب القوائم تستعمل الرمز «${major}»، وهذا البند يستعمل «${b.m[2]}».`,
          }),
        );
      }
    }
  }

  // --- 5) خلط الأرقام العربية المشرقية والغربية ---
  let west = 0;
  let east = 0;
  const numberTokens: { l: Loc; start: number; tok: string; kind: "west" | "east" }[] = [];
  for (const l of lines) {
    if (!isArabicLine(l.text) || isCodeLine(l.text)) continue;
    const prot = protectedSpans(l.text).filter(([s, e]) => !/^[0-9٠-٩.,:/٫٬]+$/.test(l.text.slice(s, e)));
    const re = /[0-9]+|[٠-٩]+/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(l.text))) {
      if (inSpans(prot, m.index, m.index + m[0].length)) continue;
      const kind = /[0-9]/.test(m[0]) ? "west" : "east";
      if (kind === "west") west++;
      else east++;
      numberTokens.push({ l, start: m.index, tok: m[0], kind });
    }
  }
  if (west > 0 && east > 0) {
    const minority = west >= east ? "east" : "west";
    for (const n of numberTokens.filter((x) => x.kind === minority)) {
      push(
        n.l,
        fmt({
          col: n.start,
          original: n.tok,
          suggestion: minority === "east" ? toWestern(n.tok) : toArabicIndic(n.tok),
          severity: "info",
          autoFix: true,
          rule: "structure.mixed-digits",
          title: "خلط بين نوعي الأرقام",
          explanation: `يستعمل المستند غالبًا الأرقام ${minority === "east" ? "الغربية (1، 2، 3)" : "العربية المشرقية (١، ٢، ٣)"} (${Math.max(west, east)} مرة)، وهذا الرقم بالنوع الآخر. وحّد نوع الأرقام.`,
        }),
      );
    }
  }

  // --- 6) أسطر فارغة متتالية ---
  if (doc.source === "paste" || doc.source === "txt" || doc.source === "docx") {
    for (const p of doc.pages) {
      let blanks = 0;
      p.lines.forEach((t, i) => {
        if (t.trim() === "") {
          blanks++;
          if (blanks >= 2) {
            push(
              { page: p.number, line: i + 1, text: t },
              fmt({
                col: 0,
                original: t,
                suggestion: null,
                deleteLine: true,
                severity: "info",
                autoFix: true,
                rule: "format.extra-blank-line",
                title: "سطر فارغ زائد",
                explanation: "أكثر من سطر فارغ متتالٍ؛ يكفي سطر فارغ واحد بين الفقرات أو الأسئلة.",
              }),
            );
          }
        } else blanks = 0;
      });
    }
  }

  // --- 7) رأس أو تذييل متكرر في PDF ---
  if (doc.source === "pdf" && doc.pages.length >= 3) {
    const edgeCount = new Map<string, { page: number; line: number }[]>();
    for (const p of doc.pages) {
      const cands = [p.lines[0], p.lines[p.lines.length - 1]].filter(Boolean) as string[];
      cands.forEach((c, idx) => {
        const key = c.trim().replace(/[0-9٠-٩]+/g, "#");
        if (!key || key.length < 3) return;
        const arr = edgeCount.get(key) ?? [];
        arr.push({ page: p.number, line: idx === 0 ? 1 : p.lines.length });
        edgeCount.set(key, arr);
      });
    }
    for (const [key, locs] of edgeCount) {
      if (locs.length < Math.max(3, Math.ceil(doc.pages.length * 0.5))) continue;
      const first = locs[0];
      push(
        { page: first.page, line: first.line, text: key },
        fmt({
          col: 0,
          original: doc.pages[first.page - 1].lines[first.line - 1],
          suggestion: null,
          severity: "info",
          autoFix: false,
          rule: "structure.repeated-header",
          title: "رأس أو تذييل متكرر",
          explanation: `يتكرر هذا السطر في ${locs.length} صفحة (${locs.map((x) => x.page).join("، ")}). تأكد أنه رأس/تذييل مقصود، وأنه لن يُخلط بمحتوى الأسئلة عند النسخ.`,
        }),
      );
    }
  }

  // --- 8) أسئلة الامتحان: علامات التنصيص المختلطة (عام) ---
  const guillemets = lines.filter((l) => /[«»]/.test(l.text)).length;
  const straightQuotes = lines.filter((l) => isArabicLine(l.text) && /"/.test(l.text)).length;
  if (guillemets > 0 && straightQuotes > 0) {
    const minorityStraight = straightQuotes <= guillemets;
    const target = lines.find((l) => (minorityStraight ? isArabicLine(l.text) && /"/.test(l.text) : /[«»]/.test(l.text)))!;
    const col = minorityStraight ? target.text.indexOf('"') : target.text.search(/[«»]/);
    push(
      target,
      fmt({
        col,
        original: target.text[col],
        suggestion: null,
        severity: "info",
        autoFix: false,
        rule: "structure.mixed-quotes",
        title: "علامات تنصيص بنوعين",
        explanation: `يستعمل المستند «» في ${guillemets} سطرًا و"" في ${straightQuotes} سطرًا. وحّد نوع علامات التنصيص في النص العربي (يُفضَّل «»).`,
      }),
    );
  }

  void mode;
  return findings;
}
