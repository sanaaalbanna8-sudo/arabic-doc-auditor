import type { DocModel, DocPage, Finding, DocImage } from "../types";
import { toFinding, type RawFinding } from "./common";

const img = (r: Omit<RawFinding, "category">): RawFinding => ({ ...r, category: "images" });

const CAPTION = /(?:شكل|الشكل|صورة|الصورة|رسم|الرسم|مخطط|المخطط|خريطة|جدول|لاحظ|لاحظي|انظر|انظري|تأمل|تأملي|figure|fig\.|image|diagram|chart)/i;

const POS_LABEL: Record<DocImage["position"], string> = {
  top: "أعلى الصفحة",
  middle: "وسط الصفحة",
  bottom: "أسفل الصفحة",
  unknown: "موضع غير محدد",
};

export function positionLabel(im: DocImage): string {
  return POS_LABEL[im.position];
}

function overlap(a: { top: number; bottom: number; left: number; right: number }, b: { x: number; y: number; w: number; h: number }): number {
  const x = Math.max(0, Math.min(a.right, b.x + b.w) - Math.max(a.left, b.x));
  const y = Math.max(0, Math.min(a.bottom, b.y + b.h) - Math.max(a.top, b.y));
  return x * y;
}

function anchorLine(im: DocImage): number {
  return im.lineAfter || im.lineBefore || 1;
}

/** يفحص كل صورة: وجودها، موضعها، تعليقها، حجمها، قصّها، تداخلها، تشوهها. */
export function imageRules(doc: DocModel): Finding[] {
  const out: Finding[] = [];
  for (const page of doc.pages) {
    for (const im of page.images) checkImage(page, im, out);
    checkPairs(page, out);
  }
  return out;
}

function nearbyText(page: DocPage, im: DocImage, span = 3): string {
  const from = Math.max(1, (im.lineBefore || im.lineAfter || 1) - span + 1);
  const to = Math.min(page.lines.length, (im.lineAfter || im.lineBefore || 1) + span - 1);
  return page.lines.slice(from - 1, to).join(" ");
}

function checkImage(page: DocPage, im: DocImage, out: Finding[]) {
  const line = anchorLine(im);
  const at = { page: page.number, line };
  const label = `الصورة ${im.index} (${positionLabel(im)}${im.lineBefore ? `، بعد السطر ${im.lineBefore}` : ""}${im.lineAfter ? `، قبل السطر ${im.lineAfter}` : ""})`;
  const add = (r: Omit<RawFinding, "category" | "col" | "original" | "suggestion"> & { suggestion?: string | null }) => {
    const f = toFinding(at, img({ col: -1, original: label, suggestion: r.suggestion ?? null, autoFix: false, ...r }));
    f.imageId = im.id;
    out.push(f);
  };

  // سجل الجرد: كل صورة تُذكر بموضعها حتى يتحقق المستخدم منها
  add({
    severity: "info",
    rule: "image.inventory",
    title: `صورة ${im.index} في صفحة ${page.number} — ${positionLabel(im)}`,
    explanation: `تم العثور على صورة ${im.box ? `تشغل نحو ${Math.round(im.box.w * im.box.h * 100)}% من مساحة الصفحة` : ""}${im.context ? `. النص القريب: «${im.context.slice(0, 90)}»` : ""}. تحقق أنها الصورة الصحيحة وفي مكانها.`,
  });

  const nearby = nearbyText(page, im);
  if (!CAPTION.test(nearby) && !(im.altText && CAPTION.test(im.altText))) {
    add({
      severity: "warning",
      rule: "image.no-caption",
      title: "صورة بلا تعليق أو إشارة قريبة",
      explanation:
        "لا يوجد قرب الصورة تعليق مثل «الشكل 1» ولا إشارة إليها في السؤال (لاحظ الشكل، انظر الصورة). أضف تعليقًا أو إشارة حتى يعرف الطالب المقصود بها.",
    });
  }

  const textLines = page.lines.filter((l) => l.trim()).length;
  if (textLines <= 2) {
    add({
      severity: "warning",
      rule: "image.orphan-page",
      title: "صورة على صفحة شبه فارغة",
      explanation: `الصفحة تحتوي على ${textLines === 0 ? "صورة دون أي نص" : "سطر أو سطرين فقط مع الصورة"}؛ قد تكون الصورة انفصلت عن سؤالها أو نصها في الصفحة السابقة.`,
    });
  }

  if (im.box) {
    const area = im.box.w * im.box.h;
    if (area < 0.004 || im.box.w < 0.04 || im.box.h < 0.025) {
      add({
        severity: "warning",
        rule: "image.tiny",
        title: "صورة صغيرة جدًا",
        explanation: `تشغل الصورة ${(area * 100).toFixed(2)}% فقط من الصفحة؛ قد لا تكون مقروءة عند الطباعة، أو أنها شعار أو بقايا عنصر غير مقصود.`,
      });
    }
    const out_ = im.box.x < -0.005 || im.box.y < -0.005 || im.box.x + im.box.w > 1.005 || im.box.y + im.box.h > 1.005;
    if (out_) {
      add({
        severity: "error",
        rule: "image.clipped",
        title: "صورة تتجاوز حدود الصفحة",
        explanation: "جزء من الصورة يقع خارج حدود الصفحة، فسيُقص عند العرض أو الطباعة.",
      });
    } else {
      const margin = 0.03;
      if (im.box.x < margin || im.box.y < margin || im.box.x + im.box.w > 1 - margin || im.box.y + im.box.h > 1 - margin) {
        add({
          severity: "info",
          rule: "image.margin",
          title: "صورة ملاصقة لحافة الصفحة",
          explanation: "الصورة تقع داخل هامش الطباعة الآمن (أقل من 3% من الحافة)، وقد تقصها بعض الطابعات.",
        });
      }
    }
    if (page.geom) {
      const hits: number[] = [];
      page.geom.forEach((g, i) => {
        const ov = overlap(g, im.box!);
        const lineArea = (g.bottom - g.top) * (g.right - g.left);
        if (lineArea > 0 && ov / lineArea > 0.3) hits.push(i + 1);
      });
      if (hits.length && hits.length < page.lines.length && area < 0.9) {
        add({
          severity: "error",
          rule: "image.overlaps-text",
          title: "صورة تغطي نصًا",
          explanation: `الصورة تتداخل مع ${hits.length === 1 ? "السطر" : "الأسطر"} ${hits.join("، ")}؛ قد يكون النص مخفيًا خلفها أو مكتوبًا فوقها.`,
        });
      }
    }
    if (im.intrinsicWidth && im.intrinsicHeight && page.aspect) {
      const drawnRatio = (im.box.w * page.aspect) / im.box.h; // عرض/ارتفاع فعلي بالنسبة لنسبة الصفحة
      const realRatio = im.intrinsicWidth / im.intrinsicHeight;
      const dev = Math.abs(drawnRatio / realRatio - 1);
      if (dev > 0.12) {
        add({
          severity: "warning",
          rule: "image.distorted",
          title: "صورة مشوهة (نسبة الأبعاد تغيرت)",
          explanation: `أبعاد الصورة الأصلية ${im.intrinsicWidth}×${im.intrinsicHeight}، لكنها معروضة بنسبة مختلفة بنحو ${Math.round(dev * 100)}%؛ ستبدو ممطوطة أو مضغوطة.`,
        });
      }
      const pxPerPage = im.intrinsicWidth / im.box.w;
      if (pxPerPage < 600 && im.box.w > 0.25) {
        add({
          severity: "info",
          rule: "image.low-res",
          title: "دقة الصورة منخفضة",
          explanation: `الصورة بعرض ${im.intrinsicWidth} بكسل فقط وتمتد على ${Math.round(im.box.w * 100)}% من عرض الصفحة؛ قد تظهر غير واضحة عند الطباعة.`,
        });
      }
    }
  }
}

function checkPairs(page: DocPage, out: Finding[]) {
  const ims = page.images.filter((i) => i.box);
  for (let i = 0; i < ims.length; i++) {
    for (let j = i + 1; j < ims.length; j++) {
      const a = ims[i].box!;
      const b = ims[j].box!;
      const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
      const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
      const ov = x * y;
      const small = Math.min(a.w * a.h, b.w * b.h);
      if (small > 0 && ov / small > 0.2 && ov / small < 0.98) {
        const f = toFinding(
          { page: page.number, line: anchorLine(ims[j]) },
          img({
            col: -1,
            original: `الصورتان ${ims[i].index} و${ims[j].index}`,
            suggestion: null,
            severity: "warning",
            autoFix: false,
            rule: "image.overlap",
            title: "صورتان متداخلتان",
            explanation: `الصورة ${ims[j].index} تغطي جزءًا من الصورة ${ims[i].index} (${Math.round((ov / small) * 100)}%). تحقق أن التداخل مقصود.`,
          }),
        );
        f.imageId = ims[j].id;
        out.push(f);
      }
    }
  }
}
