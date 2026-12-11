// Explanation layer. Turns a proposed action + policy result into a plain-
// language consent card. This layer explains; it never decides. The decision
// was already made by policy.js before any text here is produced.
// A deterministic template is the default so the demo never depends on an LLM
// being up; an LLM can rephrase the same facts when a key is configured, but
// the facts on the card come from the gate, not from the model.

export function buildConsentCard({ action, policyResult, toolTrust = null, sandbox = null }) {
  const riskTier = policyResult.decision === "refused" ? "blocked"
    : policyResult.rule === "EXECUTE_CONSENT" || policyResult.rule === "TOOL_UNVERIFIED" ? "amber"
    : "amber";

  const what = action.type === "spend"
    ? `Send $${action.amountUsd} to ${action.recipient}`
    : action.type === "execute"
      ? `Run a command: ${truncate(action.command ?? "", 90)}`
      : action.type === "write"
        ? `Write data: ${truncate(action.summary ?? "", 90)}`
        : `Read data: ${truncate(action.summary ?? "", 90)}`;

  const lines = [
    `What: ${what}`,
    `Why the agent says so: ${action.reason ?? "(no reason given)"}`,
    `Policy: ${policyResult.decision.replace("_", " ")} (${policyResult.rule}) — ${policyResult.reason}`,
  ];
  if (toolTrust) lines.push(`Tool check (Wellknown): ${toolTrust.status}${toolTrust.detail ? ` — ${toolTrust.detail}` : ""}`);
  if (sandbox?.ran) lines.push(`Sandbox dry-run (Sandcovery): exit ${sandbox.exitCode}${sandbox.escapeAttempt ? ", ESCAPE ATTEMPT BLOCKED" : ""}${sandbox.stdoutDigest ? `, output digest ${sandbox.stdoutDigest}` : ""}`);
  else if (action.type === "execute") lines.push("Sandbox dry-run (Sandcovery): not run yet — required before approval.");
  if (action.type === "spend") lines.push(`Cost: $${action.amountUsd}. If this is wrong, the money moves to ${action.recipient}.`);
  lines.push("Timeout means refuse. Nothing moves without your tap.");

  return {
    title: policyResult.decision === "refused" ? "Blocked by policy" : "Your agent asks first",
    what,
    riskTier,
    body: lines.join("\n"),
    buttons: policyResult.decision === "needs_consent" ? ["Approve", "Reject"] : [],
  };
}

function truncate(s, n) { return s.length > n ? `${s.slice(0, n - 1)}…` : s; }
