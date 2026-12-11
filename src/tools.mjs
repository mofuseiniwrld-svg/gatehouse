/* Gatehouse tool layer.
   handleTool(name, args, store) is the only entry point an agent needs. Every
   gate, cap and audit decision is made here, on top of the pure engine, so the
   stdio server, a future Streamable HTTP endpoint and the browser all share one
   code path.

   store contract (both methods async):
     get(companyId)                    -> { version, company } | null
     put(companyId, company, version)  -> newVersion, or throw StoreConflict
   A put whose version does not match what was read must throw StoreConflict so
   two writers can never fork the chain. */

import {
  newCompany, approve, reject, setCap, edit, verifyLog, ledger, appendLog
} from "./engine.mjs";

export class ToolError extends Error {
  constructor(code, message) { super(message); this.name = "ToolError"; this.code = code; }
}
export class StoreConflict extends Error {
  constructor(message = "Concurrent write. Reload and retry.") { super(message); this.name = "StoreConflict"; this.code = "CONFLICT"; }
}

const TOKEN_TTL_MS = 15 * 60 * 1000;

const str = (v) => typeof v === "string" && v.trim() !== "";
const num = (v) => typeof v === "number" && Number.isFinite(v);

function need(args, key, check, type) {
  if (!check(args[key])) throw new ToolError("INVALID_ARGS", `"${key}" must be a ${type}.`);
  return args[key];
}

/* --- tool schemas: the same list the MCP server publishes --- */
export const TOOLS = [
  {
    name: "plan.create",
    description: "Turn one sentence into a 7-day plan with its risky steps gated. Draft work runs; sends, publishes, accounts and spend wait for approval.",
    inputSchema: { type: "object", properties: { brief: { type: "string" }, cap: { type: "number", minimum: 0 } }, required: ["brief"] }
  },
  {
    name: "gate.list",
    description: "List the steps waiting for a human decision, with their cost and risk class.",
    inputSchema: { type: "object", properties: { companyId: { type: "string" } }, required: ["companyId"] }
  },
  {
    name: "gate.approve",
    description: "Approve one gated step. Refused above the spend cap. On success returns a release descriptor bound to company, task, amount, executor and expiry; that descriptor is what an executor turns into a single-use token.",
    inputSchema: {
      type: "object",
      properties: { companyId: { type: "string" }, taskId: { type: "string" }, note: { type: "string" }, executor: { type: "string" }, amount: { type: "number" } },
      required: ["companyId", "taskId", "executor"]
    }
  },
  {
    name: "gate.reject",
    description: "Reject one gated step. Nothing is released.",
    inputSchema: { type: "object", properties: { companyId: { type: "string" }, taskId: { type: "string" }, note: { type: "string" } }, required: ["companyId", "taskId"] }
  },
  {
    name: "budget.set",
    description: "Set the spend cap. Refused below what is already committed.",
    inputSchema: { type: "object", properties: { companyId: { type: "string" }, cap: { type: "number", minimum: 0 } }, required: ["companyId", "cap"] }
  },
  {
    name: "audit.verify",
    description: "Walk the hash chain and return the first entry that does not match, or ok with the entry count.",
    inputSchema: { type: "object", properties: { companyId: { type: "string" } }, required: ["companyId"] }
  },
  {
    name: "audit.export",
    description: "Export the log as a self-contained bundle that a verifier can check offline, without trusting this server.",
    inputSchema: { type: "object", properties: { companyId: { type: "string" } }, required: ["companyId"] }
  },
  {
    name: "gate.redeem",
    description: "Executor entry point. Presents a token for one action. Single use by token id, amount bound to the token, executor bound, expiry enforced. Every failure is written to the chain and fails closed.",
    inputSchema: {
      type: "object",
      properties: { companyId: { type: "string" }, tokenId: { type: "string" }, nonce: { type: "string" }, amountRequested: { type: "number" }, executor: { type: "string" } },
      required: ["companyId", "tokenId", "nonce", "amountRequested", "executor"]
    }
  }
];

export const TOOL_NAMES = TOOLS.map((t) => t.name);

async function load(store, companyId) {
  const rec = await store.get(companyId);
  if (!rec) throw new ToolError("NOT_FOUND", `No company "${companyId}".`);
  return rec;
}

async function save(store, companyId, rec) {
  const version = await store.put(companyId, rec.company, rec.version);
  return version;
}

function randomId(prefix) {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return prefix + Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function handleTool(name, args = {}, store, opts = {}) {
  if (!TOOL_NAMES.includes(name)) throw new ToolError("UNKNOWN_TOOL", `Unknown tool "${name}". Known: ${TOOL_NAMES.join(", ")}.`);
  if (!store || typeof store.get !== "function" || typeof store.put !== "function") {
    throw new ToolError("NO_STORE", "A store with get() and put() is required.");
  }

  if (name === "plan.create") {
    const brief = need(args, "brief", str, "non-empty string");
    const cap = args.cap === undefined ? 0 : need(args, "cap", num, "number");
    const company = await newCompany(brief, cap);
    await store.put(company.id, company, 0);
    return {
      companyId: company.id,
      tasks: company.plan.tasks.length,
      gated: company.plan.gated,
      estSpend: company.plan.estSpend,
      ms: company.plan.ms,
      kind: company.plan.brief.kind
    };
  }

  const companyId = need(args, "companyId", str, "non-empty string");

  if (name === "gate.list") {
    const { company } = await load(store, companyId);
    const pending = company.plan.tasks.filter((t) => t.status === "pending");
    return {
      companyId,
      pending: pending.map((t) => ({ taskId: t.id, title: t.title, risk: t.risk, cost: t.cost })),
      ledger: ledger(company)
    };
  }

  if (name === "gate.approve") {
    const taskId = need(args, "taskId", str, "non-empty string");
    const executor = need(args, "executor", str, "non-empty string");
    const rec = await load(store, companyId);
    const task = rec.company.plan.tasks.find((t) => t.id === taskId);
    if (!task) throw new ToolError("NOT_FOUND", `No task "${taskId}".`);

    // An amount supplied by the caller is the limit this approval authorises, not
    // a permanent change to the plan. A refusal must leave the task exactly as it
    // was, so an agent that tries a higher amount can still approve the real one.
    const plannedCost = task.cost;
    if (args.amount !== undefined) task.cost = need(args, "amount", num, "number");

    const result = await approve(rec.company, taskId, args.note);
    if (!result.ok) {
      task.cost = plannedCost;
      await save(store, companyId, rec);
      return { ok: false, why: result.why, taskId, status: task.status, plannedCost };
    }

    const issuedAt = new Date();
    const release = {
      companyId,
      taskId,
      amount: task.cost,
      executor,
      issuedAt: issuedAt.toISOString(),
      expiresAt: new Date(issuedAt.getTime() + TOKEN_TTL_MS).toISOString(),
      nonce: randomId("nonce_"),
      tokenId: randomId("tok_")
    };
    await appendIssued(rec.company, release);
    await save(store, companyId, rec);
    return { ok: true, release, ledger: ledger(rec.company) };
  }

  if (name === "gate.reject") {
    const taskId = need(args, "taskId", str, "non-empty string");
    const rec = await load(store, companyId);
    const result = await reject(rec.company, taskId, args.note);
    await save(store, companyId, rec);
    return result.ok ? { ok: true, taskId, status: "rejected" } : { ok: false, why: "That step is not waiting for a decision." };
  }

  if (name === "budget.set") {
    const cap = need(args, "cap", num, "number");
    const rec = await load(store, companyId);
    const result = await setCap(rec.company, cap);
    await save(store, companyId, rec);
    return result.ok ? { ok: true, cap, ledger: ledger(rec.company) } : { ok: false, why: result.why };
  }

  if (name === "audit.verify") {
    const { company } = await load(store, companyId);
    return { companyId, ...(await verifyLog(company.log)) };
  }

  if (name === "audit.export") {
    const { company } = await load(store, companyId);
    return {
      bundle: {
        version: 1,
        exportedAt: new Date().toISOString(),
        companyId: company.id,
        brief: company.plan.brief,
        budget: company.budget,
        log: company.log
      }
    };
  }

  if (name === "gate.redeem") {
    const tokenId = need(args, "tokenId", str, "non-empty string");
    const nonce = need(args, "nonce", str, "non-empty string");
    const executor = need(args, "executor", str, "non-empty string");
    const amountRequested = need(args, "amountRequested", num, "number");
    const rec = await load(store, companyId);
    const log = rec.company.log;

    const issuedEntry = [...log].reverse().find((e) => e.action === "token.issued" && parseTokenLine(e.detail)?.tokenId === tokenId);
    const issued = issuedEntry ? parseTokenLine(issuedEntry.detail) : null;
    const already = log.some((e) => e.action === "redeemed" && parseTokenLine(e.detail)?.tokenId === tokenId);
    const block = async (why) => {
      await appendLog(rec.company, "engine", "redeem.blocked", tokenId, why);
      await save(store, companyId, rec);
      return { ok: false, why };
    };

    if (!issued) return block(`Unknown token ${tokenId}.`);
    if (issued.nonce !== nonce) return block(`Nonce does not match token ${tokenId}.`);
    if (already) return block(`Token ${tokenId} has already been redeemed. Single use.`);
    if (new Date(issued.expiresAt).getTime() < Date.now()) return block(`Token ${tokenId} expired at ${issued.expiresAt}.`);
    if (issued.executor !== executor) return block(`Token ${tokenId} is bound to ${issued.executor}, presented by ${executor}.`);
    if (Number(issued.amount) !== amountRequested) return block(`Token ${tokenId} authorises $${issued.amount}; the executor was asked to send $${amountRequested}.`);
    if (typeof opts.verifySignature === "function") {
      const sig = await opts.verifySignature(issued);
      if (!sig.ok) return block(`Signature check failed for token ${tokenId}: ${sig.why}`);
    }

    await appendLog(rec.company, "executor", "redeemed", issued.taskId, tokenLine({ ...issued, tokenId, executor }) + ` released $${amountRequested}`);
    await save(store, companyId, rec);
    return { ok: true, tokenId, taskId: issued.taskId, amount: amountRequested, executor };
  }

  throw new ToolError("UNKNOWN_TOOL", `Unknown tool "${name}".`);
}

/* Token fields travel inside detail, which the engine hashes, so a later edit to
   a token's amount, executor or expiry breaks the chain like any other change. */
export function tokenLine(t) {
  return `token=${t.tokenId} nonce=${t.nonce} amount=${t.amount} executor=${t.executor} expires=${t.expiresAt} task=${t.taskId}`;
}
export function parseTokenLine(detail) {
  if (typeof detail !== "string") return null;
  const m = detail.match(/token=(\S+) nonce=(\S+) amount=(\S+) executor=(\S+) expires=(\S+) task=(\S+)/);
  if (!m) return null;
  return { tokenId: m[1], nonce: m[2], amount: Number(m[3]), executor: m[4], expiresAt: m[5], taskId: m[6] };
}

async function appendIssued(company, release) {
  return appendLog(company, "owner", "token.issued", release.taskId, tokenLine(release));
}

async function sha256(str) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
