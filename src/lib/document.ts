import type { DocModel, DocPage } from "./types";
import { countWords } from "./arabic";

/**
 * فواصل صفحات منطقية في النص الملصوق:
 *  - حرف فاصل الصفحة \f
 *  - سطر مثل: --- صفحة 2 ---  أو  === Page 3 ===  أو  [صفحة 4]
 */
const PAGE_MARKER =
  /^\s*(?:[-=—_*]{2,}\s*(?:صفحة|الصفحة|page)\s*[0-9٠-٩]*\s*[-=—_*]{2,}|\[\s*(?:صفحة|الصفحة|page)\s*[0-9٠-٩]*\s*\])\s*$/i;

export function isPageMarker(line: string): boolean {
  return PAGE_MARKER.test(line);
}

export function fromPastedText(text: string, source: "paste" | "txt" = "paste", fileName?: string, fileSize?: number): DocModel {
  const normalized = text.replace(/\r\n?/g, "\n");
  const rawPages: { lines: string[]; marker?: string }[] = [{ lines: [] }];
  for (const chunk of normalized.split("\f").map((c, i) => ({ c, i }))) {
    if (chunk.i > 0) rawPages.push({ lines: [], marker: "\f" });
    for (const line of chunk.c.split("\n")) {
      if (isPageMarker(line)) {
        rawPages.push({ lines: [], marker: line });
      } else {
        rawPages[rawPages.length - 1].lines.push(line);
      }
    }
  }
  // صفحة أولى فارغة قبل أول فاصل: احذفها فقط إن كانت فارغة تمامًا.
  if (rawPages.length > 1 && rawPages[0].lines.every((l) => l.trim() === "")) rawPages.shift();
  const paged = rawPages.length > 1;
  const pages: DocPage[] = rawPages.map((p, i) => ({
    number: i + 1,
    label: paged ? `صفحة ${i + 1}` : source === "txt" ? "ملف نصي — غير مقسّم لصفحات" : "نص مباشر / غير مقسّم لصفحات",
    lines: p.lines,
    images: [],
    breakMarker: p.marker,
  }));
  return { source, fileName, fileSize, paged, pages, notes: [] };
}

/** إعادة بناء النص من الأسطر (المعدلة)؛ null يعني سطرًا محذوفًا. */
export function linesToText(doc: DocModel, edited: (string | null)[][]): string {
  const parts: string[] = [];
  doc.pages.forEach((page, pi) => {
    const lines = (edited[pi] ?? page.lines).filter((l): l is string => l !== null);
    if (doc.source === "paste" || doc.source === "txt") {
      if (pi > 0 || page.breakMarker) {
        if (page.breakMarker === "\f") parts.push("\f");
        else if (page.breakMarker) parts.push(page.breakMarker);
      }
      parts.push(lines.join("\n"));
    } else {
      parts.push(lines.join("\n"));
    }
  });
  if (doc.source === "paste" || doc.source === "txt") {
    // اربط الصفحات بأسطر جديدة دون تكرار فواصل \f
    return parts.reduce((acc, p, i) => (i === 0 ? p : acc.endsWith("\f") || p === "\f" ? acc + p : acc + "\n" + p), "");
  }
  return parts.join("\n\n");
}

export interface DocStats {
  chars: number;
  words: number;
  lines: number;
  pages: number;
  images: number;
}

export function docStats(doc: DocModel | null, text?: string): DocStats {
  if (!doc) {
    const t = text ?? "";
    return {
      chars: [...t].length,
      words: countWords(t),
      lines: t ? t.split(/\r?\n/).length : 0,
      pages: t ? fromPastedText(t).pages.length : 0,
      images: 0,
    };
  }
  let chars = 0;
  let words = 0;
  let lines = 0;
  let images = 0;
  for (const p of doc.pages) {
    lines += p.lines.length;
    images += p.images.length;
    for (const l of p.lines) {
      chars += [...l].length;
      words += countWords(l);
    }
  }
  return { chars, words, lines, pages: doc.pages.length, images };
}

export function totalLines(doc: DocModel): number {
  return doc.pages.reduce((n, p) => n + p.lines.length, 0);
}
