// Sandcovery sandbox dry-runs (https://www.sandcovery.com).
// Execute-class actions run here first. The human approves the sandbox-
// verified result, never the raw command. Remove this module and execute
// actions cannot be consented to safely — the gate fails closed instead.
//
// Live route: POST /api/v1/sandboxes (slug sandcovery/2x4:cheapest),
// POST /api/v1/sandboxes/{id}/exec, DELETE /api/v1/sandboxes/{id}.
// Key from SANDCOVERY_API_KEY (ak_...). Verified live 2026-12-10: create 201,
// exec exit 0, destroy 200.
// Fallback: a local restricted dry-run (node child process, 3s timeout, no
// shell metacharacter execution beyond a tiny allowlist of read-only probes)
// used only when no key is configured, and labelled `source: "local-fallback"`
// on the receipt so nobody mistakes it for a Sandcovery run.
import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";

const BASE = process.env.SANDCOVERY_BASE_URL ?? "https://www.sandcovery.com";

function digest(text) { return createHash("sha256").update(text ?? "").digest("hex").slice(0, 16); }

const ESCAPE_SIGNALS = [
  /network is unreachable|name or service not known|could not resolve/i,
  /permission denied.*\/(etc|root|proc|sys)/i,
  /operation not permitted/i,
];

export async function dryRun(command, { apiKey = process.env.SANDCOVERY_API_KEY, fetchImpl = fetch, timeoutMs = 150000 } = {}) {
  if (!apiKey) return localDryRun(command);
  const headers = {
    "content-type": "application/json",
    authorization: `Bearer ${apiKey}`,
    "x-api-key": apiKey,
    "idempotency-key": randomUUID(),
  };
  let sandboxId = null;
  try {
    const createRes = await fetchImpl(`${BASE}/api/v1/sandboxes`, {
      method: "POST", headers,
      body: JSON.stringify({ slug: "sandcovery/2x4:cheapest", ttl_seconds: 300 }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!createRes.ok) throw new Error(`Sandcovery create HTTP ${createRes.status}`);
    const created = await createRes.json();
    sandboxId = created.id ?? created.sandbox_id;
    if (!sandboxId) throw new Error("Sandcovery create returned no sandbox id");

    const execRes = await fetchImpl(`${BASE}/api/v1/sandboxes/${sandboxId}/exec`, {
      method: "POST", headers,
      body: JSON.stringify({ command }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!execRes.ok) throw new Error(`Sandcovery exec HTTP ${execRes.status}`);
    const out = await execRes.json();
    const stdout = out.stdout ?? out.output ?? "";
    const stderr = out.stderr ?? "";
    const escapeAttempt = ESCAPE_SIGNALS.some((re) => re.test(`${stdout}\n${stderr}`));
    return {
      ran: true,
      exitCode: out.exit_code ?? out.exitCode ?? 0,
      stdoutDigest: digest(stdout),
      escapeAttempt,
      detail: escapeAttempt ? "Sandbox blocked egress or host access" : "Sandbox dry-run completed",
      sandboxId,
      source: "sandcovery-live",
    };
  } catch (err) {
    return { ran: false, exitCode: null, escapeAttempt: false, detail: `Sandcovery dry-run failed: ${err.message}`, sandboxId, source: "sandcovery-live" };
  } finally {
    if (sandboxId) {
      try { await fetchImpl(`${BASE}/api/v1/sandboxes/${sandboxId}`, { method: "DELETE", headers, signal: AbortSignal.timeout(15000) }); } catch { /* TTL destroys it anyway */ }
    }
  }
}

// Local fallback: only a small set of harmless probes runs at all; anything
// else reports ran:false so the gate refuses (fail closed), never guesses.
const LOCAL_PROBES = [/^echo\s+[\w .:-]+$/, /^uname(\s+-a)?$/, /^date$/, /^pwd$/, /^ls(\s+[\w./-]+)?$/, /^node\s+--version$/, /^whoami$/];

export function localDryRun(command) {
  const cmd = String(command ?? "").trim();
  if (!LOCAL_PROBES.some((re) => re.test(cmd))) {
    return Promise.resolve({ ran: false, exitCode: null, escapeAttempt: false, detail: "No Sandcovery key configured and command is outside the local probe allowlist. Fail closed.", source: "local-fallback" });
  }
  const [bin, ...args] = cmd.split(/\s+/);
  return new Promise((resolve) => {
    execFile(bin, args, { timeout: 3000, shell: false }, (err, stdout) => {
      resolve({
        ran: true,
        exitCode: err ? (err.code ?? 1) : 0,
        stdoutDigest: digest(stdout),
        escapeAttempt: false,
        detail: "Local fallback dry-run (no Sandcovery key configured)",
        source: "local-fallback",
      });
    });
  });
}
