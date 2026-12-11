/* KV-backed store for the hosted endpoint.
   Same contract as store-file.mjs and store-memory.mjs:
     get(companyId) -> { version, company } | null
     put(companyId, company, version) -> newVersion, or throw StoreConflict

   HONEST LIMIT: Cloudflare KV is eventually consistent across regions, so the
   read-then-write below is a version check, not a true compare-and-set. Two
   writers hitting different regions in the same second can both pass the check
   and the later write wins. Inside one region, which is where a demo runs, the
   check holds. A production deployment swaps this one file for D1 with
   "UPDATE ... WHERE version = ?" in a transaction; nothing above this file
   changes. */

import { StoreConflict } from "./tools.mjs";

const TTL_SECONDS = 60 * 60 * 24 * 7;

export function kvStore(kv, prefix = "company:") {
  if (!kv || typeof kv.get !== "function" || typeof kv.put !== "function") {
    throw new Error("kvStore needs a KV namespace with get() and put()");
  }
  const key = (id) => prefix + id;

  return {
    async get(companyId) {
      const rec = await kv.get(key(companyId), "json");
      if (!rec || typeof rec.version !== "number") return null;
      return { version: rec.version, company: rec.company };
    },

    async put(companyId, company, version) {
      const cur = await kv.get(key(companyId), "json");
      const curVersion = cur && typeof cur.version === "number" ? cur.version : 0;
      if (version !== curVersion) throw new StoreConflict();
      const next = curVersion + 1;
      await kv.put(key(companyId), JSON.stringify({ version: next, company }), { expirationTtl: TTL_SECONDS });
      return next;
    }
  };
}
