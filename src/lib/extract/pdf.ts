import type { DocImage, DocModel, DocPage, LineGeom } from "../types";
import { countArabic, countLatin } from "../arabic";
import { BASE_PATH, checkAbort, readFileWithProgress, type ProgressFn } from "./common";

type PdfJs = typeof import("pdfjs-dist");
type Matrix = [number, number, number, number, number, number];

let pdfjsPromise: Promise<PdfJs> | null = null;
function loadPdfJs(): Promise<PdfJs> {
  if (!pdfjsPromise) {
    pdfjsPromise = import("pdfjs-dist").then((m) => {
      m.GlobalWorkerOptions.workerSrc = `${BASE_PATH}/pdfjs/pdf.worker.min.mjs`;
      return m;
    });
  }
  return pdfjsPromise;
}

function mul(m1: Matrix, m2: ArrayLike<number>): Matrix {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function unitBox(m: Matrix): { x0: number; y0: number; x1: number; y1: number } {
  const pts = [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ].map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** بعض الخطوط في PDF تربط الحروف العربية برموز فارسية (ی ھ ک)؛ نوحدها إلى العربية ونعدها. */
let persianMapped = 0;
function toArabicLetters(s: string): string {
  return s.replace(/[\u06CC\u06BE\u06A9]/g, (c) => {
    persianMapped++;
    return c === "\u06CC" ? "ي" : c === "\u06BE" ? "ه" : "ك";
  });
}

interface Item {
  str: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** يجمع عناصر النص في أسطر حسب خط القاعدة، ويرتبها يمينًا لليسار في الأسطر العربية. */
function buildLines(items: Item[], pageW: number, pageH: number): { lines: string[]; geom: LineGeom[] } {
  const sorted = items.filter((i) => i.str.length > 0).sort((a, b) => a.y - b.y);
  const groups: Item[][] = [];
  for (const it of sorted) {
    const g = groups[groups.length - 1];
    if (g) {
      const ref = g.reduce((s, x) => s + x.y, 0) / g.length;
      const hRef = Math.max(...g.map((x) => x.h), it.h, 1);
      if (Math.abs(it.y - ref) <= hRef * 0.45) {
        g.push(it);
        continue;
      }
    }
    groups.push([it]);
  }
  const lines: string[] = [];
  const geom: LineGeom[] = [];
  for (const g of groups) {
    const joined = g.map((x) => x.str).join("");
    const rtl = countArabic(joined) >= countLatin(joined);
    g.sort((a, b) => (rtl ? b.x + b.w - (a.x + a.w) : a.x - b.x));
    let text = "";
    for (let i = 0; i < g.length; i++) {
      const cur = g[i];
      if (i > 0) {
        const prev = g[i - 1];
        const gap = rtl ? prev.x - (cur.x + cur.w) : cur.x - (prev.x + prev.w);
        const needSpace = gap > Math.max(cur.h, prev.h) * 0.18;
        if (needSpace && !/\s$/.test(text) && !/^\s/.test(cur.str)) text += " ";
      }
      text += cur.str;
    }
    const line = toArabicLetters(text.normalize("NFKC")).replace(/[  ]+$/g, "").replace(/^\s+/, "");
    if (!line.trim()) continue;
    lines.push(line);
    const top = Math.min(...g.map((x) => x.y - x.h));
    const bottom = Math.max(...g.map((x) => x.y + x.h * 0.25));
    const left = Math.min(...g.map((x) => x.x));
    const right = Math.max(...g.map((x) => x.x + x.w));
    geom.push({ top: top / pageH, bottom: bottom / pageH, left: left / pageW, right: right / pageW });
  }
  return { lines, geom };
}

export async function extractPdf(file: File, onProgress: ProgressFn, signal?: AbortSignal): Promise<DocModel> {
  onProgress({ phase: "read", fraction: 0, message: "جاري رفع الملف..." });
  const buf = await readFileWithProgress(file, (f) => onProgress({ phase: "read", fraction: f * 0.12, message: "جاري رفع الملف..." }), signal);
  checkAbort(signal);
  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument({
    data: new Uint8Array(buf),
    cMapUrl: `${BASE_PATH}/pdfjs/cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${BASE_PATH}/pdfjs/standard_fonts/`,
    wasmUrl: `${BASE_PATH}/pdfjs/wasm/`,
  });
  signal?.addEventListener("abort", () => void task.destroy(), { once: true });
  const pdf = await task.promise;
  const n = pdf.numPages;
  onProgress({ phase: "parse", fraction: 0.14, message: `جاري استخراج النصوص والصفحات... (${n} صفحة)`, pages: n });

  const OPS = pdfjs.OPS;
  const pages: DocPage[] = [];
  let presentationForms = 0;
  persianMapped = 0;
  let imageTotal = 0;

  for (let p = 1; p <= n; p++) {
    checkAbort(signal);
    const page = await pdf.getPage(p);
    const viewport = page.getViewport({ scale: 1 });
    const vt = viewport.transform as unknown as Matrix;
    const tc = await page.getTextContent();
    const items: Item[] = [];
    for (const raw of tc.items) {
      if (!("str" in raw)) continue;
      if (/[ﭐ-﷿ﹰ-﻾]/.test(raw.str)) presentationForms++;
      const m = mul(vt, raw.transform as number[]);
      const h = Math.hypot(m[2], m[3]) || Math.abs(raw.height) || 10;
      items.push({ str: raw.str, x: m[4], y: m[5], w: Math.abs(raw.width), h });
    }
    const { lines, geom } = buildLines(items, viewport.width, viewport.height);
    pages.push({
      number: p,
      label: `صفحة ${p}`,
      lines,
      geom,
      images: [],
      aspect: viewport.width / viewport.height,
    });
    onProgress({
      phase: "parse",
      fraction: 0.14 + (p / n) * 0.5,
      message: `جاري استخراج النصوص والصفحات... صفحة ${p} من ${n}`,
      pages: n,
    });
  }

  // فحص الصور ومواضعها
  for (let p = 1; p <= n; p++) {
    checkAbort(signal);
    onProgress({
      phase: "images",
      fraction: 0.64 + ((p - 1) / n) * 0.34,
      message: `جاري فحص الصور ومواضعها... صفحة ${p} من ${n}`,
      pages: n,
      images: imageTotal,
    });
    const page = await pdf.getPage(p);
    const viewport = page.getViewport({ scale: 1 });
    const W = viewport.width;
    const H = viewport.height;
    const ops = await page.getOperatorList();
    const stack: Matrix[] = [];
    let ctm = viewport.transform.slice() as unknown as Matrix;
    const found: { box: { x0: number; y0: number; x1: number; y1: number }; w?: number; h?: number }[] = [];
    const addBox = (m: Matrix, w?: number, h?: number) => {
      const b = unitBox(m);
      const bw = b.x1 - b.x0;
      const bh = b.y1 - b.y0;
      if (bw < 4 || bh < 4) return; // خطوط وزخارف دقيقة
      if ((bw * bh) / (W * H) < 0.0008) return;
      found.push({ box: b, w, h });
    };
    for (let i = 0; i < ops.fnArray.length; i++) {
      const fn = ops.fnArray[i];
      const args = ops.argsArray[i] as unknown[];
      switch (fn) {
        case OPS.save:
          stack.push(ctm);
          break;
        case OPS.restore:
          ctm = stack.pop() ?? ctm;
          break;
        case OPS.transform:
          ctm = mul(ctm, args as number[]);
          break;
        case OPS.paintFormXObjectBegin: {
          stack.push(ctm);
          const matrix = args?.[0] as number[] | null | undefined;
          if (matrix && matrix.length === 6) ctm = mul(ctm, matrix);
          break;
        }
        case OPS.paintFormXObjectEnd:
          ctm = stack.pop() ?? ctm;
          break;
        case OPS.paintImageXObject:
          addBox(ctm, Number(args?.[1]) || undefined, Number(args?.[2]) || undefined);
          break;
        case OPS.paintInlineImageXObject: {
          const d = args?.[0] as { width?: number; height?: number } | undefined;
          addBox(ctm, d?.width, d?.height);
          break;
        }
        case OPS.paintImageMaskXObject: {
          const d = args?.[0] as { width?: number; height?: number } | undefined;
          const b = unitBox(ctm);
          if (((b.x1 - b.x0) * (b.y1 - b.y0)) / (W * H) > 0.003) addBox(ctm, d?.width, d?.height);
          break;
        }
        case OPS.paintImageXObjectRepeat: {
          const sx = Number(args?.[1]);
          const sy = Number(args?.[2]);
          const pos = (args?.[3] as number[]) ?? [];
          for (let k = 0; k + 1 < pos.length; k += 2) addBox(mul(ctm, [sx, 0, 0, sy, pos[k], pos[k + 1]]));
          break;
        }
        default:
          break;
      }
    }
    if (!found.length && pages[p - 1].lines.length > 0) continue;

    // معاينة: نرسم الصفحة مرة ونقص منها كل صورة
    const scale = Math.min(2, 1100 / W);
    const rv = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(rv.width);
    canvas.height = Math.round(rv.height);
    try {
      await page.render({ canvas, viewport: rv }).promise;
    } catch {
      /* المعاينة اختيارية */
    }
    const pageModel = pages[p - 1];
    pageModel.render = canvas.toDataURL("image/jpeg", 0.72);

    found.forEach((f, idx) => {
      const box = { x: f.box.x0 / W, y: f.box.y0 / H, w: (f.box.x1 - f.box.x0) / W, h: (f.box.y1 - f.box.y0) / H };
      const cy = box.y + box.h / 2;
      const position: DocImage["position"] = cy < 1 / 3 ? "top" : cy < 2 / 3 ? "middle" : "bottom";
      const g = pageModel.geom ?? [];
      let lineBefore = 0;
      let lineAfter = 0;
      g.forEach((lg, li) => {
        if (lg.bottom <= box.y + 0.01) lineBefore = li + 1;
        if (!lineAfter && lg.top >= box.y + box.h - 0.01) lineAfter = li + 1;
      });
      const ctx = [lineBefore ? pageModel.lines[lineBefore - 1] : "", lineAfter ? pageModel.lines[lineAfter - 1] : ""].filter(Boolean).join(" … ");
      let thumb: string | undefined;
      try {
        const sx = Math.max(0, box.x * canvas.width);
        const sy = Math.max(0, box.y * canvas.height);
        const sw = Math.min(canvas.width - sx, box.w * canvas.width);
        const sh = Math.min(canvas.height - sy, box.h * canvas.height);
        if (sw > 2 && sh > 2) {
          const t = document.createElement("canvas");
          const ts = Math.min(1, 360 / Math.max(sw, sh));
          t.width = Math.round(sw * ts);
          t.height = Math.round(sh * ts);
          t.getContext("2d")!.drawImage(canvas, sx, sy, sw, sh, 0, 0, t.width, t.height);
          thumb = t.toDataURL("image/jpeg", 0.82);
        }
      } catch {
        thumb = undefined;
      }
      imageTotal++;
      pageModel.images.push({
        id: `img-p${p}-${idx + 1}`,
        page: p,
        index: idx + 1,
        box,
        intrinsicWidth: f.w,
        intrinsicHeight: f.h,
        position,
        lineBefore,
        lineAfter,
        thumb,
        context: ctx,
      });
    });
  }

  await task.destroy();
  const notes: string[] = [];
  if (presentationForms > 0) notes.push(`تم تطبيع ${presentationForms} مقطعًا نصيًا بأشكال العرض العربية (Presentation Forms) إلى الحروف العادية أثناء الاستخراج.`);
  if (persianMapped > 0)
    notes.push(`تم توحيد ${persianMapped} حرفًا مرمّزًا بأحرف فارسية في خط الملف (ی، ھ، ک) إلى الحروف العربية (ي، ه، ك) حتى يصح التدقيق.`);
  const emptyPages = pages.filter((p) => p.lines.length === 0).map((p) => p.number);
  if (emptyPages.length)
    notes.push(
      `الصفحات ${emptyPages.join("، ")} بلا نص قابل للاستخراج (قد تكون صورًا ممسوحة ضوئيًا). فعّل الفحص البصري بالذكاء الاصطناعي لمراجعتها.`,
    );
  onProgress({ phase: "done", fraction: 1, message: `اكتمل الاستخراج: ${n} صفحة، ${imageTotal} صورة`, pages: n, images: imageTotal });
  return { source: "pdf", fileName: file.name, fileSize: file.size, paged: true, pages, notes };
}
