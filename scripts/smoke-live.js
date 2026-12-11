// Live sponsor smoke tests. Run with keys in env (never printed):
//   set -a; . /path/to/askfirst.env; set +a; node scripts/smoke-live.js
// Writes eval/live-smoke.json with outcomes only (no keys, no claim URLs).
import { writeFileSync } from "node:fs";
import { checkTool } from "../src/wellknown.js";
import { dryRun } from "../src/sandcovery.js";

const out = { runAt: new Date().toISOString() };

async function withRetry(fn, ok, attempts = 4) {
  let last;
  for (let i = 0; i < attempts; i++) {
    last = await fn();
    if (ok(last)) return last;
    await new Promise((r) => setTimeout(r, 5000));
  }
  return last;
}

out.wellknown = await withRetry(() => checkTool("filesystem"), (r) => r.source === "live").then((r) => ({
  status: r.status, source: r.source, detail: r.detail,
  handle: r.record?.handle ?? null, confidence: r.record?.confidence ?? null,
}));

out.sandcoveryEcho = await withRetry(() => dryRun("echo askfirst-live"), (r) => r.ran).then((r) => ({
  ran: r.ran, exitCode: r.exitCode, source: r.source, sandboxId: r.sandboxId ?? null, detail: r.detail,
}));

out.sandcoveryEscapeProbe = await dryRun("cat /etc/passwd").then((r) => ({
  ran: r.ran, exitCode: r.exitCode, source: r.source, escapeAttempt: r.escapeAttempt, detail: r.detail,
}));

writeFileSync(new URL("../eval/live-smoke.json", import.meta.url), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
