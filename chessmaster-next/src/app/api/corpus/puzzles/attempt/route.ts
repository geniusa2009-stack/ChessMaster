import { corpusRoute, HttpError } from "@/lib/corpus/http.server";
import { getServe, settle, solvedView } from "@/lib/corpus/puzzles.server";
import { getPuzzle } from "@/lib/corpus/store.server";
import { judge } from "@/features/corpus/lib/judge";
import { attemptSchema } from "@/features/corpus/lib/schemas";

export const runtime = "nodejs";

// The browser sends only the moves it played. The first wrong move settles the puzzle; the solution is
// returned only once the puzzle is settled.
export async function POST(req: Request) {
  return corpusRoute(req, { schema: attemptSchema, limit: 240, name: "attempt" }, async ({ admin, profile, input }) => {
    const [s, p] = [await getServe(admin, profile.id, input.ref), await getPuzzle(admin, input.ref)];
    if (!p) throw new HttpError(404, "No such puzzle");
    if (s.status !== "open") return { status: s.status, applied: false, solution: await solvedView(admin, p) };
    const v = judge(p.fen, p.moves, input.playerMoves);
    if (v.status === "progress") return { status: "progress", reply: v.reply };
    return { ...(await settle(admin, profile.id, p, v.status === "solved", v.status === "wrong" ? input.playerMoves[v.at] : undefined)), alternative: v.status === "solved" && v.alternative, wrongAt: v.status === "wrong" ? v.at : undefined };
  });
}
