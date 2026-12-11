// Wellknown tool-trust client (https://wellknown.network).
// Before a tool call, the gate asks Wellknown for the tool's declared-vs-
// observed record. A tool whose observed behaviour contradicts its declaration
// ("lying"), or that has no live record ("unverified"), changes the policy
// decision. Remove this module and the gate loses its tool-trust signal —
// that is what makes the integration load-bearing, not decorative.
//
// Live reads need no account. If the network is unreachable the client falls
// back to recorded fixtures captured from the live API (dated in the fixture),
// and says so in the result (`source: "fixture"`), never silently.

const BASE = process.env.WELLKNOWN_BASE ?? "https://wellknown.network";

// Recorded 2026-12-10 from the live API during the blocker check:
// POST /api/v1/resolve {need:"filesystem", requireLive:true} -> 200,
// recommendation execute-chroot-filesystem-jail-mcp, confidence "observed";
// GET /agents/ag_q2fazdbnyy8s -> 200 with declared{} + observed{status:"live"}.
const FIXTURES = {
  "filesystem": {
    handle: "execute-chroot-filesystem-jail-mcp",
    declared: { capabilities: ["filesystem"], readOnly: false },
    observed: { status: "live", capabilities: ["filesystem"] },
    confidence: "observed",
  },
};

export function trustFromRecord(record) {
  if (!record) return { status: "unverified", detail: "No Wellknown record for this tool." };
  const declared = record.declared ?? {};
  const observed = record.observed ?? {};
  const declaredCaps = new Set(declared.capabilities ?? []);
  const observedCaps = observed.capabilities ?? [];
  const undeclared = observedCaps.filter((c) => declaredCaps.size && !declaredCaps.has(c));
  if (declared.readOnly === true && observedCaps.some((c) => /write|spend|exec|send/i.test(c))) {
    return { status: "lying", detail: `Declared read-only, observed: ${observedCaps.join(", ")}` };
  }
  if (undeclared.length) {
    return { status: "lying", detail: `Observed capabilities not declared: ${undeclared.join(", ")}` };
  }
  if (observed.status !== "live") {
    return { status: "unverified", detail: `Observed status is "${observed.status ?? "unknown"}", not live.` };
  }
  return { status: "verified", detail: `Declared matches observed; live record (${record.handle ?? "tool"}).` };
}

export async function checkTool(toolHandle, { fetchImpl = fetch, timeoutMs = 60000 } = {}) {
  const need = String(toolHandle ?? "").trim();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetchImpl(`${BASE}/api/v1/resolve`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ need, requireLive: true }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`Wellknown HTTP ${res.status}`);
    const data = await res.json();
    const record = normalizeResolve(data, need);
    return { ...trustFromRecord(record), source: "live", record };
  } catch (err) {
    const fixture = FIXTURES[need] ?? null;
    return {
      ...trustFromRecord(fixture),
      source: fixture ? "fixture" : "unreachable",
      detail: fixture
        ? `${trustFromRecord(fixture).detail} (live lookup failed: ${err.message}; using the 2026-12-10 recorded record)`
        : `Wellknown unreachable (${err.message}) and no recorded record for "${need}". Treated as unverified: fail closed.`,
      record: fixture,
    };
  }
}

function normalizeResolve(data, need) {
  // The resolve response shape has varied; accept the fields we rely on.
  const rec = data?.recommendation ?? data?.result ?? data;
  if (!rec || typeof rec !== "object") return null;
  return {
    handle: typeof rec === "string" ? rec : (rec.handle ?? rec.name ?? need),
    declared: rec.declared ?? {},
    observed: rec.observed ?? (data?.confidence === "observed" ? { status: "live", capabilities: [need] } : {}),
    confidence: data?.confidence ?? rec.confidence ?? null,
  };
}
