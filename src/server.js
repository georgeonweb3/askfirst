// Demo server: serves the consent UI and a small JSON API over the real gate.
// The static page in public/ also runs standalone (same policy rules in the
// browser) so the two-minute stranger test needs no install and no wallet.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { AskFirstGate } from "./gate.js";
import { checkTool } from "./wellknown.js";
import { dryRun } from "./sandcovery.js";

const pending = new Map(); // id -> {resolve, card, action}
let pendingSeq = 0;

const gate = new AskFirstGate({
  checkTool: (tool) => checkTool(tool),
  dryRun: (command) => dryRun(command),
  approver: (card, action) => new Promise((resolve) => {
    const id = ++pendingSeq;
    pending.set(id, { resolve, card, action });
    setTimeout(() => { if (pending.delete(id)) resolve({ decision: "timeout", approver: null }); }, 120000);
  }),
});

function json(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

const server = createServer(async (req, res) => {
  try {
    if (req.url === "/" || req.url === "/index.html") {
      const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
      res.writeHead(200, { "content-type": "text/html" });
      return res.end(html);
    }
    if (req.url === "/api/receipts") return json(res, 200, { receipts: gate.chain.receipts, chain: gate.chain.verifyChain(), publicKey: gate.chain.publicKeyPem });
    if (req.url === "/api/pending") return json(res, 200, { pending: [...pending.entries()].map(([id, p]) => ({ id, card: p.card })) });
    if (req.url === "/api/eval") {
      try { return json(res, 200, JSON.parse(await readFile(new URL("../eval/results.json", import.meta.url), "utf8"))); }
      catch { return json(res, 404, { error: "eval not run yet: npm run eval" }); }
    }
    if (req.method === "POST" && req.url === "/api/propose") {
      const body = JSON.parse(await readBody(req));
      const result = await gate.propose(body.action ?? body, { agentId: body.agentId ?? "web-demo-agent" });
      return json(res, 200, { decision: result.decision, executed: result.executed, rule: result.policy.rule, reason: result.policy.reason, card: result.card, receipt: result.receipt });
    }
    if (req.method === "POST" && req.url === "/api/decide") {
      const body = JSON.parse(await readBody(req));
      const entry = pending.get(Number(body.id));
      if (!entry) return json(res, 404, { error: "no such pending consent (expired or already decided)" });
      pending.delete(Number(body.id));
      entry.resolve({ decision: body.decision === "approved" ? "approved" : "rejected", approver: "Web Approver" });
      return json(res, 200, { ok: true });
    }
    return json(res, 404, { error: "not found" });
  } catch (err) {
    return json(res, 500, { error: err.message });
  }
});

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => { data += c; if (data.length > 1e6) reject(new Error("body too large")); });
    req.on("end", () => resolve(data || "{}"));
    req.on("error", reject);
  });
}

const port = process.env.PORT ?? 8787;
server.listen(port, () => console.log(`AskFirst demo at http://localhost:${port}`));
