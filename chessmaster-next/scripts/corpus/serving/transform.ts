// Pure record -> serving-format transforms. No database or network access.
import { FastBoard } from "../../../src/features/corpus/lib/fastRules.ts";
import { BLOCK_SIZE, encodeBlock, SHARD_SPAN, type CorpusPuzzle } from "../../../src/features/corpus/lib/puzzleCodec.ts";
import { isTheme, themeMask } from "../../../src/features/corpus/lib/themes.ts";
import { encodeEval, EVAL_BUCKETS, normalizeFen, positionKey, selectEval, type RawEval } from "../../../src/features/corpus/lib/evalCodec.ts";

export interface RawPuzzle {
  source_id: string; original_fen: string; display_fen: string; setup_move: string; solution_lines: string[][];
  original_rating: number; rating_deviation: number; popularity: number; themes: string[]; opening_tags: string[];
  exact_duplicate: boolean; original_metadata: { NbPlays?: string };
}
export type Parsed = Omit<CorpusPuzzle, "openings"> & { tags: string[] };

// Lichess semantics: `original_fen` is the position BEFORE the opponent's setup move; the solver moves second.
export function checkPuzzle(r: RawPuzzle): Parsed | null {
  const moves = [r.setup_move, ...(r.solution_lines[0] ?? [])];
  if (moves.length < 2 || moves.length % 2 !== 0 || !r.themes.every(isTheme)) return null; // solver plays the last move
  const b = new FastBoard(r.original_fen);
  for (let i = 0; i < moves.length; i++) {
    if (!b.play(moves[i])) return null;
    if (i === 0 && b.placement() !== r.display_fen.split(" ")[0]) return null;
  }
  if (r.themes.includes("mate") && !b.isMate()) return null;
  return { sourceId: r.source_id, fen: r.original_fen, moves, rating: r.original_rating, deviation: r.rating_deviation, popularity: r.popularity,
    plays: Number(r.original_metadata.NbPlays ?? 0) || 0, themes: r.themes, tags: r.opening_tags };
}

export interface BlockRow { block: number; n: number; min: number; max: number; lo: string; hi: string; openings: number[]; payload: Uint8Array }
export function buildBlocks(parsed: Parsed[], tagIds: Record<string, number>): BlockRow[] {
  if (parsed.length > SHARD_SPAN) throw new Error("Shard too large for its ref range");
  // Deterministic order => the same shard always yields the same refs and bytes (idempotent re-import).
  const ps = parsed.slice().sort((a, b) => a.rating - b.rating || (a.sourceId < b.sourceId ? -1 : 1));
  const rows: BlockRow[] = [];
  for (let i = 0; i < ps.length; i += BLOCK_SIZE) {
    const part = ps.slice(i, i + BLOCK_SIZE).map(({ tags, ...p }) => ({ ...p, openings: tags.map((t) => tagIds[t]) }));
    const mask = themeMask(new Set(part.flatMap((p) => p.themes)));
    rows.push({ block: i / BLOCK_SIZE, n: part.length, min: part[0].rating, max: part[part.length - 1].rating, lo: String(mask.lo), hi: String(mask.hi),
      openings: [...new Set(part.flatMap((p) => p.openings))].sort((a, b) => a - b), payload: encodeBlock(part) });
  }
  return rows;
}

export class EvalStage {
  bufs: (Buffer | null)[] = new Array(EVAL_BUCKETS).fill(null);
  lens = new Int32Array(EVAL_BUCKETS); counts = new Int32Array(EVAL_BUCKETS);
  sample: { fen: string; cp: number; depth: number; best: string }[] = [];
  read = 0; kept = 0; rejected = 0; shallow = 0;
  minDepth: number;
  constructor(minDepth: number) { this.minDepth = minDepth; }
  add(line: string) {
    this.read++;
    let e; let raw: RawEval;
    try { raw = JSON.parse(line); e = selectEval(raw); } catch { this.rejected++; return; }
    if (!e) { this.rejected++; return; }
    if (e.depth < this.minDepth) { this.shallow++; return; }
    if (!e.lines.every((l) => new FastBoard(`${raw.fen}`).play(standardCastle(raw.fen, l.move)))) { this.rejected++; return; }
    e.lines.forEach((l) => { l.pv = playable(raw.fen, l.pv); l.move = l.pv[0]; });
    const k = positionKey(raw.fen), b = encodeEval(k.tail, e), at = this.lens[k.bucket];
    let buf = this.bufs[k.bucket];
    if (!buf || at + b.length > buf.length) { const n = Buffer.allocUnsafeSlow(Math.max(1024, Math.ceil((buf?.length ?? 0) * 1.5), at + b.length)); if (buf) buf.copy(n, 0, 0, at); this.bufs[k.bucket] = buf = n; }
    // ~1 in 1500 deep, non-trivial middlegame/endgame positions become evaluation exercises.
    if (k.tail % 1500 === 0 && e.depth >= 30 && e.lines[0].cp !== null && Math.abs(e.lines[0].cp) <= 900 && (raw.fen.split(" ")[0].match(/[a-z]/gi)?.length ?? 0) >= 10)
      this.sample.push({ fen: `${normalizeFen(raw.fen)} 0 1`, cp: e.lines[0].cp, depth: e.depth, best: e.lines[0].move });
    b.copy(buf, at); this.lens[k.bucket] = at + b.length; this.counts[k.bucket]++; this.kept++;
  }
}
// The evaluation dump writes castling as king-takes-rook (e1h1); chess.js and the UI use e1g1.
export function standardCastle(fen: string, uci: string): string {
  const alt = ({ e1h1: "e1g1", e1a1: "e1c1", e8h8: "e8g8", e8a8: "e8c8" } as Record<string, string>)[uci];
  if (!alt) return uci;
  return new FastBoard(fen).b[uci.startsWith("e1") ? 4 : 60].toLowerCase() === "k" ? alt : uci;
}
function playable(fen: string, pv: string[]): string[] {
  const b = new FastBoard(fen), out: string[] = [];
  for (const raw of pv) {
    const alt = ({ e1h1: "e1g1", e1a1: "e1c1", e8h8: "e8g8", e8a8: "e8c8" } as Record<string, string>)[raw];
    const m = alt && b.b[raw.startsWith("e1") ? 4 : 60].toLowerCase() === "k" ? alt : raw;
    if (!b.play(m)) break; out.push(m);
  }
  return out;
}

export function replay(moves: string[], positions: number): bigint[] | null {
  const b = new FastBoard("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"), keys = [bigKey(fenOf(b))];
  for (let i = 0; i < moves.length; i++) { if (!b.play(moves[i])) return null; if (i < positions) keys.push(bigKey(fenOf(b))); }
  return keys;
}
const S = (i: number) => String.fromCharCode(97 + (i & 7), 49 + (i >> 3));
export const fenOf = (b: FastBoard) => `${b.placement()} ${b.white ? "w" : "b"} ${b.castle && b.castle !== "-" ? b.castle : "-"} ${b.ep < 0 ? "-" : S(b.ep)}`;
export function bigKey(fen: string): bigint { const k = positionKey(fen); return (BigInt(k.bucket) << BigInt(48)) | BigInt(k.tail); }
