// Compact, lossless FEN and UCI-move encodings shared by the ingester and the server.
const PIECES = "PNBRQKpnbrqk";
const PROMO = ["", "n", "b", "r", "q"];
const CASTLE = "KQkq";

export function packMove(uci: string): number {
  const f = uci.charCodeAt(0) - 97 + (uci.charCodeAt(1) - 49) * 8;
  const t = uci.charCodeAt(2) - 97 + (uci.charCodeAt(3) - 49) * 8;
  const p = PROMO.indexOf(uci[4] ?? "");
  if (!(f >= 0 && f < 64 && t >= 0 && t < 64) || p < 0 || uci.length > 5) throw new Error(`Bad UCI move: ${uci}`);
  return f | (t << 6) | (p << 12);
}
const sq = (i: number) => String.fromCharCode(97 + (i & 7), 49 + (i >> 3));
export const unpackMove = (v: number): string => sq(v & 63) + sq((v >> 6) & 63) + (PROMO[v >> 12] ?? "");

export class Writer {
  buf = Buffer.allocUnsafe(1 << 14);
  len = 0;
  private need(n: number) {
    if (this.len + n > this.buf.length) { const b = Buffer.allocUnsafe(Math.max(this.buf.length * 2, this.len + n)); this.buf.copy(b, 0, 0, this.len); this.buf = b; }
  }
  u8(v: number) { this.need(1); this.buf.writeUInt8(v, this.len); this.len += 1; }
  u16(v: number) { this.need(2); this.buf.writeUInt16LE(v, this.len); this.len += 2; }
  i16(v: number) { this.need(2); this.buf.writeInt16LE(v, this.len); this.len += 2; }
  u32(v: number) { this.need(4); this.buf.writeUInt32LE(v, this.len); this.len += 4; }
  bytes(b: Uint8Array) { this.need(b.length); this.buf.set(b, this.len); this.len += b.length; }
  ascii(s: string) { this.need(s.length); this.buf.write(s, this.len, "latin1"); this.len += s.length; }
  done(): Buffer { return Buffer.from(this.buf.subarray(0, this.len)); }
}
export class Reader {
  buf: Buffer; pos = 0;
  constructor(buf: Buffer) { this.buf = buf; }
  u8() { return this.buf.readUInt8(this.pos++); }
  u16() { const v = this.buf.readUInt16LE(this.pos); this.pos += 2; return v; }
  i16() { const v = this.buf.readInt16LE(this.pos); this.pos += 2; return v; }
  u32() { const v = this.buf.readUInt32LE(this.pos); this.pos += 4; return v; }
  take(n: number) { const v = this.buf.subarray(this.pos, this.pos + n); if (v.length !== n) throw new Error("Truncated block"); this.pos += n; return v; }
  ascii(n: number) { return this.take(n).toString("latin1"); }
}

export interface PackedFen { occ: Buffer; pieces: Buffer; flags: number; ep: number; half: number; full: number }
export function packFen(fen: string): PackedFen {
  const [placement, turn, castling, ep, half = "0", full = "1"] = fen.split(" ");
  const occ = Buffer.alloc(8); const list: number[] = [];
  const rows = placement.split("/");
  if (rows.length !== 8) throw new Error(`Bad FEN: ${fen}`);
  for (let r = 0; r < 8; r++) {
    let c = 0;
    for (const ch of rows[r]) {
      const d = ch.charCodeAt(0) - 48;
      if (d >= 1 && d <= 8) { c += d; continue; }
      const p = PIECES.indexOf(ch);
      if (p < 0 || c > 7) throw new Error(`Bad FEN: ${fen}`);
      occ[r] |= 1 << c; list.push(p); c++;
    }
    if (c !== 8) throw new Error(`Bad FEN: ${fen}`);
  }
  const pieces = Buffer.alloc((list.length + 1) >> 1);
  list.forEach((p, i) => { pieces[i >> 1] |= p << (i & 1 ? 4 : 0); });
  let flags = turn === "b" ? 1 : 0;
  for (let i = 0; i < 4; i++) if (castling.includes(CASTLE[i])) flags |= 2 << i;
  const h = Number(half), f = Number(full);
  if (!(h >= 0 && h < 256 && f >= 0 && f < 65536)) throw new Error(`Bad FEN counters: ${fen}`);
  return { occ, pieces, flags, ep: ep === "-" ? 255 : (ep.charCodeAt(0) - 97) + (ep.charCodeAt(1) - 49) * 8, half: h, full: f };
}
export const popcount = (occ: Uint8Array) => { let n = 0; for (const b of occ) for (let x = b; x; x &= x - 1) n++; return n; };
export function unpackFen(p: PackedFen): string {
  let i = 0; const rows: string[] = [];
  for (let r = 0; r < 8; r++) {
    let row = "", gap = 0;
    for (let c = 0; c < 8; c++) {
      if (p.occ[r] & (1 << c)) { if (gap) { row += gap; gap = 0; } row += PIECES[(p.pieces[i >> 1] >> (i & 1 ? 4 : 0)) & 15]; i++; } else gap++;
    }
    rows.push(row + (gap || ""));
  }
  let castle = ""; for (let k = 0; k < 4; k++) if (p.flags & (2 << k)) castle += CASTLE[k];
  return `${rows.join("/")} ${p.flags & 1 ? "b" : "w"} ${castle || "-"} ${p.ep === 255 ? "-" : sq(p.ep)} ${p.half} ${p.full}`;
}
