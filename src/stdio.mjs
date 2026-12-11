#!/usr/bin/env node
/* stdio transport: one JSON-RPC message per line in, one per line out.
   All protocol work lives in wire.mjs, so this file is only framing. */

import { createInterface } from "node:readline";
import { handleMessage } from "./wire.mjs";
import { fileStore } from "./store-file.mjs";

const storePath = process.env.GATEHOUSE_STORE || "./gatehouse-store.json";
const ctx = { store: fileStore(storePath) };

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });

let pending = Promise.resolve();
rl.on("line", (line) => {
  pending = pending.then(() => handle(line)).catch((e) => {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32603, message: String(e?.message || e) } }) + "\n");
  });
});

async function handle(line) {
  const text = line.trim();
  if (!text) return;
  let msg;
  try {
    msg = JSON.parse(text);
  } catch {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }) + "\n");
    return;
  }
  const batch = Array.isArray(msg) ? msg : [msg];
  const out = [];
  for (const m of batch) {
    const res = await handleMessage(m, ctx);
    if (res) out.push(res);
  }
  if (out.length) process.stdout.write(JSON.stringify(Array.isArray(msg) ? out : out[0]) + "\n");
}

rl.on("close", () => { pending.then(() => process.exit(0)); });
