/* In-memory store with compare-and-swap, for tests and for a single-process run.
   The hosted store must behave the same way: put() with a stale version throws. */
import { StoreConflict } from "./tools.mjs";

export function memoryStore() {
  const data = new Map();
  return {
    async get(companyId) {
      const rec = data.get(companyId);
      return rec ? { version: rec.version, company: JSON.parse(JSON.stringify(rec.company)) } : null;
    },
    async put(companyId, company, version) {
      const cur = data.get(companyId);
      const curVersion = cur ? cur.version : 0;
      if (version !== curVersion) throw new StoreConflict();
      const next = curVersion + 1;
      data.set(companyId, { version: next, company: JSON.parse(JSON.stringify(company)) });
      return next;
    },
    async dump() { return JSON.parse(JSON.stringify([...data])); }
  };
}
