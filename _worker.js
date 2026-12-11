/* Gatehouse hosted endpoint: the same engine, tools and MCP wire layer the
   stdio server uses, served over Streamable HTTP so an agent can reach it
   without installing anything.

   Routes:
     POST /mcp     JSON-RPC 2.0 (MCP 2025-06-18), one message or a batch
     GET  /mcp     405, no server-initiated stream
     GET  /health  build, protocol, tool list, store
     *             static assets from the Pages deployment
*/

import { handleMessage, PROTOCOL_VERSION, serverInfo } from "./src/wire.mjs";
import { TOOL_NAMES } from "./src/tools.mjs";
import { kvStore } from "./src/store-kv.mjs";

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, GET, OPTIONS",
  "access-control-allow-headers": "content-type, accept, mcp-protocol-version, mcp-session-id, x-demo-key",
  "access-control-max-age": "86400"
};

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", ...CORS } });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/health") {
      return json({
        ok: true,
        build: env.BUILD || "dev",
        engine: serverInfo(),
        protocol: PROTOCOL_VERSION,
        store: "cloudflare-kv",
        tools: TOOL_NAMES
      });
    }

    if (url.pathname === "/mcp") {
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
      if (request.method !== "POST") {
        return new Response(JSON.stringify({ error: "Use POST with a JSON-RPC message. This server does not open a server-to-client stream." }), {
          status: 405,
          headers: { "content-type": "application/json", allow: "POST, OPTIONS", ...CORS }
        });
      }

      let payload;
      try {
        payload = await request.json();
      } catch {
        return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400);
      }

      const store = kvStore(env.SESSIONS);
      const batch = Array.isArray(payload) ? payload : [payload];
      const out = [];
      for (const msg of batch) {
        const res = await handleMessage(msg, { store, env, request });
        if (res) out.push(res);
      }
      // Notifications only: nothing to answer.
      if (out.length === 0) return new Response(null, { status: 202, headers: CORS });
      return json(Array.isArray(payload) ? out : out[0]);
    }

    return env.ASSETS.fetch(request);
  }
};
