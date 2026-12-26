// Column-oriented, brotli-compressed block of puzzles. ~128 puzzles per block, sorted by rating,
// so 6.1M puzzles become ~48k database rows instead of 6.1M (see docs/corpus/SERVING.md for sizes).
import { brotliCompressSync, brotliDecompressSync, constants } from "node:zlib";
import { packFen, packMove, popcount, Reader, unpackFen, unpackMove, Writer } from "./bits.ts";
import { THEMES, themeIndex } from "./themes.ts";

export const BLOCK_SIZE = 128;
export const SHARD_SPAN = 16384;            // refs reserved per shard (max records per shard)
export const REF_BASE = 100_000_000;        // corpus refs never collide with the built-in puzzle ids (1..202)
export const DATASET_SPAN = 32_000_000;     // refs reserved per dataset version
const CODEC = 1;

export interface CorpusPuzzle {
  sourceId: string;       // Lichess puzzle id
  fen: string;            // position BEFORE the opponent's setup move (Lichess "FEN")
  moves: string[];        // moves[0] = setup move by the opponent; moves[1..] = solution, solver first
  rating: number; deviation: number; popularity: number; plays: number;
  themes: string[]; openings: number[]; // opening tag ids
}

export const makeRef = (slot: number, shard: number, index: number) => REF_BASE + slot * DATASET_SPAN + shard * SHARD_SPAN + index;
export function parseRef(ref: number): { slot: number; shard: number; block: number; offset: number } | null {
  const n = ref - REF_BASE;
  if (!Number.isInteger(ref) || n < 0 || ref > 2_147_483_647) return null;
  const inSet = n % DATASET_SPAN, index = inSet % SHARD_SPAN;
  return { slot: Math.floor(n / DATASET_SPAN), shard: Math.floor(inSet / SHARD_SPAN), block: Math.floor(index / BLOCK_SIZE), offset: index % BLOCK_SIZE };
}
export const isCorpusRef = (ref: number) => ref >= REF_BASE;

export function encodeBlock(ps: CorpusPuzzle[]): Buffer {
  if (!ps.length || ps.length > BLOCK_SIZE) throw new Error("Bad block length");
  const w = new Writer();
  const fens = ps.map((p) => packFen(p.fen));
  const themeBits = ps.map((p) => { const b = Buffer.alloc(16); for (const t of p.themes) { const i = themeIndex(t); if (i < 0) throw new Error(`Unknown theme ${t}`); b[i >> 3] |= 1 << (i & 7); } return b; });
  w.u8(CODEC); w.u8(ps.length);
  for (const p of ps) w.u8(p.sourceId.length);
  for (const p of ps) w.ascii(p.sourceId);
  for (const p of ps) w.u16(p.rating);
  for (const p of ps) w.u16(p.deviation);
  for (const p of ps) w.u8(p.popularity + 100);
  for (const p of ps) w.u32(p.plays);
  for (let c = 0; c < 16; c++) for (const b of themeBits) w.u8(b[c]);
  for (const p of ps) w.u8(p.openings.length);
  for (const p of ps) for (const o of p.openings) w.u16(o);
  for (const f of fens) w.u8(f.flags);
  for (const f of fens) w.u8(f.ep);
  for (const f of fens) w.u8(f.half);
  for (const f of fens) w.u16(f.full);
  for (let r = 0; r < 8; r++) for (const f of fens) w.u8(f.occ[r]);
  for (const f of fens) w.bytes(f.pieces);
  for (const p of ps) w.u8(p.moves.length);
  for (const p of ps) for (const m of p.moves) w.u16(packMove(m));
  const raw = w.done();
  return brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 9, [constants.BROTLI_PARAM_SIZE_HINT]: raw.length } });
}

export function decodeBlock(data: Buffer): CorpusPuzzle[] {
  const r = new Reader(brotliDecompressSync(data, { maxOutputLength: 1 << 20 }));
  if (r.u8() !== CODEC) throw new Error("Unsupported block codec");
  const n = r.u8(), each = <T>(f: () => T): T[] => Array.from({ length: n }, f);
  const idLen = each(() => r.u8());
  const ids = idLen.map((l) => r.ascii(l));
  const rating = each(() => r.u16()), dev = each(() => r.u16()), pop = each(() => r.u8() - 100), plays = each(() => r.u32());
  const themes: string[][] = each(() => []);
  for (let c = 0; c < 16; c++) for (let i = 0; i < n; i++) { const b = r.u8(); if (b) for (let k = 0; k < 8; k++) if (b & (1 << k)) themes[i].push(THEMES[c * 8 + k]); }
  const openings = each(() => r.u8()).map((l) => Array.from({ length: l }, () => r.u16()));
  const flags = each(() => r.u8()), ep = each(() => r.u8()), half = each(() => r.u8()), full = each(() => r.u16());
  const occ = each(() => Buffer.alloc(8));
  for (let row = 0; row < 8; row++) for (let i = 0; i < n; i++) occ[i][row] = r.u8();
  const fens = occ.map((o, i) => unpackFen({ occ: o, pieces: r.take((popcount(o) + 1) >> 1), flags: flags[i], ep: ep[i], half: half[i], full: full[i] }));
  const moves = each(() => r.u8()).map((l) => Array.from({ length: l }, () => unpackMove(r.u16())));
  return ids.map((sourceId, i) => ({ sourceId, fen: fens[i], moves: moves[i], rating: rating[i], deviation: dev[i], popularity: pop[i], plays: plays[i], themes: themes[i], openings: openings[i] }));
}
