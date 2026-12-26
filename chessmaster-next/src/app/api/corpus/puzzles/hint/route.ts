import { corpusRoute, HttpError } from "@/lib/corpus/http.server";
import { z } from "zod";
import { getServe } from "@/lib/corpus/puzzles.server";
import { getPuzzle } from "@/lib/corpus/store.server";
import { judge } from "@/features/corpus/lib/judge";
import { attemptSchema, refSchema } from "@/features/corpus/lib/schemas";

export const runtime = "nodejs";

const schema = refSchema.extend({ playerMoves: z.array(attemptSchema.shape.playerMoves.element).max(20) });

// Reveals only which piece moves next. A hinted puzzle can no longer count as a rated success.
export async function POST(req: Request) {
  return corpusRoute(req, { schema, limit: 60, name: "hint" }, async ({ admin, profile, input }) => {
    const [s, p] = [await getServe(admin, profile.id, input.ref), await getPuzzle(admin, input.ref)];
    if (!p || s.status !== "open") throw new HttpError(409, "Puzzle is already finished");
    if (s.run_id) throw new HttpError(409, "No hints during a challenge");
    if (input.playerMoves.length && judge(p.fen, p.moves, input.playerMoves).status !== "progress") throw new HttpError(422, "Invalid request");
    const { error } = await admin.from("corpus_serves").update({ hints: s.hints + 1 }).eq("user_id", profile.id).eq("puzzle_ref", p.ref).eq("status", "open");
    if (error) throw new Error(error.message);
    return { from: p.moves[1 + 2 * input.playerMoves.length].slice(0, 2) };
  });
}
