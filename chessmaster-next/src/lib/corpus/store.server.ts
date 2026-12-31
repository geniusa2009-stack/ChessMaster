import "server-only";
import { Chess } from "chess.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { decodeBlock, makeRef, parseRef, BLOCK_SIZE, type CorpusPuzzle } from "@/features/corpus/lib/puzzleCodec";
import { findEval, positionKey, type StoredEval } from "@/features/corpus/lib/evalCodec";
import { themeMask } from "@/features/corpus/lib/themes";

export interface Puzzle extends CorpusPuzzle { ref: number; displayFen: string; sans: string[] }
type Raw = CorpusPuzzle & { ref: number };

// Bounded per-instance cache of decoded blocks (~128 puzzles each); never the whole corpus.
const MAX_BLOCKS = 64;
const blocks = new Map<string, Raw[]>();
function remember(key: string, v: Raw[]) { blocks.delete(key); blocks.set(key, v); if (blocks.size > MAX_BLOCKS) blocks.delete(blocks.keys().next().value!); return v; }
function decode(dataset: number, shard: number, block: number, payload: string): Raw[] {
  const key = `${dataset}:${shard}:${block}`;
  return blocks.get(key) ?? remember(key, decodeBlock(Buffer.from(payload, "base64")).map((p, i) => ({ ...p, ref: makeRef(dataset - 1, shard, block * BLOCK_SIZE + i) })));
}
function must<T>(r: { data: T | null; error: { message: string } | null }): T { if (r.error) throw new Error(r.error.message); return r.data as T; }

// Full chess.js replay of a stored puzzle. A record that does not replay is never shown.
export function hydrate(p: Raw): Puzzle | null {
  try {
    const g = new Chess(p.fen); const sans: string[] = []; let displayFen = "";
    for (const [i, m] of p.moves.entries()) { sans.push(g.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }).san); if (i === 0) displayFen = g.fen(); }
    if (p.themes.includes("mate") && !g.isCheckmate()) return null;
    return { ...p, displayFen, sans };
  } catch { return null; }
}

export async function getPuzzle(admin: SupabaseClient, ref: number): Promise<Puzzle | null> {
  const at = parseRef(ref);
  if (!at) return null;
  const key = `${at.slot + 1}:${at.shard}:${at.block}`;
  let list = blocks.get(key);
  if (!list) {
    const payload = must(await admin.rpc("corpus_get_block", { p_dataset: at.slot + 1, p_shard: at.shard, p_block: at.block })) as string | null;
    if (!payload) return null;
    list = decode(at.slot + 1, at.shard, at.block, payload);
  }
  const raw = list[at.offset];
  return raw ? hydrate(raw) : null;
}

export interface PickFilter { min: number; max: number; themes?: string[]; openings?: number[]; minPopularity?: number }
// Random matching puzzle the user has not been served yet, or null after a bounded number of index probes.
export async function pickPuzzle(admin: SupabaseClient, userId: string | null, f: PickFilter): Promise<Puzzle | null> {
  const mask = themeMask(f.themes ?? []);
  for (const [round, popularity] of [f.minPopularity ?? 80, f.minPopularity ?? 60, -100, -100].entries()) {
    const rows = must(await admin.rpc("corpus_pick_blocks", { p_min: f.min, p_max: f.max, p_themes_lo: String(mask.lo), p_themes_hi: String(mask.hi), p_openings: f.openings ?? null, p_limit: round ? 12 : 3 })) as { dataset_id: number; shard: number; block: number; payload: string }[];
    if (!rows.length) return null;
    const hits = rows.flatMap((r) => decode(r.dataset_id, r.shard, r.block, r.payload)).filter((p) =>
      p.rating >= f.min && p.rating <= f.max && p.popularity >= popularity && (f.themes ?? []).every((t) => p.themes.includes(t)) && (!f.openings || p.openings.some((o) => f.openings!.includes(o))));
    for (let i = hits.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [hits[i], hits[j]] = [hits[j], hits[i]]; }
    const some = hits.slice(0, 40);
    if (!some.length) continue;
    const seen = new Set(userId ? (must(await admin.from("corpus_serves").select("puzzle_ref").eq("user_id", userId).in("puzzle_ref", some.map((p) => p.ref))) as { puzzle_ref: number }[]).map((x) => x.puzzle_ref) : []);
    for (const p of some) if (!seen.has(p.ref)) { const h = hydrate(p); if (h) return h; }
  }
  return null;
}

// ---- opening tags (from the CC0 puzzle records) ----
let tagCache: { at: number; tags: { id: number; tag: string }[] } | null = null;
export async function openingTags(admin: SupabaseClient) {
  if (tagCache && Date.now() - tagCache.at < 600_000) return tagCache.tags;
  const tags: { id: number; tag: string }[] = [];
  for (let from = 0; ; from += 1000) { const page = must(await admin.from("corpus_opening_tags").select("id, tag").order("id").range(from, from + 999)) as { id: number; tag: string }[]; tags.push(...page); if (page.length < 1000) break; }
  tagCache = { at: Date.now(), tags };
  return tags;
}
export async function openingIds(admin: SupabaseClient, tag: string): Promise<number[]> {
  return (await openingTags(admin)).filter((t) => t.tag === tag || t.tag.startsWith(tag + "_")).map((t) => t.id);
}

// ---- coverage ----
export interface Coverage { key: string; domain: string; title: string; source_url: string; rights_status: string; attribution: string; snapshot: string; public_enabled: boolean; archived_records: number | null; archived_assets: number; imported_assets: number; imported_records: number; duplicates: number; rejected: number; indexed_records: number; public_records: number; last_import: string | null }
let covCache: { at: number; rows: Coverage[] } | null = null;
export async function coverage(admin: SupabaseClient): Promise<Coverage[]> {
  if (covCache && Date.now() - covCache.at < 60_000) return covCache.rows;
  const rows = must(await admin.rpc("corpus_coverage")) as Coverage[];
  covCache = { at: Date.now(), rows };
  return rows;
}
// Rights gate for the library: public only when the dataset is cleared; otherwise administrators may review it.
export async function libraryAccess(admin: SupabaseClient, domain: "openings" | "games", isAdmin: boolean) {
  const d = must(await admin.from("corpus_datasets").select("id, key, rights_status, public_enabled").eq("domain", domain).order("id", { ascending: false }).limit(1)) as { id: number; key: string; rights_status: string; public_enabled: boolean }[];
  const ds = d[0];
  return ds && (ds.public_enabled || isAdmin) ? { id: ds.id, restricted: !ds.public_enabled, rights: ds.rights_status } : null;
}

// ---- stored evaluations ----
export async function storedEvals(admin: SupabaseClient, fens: string[]): Promise<(StoredEval | null)[]> {
  const keys = fens.map(positionKey), want = [...new Set(keys.map((k) => k.bucket))], byBucket = new Map<number, Buffer[]>();
  for (let i = 0; i < want.length; i += 64)
    for (const r of must(await admin.rpc("corpus_eval_lookup", { p_buckets: want.slice(i, i + 64) })) as { bucket: number; payload: string }[])
      byBucket.set(r.bucket, [...(byBucket.get(r.bucket) ?? []), Buffer.from(r.payload, "base64")]);
  return keys.map((k) => { let best: StoredEval | null = null; for (const b of byBucket.get(k.bucket) ?? []) { const e = findEval(b, k.tail); if (e && (!best || e.depth > best.depth)) best = e; } return best; });
}
