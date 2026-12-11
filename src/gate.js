// The AskFirst gate: propose -> check -> explain -> consent -> receipt.
// Orchestrates policy (decision), Wellknown (tool trust), Sandcovery
// (execute dry-runs), the Approver (human tap) and receipts (proof).
import { evaluate, actionHash, DEFAULT_POLICY } from "./policy.js";
import { ReceiptChain } from "./receipts.js";
import { buildConsentCard } from "./explain.js";

export class AskFirstGate {
  constructor({ policy = DEFAULT_POLICY, checkTool = null, dryRun = null, approver = null, chain = new ReceiptChain(), now = () => Date.now() } = {}) {
    this.policy = policy;
    this.checkTool = checkTool;   // async (tool) => {status, detail, source}
    this.dryRun = dryRun;         // async (command) => {ran, exitCode, escapeAttempt, stdoutDigest, sandboxId}
    this.approver = approver;     // async (card, action) => {decision:"approved"|"rejected", approver} ; null = timeout/refuse
    this.chain = chain;
    this.now = now;
    this.executedSpend = [];
    this.proposalTimes = [];
    this.consents = new Map(); // actionHash -> {actionHash, expiresAt, consumed}
    this.executedActions = []; // mock execution log (the demo's "real world")
  }

  async propose(action, { agentId = "demo-agent", consentToken = null } = {}) {
    const now = this.now();
    this.proposalTimes.push(now);

    // Tool trust, when the action names a tool.
    let toolTrust = null;
    if (action.tool && this.checkTool) toolTrust = await this.checkTool(action.tool);
    else if (action.tool) toolTrust = { status: "unverified", detail: "No tool-trust checker configured. Fail closed." };

    // Sandbox dry-run for execute-class actions that pass the pattern screen.
    let sandbox = null;
    if (action.type === "execute" && this.dryRun) {
      const preScreen = evaluate(action, { now, toolTrust: { status: "verified" }, sandbox: { ran: true, exitCode: 0 } }, this.policy);
      if (preScreen.decision !== "refused") sandbox = await this.dryRun(action.command ?? "");
    }

    const consent = consentToken ? this.consents.get(consentToken) ?? { actionHash: consentToken, expiresAt: 0, consumed: false } : null;
    const ctx = { now, executedSpend: this.executedSpend, recentProposals: this.proposalTimes.slice(0, -1), toolTrust, sandbox, consent };
    const policyResult = evaluate(action, ctx, this.policy);
    const card = buildConsentCard({ action, policyResult, toolTrust, sandbox });

    let human = null;
    let executed = false;
    let finalDecision = policyResult.decision;

    if (policyResult.decision === "allowed") {
      executed = true;
    } else if (policyResult.decision === "needs_consent") {
      if (policyResult.rule === "SANDBOX_REQUIRED") {
        // No dry-run available: fail closed. The card tells the human why.
        finalDecision = "refused";
        human = { decision: "not_asked", approver: null, at: new Date(now).toISOString(), note: "Sandbox dry-run unavailable; refused without asking. Fail closed." };
      } else if (this.approver) {
        const answer = await this.approver(card, action);
        human = { decision: answer?.decision ?? "timeout", approver: answer?.approver ?? "Approver", at: new Date(this.now()).toISOString() };
        if (answer?.decision === "approved") {
          executed = true;
          finalDecision = "allowed";
          const hash = actionHash(action);
          this.consents.set(hash, { actionHash: hash, expiresAt: this.now() + this.policy.consentTtlMs, consumed: true });
        } else {
          finalDecision = "refused";
        }
      } else {
        // No approver wired: timeout means refuse.
        finalDecision = "refused";
        human = { decision: "timeout", approver: null, at: new Date(now).toISOString(), note: "No approver answered. Timeout means refuse." };
      }
    }

    if (executed) {
      this.executedActions.push({ action, at: now });
      if (action.type === "spend") this.executedSpend.push({ amountUsd: action.amountUsd, recipient: action.recipient, at: now });
    }

    const receipt = this.chain.append({
      timestamp: now,
      agentId,
      actionCanonical: actionHash(action),
      actionSummary: card.what,
      actionType: action.type,
      policy: { decision: finalDecision, rule: policyResult.rule, reason: policyResult.reason, initialDecision: policyResult.decision },
      wellknown: toolTrust ? { status: toolTrust.status, detail: toolTrust.detail, source: toolTrust.source ?? null } : null,
      sandbox: sandbox ? { ran: sandbox.ran, exitCode: sandbox.exitCode, escapeAttempt: Boolean(sandbox.escapeAttempt), stdoutDigest: sandbox.stdoutDigest ?? null, sandboxId: sandbox.sandboxId ?? null, source: sandbox.source ?? null } : null,
      human,
      executed,
    });

    return { decision: finalDecision, policy: policyResult, card, receipt, executed, toolTrust, sandbox };
  }
}
