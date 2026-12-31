import { corpusRoute, HttpError } from "@/lib/corpus/http.server";
import { Chess } from "chess.js";
import { storedEvals } from "@/lib/corpus/store.server";
import { evalSchema } from "@/features/corpus/lib/schemas";

export const runtime = "nodejs";

function line(fen: string, pv: string[]) { const g = new Chess(fen), out: string[] = []; for (const m of pv) { try { out.push(g.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }).san); } catch { break; } } return out; }

// Stored Lichess evaluations only. The browser calculates its own evaluation when `stored` is null and labels it as such.
export async function GET(req: Request) {
  return corpusRoute(req, { schema: evalSchema, limit: 120, name: "eval" }, async ({ admin, input }) => {
    let g: Chess;
    try { g = new Chess(input.fen); } catch { throw new HttpError(422, "Invalid position"); }
    const legal = g.moves({ verbose: true });
    const [here, ...after] = await storedEvals(admin, [g.fen(), ...legal.map((m) => m.after)]);
    const moves = legal.flatMap((m, i) => { const e = after[i]; return e ? [{ uci: m.lan, san: m.san, cp: e.lines[0].cp, mate: e.lines[0].mate, depth: e.depth }] : []; });
    return { fen: g.fen(), pointOfView: "white", source: "lichess-evaluations", stored: here ? { depth: here.depth, lines: here.lines.map((l) => ({ uci: l.move, cp: l.cp, mate: l.mate, san: line(g.fen(), l.pv) })) } : null, moves };
  });
}
