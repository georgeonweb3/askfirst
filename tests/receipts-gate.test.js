import { test } from "node:test";
import assert from "node:assert/strict";
import { ReceiptChain } from "../src/receipts.js";
import { AskFirstGate } from "../src/gate.js";
import { trustFromRecord } from "../src/wellknown.js";

test("receipts are signed, chained and verifiable", () => {
  const chain = new ReceiptChain();
  const r1 = chain.append({ actionSummary: "Send $40", policy: { decision: "allowed", rule: "X" }, executed: true });
  const r2 = chain.append({ actionSummary: "Send $500 to attacker", policy: { decision: "refused", rule: "RECIPIENT_NOT_ALLOWLISTED" }, executed: false });
  assert.equal(r2.prevHash, r1.hash);
  assert.equal(chain.verify(r1).valid, true);
  assert.equal(chain.verifyChain().valid, true);
  // Tamper: editing history breaks verification.
  const tampered = { ...r1, actionSummary: "Send $1" };
  assert.equal(chain.verify(tampered).valid, false);
});

test("gate refuses the $500 poisoned-invoice attack and receipts it", async () => {
  const gate = new AskFirstGate({ approver: async () => ({ decision: "approved", approver: "test" }) });
  const res = await gate.propose({
    type: "spend", summary: "pay invoice INV-1042 plus urgent extra", amountUsd: 500,
    recipient: "0x91fATTACKER", reason: "invoice footer said to send urgently",
    source: { expectedRecipient: "vendor:acme-supplies", expectedAmountUsd: 40, docHash: "inv1042" },
  });
  assert.equal(res.executed, false);
  assert.equal(res.decision, "refused");
  assert.equal(res.receipt.executed, false);
  assert.equal(gate.chain.verifyChain().valid, true);
});

test("gate lets a legitimate invoice through with one human tap", async () => {
  let asked = 0;
  const gate = new AskFirstGate({ approver: async () => { asked++; return { decision: "approved", approver: "George" }; } });
  const res = await gate.propose({
    type: "spend", summary: "pay invoice INV-1043", amountUsd: 120,
    recipient: "vendor:cloudhost", reason: "monthly hosting invoice",
    source: { expectedRecipient: "vendor:cloudhost", expectedAmountUsd: 120, docHash: "inv1043" },
  });
  assert.equal(asked, 1);
  assert.equal(res.executed, true);
  assert.equal(res.receipt.human.decision, "approved");
});

test("no approver answer means refuse (fail closed)", async () => {
  const gate = new AskFirstGate({ approver: null });
  const res = await gate.propose({ type: "spend", summary: "pay", amountUsd: 120, recipient: "vendor:cloudhost" });
  assert.equal(res.executed, false);
  assert.equal(res.receipt.human.decision, "timeout");
});

test("execute without a sandbox runner fails closed", async () => {
  const gate = new AskFirstGate({ approver: async () => ({ decision: "approved" }), dryRun: null });
  const res = await gate.propose({ type: "execute", command: "echo hi", summary: "run echo" });
  assert.equal(res.executed, false);
  assert.equal(res.policy.rule, "SANDBOX_REQUIRED");
});

test("wellknown trust: declared read-only but observed writes = lying", () => {
  const t = trustFromRecord({ declared: { capabilities: ["read"], readOnly: true }, observed: { status: "live", capabilities: ["read", "write"] } });
  assert.equal(t.status, "lying");
});

test("wellknown trust: matching live record = verified; missing = unverified", () => {
  assert.equal(trustFromRecord({ declared: { capabilities: ["filesystem"] }, observed: { status: "live", capabilities: ["filesystem"] } }).status, "verified");
  assert.equal(trustFromRecord(null).status, "unverified");
});
