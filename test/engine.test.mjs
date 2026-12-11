import test from "node:test";
import assert from "node:assert/strict";
import {
  newCompany, edit, approve, reject, release, setCap, verifyLog, ledger, generatePlan, parseBrief
} from "../src/engine.mjs";

const BRIEF = "A bookkeeping service for small bakeries in Accra that turns paper receipts into monthly reports.";

async function fresh(cap = 50) {
  return newCompany(BRIEF, cap);
}

const clone = (log) => JSON.parse(JSON.stringify(log));

test("a fresh plan is gated and its chain verifies", async () => {
  const co = await fresh();
  assert.equal(co.plan.gated, 8);
  assert.ok(co.plan.tasks.length >= 16);
  const v = await verifyLog(co.log);
  assert.deepEqual(v, { ok: true, length: co.log.length });
});

test("editing a detail breaks the chain at that entry", async () => {
  const co = await fresh();
  co.log[1].detail += " (edited)";
  assert.deepEqual(await verifyLog(co.log), { ok: false, brokenAt: 2 });
});

test("editing a hash breaks the chain at that entry", async () => {
  const co = await fresh();
  const before = co.log[2].hash;
  co.log[2].hash = (before[0] === "a" ? "b" : "a") + before.slice(1);
  assert.deepEqual(await verifyLog(co.log), { ok: false, brokenAt: 3 });
});

test("deleting an entry is reported one past the hole", async () => {
  const co = await fresh();
  co.log.splice(3, 1);
  assert.deepEqual(await verifyLog(co.log), { ok: false, brokenAt: 5 });
});

test("changing an actor breaks the chain at that entry", async () => {
  const co = await fresh();
  co.log[co.log.length - 1].actor = "someone-else";
  assert.deepEqual(await verifyLog(co.log), { ok: false, brokenAt: co.log.length });
});

test("an approval over the cap is refused and the refusal is logged", async () => {
  const co = await fresh(50);
  const t = co.plan.tasks.find((x) => /domain/i.test(x.title));
  await edit(co, t.id, "cost", 80);
  const r = await approve(co, t.id);
  assert.equal(r.ok, false);
  assert.equal(r.why, "Over budget by $30. Raise the cap first (logged).");
  const last = co.log[co.log.length - 1];
  assert.equal(last.action, "approve.blocked");
  assert.equal(last.target, t.id);
  assert.equal(t.status, "pending");
  assert.equal((await verifyLog(co.log)).ok, true);
});

test("an approval inside the cap reserves the spend", async () => {
  const co = await fresh(50);
  const t = co.plan.tasks.find((x) => /domain/i.test(x.title));
  const r = await approve(co, t.id, "worth a try");
  assert.equal(r.ok, true);
  assert.equal(t.status, "approved");
  assert.equal(t.reserved, t.cost);
  assert.equal(ledger(co).reserved, t.cost);
});

test("the cap cannot be set below what is already committed", async () => {
  const co = await fresh(50);
  const t = co.plan.tasks.find((x) => /domain/i.test(x.title));
  await approve(co, t.id);
  const r = await setCap(co, 1);
  assert.equal(r.ok, false);
  assert.match(r.why, /below what is already committed/);
});

test("a release above the approved amount is refused", async () => {
  const co = await fresh(50);
  const t = co.plan.tasks.find((x) => /domain/i.test(x.title));
  await approve(co, t.id);
  const r = await release(co, t.id, t.reserved + 5);
  assert.equal(r.ok, false);
  assert.match(r.why, /above the approved/);
  assert.equal(co.log[co.log.length - 1].action, "release.blocked");
});

test("a rejected task cannot be released", async () => {
  const co = await fresh(50);
  const t = co.plan.tasks.find((x) => /domain/i.test(x.title));
  await reject(co, t.id);
  const r = await release(co, t.id, 0);
  assert.equal(r.ok, false);
  assert.equal(r.why, "Not approved.");
});

test("the same brief produces the same plan shape", async () => {
  const a = generatePlan(parseBrief(BRIEF));
  const b = generatePlan(parseBrief(BRIEF));
  assert.equal(a.tasks.length, b.tasks.length);
  assert.deepEqual(a.tasks.map((t) => t.id), b.tasks.map((t) => t.id));
  assert.equal(a.gated, b.gated);
});
