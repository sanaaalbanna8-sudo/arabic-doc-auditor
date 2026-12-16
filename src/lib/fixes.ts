import type { DocModel, Finding } from "./types";

export type Edited = (string | null)[][];

export function initialEdited(doc: DocModel): Edited {
  return doc.pages.map((p) => [...p.lines]);
}

/** يحدد موضع النص الأصلي في السطر الحالي، مع تفضيل الأقرب إلى الموضع المتوقع. */
export function locate(line: string, original: string, hint: number): number {
  if (original === "") return hint >= 0 && hint <= line.length ? hint : -1;
  if (hint >= 0 && line.slice(hint, hint + original.length) === original) return hint;
  let best = -1;
  let bestDist = Infinity;
  let i = line.indexOf(original);
  while (i >= 0) {
    const d = hint >= 0 ? Math.abs(i - hint) : i;
    if (d < bestDist) {
      best = i;
      bestDist = d;
    }
    i = line.indexOf(original, i + 1);
  }
  return best;
}

export function canApply(f: Finding, edited: Edited): boolean {
  if (f.status !== "open") return false;
  const line = edited[f.page - 1]?.[f.line - 1];
  if (line === null || line === undefined) return false;
  if (f.deleteLine) return true;
  if (f.suggestion === null) return false;
  return locate(line, f.original, f.col) >= 0;
}

/**
 * يطبق تعديلًا واحدًا ويعيد الأسطر الجديدة والملاحظات بعد تحديث مواضع ملاحظات السطر نفسه.
 * لا يتغير ترقيم الأسطر أبدًا (السطر المحذوف يصبح null) حتى تبقى أرقام الصفحة والسطر صحيحة.
 */
export function applyFinding(f: Finding, edited: Edited, all: Finding[]): { edited: Edited; findings: Finding[]; ok: boolean } {
  if (!canApply(f, edited)) return { edited, findings: all, ok: false };
  const next = edited.map((p) => [...p]);
  const pi = f.page - 1;
  const li = f.line - 1;
  const line = next[pi][li] as string;
  if (f.deleteLine) {
    next[pi][li] = null;
    return {
      edited: next,
      findings: all.map((x) =>
        x.id === f.id ? { ...x, status: "applied" } : x.page === f.page && x.line === f.line && x.status === "open" ? { ...x, status: "obsolete" } : x,
      ),
      ok: true,
    };
  }
  const pos = locate(line, f.original, f.col);
  const replacement = f.suggestion as string;
  next[pi][li] = line.slice(0, pos) + replacement + line.slice(pos + f.original.length);
  const delta = replacement.length - f.original.length;
  const end = pos + f.original.length;
  const updated = all.map((x) => {
    if (x.id === f.id) return { ...x, status: "applied" as const, col: pos };
    if (x.page !== f.page || x.line !== f.line || x.status !== "open" || x.col < 0) return x;
    if (x.col >= end) return { ...x, col: x.col + delta };
    if (x.col + x.original.length <= pos) return x;
    // متداخلة مع التعديل: أبقها إن بقي نصها موجودًا، وإلا اعتبرها منتهية
    const newLine = next[pi][li] as string;
    const at = locate(newLine, x.original, x.col);
    if (at < 0) return { ...x, status: "obsolete" as const };
    return { ...x, col: at };
  });
  return { edited: next, findings: updated, ok: true };
}

/** يطبق كل الملاحظات القابلة للتطبيق التلقائي، سطرًا سطرًا، من آخر السطر إلى أوله. */
export function applyAll(edited: Edited, all: Finding[], filter: (f: Finding) => boolean): { edited: Edited; findings: Finding[]; count: number } {
  let e = edited;
  let list = all;
  let count = 0;
  const targets = all
    .filter((f) => f.status === "open" && f.autoFix && filter(f))
    .sort((a, b) => a.page - b.page || a.line - b.line || b.col - a.col);
  for (const t of targets) {
    const current = list.find((x) => x.id === t.id);
    if (!current || current.status !== "open") continue;
    const r = applyFinding(current, e, list);
    if (r.ok) {
      e = r.edited;
      list = r.findings;
      count++;
    }
  }
  return { edited: e, findings: list, count };
}
