#!/usr/bin/env node
/* Offline verifier for a Gatehouse audit bundle.
   Imports nothing from this repo. Give it a bundle file and it recomputes the
   hash chain and prints the first entry that does not match, or says the chain
   is intact. No network, no server.

   The hash format is the one the engine writes, repeated here on purpose:
     sha256(prev + "|" + seq + "|" + ts + "|" + actor + "|" + action + "|" + target + "|" + detail)
   If this file and the engine ever disagree, the chain will not verify, which is
   the failure you want to see rather than a silent pass. */

import { readFile } from "node:fs/promises";

async function sha256(str) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function verifyBundle(bundle) {
  const log = bundle?.log;
  if (!Array.isArray(log)) return { ok: false, why: "Bundle has no log array." };
  let prev = "GENESIS";
  for (let i = 0; i < log.length; i++) {
    const e = log[i];
    const h = await sha256(prev + "|" + e.seq + "|" + e.ts + "|" + e.actor + "|" + e.action + "|" + e.target + "|" + e.detail);
    if (e.seq !== i + 1) return { ok: false, seq: e.seq, why: `Entry ${e.seq} is out of order: expected seq ${i + 1}. An entry was removed or reordered.` };
    if (e.prev !== prev) return { ok: false, seq: e.seq, why: `Entry ${e.seq} does not link to the entry before it.` };
    if (e.hash !== h) return { ok: false, seq: e.seq, why: `Entry ${e.seq} does not match its own hash. Its fields were changed after it was written.` };
    prev = e.hash;
  }
  return { ok: true, length: log.length };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const path = process.argv[2];
  if (!path) {
    console.error("usage: node verifier/verify.mjs <bundle.json>");
    process.exit(2);
  }
  const bundle = JSON.parse(await readFile(path, "utf8"));
  const r = await verifyBundle(bundle);
  if (r.ok) {
    console.log(`CHAIN INTACT - ${r.length} entries, bundle exported ${bundle.exportedAt || "unknown"}.`);
    process.exit(0);
  }
  console.log(`CHAIN BROKEN at entry ${r.seq}: ${r.why}`);
  process.exit(1);
}
