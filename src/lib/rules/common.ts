import type { Category, DocMode, Finding, Severity } from "../types";
import type { Span } from "../arabic";

export interface LineCtx {
  page: number;
  /** رقم السطر (يبدأ من 1). */
  line: number;
  text: string;
  prev: string | null;
  next: string | null;
  mode: DocMode;
  prot: Span[];
  isCode: boolean;
}

export interface RawFinding {
  col: number;
  original: string;
  suggestion: string | null;
  category: Category;
  severity: Severity;
  rule: string;
  title: string;
  explanation: string;
  autoFix?: boolean;
  deleteLine?: boolean;
}

let seq = 0;
export function newId(prefix = "f"): string {
  seq += 1;
  return `${prefix}${Date.now().toString(36)}${seq.toString(36)}`;
}

export function toFinding(ctx: { page: number; line: number }, r: RawFinding, source: Finding["source"] = "local"): Finding {
  return {
    id: newId(),
    page: ctx.page,
    line: ctx.line,
    col: r.col,
    category: r.category,
    severity: r.severity,
    rule: r.rule,
    title: r.title,
    explanation: r.explanation,
    original: r.original,
    suggestion: r.suggestion,
    deleteLine: r.deleteLine,
    autoFix: r.autoFix ?? (r.suggestion !== null && r.severity !== "info"),
    source,
    status: "open",
  };
}

/** يمر على كل تطابق لتعبير نمطي عام (g) ويستدعي الدالة. */
export function eachMatch(re: RegExp, text: string, fn: (m: RegExpExecArray) => void): void {
  const r = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
  let m: RegExpExecArray | null;
  while ((m = r.exec(text))) {
    if (m[0].length === 0) {
      r.lastIndex++;
      continue;
    }
    fn(m);
  }
}
