import test from "node:test";
import assert from "node:assert/strict";
import { writeFile, mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { handleTool } from "../src/tools.mjs";
import { memoryStore } from "../src/store-memory.mjs";
import { verifyBundle } from "../verifier/verify.mjs";

const run = promisify(execFile);
const clone = (x) => JSON.parse(JSON.stringify(x));

const BRIEF = "A bookkeeping service for small bakeries in Accra that turns paper receipts into monthly reports.";

async function realBundle() {
  const store = memoryStore();
  const created = await handleTool("plan.create", { brief: BRIEF, cap: 50 }, store);
  const { companyId } = created;
  const list = await handleTool("gate.list", { companyId }, store);
  const spend = list.pending.find((t) => t.risk === "spend");
  const approved = await handleTool("gate.approve", { companyId, taskId: spend.taskId, executor: "mailer" }, store);
  assert.equal(approved.ok, true);
  await handleTool("gate.redeem", {
    companyId,
    tokenId: approved.release.tokenId,
    nonce: approved.release.nonce,
    amountRequested: approved.release.amount,
    executor: "mailer"
  }, store);
  const { bundle } = await handleTool("audit.export", { companyId }, store);
  return bundle;
}

test("a clean bundle verifies, an edited entry fails at that entry, a removed entry fails at the next", async () => {
  const bundle = await realBundle();
  assert.deepEqual(await verifyBundle(bundle), { ok: true, length: bundle.log.length });

  const edited = clone(bundle);
  edited.log[1].detail += " (edited)";
  assert.deepEqual(await verifyBundle(edited), {
    ok: false, seq: 2, why: "Entry 2 does not match its own hash. Its fields were changed after it was written."
  });

  const removed = clone(bundle);
  removed.log.splice(3, 1);
  const r = await verifyBundle(removed);
  assert.equal(r.ok, false);
  assert.equal(r.seq, 5);
  assert.match(r.why, /out of order/);
});

test("a changed token amount breaks the chain, because token fields are inside the hash", async () => {
  const bundle = await realBundle();
  const issued = bundle.log.find((e) => e.action === "token.issued");
  assert.ok(issued, "the bundle should carry a token.issued entry");
  issued.detail = issued.detail.replace(/amount=\d+/, "amount=1");
  const r = await verifyBundle(bundle);
  assert.equal(r.ok, false);
  assert.equal(r.seq, issued.seq);
});

test("the verifier runs as a standalone command on a bundle file", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gh-verify-"));
  const clean = join(dir, "clean.json");
  const bad = join(dir, "bad.json");

  const bundle = await realBundle();
  await writeFile(clean, JSON.stringify(bundle));

  const tampered = clone(bundle);
  tampered.log[2].actor = "someone-else";
  await writeFile(bad, JSON.stringify(tampered));

  const okRun = await run("node", ["verifier/verify.mjs", clean]);
  assert.match(okRun.stdout, /CHAIN INTACT/);

  await assert.rejects(
    () => run("node", ["verifier/verify.mjs", bad]),
    (e) => { assert.match(e.stdout, /CHAIN BROKEN at entry 3/); return true; }
  );
});

test("the verifier shares no code with the server", async () => {
  const src = await readFile(new URL("../verifier/verify.mjs", import.meta.url), "utf8");
  assert.equal(/from\s+["'][^"']*src\//.test(src), false, "verifier must not import from src/");
  assert.equal(/from\s+["']\.\.\//.test(src), false, "verifier must not import from the repo at all");
});
