// Small mailbox legality checker for bulk imports (chess.js is ~100x slower per puzzle).
// It only answers "is this exact UCI move legal here, and what is the position after it?".
// tests/corpus.test.ts cross-checks it against chess.js; every puzzle is ALSO replayed by
// chess.js on the server before it is shown to a player.
const at = (f: number, r: number) => r * 8 + f;
const isWhite = (p: string) => p < "a";
const KNIGHT = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]], ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const KING = [...DIAG, ...ORTH];

export class FastBoard {
  b: string[] = new Array(64).fill("");
  white = true; castle = ""; ep = -1;

  constructor(fen: string) {
    const [pl, turn, castle, ep] = fen.split(" ");
    pl.split("/").forEach((row, i) => { let f = 0; for (const ch of row) { if (ch >= "1" && ch <= "8") f += Number(ch); else this.b[at(f++, 7 - i)] = ch; } });
    this.white = turn === "w"; this.castle = castle; this.ep = ep === "-" ? -1 : at(ep.charCodeAt(0) - 97, ep.charCodeAt(1) - 49);
  }

  attacked(s: number, byWhite: boolean): boolean {
    const f = s & 7, r = s >> 3, b = this.b, own = (c: string) => (byWhite ? c.toUpperCase() : c);
    const pr = r + (byWhite ? -1 : 1);
    if (pr >= 0 && pr < 8) for (const pf of [f - 1, f + 1]) if (pf >= 0 && pf < 8 && b[at(pf, pr)] === own("p")) return true;
    for (const [set, piece] of [[KNIGHT, "n"], [KING, "k"]] as const)
      for (const [df, dr] of set) { const x = f + df, y = r + dr; if (x >= 0 && x < 8 && y >= 0 && y < 8 && b[at(x, y)] === own(piece)) return true; }
    for (const [set, piece] of [[DIAG, "b"], [ORTH, "r"]] as const)
      for (const [df, dr] of set) for (let x = f + df, y = r + dr; x >= 0 && x < 8 && y >= 0 && y < 8; x += df, y += dr) {
        const p = b[at(x, y)]; if (!p) continue; if (p === own(piece) || p === own("q")) return true; break;
      }
    return false;
  }
  inCheck(white = this.white): boolean { const k = this.b.indexOf(white ? "K" : "k"); return k < 0 || this.attacked(k, !white); }

  private reaches(from: number, to: number, p: string): boolean {
    const f = from & 7, r = from >> 3, df = (to & 7) - f, dr = (to >> 3) - r, af = Math.abs(df), ar = Math.abs(dr);
    const kind = p.toLowerCase(), target = this.b[to];
    if (kind === "p") {
      const d = this.white ? 1 : -1;
      if (df === 0) return !target && (dr === d || (dr === 2 * d && r === (this.white ? 1 : 6) && !this.b[from + 8 * d]));
      return af === 1 && dr === d && (!!target || to === this.ep);
    }
    if (kind === "n") return af * ar === 2;
    if (kind === "k") {
      if (af <= 1 && ar <= 1) return true;
      const home = this.white ? 4 : 60;
      if (from !== home || dr !== 0 || af !== 2 || this.inCheck()) return false;
      const side = df > 0 ? "k" : "q";
      if (!this.castle.includes(this.white ? side.toUpperCase() : side)) return false;
      if (this.b[df > 0 ? home + 3 : home - 4] !== (this.white ? "R" : "r")) return false;
      const between = df > 0 ? [1, 2] : [-1, -2, -3];
      return between.every((k) => !this.b[home + k]) && !this.attacked(home + (df > 0 ? 1 : -1), !this.white);
    }
    const diag = af === ar, orth = df === 0 || dr === 0;
    if (!(kind === "q" ? diag || orth : kind === "b" ? diag : orth)) return false;
    const sf = Math.sign(df), sr = Math.sign(dr);
    for (let x = f + sf, y = r + sr; at(x, y) !== to; x += sf, y += sr) if (this.b[at(x, y)]) return false;
    return true;
  }

  // Plays the move if it is legal; returns false (board unchanged) otherwise.
  play(uci: string): boolean {
    const from = at(uci.charCodeAt(0) - 97, uci.charCodeAt(1) - 49), to = at(uci.charCodeAt(2) - 97, uci.charCodeAt(3) - 49);
    const p = this.b[from], cap = this.b[to], promo = uci[4];
    if (!p || from === to || isWhite(p) !== this.white || (cap && isWhite(cap) === this.white)) return false;
    const pawn = p === "P" || p === "p", last = (to >> 3) === (this.white ? 7 : 0);
    if (pawn && last ? !promo || !"qrbn".includes(promo) : !!promo) return false;
    if (!this.reaches(from, to, p)) return false;
    const next = this.b.slice();
    next[from] = ""; next[to] = promo ? (this.white ? promo.toUpperCase() : promo) : p;
    if (pawn && to === this.ep) next[to + (this.white ? -8 : 8)] = "";
    if ((p === "K" || p === "k") && Math.abs(to - from) === 2) { const k = to > from; next[k ? to + 1 : to - 2] = ""; next[k ? to - 1 : to + 1] = this.white ? "R" : "r"; }
    const prev = this.b; this.b = next;
    if (this.inCheck()) { this.b = prev; return false; }
    if (p === "K") this.castle = this.castle.replace(/[KQ]/g, ""); if (p === "k") this.castle = this.castle.replace(/[kq]/g, "");
    for (const [s, c] of [[0, "Q"], [7, "K"], [56, "q"], [63, "k"]] as const) if (from === s || to === s) this.castle = this.castle.replace(c, "");
    this.ep = pawn && Math.abs(to - from) === 16 ? (from + to) / 2 : -1;
    this.white = !this.white;
    return true;
  }

  isMate(): boolean {
    if (!this.inCheck()) return false;
    const S = (i: number) => String.fromCharCode(97 + (i & 7), 49 + (i >> 3));
    for (let from = 0; from < 64; from++) {
      const p = this.b[from]; if (!p || isWhite(p) !== this.white) continue;
      for (let to = 0; to < 64; to++) {
        const promo = (p === "P" && to > 55) || (p === "p" && to < 8) ? "q" : "";
        const { b, white, castle, ep } = this;
        if (this.play(S(from) + S(to) + promo)) { this.b = b; this.white = white; this.castle = castle; this.ep = ep; return false; }
      }
    }
    return true;
  }
  placement(): string {
    const rows: string[] = [];
    for (let r = 7; r >= 0; r--) { let row = "", gap = 0; for (let f = 0; f < 8; f++) { const p = this.b[at(f, r)]; if (p) { row += (gap || "") + p; gap = 0; } else gap++; } rows.push(row + (gap || "")); }
    return rows.join("/");
  }
}
