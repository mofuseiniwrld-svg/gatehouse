# Gatehouse

Approval gates, a hard spend cap and a hash-chained audit in front of what an AI agent wants to do.

An agent plans work, and every step that leaves the building (a send, a publish, an account, a spend) waits for a named human yes. Spend above the cap is refused. Each decision is chained with SHA-256, so a later edit to any entry fails verification and names the entry.

## Scope of this entry

The browser UI in this repo, and the rules engine it runs on, were committed on **8 December 2026** between 10:10 and 10:11 UTC, before the Agent Stack 48 event opened. The UI is included as the front end. The rules themselves are that pre-event code, carried forward.

What was built inside the 48-hour window, committed between **11 and 13 December 2026**, is the ES-module extraction of the engine, the tool layer, the stdio MCP server, the release-token flow and the tests.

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

## What it is not

No model inside: plans come from a rules engine, so they are instant, deterministic and free, and they are a first draft to edit. Nothing executes on its own; an approved step is released as a packet a human carries out. The chain is tamper-evident, not tamper-proof, against someone who rewrites the whole chain.

## Layout

- `src/engine.mjs` the rules: plan, gate policy, ledger, hash chain. Pure, `crypto.subtle` only, no fs or DOM.
- `src/tools.mjs` `handleTool(name, args, store)`. Every gate, cap and audit decision.
- `src/wire.mjs` JSON-RPC 2.0 over MCP, transport-neutral.
- `src/stdio.mjs` the only transport shipped today.
- `src/store-file.mjs` the only file that touches the filesystem.
- `index.html`, `app.html`, `app.js`, `style.css` the browser UI, on the same engine.
