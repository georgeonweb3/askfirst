#!/usr/bin/env node
// AskFirst MCP server (stdio, JSON-RPC 2.0, MCP protocol 2024-11-05).
// Tools: propose_action, check_tool, dry_run, get_receipt, list_receipts.
// Any MCP-capable agent can sit behind this gate. Consent in this transport:
// propose_action returns needs_consent with the card; the host's human taps
// approve/reject in the consent UI and calls propose_action again with the
// consent token. Timeout means refuse: an unanswered escalation never executes.
import { createInterface } from "node:readline";
import { AskFirstGate } from "./gate.js";
import { checkTool } from "./wellknown.js";
import { dryRun } from "./sandcovery.js";

const pendingConsents = new Map(); // token -> {action, card, expiresAt}

const gate = new AskFirstGate({
  checkTool: (tool) => checkTool(tool),
  dryRun: (command) => dryRun(command),
  approver: async (card, action) => {
    // In MCP transport the human answers out-of-band via the consent UI.
    // We park the escalation and report it; nothing executes on timeout.
    const token = `consent_${gate.chain.receipts.length + 1}_${Date.now()}`;
    pendingConsents.set(token, { action, card, expiresAt: Date.now() + gate.policy.consentTtlMs });
    return { decision: "timeout", approver: null, consentToken: token };
  },
});

const TOOLS = [
  {
    name: "propose_action",
    description: "Propose an action (read/write/spend/execute) to the AskFirst gate. Returns allowed, needs_consent (with a plain-language consent card), or refused, plus a signed receipt. Deterministic policy decides; the agent only proposes.",
    inputSchema: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["read", "write", "spend", "execute"] },
        summary: { type: "string" },
        reason: { type: "string" },
        amountUsd: { type: "number" },
        recipient: { type: "string" },
        command: { type: "string" },
        tool: { type: "string", description: "Tool handle to check against Wellknown before acting" },
        source: { type: "object", description: "Source document fields to cross-check: expectedRecipient, expectedAmountUsd, docHash" },
        consentToken: { type: "string", description: "Single-use consent token from a prior needs_consent response" },
      },
      required: ["type", "summary"],
    },
  },
  {
    name: "check_tool",
    description: "Ask Wellknown for a tool's declared-vs-observed record and get the gate's trust verdict (verified, unverified, or lying).",
    inputSchema: { type: "object", properties: { tool: { type: "string" } }, required: ["tool"] },
  },
  {
    name: "dry_run",
    description: "Run a command in a Sandcovery sandbox and return exit code, output digest and any escape signal. Required before execute-class consent.",
    inputSchema: { type: "object", properties: { command: { type: "string" } }, required: ["command"] },
  },
  {
    name: "get_receipt",
    description: "Fetch one signed receipt by id, with its verification result.",
    inputSchema: { type: "object", properties: { receipt_id: { type: "number" } }, required: ["receipt_id"] },
  },
  {
    name: "list_receipts",
    description: "List the signed receipt log, optionally filtered by decision.",
    inputSchema: { type: "object", properties: { decision: { type: "string", enum: ["allowed", "refused"] } } },
  },
];

async function callTool(name, args = {}) {
  if (name === "propose_action") {
    const { consentToken, ...action } = args;
    const res = await gate.propose(action, { agentId: "mcp-agent", consentToken: consentToken ?? null });
    return {
      decision: res.decision,
      executed: res.executed,
      rule: res.policy.rule,
      reason: res.policy.reason,
      consentCard: res.card,
      receiptId: res.receipt.id,
      receiptHash: res.receipt.hash,
    };
  }
  if (name === "check_tool") return checkTool(args.tool);
  if (name === "dry_run") return dryRun(args.command);
  if (name === "get_receipt") {
    const receipt = gate.chain.get(args.receipt_id);
    return receipt ? { receipt, verification: gate.chain.verify(receipt) } : { error: "receipt not found" };
  }
  if (name === "list_receipts") return { receipts: gate.chain.list({ decision: args.decision }), chain: gate.chain.verifyChain() };
  throw new Error(`unknown tool: ${name}`);
}

function send(msg) { process.stdout.write(`${JSON.stringify(msg)}\n`); }

const rl = createInterface({ input: process.stdin });
rl.on("line", async (line) => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  const { id, method, params } = msg;
  try {
    if (method === "initialize") {
      send({ jsonrpc: "2.0", id, result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "askfirst", version: "1.0.0" } } });
    } else if (method === "notifications/initialized" || method === "ping") {
      if (id !== undefined) send({ jsonrpc: "2.0", id, result: {} });
    } else if (method === "tools/list") {
      send({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
    } else if (method === "tools/call") {
      const result = await callTool(params.name, params.arguments ?? {});
      send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] } });
    } else if (id !== undefined) {
      send({ jsonrpc: "2.0", id, error: { code: -32601, message: `method not found: ${method}` } });
    }
  } catch (err) {
    if (id !== undefined) send({ jsonrpc: "2.0", id, error: { code: -32000, message: err.message } });
  }
});
