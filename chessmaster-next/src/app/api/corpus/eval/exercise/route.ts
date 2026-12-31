import { corpusRoute, HttpError } from "@/lib/corpus/http.server";
import { Chess } from "chess.js";
import { emptySchema, evalAnswerSchema } from "@/features/corpus/lib/schemas";
import { evalBand } from "@/features/corpus/lib/evalBand";

export const runtime = "nodejs";

export async function GET(req: Request) {
  return corpusRoute(req, { schema: emptySchema, limit: 60, name: "exercise" }, async ({ admin, profile }) => {
    const [pos, total, right] = await Promise.all([admin.rpc("corpus_next_eval_position", { p_user: profile.id }),
      admin.from("corpus_eval_answers").select("id", { count: "exact", head: true }).eq("user_id", profile.id),
      admin.from("corpus_eval_answers").select("id", { count: "exact", head: true }).eq("user_id", profile.id).eq("correct", true)]);
    if (pos.error) throw new Error(pos.error.message);
    return { position: pos.data?.[0] ?? null, answered: total.count ?? 0, correct: right.count ?? 0 };
  });
}
export async function POST(req: Request) {
  return corpusRoute(req, { schema: evalAnswerSchema, limit: 60, name: "exercise-answer" }, async ({ admin, profile, input }) => {
    const { data: p, error } = await admin.from("corpus_eval_positions").select("id, fen, cp, depth, best").eq("id", input.id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!p) throw new HttpError(404, "No such position");
    const answer = evalBand(p.cp), correct = input.guess === answer;
    const saved = await admin.from("corpus_eval_answers").insert({ user_id: profile.id, position_id: p.id, guess: input.guess, correct });
    if (saved.error && saved.error.code !== "23505") throw new Error(saved.error.message); // a repeat answer never changes the record
    return { correct, answer, cp: p.cp, depth: p.depth, best: new Chess(p.fen).move({ from: p.best.slice(0, 2), to: p.best.slice(2, 4), promotion: p.best[4] }).san };
  });
}
