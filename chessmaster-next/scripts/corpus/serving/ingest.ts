// Incremental corpus ingestion: GitHub releases -> compact Postgres serving tables.
//   DATABASE_URL=postgres://... npm run corpus:ingest -- --domain puzzles [--limit 20] [--workers 3] [--local DIR]
//   npm run corpus:ingest -- --status        coverage + newly completed releases, imports nothing
// Safe to interrupt at any time: each asset commits in one transaction together with its checkpoint row.
import { createHash } from "node:crypto";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { parseArgs } from "node:util";
import { Worker } from "node:worker_threads";
import { createGunzip, zstdDecompressSync } from "node:zlib";
import pg from "pg";
import { loadCatalog, streamAsset, type Asset, type Release } from "./github.ts";
import { bigKey, EvalStage, replay, type BlockRow } from "./transform.ts";

const { values: a } = parseArgs({ options: {
  domain: { type: "string" }, limit: { type: "string" }, workers: { type: "string", default: "3" }, local: { type: "string" }, asset: { type: "string" },
  catalog: { type: "string" }, ref: { type: "string" }, status: { type: "boolean" }, "max-db-mb": { type: "string", default: "450" }, "min-depth": { type: "string", default: "20" },
} });
const CLEARED = new Set(["CC0-1.0", "PUBLIC_DOMAIN", "CC-BY-4.0", "PERMISSION_GRANTED"]);
type Domain = "puzzles" | "evaluations" | "openings" | "games";

// Which verified releases the application knows how to serve. Partial releases never reach this point.
function domainFor(r: Release): Domain | null {
  if (!r.complete || !r.assets.length) return null;
  if (r.domain === "puzzles" && r.source === "lichess-puzzles") return "puzzles";
  if (r.domain === "raw-archives" && r.source_id === "lichess-eval") return "evaluations";
  if (/^openings-r[2-9]/.test(r.release_tag)) return "openings"; // R1 and R2 overlap: serve only R2
  if (/^games-r[2-9]/.test(r.release_tag)) return "games";
  return null;
}
const ABOUT: Record<Domain, { title: string; url: string; attribution: string }> = {
  puzzles: { title: "Lichess puzzles", url: "https://database.lichess.org/#puzzles", attribution: "Lichess puzzle database (CC0)" },
  evaluations: { title: "Lichess evaluations", url: "https://database.lichess.org/#evals", attribution: "Lichess evaluation database (CC0)" },
  openings: { title: "Opening lines", url: "https://github.com/geniusa2009-stack/ChessMaster-Chess-Library", attribution: "Multiple opening sources; rights under review" },
  games: { title: "Game collection", url: "https://github.com/geniusa2009-stack/ChessMaster-Chess-Library", attribution: "Multiple game sources; rights under review" },
};

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required (Supabase: Project settings > Database > session pooler)");
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const log = (o: object) => console.log(JSON.stringify(o));
const dbMb = async () => Number((await db.query("select pg_database_size(current_database()) s")).rows[0].s) / 1e6;

async function tx(fn: () => Promise<void>) { await db.query("begin"); try { await fn(); await db.query("commit"); } catch (e) { await db.query("rollback"); throw e; } }

async function registerDataset(r: Release, domain: Domain): Promise<number> {
  const snapshot = r.source_snapshot ?? r.sha256 ?? createHash("sha256").update(r.assets.map((x) => x.sha256).join()).digest("hex");
  const old = (await db.query("select id, snapshot from corpus_datasets where key=$1", [r.release_tag])).rows[0];
  if (old && old.snapshot !== snapshot) throw new Error(`${r.release_tag} changed after import; publish a new release tag instead`);
  const cleared = CLEARED.has(r.redistribution_status);
  const others = Number((await db.query("select count(*) c from corpus_datasets where domain=$1 and public_enabled and key<>$2", [domain, r.release_tag])).rows[0].c);
  const t = ABOUT[domain];
  const row = (await db.query(`insert into corpus_datasets (id,key,domain,title,source_url,repository,release_tag,snapshot,rights_status,attribution,public_enabled,archived_records,archived_assets)
    values ((select coalesce(max(id),0)+1 from corpus_datasets),$1,$2,$3,$4,$5,$1,$6,$7,$8,$9,$10,$11)
    on conflict (key) do update set rights_status=excluded.rights_status, archived_assets=excluded.archived_assets, updated_at=now(),
      public_enabled=corpus_datasets.public_enabled and $12 returning id`,
    [r.release_tag, domain, t.title, t.url, r.repository, snapshot, r.redistribution_status, t.attribution, cleared && !others,
      r.canonical_records ?? (r.assets.every((x) => x.records !== undefined) ? r.assets.reduce((n, x) => n + x.records!, 0) : null), r.assets.length, cleared])).rows[0];
  return row.id;
}
// A newer version goes live only when it is complete; the previous one is switched off in the same transaction.
async function promote(id: number, domain: Domain) {
  await tx(async () => {
    const d = (await db.query("select d.*, (select count(*) from corpus_imports i where i.dataset_id=d.id)::int done from corpus_datasets d where id=$1 for update", [id])).rows[0];
    if (d.public_enabled || !CLEARED.has(d.rights_status) || d.done < d.archived_assets) return;
    await db.query("update corpus_datasets set public_enabled=(id=$1) where domain=$2", [id, domain]);
    log({ event: "promoted", dataset: d.key });
  });
}
const checkpoint = (ds: number, x: Asset, order: number, c: { read: number; imported: number; duplicates?: number; rejected?: number }) =>
  db.query("insert into corpus_imports (dataset_id,asset_name,asset_order,sha256,bytes,records_read,records_imported,duplicates,rejected) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
    [ds, x.name, order, x.sha256, x.size, c.read, c.imported, c.duplicates ?? 0, c.rejected ?? 0]);

async function importPuzzles(ds: number, jobs: { asset: Asset; order: number }[]) {
  const n = Math.max(1, Math.min(Number(a.workers), jobs.length)); let next = 0, stop = false, chain: Promise<void> = Promise.resolve();
  const serial = <T>(f: () => Promise<T>) => { const p = chain.then(f); chain = p.then(() => {}, () => {}); return p; };
  await Promise.all(Array.from({ length: n }, async () => {
    const w = new Worker(new URL("./puzzleWorker.ts", import.meta.url), { execArgv: ["--experimental-strip-types", "--no-warnings"] });
    const ask = (m: object) => new Promise<any>((ok, no) => { w.once("message", (r) => { w.removeAllListeners("error"); r.type === "error" ? no(new Error(r.message)) : ok(r); }); w.once("error", no); w.postMessage(m); });
    try {
      while (!stop && next < jobs.length) {
        const { asset, order } = jobs[next++], t = performance.now();
        const p = await ask({ type: "load", asset, localDir: a.local });
        const ids = await serial(async () => {
          const have = new Map((await db.query("select id,tag from corpus_opening_tags where tag = any($1)", [p.tags])).rows.map((r) => [r.tag, r.id]));
          const missing = p.tags.filter((x: string) => !have.has(x));
          if (missing.length) for (const r of (await db.query("insert into corpus_opening_tags (id,tag) select (select coalesce(max(id),0) from corpus_opening_tags)+o, t from unnest($1::text[]) with ordinality u(t,o) returning id,tag", [missing])).rows) have.set(r.tag, r.id);
          return Object.fromEntries(have);
        });
        const { rows, imported } = await ask({ type: "tags", ids }) as { rows: BlockRow[]; imported: number };
        await serial(async () => {
          if (stop) return;
          if (await dbMb() > Number(a["max-db-mb"])) { stop = true; log({ event: "stopped", reason: "storage limit reached", limit_mb: Number(a["max-db-mb"]) }); return; }
          await tx(async () => {
            for (const b of rows) await db.query({ name: "blk", text: "insert into corpus_puzzle_blocks values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)", values: [ds, order, b.block, b.n, b.min, b.max, b.lo, b.hi, b.openings, Buffer.from(b.payload)] });
            await checkpoint(ds, asset, order, { read: p.read, imported, duplicates: p.duplicates, rejected: p.rejected.length });
          });
          log({ event: "imported", asset: asset.name, read: p.read, imported, duplicates: p.duplicates, rejected: p.rejected, ms: Math.round(performance.now() - t) });
        });
      }
    } catch (e) { stop = true; throw e; } finally { await w.terminate(); }
  }));
}

// The evaluation archive is pzstd output: independent frames, each preceded by a 12-byte skippable header holding
// its length. That makes every 256 MiB chunk usable alone; only the frame cut by a chunk boundary is left out.
const SKIP = Buffer.from([0x50, 0x2a, 0x4d, 0x18, 4, 0, 0, 0]);
async function importEvalChunk(ds: number, asset: Asset, order: number) {
  const t = performance.now(), stage = new EvalStage(Number(a["min-depth"]));
  let parts: Buffer[] = [], have = 0, need = -1, carry: string | null = null, frames = 0, skipped = 0;
  const joined = () => { const b = parts.length === 1 ? parts[0] : Buffer.concat(parts); parts = [b]; return b; };
  for await (const c of streamAsset(asset, a.local)) {
    parts.push(c); have += c.length;
    while (true) {
      if (need < 0) {
        if (have < 16) break;
        const b = joined(); let i = b.indexOf(SKIP);
        while (i >= 0 && i + 16 <= b.length && b.readUInt32LE(i + 12) !== 0xfd2fb528) i = b.indexOf(SKIP, i + 1);
        if (i < 0 || i + 16 > b.length) { const keep = Math.min(b.length, 15); skipped += have - keep; parts = [b.subarray(b.length - keep)]; have = keep; break; }
        if (i > 0) carry = null; // not contiguous with the previous frame: its last line is incomplete
        skipped += i; need = b.readUInt32LE(i + 8); parts = [b.subarray(i + 12)]; have = parts[0].length;
      }
      if (have < need) break;
      const b = joined(), text = zstdDecompressSync(b.subarray(0, need), { maxOutputLength: 1 << 29 });
      parts = [Buffer.from(b.subarray(need))]; have = parts[0].length; need = -1; frames++;
      let from = 0;
      if (carry === null && order + frames > 1) from = text.indexOf(10) + 1; // first partial line of a resynchronised stream
      for (let nl = text.indexOf(10, from); nl >= 0; nl = text.indexOf(10, from)) { stage.add((carry ?? "") + text.toString("utf8", from, nl)); carry = ""; from = nl + 1; }
      carry = (carry ?? "") + text.toString("utf8", from);
    }
  }
  // streamAsset has verified SHA-256 by now; nothing was written before this point.
  await tx(async () => {
    for (let b = 0; b < stage.bufs.length; b += 256) {
      const idx = Array.from({ length: 256 }, (_, i) => b + i).filter((i) => stage.counts[i]);
      if (idx.length) await db.query("insert into corpus_eval_buckets (bucket,dataset_id,chunk,n,payload) select b,$1,$2,n,p from unnest($3::smallint[],$4::int[],$5::bytea[]) u(b,n,p)",
        [ds, order, idx, idx.map((i) => stage.counts[i]), idx.map((i) => stage.bufs[i]!.subarray(0, stage.lens[i]))]);
    }
    if (stage.sample.length) await db.query("insert into corpus_eval_positions (dataset_id,chunk,fen,cp,depth,best) select $1,$2,f,c,d,m from unnest($3::text[],$4::int[],$5::int[],$6::text[]) u(f,c,d,m) on conflict do nothing",
      [ds, order, stage.sample.map((x) => x.fen), stage.sample.map((x) => x.cp), stage.sample.map((x) => x.depth), stage.sample.map((x) => x.best)]);
    await checkpoint(ds, asset, order, { read: stage.read, imported: stage.kept, rejected: stage.rejected });
  });
  log({ event: "imported", asset: asset.name, frames, read: stage.read, imported: stage.kept, below_min_depth: stage.shallow, rejected: stage.rejected, unusable_boundary_bytes: skipped + have, ms: Math.round(performance.now() - t), rss_mb: Math.round(process.memoryUsage().rss / 1e6) });
}

async function importLibrary(ds: number, domain: "openings" | "games", asset: Asset, order: number) {
  const t = performance.now(), rows: unknown[][] = []; let read = 0, rejected = 0;
  const src = Readable.from(streamAsset(asset, a.local)), gz = createGunzip(); let failed: Error | null = null;
  src.on("error", (e) => { failed = e; gz.destroy(e); });
  for await (const line of createInterface({ input: src.pipe(gz) })) {
    if (!line) continue; read++;
    const r = JSON.parse(line), p = typeof r.payload === "string" ? JSON.parse(r.payload) : r.payload, h = p.headers ?? {};
    const moves: string[] = domain === "openings" ? p.uci : p.moves;
    const standard = !p.initial_fen || p.initial_fen.startsWith("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w");
    const keys = standard && moves?.length ? replay(moves, 40) : null;
    if (!keys) { rejected++; continue; }
    const elo = (x?: string) => { const n = Number(x); return n > 0 && n < 4000 ? n : null; };
    rows.push(domain === "openings"
      ? [ds, r.id, asset.name, p.eco ?? "", p.name ?? "", moves.join(" "), (p.san ?? []).join(" "), moves.length, String(bigKey(p.final_fen))]
      : [ds, r.id, asset.name, h.White ?? "?", h.Black ?? "?", h.Event ?? null, h.Site ?? null, h.Date ?? null, h.Result ?? "*", h.ECO ?? null, elo(h.WhiteElo), elo(h.BlackElo), moves.length, moves.join(" "), keys.map(String)]);
  }
  if (failed) throw failed;
  if (!src.readableEnded) throw new Error(`Stream for ${asset.name} ended before verification`);
  let imported = 0;
  await tx(async () => {
    const sql = domain === "openings" ? "insert into corpus_openings (dataset_id,source_id,asset_name,eco,name,uci,san,ply,final_key) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict do nothing"
      : "insert into corpus_games (dataset_id,source_id,asset_name,white,black,event,site,date,result,eco,white_elo,black_elo,ply,moves,positions) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) on conflict do nothing";
    for (const v of rows) imported += (await db.query({ name: domain, text: sql, values: v })).rowCount ?? 0;
    await checkpoint(ds, asset, order, { read, imported, duplicates: rows.length - imported, rejected });
  });
  log({ event: "imported", asset: asset.name, read, imported, duplicates: rows.length - imported, rejected, ms: Math.round(performance.now() - t) });
}

try {
  const catalog = await loadCatalog({ file: a.catalog, ref: a.ref });
  const eligible = catalog.releases.flatMap((r) => { const d = domainFor(r); return d ? [{ r, d }] : []; });
  if (a.status) {
    const done = new Map((await db.query("select d.key, count(i.*)::int n from corpus_datasets d left join corpus_imports i on i.dataset_id=d.id group by 1")).rows.map((x) => [x.key, x.n]));
    for (const { r, d } of eligible) log({ release: r.release_tag, domain: d, rights: r.redistribution_status, assets: r.assets.length, imported_assets: done.get(r.release_tag) ?? 0, is_new: !done.has(r.release_tag) });
    log({ database_mb: Math.round(await dbMb()) });
  } else {
    if (!a.domain) throw new Error("--domain puzzles|evaluations|openings|games is required");
    if (!(await db.query("select pg_try_advisory_lock(718281828) ok")).rows[0].ok) throw new Error("Another corpus import is already running against this database");
    for (const { r, d } of eligible.filter((x) => x.d === a.domain)) {
      const ds = await registerDataset(r, d);
      const done = new Map((await db.query("select asset_name, sha256 from corpus_imports where dataset_id=$1", [ds])).rows.map((x) => [x.asset_name, x.sha256]));
      const all = r.assets.map((asset, i) => ({ asset, order: asset.order ?? i }));
      for (const { asset } of all) if (done.has(asset.name) && done.get(asset.name) !== asset.sha256) throw new Error(`${asset.name} changed upstream after import`);
      const jobs = all.filter((x) => !done.has(x.asset.name) && (!a.asset || x.asset.name === a.asset)).slice(0, a.limit ? Number(a.limit) : undefined);
      log({ event: "start", dataset: r.release_tag, already_imported: done.size, to_import: jobs.length });
      if (d === "puzzles") { if (jobs.length) await importPuzzles(ds, jobs); }
      else for (const j of jobs) {
        if (await dbMb() > Number(a["max-db-mb"])) { log({ event: "stopped", reason: "storage limit reached" }); break; }
        await (d === "evaluations" ? importEvalChunk(ds, j.asset, j.order) : importLibrary(ds, d, j.asset, j.order));
      }
      await promote(ds, d);
    }
    await db.query("analyze corpus_puzzle_blocks, corpus_eval_buckets, corpus_openings, corpus_games");
    log({ event: "done", database_mb: Math.round(await dbMb()) });
  }
} finally { await db.end(); }
