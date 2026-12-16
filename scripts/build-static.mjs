// بناء نسخة ثابتة لـ GitHub Pages: يُخفي مسار الخادم /api مؤقتًا لأن التصدير الثابت لا يدعم Route Handlers.
import { renameSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";

const api = "src/app/api";
const hidden = "src/app/_api_disabled";
const moved = existsSync(api);
if (moved) renameSync(api, hidden);
let code = 1;
try {
  const r = spawnSync("npx", ["next", "build"], {
    stdio: "inherit",
    shell: true,
    env: { ...process.env, STATIC_EXPORT: "1", NEXT_PUBLIC_STATIC_EXPORT: "1" },
  });
  code = r.status ?? 1;
} finally {
  if (moved) renameSync(hidden, api);
}
process.exit(code);
