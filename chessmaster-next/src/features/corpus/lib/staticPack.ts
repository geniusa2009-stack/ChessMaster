// File formats read by the original website's corpus-client.js (kept in step by tests/corpus-client.test.ts).
import { packFen, packMove, Writer } from "./bits.ts";
import type { CorpusPuzzle } from "./puzzleCodec.ts";
import { THEMES, themeIndex } from "./themes.ts";
const TB = Math.ceil(THEMES.length / 8);

export function encodeChunk(ps: CorpusPuzzle[]): Buffer {
  const w = new Writer(), f = ps.map((p) => packFen(p.fen)), t = ps.map((p) => { const b = Buffer.alloc(TB); for (const x of p.themes) b[themeIndex(x) >> 3] |= 1 << (themeIndex(x) & 7); return b; });
  w.u8(1); w.u16(ps.length); w.u8(TB);
  for (const p of ps) w.u8(p.sourceId.length); for (const p of ps) w.ascii(p.sourceId);
  for (const p of ps) w.u16(p.rating); for (const p of ps) w.u8(p.popularity + 100);
  for (let c = 0; c < TB; c++) for (const b of t) w.u8(b[c]);
  for (const p of ps) w.u8(p.openings.length); for (const p of ps) for (const o of p.openings) w.u16(o);
  for (const x of f) w.u8(x.flags); for (const x of f) w.u8(x.ep); for (const x of f) w.u8(x.half); for (const x of f) w.u16(x.full);
  for (let r = 0; r < 8; r++) for (const x of f) w.u8(x.occ[r]);
  for (const x of f) w.bytes(x.pieces);
  for (const p of ps) w.u8(p.moves.length); for (const p of ps) for (const m of p.moves) w.u16(packMove(m));
  return w.done();
}
// Four neighbouring evaluation buckets per file: four lengths, then the buckets.
export function encodeEvalFile(buckets: Buffer[]): Buffer {
  const head = Buffer.alloc(16);
  buckets.forEach((b, i) => head.writeUInt32LE(b.length, i * 4));
  return Buffer.concat([head, ...buckets]);
}
