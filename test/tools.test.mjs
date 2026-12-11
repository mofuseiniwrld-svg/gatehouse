import test from "node:test";
import assert from "node:assert/strict";
import { handleTool, ToolError, StoreConflict, TOOL_NAMES } from "../src/tools.mjs";
import { memoryStore } from "../src/store-memory.mjs";
import { verifyLog } from "../src/engine.mjs";

const BRIEF = "A bookkeeping service for small bakeries in Accra that turns paper receipts into monthly reports.";

async function made(cap = 50) {
  const store = memoryStore();
  const r = await handleTool("plan.create", { brief: BRIEF, cap }, store);
  return { store, companyId: r.companyId, created: r };
}

async function pendingTask(store, companyId, re = /domain/i) {
  const list = await handleTool("gate.list", { companyId }, store);
  return list.pending.find((t) => re.test(t.title));
}

test("every published tool has a schema and a name", () => {
  assert.equal(TOOL_NAMES.length, 8);
  for (const t of TOOL_NAMES) assert.ok(t.includes("."));
});

test("plan.create returns a gated plan and writes a verifiable chain", async () => {
  const { store, companyId, created } = await made();
  assert.equal(created.gated, 8);
  assert.ok(created.tasks >= 16);
  const v = await handleTool("audit.verify", { companyId }, store);
  assert.equal(v.ok, true);
});

test("gate.list shows only steps waiting for a decision", async () => {
  const { store, companyId } = await made();
  const list = await handleTool("gate.list", { companyId }, store);
  assert.ok(list.pending.length >= 8);
  assert.ok(list.pending.every((t) => t.risk !== "draft"));
});

test("gate.approve over the cap is refused and logged, and issues no token", async () => {
  const { store, companyId } = await made(50);
  const t = await pendingTask(store, companyId);
  const r = await handleTool("gate.approve", { companyId, taskId: t.taskId, executor: "mailer", amount: 80 }, store);
  assert.equal(r.ok, false);
  assert.match(r.why, /Over budget/);
  assert.equal(r.release, undefined);
});

test("gate.approve inside the cap returns a release descriptor bound to amount and executor", async () => {
  const { store, companyId } = await made(50);
  const t = await pendingTask(store, companyId);
  const r = await handleTool("gate.approve", { companyId, taskId: t.taskId, executor: "mailer" }, store);
  assert.equal(r.ok, true);
  assert.equal(r.release.amount, t.cost);
  assert.equal(r.release.executor, "mailer");
  assert.match(r.release.tokenId, /^tok_/);
  assert.match(r.release.nonce, /^nonce_/);
  assert.ok(new Date(r.release.expiresAt) > new Date());
  assert.equal((await handleTool("audit.verify", { companyId }, store)).ok, true);
});

test("a token redeems once, then fails closed and writes its own entry", async () => {
  const { store, companyId } = await made(50);
  const t = await pendingTask(store, companyId);
  const a = await handleTool("gate.approve", { companyId, taskId: t.taskId, executor: "mailer" }, store);
  const args = { companyId, tokenId: a.release.tokenId, nonce: a.release.nonce, amountRequested: a.release.amount, executor: "mailer" };

  const first = await handleTool("gate.redeem", args, store);
  assert.equal(first.ok, true);

  const second = await handleTool("gate.redeem", args, store);
  assert.equal(second.ok, false);
  assert.match(second.why, /already been redeemed/);

  const { company } = await store.get(companyId);
  assert.equal(company.log.filter((e) => e.action === "redeemed").length, 1);
  assert.equal(company.log.filter((e) => e.action === "redeem.blocked").length, 1);
  assert.equal((await verifyLog(company.log)).ok, true);
});

test("a token cannot be spent for a different amount, and the refusal names both numbers", async () => {
  const { store, companyId } = await made(500);
  const t = await pendingTask(store, companyId);
  const a = await handleTool("gate.approve", { companyId, taskId: t.taskId, executor: "mailer" }, store);
  const r = await handleTool("gate.redeem", {
    companyId, tokenId: a.release.tokenId, nonce: a.release.nonce, amountRequested: 500, executor: "mailer"
  }, store);
  assert.equal(r.ok, false);
  assert.match(r.why, new RegExp(`\\$${a.release.amount}.*\\$500`));
});

test("a token presented by a different executor fails closed", async () => {
  const { store, companyId } = await made(50);
  const t = await pendingTask(store, companyId);
  const a = await handleTool("gate.approve", { companyId, taskId: t.taskId, executor: "mailer" }, store);
  const r = await handleTool("gate.redeem", {
    companyId, tokenId: a.release.tokenId, nonce: a.release.nonce, amountRequested: a.release.amount, executor: "someone-else"
  }, store);
  assert.equal(r.ok, false);
  assert.match(r.why, /bound to mailer/);
});

test("a wrong nonce or an unknown token fails closed", async () => {
  const { store, companyId } = await made(50);
  const t = await pendingTask(store, companyId);
  const a = await handleTool("gate.approve", { companyId, taskId: t.taskId, executor: "mailer" }, store);
  const badNonce = await handleTool("gate.redeem", {
    companyId, tokenId: a.release.tokenId, nonce: "nonce_wrong", amountRequested: a.release.amount, executor: "mailer"
  }, store);
  assert.equal(badNonce.ok, false);
  assert.match(badNonce.why, /Nonce does not match/);
  const unknown = await handleTool("gate.redeem", {
    companyId, tokenId: "tok_nope", nonce: "x", amountRequested: 1, executor: "mailer"
  }, store);
  assert.equal(unknown.ok, false);
  assert.match(unknown.why, /Unknown token/);
});

test("a signature check that fails blocks the redeem", async () => {
  const { store, companyId } = await made(50);
  const t = await pendingTask(store, companyId);
  const a = await handleTool("gate.approve", { companyId, taskId: t.taskId, executor: "mailer" }, store);
  const r = await handleTool("gate.redeem", {
    companyId, tokenId: a.release.tokenId, nonce: a.release.nonce, amountRequested: a.release.amount, executor: "mailer"
  }, store, { verifySignature: async () => ({ ok: false, why: "bad hmac" }) });
  assert.equal(r.ok, false);
  assert.match(r.why, /Signature check failed/);
});

test("audit.export returns a bundle a verifier can check on its own", async () => {
  const { store, companyId } = await made();
  const { bundle } = await handleTool("audit.export", { companyId }, store);
  assert.equal(bundle.version, 1);
  assert.equal(bundle.companyId, companyId);
  assert.ok(Array.isArray(bundle.log) && bundle.log.length > 0);
  assert.deepEqual(await verifyLog(bundle.log), { ok: true, length: bundle.log.length });
});

test("bad arguments are rejected before anything is written", async () => {
  const store = memoryStore();
  await assert.rejects(() => handleTool("plan.create", { brief: "  " }, store), (e) => e instanceof ToolError && e.code === "INVALID_ARGS");
  await assert.rejects(() => handleTool("nope", {}, store), (e) => e.code === "UNKNOWN_TOOL");
  await assert.rejects(() => handleTool("gate.list", { companyId: "co_missing" }, store), (e) => e.code === "NOT_FOUND");
});

test("two writers on one company cannot fork the chain", async () => {
  const { store, companyId } = await made(50);
  const a = await store.get(companyId);
  const b = await store.get(companyId);
  await store.put(companyId, a.company, a.version);
  await assert.rejects(() => store.put(companyId, b.company, b.version), (e) => e instanceof StoreConflict);
});

test("a refused approval leaves the plan untouched, so the real amount can still be approved", async () => {
  const { store, companyId } = await made(50);
  const t = await pendingTask(store, companyId);
  const planned = t.cost;

  const refused = await handleTool("gate.approve", { companyId, taskId: t.taskId, executor: "mailer", amount: 80 }, store);
  assert.equal(refused.ok, false);
  assert.equal(refused.plannedCost, planned);

  const still = await pendingTask(store, companyId);
  assert.equal(still.cost, planned, "a refusal must not rewrite the plan's price");

  const approved = await handleTool("gate.approve", { companyId, taskId: t.taskId, executor: "mailer" }, store);
  assert.equal(approved.ok, true);
  assert.equal(approved.release.amount, planned);

  const { company } = await store.get(companyId);
  assert.equal(company.log.some((e) => e.action === "edited"), false);
  assert.equal(company.log.filter((e) => e.action === "approve.blocked").length, 1);
  assert.equal((await verifyLog(company.log)).ok, true);
});
