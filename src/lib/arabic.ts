/** أدوات مساعدة للنص العربي: فئات الأحرف، المقاطع المحمية، التقطيع. */

export const AR_LETTER = "ء-غف-يٱ-ۓ";
export const AR_DIACRITICS = "ً-ٰٟ";
export const AR_WORD_CHARS = `${AR_LETTER}${AR_DIACRITICS}ـ`;

const reArLetter = new RegExp(`[${AR_LETTER}]`);
const reArLetterG = new RegExp(`[${AR_LETTER}]`, "g");
const reLatinG = /[A-Za-z]/g;

export function isArabicLetter(ch: string | undefined): boolean {
  return !!ch && reArLetter.test(ch);
}

export function countArabic(s: string): number {
  return (s.match(reArLetterG) || []).length;
}

export function countLatin(s: string): number {
  return (s.match(reLatinG) || []).length;
}

/** السطر عربي الاتجاه إذا غلبت عليه الأحرف العربية. */
export function isArabicLine(s: string): boolean {
  const a = countArabic(s);
  return a > 0 && a >= countLatin(s);
}

export function stripDiacritics(s: string): string {
  return s.replace(new RegExp(`[${AR_DIACRITICS}ـ]`, "g"), "");
}

/** تطبيع للمقارنة: إزالة التشكيل وتوحيد الهمزات والتاء والياء. */
export function looseNormalize(s: string): string {
  return stripDiacritics(s)
    .replace(/[إأآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/\s+/g, " ")
    .trim();
}

export type Span = [number, number];

/**
 * مقاطع لا تُطبَّق عليها قواعد الترقيم والمسافات:
 * الفراغات المقصودة (_____ و ..... و ـــــ و (   ))، الروابط، البريد، الأرقام العشرية والأوقات والتواريخ،
 * والرموز البرمجية.
 */
const PROTECTED_PATTERNS: RegExp[] = [
  /_{2,}/g, // فراغات الإكمال
  /\.{3,}|…+/g, // نقاط الإكمال أو الحذف
  /ـ{3,}/g, // تطويل مستخدم كفراغ
  /-{3,}|–{2,}|—{2,}/g,
  /\(\s{1,}\)|\[\s{1,}\]|\(\s*[✓✗×√]\s*\)/g, // أقواس إجابة صح/خطأ فارغة
  /https?:\/\/[^\s]+|www\.[^\s]+/gi,
  /[\w.+-]+@[\w-]+\.[\w.]+/g,
  /`[^`]*`/g,
  /[0-9٠-٩]+(?:[.,:/٫٬][0-9٠-٩]+)+/g, // 3.5 ، 10:30 ، 12/5/2024 ، 1,000
  /\b[A-Za-z_][\w]*(?:\.[A-Za-z_][\w]*)+(?:\([^)]*\))?/g, // obj.method()
  /\b[A-Za-z_]\w*\([^)]*\)/g, // print()
  /[A-Za-z0-9_\]\)]\s*(?:==|!=|<=|>=|=>|->|\+=|-=|&&|\|\|)\s*[A-Za-z0-9_("'[]/g,
  /[<{][^<>{}]{0,40}[>}]/g, // <tag> أو {name}
  /\b[A-Za-z]:\\[^\s]+/g, // مسارات ويندوز
];

export function protectedSpans(line: string): Span[] {
  const spans: Span[] = [];
  for (const re of PROTECTED_PATTERNS) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(line))) {
      if (m[0].length === 0) {
        re.lastIndex++;
        continue;
      }
      spans.push([m.index, m.index + m[0].length]);
    }
  }
  return spans.sort((a, b) => a[0] - b[0]);
}

export function inSpans(spans: Span[], start: number, end = start + 1): boolean {
  for (const [s, e] of spans) {
    if (start < e && end > s) return true;
  }
  return false;
}

/** سطر برمجي في دليل: أغلبه لاتيني مع رموز برمجية. */
export function isCodeLine(line: string): boolean {
  const t = line.trim();
  if (!t) return false;
  if (countArabic(t) > 0 && countArabic(t) >= countLatin(t) / 3) return false;
  return /[{};=<>()[\]]|^\s*(def|class|function|var|let|const|import|from|return|if|for|while|print|#include|public|private)\b/.test(
    t,
  );
}

export interface WordTok {
  word: string;
  start: number;
  end: number;
}

const reWord = new RegExp(`[${AR_WORD_CHARS}]+`, "g");

export function arabicWords(line: string): WordTok[] {
  const out: WordTok[] = [];
  reWord.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = reWord.exec(line))) out.push({ word: m[0], start: m.index, end: m.index + m[0].length });
  return out;
}

/** عدد الكلمات (عربية ولاتينية وأرقام). */
export function countWords(s: string): number {
  const m = s.match(/[\p{L}\p{N}_]+/gu);
  return m ? m.length : 0;
}

/** إظهار الأحرف الخفية برموز مقروءة. */
const INVISIBLE_NAMES: Record<string, string> = {
  "​": "مسافة صفرية ZWSP",
  "‌": "فاصل غير واصل ZWNJ",
  "‍": "واصل صفري ZWJ",
  "‎": "علامة اتجاه LRM",
  "‏": "علامة اتجاه RLM",
  "‪": "تضمين LRE",
  "‫": "تضمين RLE",
  "‬": "إنهاء تضمين PDF",
  "‭": "تجاوز LRO",
  "‮": "تجاوز RLO",
  "⁦": "عزل LRI",
  "⁧": "عزل RLI",
  "⁨": "عزل FSI",
  "⁩": "إنهاء عزل PDI",
  "﻿": "علامة BOM",
  "­": "واصلة خفية",
  "؜": "علامة اتجاه عربية ALM",
  " ": "مسافة غير منكسرة",
};

export function invisibleName(ch: string): string {
  return INVISIBLE_NAMES[ch] ?? `حرف تحكم U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`;
}

export const reInvisible = /[​-‏‪-‮⁦-⁩﻿­؜\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function visualize(s: string): string {
  return s.replace(reInvisible, (ch) => `⟨${invisibleName(ch)}⟩`).replace(/ /g, "⍽").replace(/\t/g, "⇥");
}

export const toArabicIndic = (s: string) => s.replace(/[0-9]/g, (d) => String.fromCharCode(0x0660 + Number(d)));
export const toWestern = (s: string) =>
  s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

export function parseNumber(s: string): number {
  return Number(toWestern(s));
}
