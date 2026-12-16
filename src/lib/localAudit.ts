import type { DocModel, DocMode, Finding } from "./types";
import { isCodeLine, protectedSpans } from "./arabic";
import { toFinding, type LineCtx } from "./rules/common";
import { languageRules } from "./rules/language";
import { punctuationRules } from "./rules/punctuation";
import { formattingRules } from "./rules/formatting";
import { structureRules } from "./rules/structure";
import { imageRules } from "./rules/images";

export interface LocalProgress {
  stage: "chars" | "structure" | "images";
  message: string;
  /** 0..1 داخل هذه المرحلة */
  fraction: number;
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

/** الفحوص المحلية الحتمية: تمر على كل صفحة وكل سطر وكل حرف دون استثناء. */
export async function runLocalAudit(
  doc: DocModel,
  mode: DocMode,
  onProgress: (p: LocalProgress) => void,
  signal?: AbortSignal,
): Promise<{ findings: Finding[]; linesChecked: number; charsChecked: number }> {
  const findings: Finding[] = [];
  const nonEmpty = doc.pages.flatMap((p) => p.lines).filter((l) => l.trim());
  const withLead = nonEmpty.filter((l) => /^[ \t]+\S/.test(l)).length;
  const flagLeadingSpace = nonEmpty.length > 0 && withLead / nonEmpty.length < 0.2;
  const fromPdf = doc.source === "pdf";
  let linesChecked = 0;
  let charsChecked = 0;
  const totalLines = doc.pages.reduce((n, p) => n + p.lines.length, 0) || 1;

  for (const page of doc.pages) {
    if (signal?.aborted) throw new DOMException("cancelled", "AbortError");
    const chunk = 45;
    for (let start = 0; start < page.lines.length; start += chunk) {
      const end = Math.min(page.lines.length, start + chunk);
      onProgress({
        stage: "chars",
        message: `${doc.paged ? `فحص الصفحة ${page.number}` : "فحص النص"} — السطور ${start + 1} إلى ${end}: الأحرف والمسافات والترقيم والإملاء`,
        fraction: linesChecked / totalLines,
      });
      for (let i = start; i < end; i++) {
        const text = page.lines[i];
        const ctx: LineCtx = {
          page: page.number,
          line: i + 1,
          text,
          prev: i > 0 ? page.lines[i - 1] : null,
          next: i + 1 < page.lines.length ? page.lines[i + 1] : null,
          mode,
          prot: protectedSpans(text),
          isCode: mode !== "exam" && isCodeLine(text),
        };
        const raws = [
          ...formattingRules(ctx, { fromPdf, flagLeadingSpace, checkPresentationForms: !fromPdf }),
          ...punctuationRules(ctx),
          ...languageRules(ctx),
        ];
        for (const r of raws) findings.push(toFinding(ctx, r));
        linesChecked++;
        charsChecked += [...text].length;
      }
      await tick();
    }
  }

  onProgress({ stage: "structure", message: "مراجعة الترقيم والعناوين والقوائم والأرقام على مستوى المستند كله", fraction: 0 });
  await tick();
  findings.push(...structureRules(doc, mode));
  onProgress({ stage: "structure", message: "اكتملت مراجعة البنية", fraction: 1 });

  const imgCount = doc.pages.reduce((n, p) => n + p.images.length, 0);
  onProgress({ stage: "images", message: imgCount ? `التحقق من مواضع ${imgCount} صورة` : "لا توجد صور في المستند", fraction: 0 });
  await tick();
  findings.push(...imageRules(doc));
  onProgress({ stage: "images", message: "اكتمل فحص الصور", fraction: 1 });

  return { findings: dedupe(findings), linesChecked, charsChecked };
}

/** إزالة التكرار: نفس السطر ونفس الموضع ونفس النص ونفس القاعدة. */
export function dedupe(list: Finding[]): Finding[] {
  const seen = new Set<string>();
  const out: Finding[] = [];
  for (const f of list) {
    const key = `${f.page}|${f.line}|${f.col}|${f.original}|${f.rule}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(f);
  }
  return out;
}

export function sortFindings(list: Finding[]): Finding[] {
  return [...list].sort((a, b) => a.page - b.page || a.line - b.line || (a.col < 0 ? 1e9 : a.col) - (b.col < 0 ? 1e9 : b.col));
}
