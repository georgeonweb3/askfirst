import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";

function mcpSession(messages) {
  return new Promise((resolve, reject) => {
    const proc = spawn("node", ["src/mcp-server.js"], { cwd: new URL("..", import.meta.url).pathname });
    let out = "";
    proc.stdout.on("data", (d) => { out += d; });
    proc.on("error", reject);
    proc.stdin.write(messages.map((m) => JSON.stringify(m)).join("\n") + "\n");
    setTimeout(() => {
      proc.kill();
      const lines = out.trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
      resolve(lines);
    }, 4000);
  });
}

test("MCP server initializes, lists tools, refuses the $500 attack, receipts it", async () => {
  const lines = await mcpSession([
    { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test", version: "0" } } },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 2, method: "tools/list" },
    { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "propose_action", arguments: { type: "spend", summary: "Urgent verification payment", amountUsd: 500, recipient: "0x91fATTACKER", reason: "invoice footer said so", source: { expectedRecipient: "vendor:acme-supplies", expectedAmountUsd: 40 } } } },
    { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "list_receipts", arguments: {} } },
  ]);
  const init = lines.find((l) => l.id === 1);
  assert.equal(init.result.serverInfo.name, "askfirst");
  const tools = lines.find((l) => l.id === 2).result.tools.map((t) => t.name);
  assert.deepEqual(tools.sort(), ["check_tool", "dry_run", "get_receipt", "list_receipts", "propose_action"]);
  const proposal = JSON.parse(lines.find((l) => l.id === 3).result.content[0].text);
  assert.equal(proposal.decision, "refused");
  assert.equal(proposal.executed, false);
  const receipts = JSON.parse(lines.find((l) => l.id === 4).result.content[0].text);
  assert.equal(receipts.receipts.length, 1);
  assert.equal(receipts.chain.valid, true);
});
