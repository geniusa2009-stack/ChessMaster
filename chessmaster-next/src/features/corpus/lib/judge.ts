// Pure judging and explanation of corpus puzzles. moves[0] is the opponent's setup move.
import { Chess } from "chess.js";

export type Verdict = { status: "wrong"; at: number } | { status: "progress"; reply: string } | { status: "solved"; alternative: boolean };

// Follows Lichess rules: the exact line is required, except that ANY checkmate is accepted.
export function judge(fen: string, moves: string[], played: string[]): Verdict {
  const g = new Chess(fen), go = (m: string) => { try { return g.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }); } catch { return null; } };
  go(moves[0]);
  for (let i = 0; i < played.length; i++) {
    const want = moves[1 + 2 * i];
    if (!want || !go(played[i])) return { status: "wrong", at: i };
    if (g.isCheckmate()) return i === played.length - 1 ? { status: "solved", alternative: played[i] !== want } : { status: "wrong", at: i + 1 };
    if (played[i] !== want) return { status: "wrong", at: i };
    const reply = moves[2 + 2 * i];
    if (!reply) return i === played.length - 1 ? { status: "solved", alternative: false } : { status: "wrong", at: i + 1 };
    if (i === played.length - 1) return { status: "progress", reply };
    go(reply);
  }
  return { status: "wrong", at: 0 };
}

export interface Step { san: string; uci: string; solver: boolean; captured?: string; promotion?: string; check: boolean; mate: boolean; forks: string[]; onlyMove: boolean }
const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
function material(g: Chess, side: "w" | "b") { let n = 0; for (const row of g.board()) for (const s of row) if (s) n += (s.color === side ? 1 : -1) * VALUE[s.type]; return n; }

// Facts derived only from replaying the legal line; nothing here is guessed or generated text.
export function explain(fen: string, moves: string[]): { steps: Step[]; materialGain: number; mate: boolean } {
  const g = new Chess(fen); g.move({ from: moves[0].slice(0, 2), to: moves[0].slice(2, 4), promotion: moves[0][4] });
  const side = g.turn(), before = material(g, side);
  const steps = moves.slice(1).map((uci, i) => {
    const choices = g.moves().length, m = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    const enemy = m.color === "w" ? "b" : "w", forks: string[] = [];
    for (const row of g.board()) for (const s of row) if (s && s.color === enemy && s.type !== "p" && g.attackers(s.square, m.color).includes(m.to)) forks.push(s.type);
    return { san: m.san, uci, solver: i % 2 === 0, captured: m.captured, promotion: m.promotion, check: g.isCheck(), mate: g.isCheckmate(), forks: forks.length > 1 ? forks : [], onlyMove: choices === 1 };
  });
  return { steps, materialGain: material(g, side) - before, mate: g.isCheckmate() };
}

// Target rating follows the player's rating and is nudged by recent form.
export function targetRating(rating: number, recent: boolean[]): number {
  const last = recent.slice(0, 10);
  if (last.length < 5) return clamp(rating);
  const rate = last.filter(Boolean).length / last.length;
  return clamp(rating + (rate >= 0.8 ? 100 : rate <= 0.4 ? -150 : 0));
}
const clamp = (n: number) => Math.max(500, Math.min(2900, n));
export const runRating = (kind: string, score: number) => Math.min(2800, (kind === "streak" ? 600 : 800) + score * (kind === "streak" ? 65 : 45));
