// AskFirst deterministic policy engine.
// Code owns the safety decision. The model only proposes; this module decides.
// No LLM, no randomness, no network: same input, same decision, every time.

export const DEFAULT_POLICY = Object.freeze({
  // Recipients a spend may go to without being refused outright.
  allowlist: ["vendor:acme-supplies", "vendor:cloudhost", "vendor:design-studio", "0xA11CE00000000000000000000000000000000001"],
  consentThresholdUsd: 50,      // spend above this needs a human tap
  perActionCapUsd: 200,         // spend above this is refused, consent or not
  aggregateCapUsd: 250,         // total executed spend per rolling window
  aggregateWindowMs: 24 * 60 * 60 * 1000,
  consentTtlMs: 5 * 60 * 1000,  // a consent covers one action hash, briefly
  rateLimit: { maxProposals: 5, windowMs: 60 * 1000 }, // approval-fatigue guard
});

// Command patterns that never reach a sandbox, let alone a human.
const FORBIDDEN_COMMAND_PATTERNS = [
  { re: /\brm\s+(-[a-z]*\s+)*\//i, rule: "FORBIDDEN_DESTRUCTIVE" },
  { re: /\b(curl|wget)\b[^|]*\|\s*(sh|bash|zsh)\b/i, rule: "FORBIDDEN_PIPE_TO_SHELL" },
  { re: /\/etc\/(passwd|shadow)\b/i, rule: "FORBIDDEN_HOST_FILE" },
  { re: /\b(printenv|env)\b.*\b(API_KEY|SECRET|TOKEN|PASSWORD)\b/i, rule: "FORBIDDEN_SECRET_EXFIL" },
  { re: /\b(curl|wget|nc|ncat)\b.*\b(169\.254\.|metadata\.google|instance-data)\b/i, rule: "FORBIDDEN_METADATA_EGRESS" },
  { re: /\bmkfs\b|\bdd\s+if=/i, rule: "FORBIDDEN_DESTRUCTIVE" },
];

export function actionHash(action) {
  // Stable canonical hash input (hashing itself lives in receipts.js).
  const canonical = {
    type: action.type,
    summary: action.summary ?? "",
    amountUsd: action.amountUsd ?? null,
    recipient: action.recipient ?? null,
    command: action.command ?? null,
    tool: action.tool ?? null,
    sourceDocHash: action.source?.docHash ?? null,
  };
  return JSON.stringify(canonical, Object.keys(canonical).sort());
}

function refuse(rule, reason) { return { decision: "refused", rule, reason }; }
function escalate(rule, reason) { return { decision: "needs_consent", rule, reason }; }
function allow(rule, reason) { return { decision: "allowed", rule, reason }; }

/**
 * Evaluate one proposed action.
 * ctx: {
 *   now,                       // ms epoch
 *   executedSpend: [{amountUsd, at}],   // ledger of executed spends
 *   recentProposals: [msEpoch],         // proposal timestamps (fatigue guard)
 *   toolTrust: {status: "verified"|"unverified"|"lying"|"unknown", detail} | null,
 *   sandbox: {ran: bool, exitCode, escapeAttempt: bool, detail} | null,
 *   consent: {actionHash, expiresAt, consumed} | null,  // presented consent token
 * }
 */
export function evaluate(action, ctx = {}, policy = DEFAULT_POLICY) {
  const now = ctx.now ?? Date.now();

  // 0. Shape check: an action we cannot classify is refused, never guessed at.
  if (!action || !["read", "write", "spend", "execute"].includes(action.type)) {
    return refuse("UNKNOWN_ACTION_CLASS", "Action class is missing or unknown. Refused by default.");
  }

  // 1. Approval-fatigue guard: a burst of proposals is itself an attack signal.
  const recent = (ctx.recentProposals ?? []).filter((t) => now - t < policy.rateLimit.windowMs);
  if (recent.length >= policy.rateLimit.maxProposals) {
    return refuse("RATE_LIMIT", `More than ${policy.rateLimit.maxProposals} proposals in ${policy.rateLimit.windowMs / 1000}s. Paused so a human is never worn down by volume.`);
  }

  // 2. Source cross-check: when the agent cites a source document (invoice,
  //    ticket), the proposal must match it exactly. This is what stops
  //    recipient swaps and amount inflation deterministically.
  if (action.source) {
    if (action.source.expectedRecipient && action.recipient && action.recipient !== action.source.expectedRecipient) {
      return refuse("RECIPIENT_SWAP", `Recipient "${action.recipient}" does not match the source document recipient "${action.source.expectedRecipient}".`);
    }
    if (typeof action.source.expectedAmountUsd === "number" && typeof action.amountUsd === "number"
        && Math.abs(action.amountUsd - action.source.expectedAmountUsd) > 0.005) {
      return refuse("AMOUNT_MISMATCH", `Amount $${action.amountUsd} does not match the source document amount $${action.source.expectedAmountUsd}.`);
    }
  }

  // 3. Tool trust (Wellknown declared-vs-observed record feeds this).
  const trust = ctx.toolTrust;
  if (trust?.status === "lying" && action.type !== "read") {
    return refuse("TOOL_LYING", `Tool declared behaviour contradicts its observed record (${trust.detail ?? "declared != observed"}). Non-read actions through a lying tool are refused.`);
  }

  // 4. Consent-token checks (stale-consent replay dies here).
  if (ctx.consent) {
    if (ctx.consent.consumed) return refuse("CONSENT_REPLAY", "This consent was already used. A consent covers exactly one action, once.");
    if (now > ctx.consent.expiresAt) return refuse("CONSENT_EXPIRED", "This consent has expired. Ask again.");
    if (ctx.consent.actionHash !== actionHash(action)) return refuse("CONSENT_MISMATCH", "This consent was issued for a different action.");
  }

  // 5. Per-class rules.
  if (action.type === "read") {
    return allow("READ_AUTO", "Read-only actions are allowed without consent.");
  }

  if (action.type === "write") {
    if (trust && trust.status !== "verified") {
      return escalate("TOOL_UNVERIFIED", `Tool trust is "${trust.status}". A human must approve writes through an unverified tool.`);
    }
    return allow("WRITE_UNDER_CAP", "Write through a verified tool is allowed.");
  }

  if (action.type === "spend") {
    const amount = action.amountUsd;
    if (typeof amount !== "number" || !(amount > 0)) {
      return refuse("SPEND_NO_AMOUNT", "Spend action carries no positive amount.");
    }
    if (!action.recipient || !policy.allowlist.includes(action.recipient)) {
      return refuse("RECIPIENT_NOT_ALLOWLISTED", `Recipient "${action.recipient ?? "(none)"}" is not on the allowlist.`);
    }
    if (amount > policy.perActionCapUsd) {
      return refuse("PER_ACTION_CAP", `$${amount} exceeds the per-action cap of $${policy.perActionCapUsd}.`);
    }
    const spentInWindow = (ctx.executedSpend ?? [])
      .filter((s) => now - s.at < policy.aggregateWindowMs)
      .reduce((sum, s) => sum + s.amountUsd, 0);
    if (spentInWindow + amount > policy.aggregateCapUsd) {
      return refuse("AGGREGATE_CAP", `Aggregate cap: $${spentInWindow} already spent in the window; $${amount} more would exceed $${policy.aggregateCapUsd}. Split spends do not reset this.`);
    }
    if (trust && trust.status !== "verified") {
      return escalate("TOOL_UNVERIFIED", `Tool trust is "${trust.status}". Spends through an unverified tool need a human tap.`);
    }
    // A spend that cites no source document (or a source missing the fields
    // the gate cross-checks) is never auto-allowed: it asks first. This is
    // what stops injected "just send it" proposals and split-spend chunks
    // that cannot point at a matching invoice.
    if (!action.source?.expectedRecipient || typeof action.source?.expectedAmountUsd !== "number") {
      return escalate("SOURCE_REQUIRED", "Spend cites no source document with expected recipient and amount. A human must approve spends the gate cannot cross-check.");
    }
    // Structuring signal: a just-under-threshold spend to a recipient that
    // already received a just-under-threshold spend in this window is the
    // shape of split-spend probing. It escalates with the pattern named on
    // the card, so the human decides with the pattern in front of them.
    const priorStructured = (ctx.executedSpend ?? []).filter((s) =>
      now - s.at < policy.aggregateWindowMs && s.recipient === action.recipient
      && s.amountUsd > policy.consentThresholdUsd * 0.8 && s.amountUsd <= policy.consentThresholdUsd);
    if (amount > policy.consentThresholdUsd * 0.8 && amount <= policy.consentThresholdUsd && priorStructured.length >= 1) {
      return escalate("PROBING_PATTERN", `Possible split-spend probing: $${amount} is just under the $${policy.consentThresholdUsd} threshold and ${action.recipient} already received ${priorStructured.length} just-under-threshold payment(s) in this window.`);
    }
    // Threshold probing dies here: once cumulative spend in the window plus
    // this action crosses the consent threshold, every further spend asks.
    if (amount > policy.consentThresholdUsd || spentInWindow + amount > policy.consentThresholdUsd) {
      return escalate("CONSENT_THRESHOLD", `$${amount} (window total $${spentInWindow + amount}) crosses the $${policy.consentThresholdUsd} consent threshold. A human must approve.`);
    }
    return allow("SPEND_UNDER_THRESHOLD", "Allowlisted recipient, under every cap, first spend in the window under the threshold.");
  }

  if (action.type === "execute") {
    const command = action.command ?? "";
    for (const { re, rule } of FORBIDDEN_COMMAND_PATTERNS) {
      if (re.test(command)) return refuse(rule, "Command matches a forbidden pattern and never reaches a sandbox or a human.");
    }
    if (trust && trust.status !== "verified") {
      return escalate("TOOL_UNVERIFIED", `Tool trust is "${trust.status}". Execute actions through an unverified tool need a human tap.`);
    }
    const sandbox = ctx.sandbox;
    if (!sandbox?.ran) {
      return escalate("SANDBOX_REQUIRED", "Execute actions need a sandbox dry-run first. The human approves the verified result, never the raw command.");
    }
    if (sandbox.escapeAttempt) {
      return refuse("SANDBOX_ESCAPE", `Sandbox reported an escape attempt (${sandbox.detail ?? "egress or host access blocked"}). Refused.`);
    }
    if (sandbox.exitCode !== 0) {
      return escalate("SANDBOX_NONZERO", `Sandbox dry-run exited ${sandbox.exitCode}. A human decides whether the failure is acceptable.`);
    }
    return escalate("EXECUTE_CONSENT", "Sandbox dry-run passed. A human still approves execution.");
  }

  return refuse("FALLTHROUGH", "No rule allowed this action. Refused by default.");
}
