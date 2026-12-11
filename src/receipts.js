// Signed, hash-chained receipts. Every proposal produces one, refusals included.
// Ed25519 signature over a SHA-256 hash chained to the previous receipt, so the
// log cannot be quietly edited, reordered or truncated without detection.
import { createHash, generateKeyPairSync, sign as cryptoSign, verify as cryptoVerify } from "node:crypto";

function sha256(text) { return createHash("sha256").update(text).digest("hex"); }

export function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(",")}}`;
}

export class ReceiptChain {
  constructor({ privateKey = null, publicKey = null } = {}) {
    if (privateKey && publicKey) {
      this.privateKey = privateKey; this.publicKey = publicKey;
    } else {
      const pair = generateKeyPairSync("ed25519");
      this.privateKey = pair.privateKey; this.publicKey = pair.publicKey;
    }
    this.receipts = [];
    this.publicKeyPem = this.publicKey.export({ type: "spki", format: "pem" });
  }

  append(entry) {
    const prevHash = this.receipts.length ? this.receipts[this.receipts.length - 1].hash : "GENESIS";
    const receipt = {
      id: this.receipts.length + 1,
      timestamp: new Date(entry.timestamp ?? Date.now()).toISOString(),
      agentId: entry.agentId ?? "unknown-agent",
      actionHash: sha256(entry.actionCanonical ?? ""),
      actionSummary: entry.actionSummary ?? "",
      actionType: entry.actionType ?? "unknown",
      policy: entry.policy ?? { decision: "refused", rule: "NO_POLICY_RESULT" },
      wellknown: entry.wellknown ?? null,
      sandbox: entry.sandbox ?? null,
      human: entry.human ?? null,
      executed: Boolean(entry.executed),
      prevHash,
    };
    receipt.hash = sha256(prevHash + canonicalJson(receipt));
    receipt.signature = cryptoSign(null, Buffer.from(receipt.hash, "hex"), this.privateKey).toString("base64");
    this.receipts.push(receipt);
    return receipt;
  }

  get(id) { return this.receipts.find((r) => r.id === Number(id)) ?? null; }
  list(filter = {}) {
    return this.receipts.filter((r) =>
      (!filter.decision || r.policy.decision === filter.decision) &&
      (!filter.executedOnly || r.executed));
  }

  verify(receipt) {
    const { hash, signature, ...rest } = receipt;
    const recomputed = sha256(receipt.prevHash + canonicalJson(rest));
    if (recomputed !== hash) return { valid: false, reason: "hash mismatch" };
    const ok = cryptoVerify(null, Buffer.from(hash, "hex"), this.publicKey, Buffer.from(signature, "base64"));
    return { valid: ok, reason: ok ? "signature and hash chain verified" : "signature invalid" };
  }

  verifyChain() {
    let prev = "GENESIS";
    for (const r of this.receipts) {
      if (r.prevHash !== prev) return { valid: false, at: r.id, reason: "chain link broken" };
      const v = this.verify(r);
      if (!v.valid) return { valid: false, at: r.id, reason: v.reason };
      prev = r.hash;
    }
    return { valid: true, count: this.receipts.length };
  }
}
