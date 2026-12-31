// Turns the verified serving tables into static files the original website (root index.html) reads directly.
//   DATABASE_URL=... npm run corpus:export -- --out DIR [--part 0/2] [--only puzzles|evaluations] restarts skip finished files
//   DATABASE_URL=... npm run corpus:export -- --out DIR --finish       checks every file, then writes indexes + manifest
// Only datasets that are cleared for redistribution are exported. Every chunk is decoded again
// with the website's own reader and compared with the source rows before it is kept.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { constants, gunzipSync, gzipSync } from "node:zlib";
import pg from "pg";
import "../../../../corpus-client.js";
import { decodeBlock, type CorpusPuzzle } from "../../../src/features/corpus/lib/puzzleCodec.ts";
import { encodeChunk, encodeEvalFile } from "../../../src/features/corpus/lib/staticPack.ts";
import { THEMES, themeIndex } from "../../../src/features/corpus/lib/themes.ts";

const { values: a } = parseArgs({ options: { out: { type: "string" }, part: { type: "string", default: "0/1" }, finish: { type: "boolean" }, only: { type: "string" }, "version-only": { type: "boolean" } } });
if (!a.out || !process.env.DATABASE_URL) throw new Error("DATABASE_URL and --out are required");
interface Client { decodeChunk(b: Uint8Array): { id: string; fen: string; moves: string[]; rating: number; popularity: number; themes: number[]; openings: number[] }[] }
const client = (globalThis as unknown as { CMCorpus: Client }).CMCorpus;
const CHUNK = 2048, STEP = 10, CLEARED = ["CC0-1.0", "PUBLIC_DOMAIN", "CC-BY-4.0", "PERMISSION_GRANTED"];
const db = new pg.Client({ connectionString: process.env.DATABASE_URL }); await db.connect();
const sets = (await db.query("select * from corpus_datasets where rights_status = any($1) order by id", [CLEARED])).rows as { id: number; key: string; domain: string; snapshot: string; attribution: string; rights_status: string; source_url: string; archived_records: number | null; archived_assets: number }[];
// The newest cleared release wins: a later snapshot replaces the earlier one instead of duplicating it.
const newest = (d: string) => sets.filter((s) => s.domain === d).at(-1), pz = newest("puzzles"), ev = newest("evaluations");
if (!pz) throw new Error("No cleared puzzle dataset is imported");
const imports = (await db.query("select md5(coalesce(string_agg(asset_name || sha256, ',' order by dataset_id, asset_name), '')) h from corpus_imports where dataset_id = any($1)", [[pz.id, ev?.id ?? -1]])).rows[0].h as string;
const version = "v" + createHash("sha256").update(`1|${CHUNK}|${pz.snapshot}|${ev?.snapshot ?? ""}|${imports}`).digest("hex").slice(0, 10);
if (a["version-only"]) { console.log(version); process.exit(0); }
const root = join(a.out, "corpus"), dir = join(root, version);
for (const d of ["p", "e", "tmp"]) mkdirSync(join(dir, d), { recursive: true });
const gz = (b: Buffer) => gzipSync(b, { level: constants.Z_BEST_COMPRESSION });
const put = (f: string, b: Buffer | string) => { writeFileSync(f + ".part", b); renameSync(f + ".part", f); };

function check(b: Buffer, ps: CorpusPuzzle[]) {
  const back = client.decodeChunk(gunzipSync(b));
  if (back.length !== ps.length) throw new Error("Chunk length mismatch");
  back.forEach((q, i) => { const p = ps[i]; if (q.id !== p.sourceId || q.fen !== p.fen || q.rating !== p.rating || q.popularity !== p.popularity || q.moves.join() !== p.moves.join() || q.openings.join() !== p.openings.join() || q.themes.map((t) => THEMES[t]).join() !== p.themes.join()) throw new Error(`Round trip failed for ${p.sourceId}`); });
}

if (!a.finish) {
  // Work unit = a 10-point rating band. Files are named band-n until --finish numbers them, so parts can run side by side.
  // Each part owns a run of neighbouring bands and streams the blocks in rating order, so every block is decoded once.
  const [part, parts] = a.part.split("/").map(Number);
  const range = (await db.query("select min(rating_min) lo, max(rating_max) hi from corpus_puzzle_blocks where dataset_id=$1", [pz.id])).rows[0];
  const cuts = (await db.query("select percentile_disc($2::float8[]) within group (order by rating_min) c from corpus_puzzle_blocks where dataset_id=$1", [pz.id, Array.from({ length: parts + 1 }, (_, i) => i / parts)])).rows[0].c as number[];
  const floor = (x: number) => Math.floor(x / STEP) * STEP, from = part ? floor(cuts[part]) : floor(range.lo), to = part === parts - 1 ? range.hi + 1 : floor(cuts[part + 1]);
  let made = 0, seen = -1; const t0 = Date.now(), waiting = new Map<number, CorpusPuzzle[]>();
  if (a.only !== "evaluations") for (let lo = from; lo < to; lo += STEP) {
    const mark = join(dir, "tmp", `${lo}.json`); if (existsSync(mark)) { waiting.delete(lo); if (seen < 0) continue; }
    const rows = (await db.query("select payload from corpus_puzzle_blocks where dataset_id=$1 and rating_min < $2 and rating_min >= $3 and rating_max >= $4", [pz.id, lo + STEP, seen, lo])).rows; seen = lo + STEP;
    for (const r of rows) for (const p of decodeBlock(r.payload)) { const at = floor(p.rating); if (at >= lo && at < to) { const l = waiting.get(at); if (l) l.push(p); else waiting.set(at, [p]); } }
    const ps = waiting.get(lo) ?? []; waiting.delete(lo); if (existsSync(mark)) continue;
    ps.sort((x, y) => x.rating - y.rating || (x.sourceId < y.sourceId ? -1 : 1));
    const files = Math.max(1, Math.round(ps.length / CHUNK)), info = [];
    for (let i = 0; ps.length && i < files; i++) {
      const c = ps.slice(Math.floor((i * ps.length) / files), Math.floor(((i + 1) * ps.length) / files)), b = gz(encodeChunk(c)); check(b, c);
      put(join(dir, "tmp", `${lo}-${i}.bin`), b);
      const th = Array<number>(THEMES.length).fill(0), op = new Map<number, number>();
      for (const p of c) { for (const t of p.themes) th[themeIndex(t)]++; for (const o of p.openings) op.set(o, (op.get(o) ?? 0) + 1); }
      info.push({ n: c.length, min: c[0].rating, max: c[c.length - 1].rating, sha: createHash("sha256").update(b).digest("hex"), th, op: [...op] });
    }
    put(mark, JSON.stringify(info)); made += ps.length;
    if ((lo / STEP) % 10 === 0) console.log(JSON.stringify({ part: a.part, rating: lo, puzzles: made, seconds: Math.round((Date.now() - t0) / 1000) }));
  }
  if (ev && a.only !== "puzzles") for (let f = part; f < 4096; f += parts) {
    const file = join(dir, "e", `${f}.bin`); if (existsSync(file)) continue;
    const rows = (await db.query("select bucket, payload from corpus_eval_buckets where dataset_id=$1 and bucket between $2 and $3 order by bucket, chunk", [ev.id, f * 4, f * 4 + 3])).rows as { bucket: number; payload: Buffer }[];
    put(file, gz(encodeEvalFile([0, 1, 2, 3].map((i) => Buffer.concat(rows.filter((r) => r.bucket === f * 4 + i).map((r) => r.payload))))));
  }
  console.log(JSON.stringify({ part: a.part, version, puzzles: made }));
} else {
  const range = (await db.query("select min(rating_min) lo, max(rating_max) hi, sum(n) total from corpus_puzzle_blocks where dataset_id=$1", [pz.id])).rows[0], total = Number(range.total);
  const tags = (await db.query("select id, tag from corpus_opening_tags order by id")).rows as { id: number; tag: string }[], row = new Map(tags.map((t, i) => [t.id, i]));
  const chunks: [number, number, number][] = [], infos: { th: number[]; op: [number, number][] }[] = []; let bytes = 0;
  for (let lo = Math.floor(range.lo / STEP) * STEP; lo <= range.hi; lo += STEP) {
    const mark = join(dir, "tmp", `${lo}.json`); if (!existsSync(mark)) throw new Error(`Rating band ${lo} is missing: run the export again`);
    (JSON.parse(readFileSync(mark, "utf8")) as { n: number; min: number; max: number; sha: string; th: number[]; op: [number, number][] }[]).forEach((c, i) => {
      const b = readFileSync(join(dir, "tmp", `${lo}-${i}.bin`)); if (createHash("sha256").update(b).digest("hex") !== c.sha) throw new Error(`Damaged file ${lo}-${i}`);
      put(join(dir, "p", `${chunks.length}.bin`), b); chunks.push([c.min, c.max, c.n]); infos.push(c); bytes += b.length;
    });
  }
  if (pz.archived_records && total !== Number(pz.archived_records)) throw new Error(`Only ${total} of ${pz.archived_records} puzzles are imported: finish the import first`);
  const n = chunks.reduce((s, c) => s + c[2], 0); if (n !== total) throw new Error(`Exported ${n} of ${total} puzzles`);
  const stride = Math.ceil(chunks.length / 8), th = Buffer.alloc(stride * THEMES.length), op = Buffer.alloc(stride * tags.length), tc = Array<number>(THEMES.length).fill(0), oc = Array<number>(tags.length).fill(0);
  infos.forEach((c, i) => { c.th.forEach((x, t) => { if (x) { th[t * stride + (i >> 3)] |= 1 << (i & 7); tc[t] += x; } }); for (const [id, x] of c.op) { const r = row.get(id)!; op[r * stride + (i >> 3)] |= 1 << (i & 7); oc[r] += x; } });
  put(join(dir, "themes.bin"), gz(th)); put(join(dir, "openings.bin"), gz(op)); put(join(dir, "openings.json"), JSON.stringify(tags.map((t, i) => [t.tag, oc[i], t.id])));
  let evaluations = null;
  if (ev) {
    for (let f = 0; f < 4096; f++) if (!existsSync(join(dir, "e", `${f}.bin`))) throw new Error(`Evaluation file ${f} is missing: run the export again`);
    const q = (await db.query("select (select sum(n) from corpus_eval_buckets where dataset_id=$1) n, (select count(*) from corpus_imports where dataset_id=$1) files", [ev.id])).rows[0];
    evaluations = { dataset: ev.key, positions: Number(q.n), importedFiles: Number(q.files), archiveFiles: ev.archived_assets, license: ev.rights_status, source: ev.source_url };
  }
  put(join(root, "manifest.json"), JSON.stringify({ format: 1, version, puzzles: { dataset: pz.key, total: n, archived: Number(pz.archived_records ?? n), license: pz.rights_status, source: pz.source_url }, evaluations, themes: THEMES, themeCounts: tc, chunks }));
  console.log(JSON.stringify({ version, puzzles: n, chunks: chunks.length, puzzleMb: Math.round(bytes / 1e6), evaluations }));
}
await db.end();
