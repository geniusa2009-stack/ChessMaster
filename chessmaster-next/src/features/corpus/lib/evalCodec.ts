// Stored engine evaluations: normalized position keys, bucketed so lookups read one small row per chunk.
import { createHash } from "node:crypto";
import { packMove, Reader, unpackMove, Writer } from "./bits.ts";

export const EVAL_BUCKETS = 16384;
const MATE = 30000;
const TAIL = 48; // key bytes 2..7 stored; the bucket carries the first 14 bits

export interface EvalLine { move: string; cp: number | null; mate: number | null; pv: string[] } // White's point of view
export interface StoredEval { depth: number; lines: EvalLine[] }

// Position identity = placement + side + castling + a CAPTURABLE en-passant square. Move counters are dropped.
export function normalizeFen(fen: string): string {
  const [pl, turn, castling, ep = "-"] = fen.trim().split(/\s+/);
  const c = [..."KQkq"].filter((x) => castling.includes(x)).join("") || "-";
  return `${pl} ${turn} ${c} ${ep !== "-" && epCapturable(pl, turn, ep) ? ep : "-"}`;
}
function epCapturable(placement: string, turn: string, ep: string): boolean {
  const row = placement.split("/")[turn === "w" ? 3 : 4]; // rank 5 for White to capture, rank 4 for Black
  if (!row) return false;
  const cells = row.replace(/\d/g, (d) => ".".repeat(Number(d)));
  const f = ep.charCodeAt(0) - 97, pawn = turn === "w" ? "P" : "p";
  return cells[f - 1] === pawn || cells[f + 1] === pawn;
}

export interface PositionKey { bucket: number; tail: number } // tail < 2^48, exact in a double
export function positionKey(fen: string): PositionKey {
  const h = createHash("sha256").update(normalizeFen(fen)).digest();
  return { bucket: h.readUInt16BE(0) >> 2, tail: h.readUIntBE(2, TAIL / 8) };
}

const score = (l: { cp: number | null; mate: number | null }) =>
  l.mate !== null ? (l.mate > 0 ? MATE + Math.min(l.mate, 2000) : -MATE + Math.max(l.mate, -2000)) : Math.max(-29000, Math.min(29000, l.cp ?? 0));
const unscore = (v: number) => (v >= MATE ? { cp: null, mate: v - MATE } : v <= -MATE ? { cp: null, mate: v + MATE } : { cp: v, mate: null });

// entry: tail(6) depth(1) lineCount|pvLen(1) lines[(move,score)...] continuation[pvLen] of the best line
export function encodeEval(tail: number, e: StoredEval): Buffer {
  const w = new Writer(), lines = e.lines.slice(0, 3), pv = lines[0].pv.slice(1, 5);
  const t = Buffer.alloc(6); t.writeUIntBE(tail, 0, 6);
  w.bytes(t); w.u8(Math.min(255, e.depth)); w.u8(lines.length | (pv.length << 4));
  for (const l of lines) { w.u16(packMove(l.move)); w.i16(score(l)); }
  for (const m of pv) w.u16(packMove(m));
  return w.done();
}
export function findEval(bucket: Buffer, tail: number): StoredEval | null {
  const r = new Reader(bucket);
  while (r.pos < bucket.length) {
    const t = bucket.readUIntBE(r.pos, 6); r.pos += 6;
    const depth = r.u8(), head = r.u8(), n = head & 15, pvn = head >> 4;
    if (t !== tail) { r.pos += n * 4 + pvn * 2; continue; }
    const lines: EvalLine[] = Array.from({ length: n }, () => { const move = unpackMove(r.u16()); return { move, ...unscore(r.i16()), pv: [move] }; });
    for (let i = 0; i < pvn; i++) lines[0].pv.push(unpackMove(r.u16()));
    return { depth, lines };
  }
  return null;
}

interface RawPv { cp?: number; mate?: number; line: string }
export interface RawEval { fen: string; evals: { pvs: RawPv[]; depth: number; knodes: number }[] }
// Keep the deepest search; borrow its candidate list from a wider search only when that search is nearly as deep.
export function selectEval(raw: RawEval): StoredEval | null {
  const byDepth = raw.evals.filter((e) => e.pvs?.length && e.pvs[0].line).sort((a, b) => b.depth - a.depth);
  if (!byDepth.length) return null;
  const wide = byDepth.find((e) => e.pvs.length >= 3 && e.depth >= byDepth[0].depth - 6) ?? byDepth[0];
  return {
    depth: wide.depth,
    lines: wide.pvs.slice(0, 3).filter((p) => p.line).map((p) => { const pv = p.line.split(" ").slice(0, 5); return { move: pv[0], cp: p.mate === undefined ? p.cp ?? 0 : null, mate: p.mate ?? null, pv }; }),
  };
}
