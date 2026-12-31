import { createGunzip } from "node:zlib";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { parentPort } from "node:worker_threads";
import { streamAsset, type Asset } from "./github.ts";
import { buildBlocks, checkPuzzle, type Parsed, type RawPuzzle } from "./transform.ts";

let held: Parsed[] = [];
const port = parentPort!;
port.on("message", async (m: { type: "load"; asset: Asset; localDir?: string } | { type: "tags"; ids: Record<string, number> }) => {
  try {
    if (m.type === "load") {
      held = []; let read = 0, duplicates = 0; const rejected: string[] = [];
      const src = Readable.from(streamAsset(m.asset, m.localDir)), gunzip = createGunzip();
      let failed: Error | null = null;
      src.on("error", (e) => { failed = e; gunzip.destroy(e); });
      for await (const line of createInterface({ input: src.pipe(gunzip), crlfDelay: Infinity })) {
        if (!line) continue; read++;
        const r = JSON.parse(line) as RawPuzzle;
        if (r.exact_duplicate) { duplicates++; continue; }
        const p = checkPuzzle(r);
        if (p) held.push(p); else rejected.push(r.source_id);
      }
      if (failed) throw failed;
      if (!src.readableEnded) throw new Error(`Stream for ${m.asset.name} ended before verification`);
      if (m.asset.records !== undefined && read !== m.asset.records) throw new Error(`Record count mismatch in ${m.asset.name}: ${read}`);
      port.postMessage({ type: "parsed", tags: [...new Set(held.flatMap((p) => p.tags))], read, duplicates, rejected });
    } else { port.postMessage({ type: "blocks", rows: buildBlocks(held, m.ids), imported: held.length }); held = []; }
  } catch (e) { port.postMessage({ type: "error", message: (e as Error).message }); }
});
