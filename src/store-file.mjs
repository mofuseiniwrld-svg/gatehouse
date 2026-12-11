/* File-backed store. This is the only module that touches the filesystem. */

import { readFile, writeFile, rename } from "node:fs/promises";
import { StoreConflict } from "./tools.mjs";

export function fileStore(path) {
  let queue = Promise.resolve();

  async function read() {
    try {
      return JSON.parse(await readFile(path, "utf8"));
    } catch (e) {
      if (e.code === "ENOENT") return {};
      throw e;
    }
  }

  async function write(data) {
    const tmp = path + ".tmp";
    await writeFile(tmp, JSON.stringify(data, null, 2));
    await rename(tmp, path);
  }

  return {
    async get(companyId) {
      const db = await read();
      const rec = db[companyId];
      return rec ? { version: rec.version, company: rec.company } : null;
    },
    async put(companyId, company, version) {
      // Serialise writers inside one process; a hosted store must do this with
      // a conditional write instead.
      const run = async () => {
        const db = await read();
        const cur = db[companyId]?.version ?? 0;
        if (version !== cur) throw new StoreConflict();
        const next = cur + 1;
        db[companyId] = { version: next, company };
        await write(db);
        return next;
      };
      const result = queue.then(run, run);
      queue = result.catch(() => {});
      return result;
    }
  };
}
