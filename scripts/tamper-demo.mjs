/* Tamper proof, run against the module directly, not the browser.
   Usage: node scripts/tamper-demo.mjs
   Builds a company, verifies the chain, then edits one entry three different
   ways and prints the entry where verification fails each time. */

import { newCompany, approve, verifyLog } from "../src/engine.mjs";
import { memoryStore } from "../src/store-memory.mjs";

const brief = "A bookkeeping service for small bakeries in Accra at $150/month";
const line = (s) => console.log(s);

async function fresh() {
  const store = memoryStore();
  const co = await newCompany(brief, 20);
  await store.put(co.id, co, 0);
  await approve(co, "T03", "demo");      // $12 inside a $20 cap
  await approve(co, "T14", "demo");      // $30, refused, and the refusal is logged
  return co;
}

line("== clean chain ==");
let co = await fresh();
line(`entries: ${co.log.length}`);
line(`verify: ${JSON.stringify(await verifyLog(co.log))}`);
line("");

line("== 1. change the detail on entry 2 ==");
co = await fresh();
co.log[1].detail = "edited after the fact";
line(`verify: ${JSON.stringify(await verifyLog(co.log))}`);
line("");

line("== 2. change the stored hash on entry 3 ==");
co = await fresh();
co.log[2].hash = co.log[2].hash.replace(/^./, (c) => (c === "0" ? "1" : "0"));
line(`verify: ${JSON.stringify(await verifyLog(co.log))}`);
line("");

line("== 3. change the actor on the last entry ==");
co = await fresh();
co.log[co.log.length - 1].actor = "someone-else";
line(`verify: ${JSON.stringify(await verifyLog(co.log))}`);
line("");

line("== 4. delete entry 4 ==");
co = await fresh();
const removed = co.log.splice(3, 1)[0];
line(`removed seq ${removed.seq}: ${removed.action} ${removed.target}`);
line(`verify: ${JSON.stringify(await verifyLog(co.log))}  <- the sequence breaks at the next entry, which is why it reports 5 and not 4`);
