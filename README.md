# Gatehouse

Approval gates, a hard spend cap and a hash-chained audit in front of what an AI agent wants to do.

An agent plans work, and every step that leaves the building (a send, a publish, an account, a spend) waits for a named human yes. Spend above the cap is refused. Each decision is chained with SHA-256, so a later edit to any entry fails verification and names the entry.

## Scope of this entry

The browser UI in this repo, and the rules engine it runs on, were committed on **8 December 2026** between 10:10 and 10:11 UTC, before the Agent Stack 48 event opened. The UI is included as the front end. The rules themselves are that pre-event code, carried forward.

What was built inside the 48-hour window, committed between **11 and 13 December 2026**, is the ES-module extraction of the engine, the tool layer, the stdio MCP server, the release-token flow, the tests, the hosted Streamable HTTP endpoint, and the rewiring of the page onto that one module so the browser and the agent path cannot drift apart.

Nothing above is a claim about the rules engine being new. It is the pre-event rules engine, extracted and made callable by an agent. That is the honest scope of this entry.

## Run it

```bash
npm test                      # node --test, no dependencies
node src/stdio.mjs            # MCP over stdio; store defaults to ./gatehouse-store.json
```

Wire it into an MCP client:

```json
{ "mcpServers": { "gatehouse": { "command": "node", "args": ["src/stdio.mjs"] } } }
```

## Tools

| tool | what it does |
|---|---|
| `plan.create` | one sentence in, a 7-day plan out with its risky steps gated |
| `gate.list` | what is waiting for a decision |
| `gate.approve` | approve one step; refused above the cap; returns a release descriptor bound to company, task, amount, executor and expiry |
| `gate.reject` | reject one step |
| `budget.set` | set the cap; refused below what is already committed |
| `audit.verify` | walk the chain, return the first entry that does not match |
| `audit.export` | export a bundle a verifier can check offline, without trusting this server |
| `gate.redeem` | executor entry point; single use by token id, amount bound to the token, executor bound, expiry enforced |

Every refusal is written to the chain and fails closed.

## Use the hosted endpoint (nothing to install)

```json
{ "mcpServers": { "gatehouse": { "url": "https://gatehouse-mcp.pages.dev/mcp" } } }
```

`POST https://gatehouse-mcp.pages.dev/mcp` speaks MCP 2025-06-18 over Streamable HTTP, the same wire layer and the same engine the stdio server runs. `GET /health` returns the build, the protocol, the tool list and the store. The live page at https://gatehouse-mcp.pages.dev/ has an **Agent access** tab with that config and a **Run parity check** button: it runs one brief through the page's engine and through this endpoint, then diffs the task count, the gate decisions, the refusal sentence, the ledger and the audit action sequence. It reports the one intended difference rather than hiding it: approving over MCP also issues a single-use release token bound to an executor, so the agent's chain carries one extra entry.

## Where the hosted store is weaker than it looks

The hosted store is Cloudflare KV with a version check, not a true compare-and-set. KV is eventually consistent across regions, so two writers in different regions in the same second can both pass the check and the later write wins. Inside one region, which is where this demo runs, it holds, and the tests cover the single-process contract. A production deployment swaps `src/store-kv.mjs` for D1 with `UPDATE ... WHERE version = ?` inside a transaction; nothing above that file changes. This is a deliberate, stated limit, not an oversight.

## What it is not

No model inside: plans come from a rules engine, so they are instant, deterministic and free, and they are a first draft to edit. Nothing executes on its own; an approved step is released as a packet a human carries out. The chain is tamper-evident, not tamper-proof, against someone who rewrites the whole chain.

## Layout

- `src/engine.mjs` the rules: plan, gate policy, ledger, hash chain. Pure, `crypto.subtle` only, no fs or DOM.
- `src/tools.mjs` `handleTool(name, args, store)`. Every gate, cap and audit decision.
- `src/wire.mjs` JSON-RPC 2.0 over MCP, transport-neutral.
- `src/stdio.mjs` stdio transport: one JSON-RPC message per line.
- `_worker.js` the hosted transport: `POST /mcp` over Streamable HTTP, plus `/health` and static files. Deployed on Cloudflare Pages.
- `src/store-kv.mjs` the hosted store, over Cloudflare KV.
- `src/store-file.mjs` the only file that touches the filesystem.
- `index.html`, `app.html`, `app.js`, `style.css` the browser UI, on the same engine.
