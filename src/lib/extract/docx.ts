import type { DocImage, DocModel } from "../types";
import { fromPastedText } from "../document";
import { checkAbort, downscaleDataUrl, readFileWithProgress, type ProgressFn } from "./common";

/** ملفات Word: كل فقرة سطر، والصور تُربط بالسطر الذي تقع فيه أو بين سطرين. */
export async function extractDocx(file: File, onProgress: ProgressFn, signal?: AbortSignal): Promise<DocModel> {
  onProgress({ phase: "read", fraction: 0, message: "جاري رفع الملف..." });
  const buf = await readFileWithProgress(file, (f) => onProgress({ phase: "read", fraction: f * 0.2, message: "جاري رفع الملف..." }), signal);
  checkAbort(signal);
  onProgress({ phase: "parse", fraction: 0.25, message: "جاري استخراج الفقرات من ملف Word..." });
  const mammoth = (await import("mammoth")).default;
  const result = await mammoth.convertToHtml(
    { arrayBuffer: buf },
    {
      convertImage: mammoth.images.imgElement(async (image) => {
        const b64 = await image.read("base64");
        return { src: `data:${image.contentType};base64,${b64}` };
      }),
    },
  );
  checkAbort(signal);
  const html = new DOMParser().parseFromString(result.value, "text/html");
  const lines: string[] = [];
  const pending: { line: number; src: string; alt: string; inline: boolean }[] = [];

  const blockText = (el: Element) => (el.textContent ?? "").replace(/\s*\n\s*/g, " ");
  const walk = (el: Element, listPrefix?: () => string) => {
    for (const child of Array.from(el.children)) {
      const tag = child.tagName.toLowerCase();
      if (tag === "ul" || tag === "ol") {
        let k = 0;
        walk(child, () => (tag === "ol" ? `${++k}. ` : "• "));
        continue;
      }
      if (tag === "table") {
        for (const tr of Array.from(child.querySelectorAll("tr"))) {
          const cells = Array.from(tr.children).map((td) => blockText(td).trim());
          const idx = lines.length + 1;
          lines.push(cells.join("\t"));
          tr.querySelectorAll("img").forEach((img) => pending.push({ line: idx, src: img.getAttribute("src") ?? "", alt: img.getAttribute("alt") ?? "", inline: true }));
        }
        continue;
      }
      if (/^(p|h[1-6]|li|blockquote|pre)$/.test(tag)) {
        const text = (tag === "li" && listPrefix ? listPrefix() : "") + blockText(child);
        const imgs = Array.from(child.querySelectorAll("img"));
        const idx = lines.length + 1;
        lines.push(text);
        imgs.forEach((img) => pending.push({ line: idx, src: img.getAttribute("src") ?? "", alt: img.getAttribute("alt") ?? "", inline: text.trim().length > 0 }));
        const nested = Array.from(child.children).filter((c) => /^(ul|ol)$/i.test(c.tagName));
        nested.forEach((n) => walk(n));
        continue;
      }
      walk(child, listPrefix);
    }
  };
  walk(html.body);

  const doc = fromPastedText(lines.join("\n"), "paste", file.name, file.size);
  doc.source = "docx";
  doc.pages.forEach((p) => (p.label = doc.paged ? p.label : "ملف Word — غير مقسّم لصفحات"));
  const page = doc.pages[0];
  const images: DocImage[] = [];
  for (let i = 0; i < pending.length; i++) {
    checkAbort(signal);
    onProgress({ phase: "images", fraction: 0.6 + (i / Math.max(1, pending.length)) * 0.38, message: `جاري فحص الصور ومواضعها... ${i + 1} من ${pending.length}`, images: i });
    const pi = pending[i];
    let thumb: string | undefined;
    let w: number | undefined;
    let h: number | undefined;
    try {
      const d = await downscaleDataUrl(pi.src);
      thumb = d.url;
      w = d.width;
      h = d.height;
    } catch {
      thumb = undefined;
    }
    const empty = !pi.inline;
    const lineBefore = empty ? prevText(lines, pi.line - 1) : pi.line;
    const lineAfter = empty ? nextText(lines, pi.line + 1) : pi.line;
    images.push({
      id: `img-d${i + 1}`,
      page: 1,
      index: i + 1,
      intrinsicWidth: w,
      intrinsicHeight: h,
      position: "unknown",
      lineBefore,
      lineAfter,
      thumb,
      context: [lines[lineBefore - 1], lines[lineAfter - 1]].filter(Boolean).join(" … "),
      altText: pi.alt,
    });
  }
  // المستند غير مقسم لصفحات عادة، فكل الصور في الصفحة الأولى
  if (page) page.images = images;
  doc.notes = result.messages.length ? [`ملاحظات قراءة ملف Word: ${result.messages.length} عنصرًا غير مدعوم تُجوهل (مثل الأشكال المرسومة أو مربعات النص).`] : [];
  doc.notes.push("ملفات Word لا تحمل أرقام صفحات ثابتة (تتغير بحسب الخط والطابعة)، لذلك تُرقم الأسطر على مستوى المستند كله.");
  onProgress({ phase: "done", fraction: 1, message: `اكتمل الاستخراج: ${lines.length} سطرًا، ${images.length} صورة`, images: images.length });
  return doc;
}

function prevText(lines: string[], from: number): number {
  for (let i = from; i >= 1; i--) if (lines[i - 1]?.trim()) return i;
  return 0;
}
function nextText(lines: string[], from: number): number {
  for (let i = from; i <= lines.length; i++) if (lines[i - 1]?.trim()) return i;
  return 0;
}

export async function extractTxt(file: File, onProgress: ProgressFn, signal?: AbortSignal): Promise<DocModel> {
  const buf = await readFileWithProgress(file, (f) => onProgress({ phase: "read", fraction: f * 0.8, message: "جاري رفع الملف..." }), signal);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    text = new TextDecoder("windows-1256").decode(buf);
  }
  const doc = fromPastedText(text, "txt", file.name, file.size);
  onProgress({ phase: "done", fraction: 1, message: `اكتمل الاستخراج: ${doc.pages.length} صفحة منطقية` });
  return doc;
}
