/* Transport-neutral JSON-RPC 2.0 over MCP.
   handleMessage(msg, ctx) takes one decoded message and returns one response
   object, or null for a notification. stdio.mjs is one transport on top of this;
   a Streamable HTTP endpoint is another, and needs no change here. */

import { TOOLS, handleTool, ToolError, StoreConflict } from "./tools.mjs";

export const PROTOCOL_VERSION = "2025-06-18";

const err = (id, code, message, data) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message, ...(data ? { data } : {}) } });
const ok = (id, result) => ({ jsonrpc: "2.0", id, result });

export function serverInfo() {
  return { name: "gatehouse", version: "0.2.0" };
}

export async function handleMessage(msg, ctx = {}) {
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) return err(null, -32600, "Invalid Request");
  const { id, method, params } = msg;
  const isNotification = id === undefined || id === null;

  if (typeof method !== "string") return err(id, -32600, "Invalid Request");

  if (isNotification) {
    // notifications/initialized and anything else without an id get no reply.
    return null;
  }

  if (method === "initialize") {
    return ok(id, {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: { tools: { listChanged: false } },
      serverInfo: serverInfo()
    });
  }
  if (method === "ping") return ok(id, {});
  if (method === "tools/list") return ok(id, { tools: TOOLS });

  if (method === "tools/call") {
    const name = params?.name;
    const args = params?.arguments ?? {};
    if (typeof name !== "string") return err(id, -32602, "tools/call needs a tool name");
    try {
      const result = await handleTool(name, args, ctx.store, ctx);
      return ok(id, { content: [{ type: "text", text: JSON.stringify(result) }], isError: false });
    } catch (e) {
      if (e instanceof ToolError) {
        // Tool-level failures are a result the agent can read, not a protocol error.
        return ok(id, { content: [{ type: "text", text: JSON.stringify({ ok: false, code: e.code, why: e.message }) }], isError: true });
      }
      if (e instanceof StoreConflict) {
        return ok(id, { content: [{ type: "text", text: JSON.stringify({ ok: false, code: "CONFLICT", why: e.message }) }], isError: true });
      }
      return err(id, -32603, "Internal error", { message: String(e?.message || e) });
    }
  }

  return err(id, -32601, `Method not found: ${method}`);
}
