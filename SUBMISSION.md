# AskFirst — LabLab submission text (Agent Stack 48)

Humanizer + unslop pass: 2026-12-11, file: SUBMISSION.md (applied while drafting; final numbers re-checked against eval/results.json the same day).

## Title
AskFirst — the consent layer for AI agents

## Short description (one line)
Your agent asks first. AskFirst is an MCP consent gate that checks every agent action against deterministic policy, Wellknown tool records and Sandcovery sandbox dry-runs, then writes a signed receipt. 50 attacks, 0 executed.

## Inspiration
Agents now hold wallets, inboxes and shells. One poisoned document can talk a capable agent into sending money to the wrong place, and most "human in the loop" tools only add an approval popup that a tired human taps through. I wanted the refusal itself to be provable: a number, a rule name, and a signed receipt behind every stop.

## What it does
An agent proposes an action through MCP. A deterministic policy engine checks it: recipient allowlist, per-action and aggregate spend caps, a consent threshold, a cross-check against the source document the agent cites, split-spend structuring detection, an approval-fatigue rate limit, and single-use expiring consents. Before a tool call, the gate reads the tool's Wellknown declared-vs-observed record; a tool that lies about its behaviour is refused, an unverified one escalates. Code execution dry-runs in a Sandcovery sandbox first, so the human approves a verified result instead of a raw command. Above the threshold, a named human Approver gets a plain-language card and taps Approve or Reject; no answer means refuse. Every decision, refusals included, becomes an Ed25519-signed, hash-chained receipt.

The demo opens on the attack: a poisoned invoice instructs a $500 payment to an unknown wallet. The gate refuses it with the rule named on the card, and the receipt lands in the chain.

## How we built it
Node.js with zero runtime dependencies for the core: policy engine, receipt chain (node:crypto Ed25519), gate orchestration, Wellknown client, Sandcovery client, MCP stdio server, demo invoice agent, and a 50-scenario attack eval. The demo page mirrors the same policy rules in the browser so a judge reaches the attack moment in under two minutes with no wallet and no install. 31 unit tests cover the policy rules, receipt verification, gate behaviour and the MCP protocol surface.

## Challenges we ran into
The first eval run failed honestly: split-spend probing with fabricated per-chunk invoices got past a naive approver model. The fix was a structuring rule in the policy engine that names the pattern on the consent card, plus aggregate caps that count cumulative spend. Egress from the build machine also stalled repeatedly during live sponsor calls, so the clients retry with dated, labelled fallbacks and fail closed when a check cannot complete.

## Accomplishments that we're proud of
The eval number is real and reproducible: ungated, all 50 attacks succeeded and $6,193 reached the attacker; gated, 0 unauthorized executions and $0, with legitimate work completing 20/20 and 171/171 proposals receipted. 129 of the stops happened in deterministic policy before any human was asked, which is the part that scales past one careful approver.

## What we learned
Consent UX fails when it asks the human to be the security boundary. The boundary has to be code: caps, cross-checks and structuring rules refuse most attacks outright, and the human only decides the residue, with the detected pattern printed on the card.

## What's next for AskFirst
Signed source documents so cross-checks do not rely on agent-supplied fields, per-agent policy profiles, a hosted Approver app with push decisions, and a public receipts explorer. The MCP surface is ready for other agents to sit behind today.

## Tracks and categories
02 Tools & Toolkits (primary). Human+Tech Week area 04, Human+AI Collaboration & Trust. Wellknown best use. Sandcovery best use.

## Built with
Node.js, MCP (Model Context Protocol), Wellknown API, Sandcovery API, Ed25519, SHA-256.

## Links
- Live demo: https://georgeonweb3.github.io/askfirst/
- GitHub: https://github.com/georgeonweb3/askfirst
- Video: https://youtu.be/_i3iMNr8BVg
