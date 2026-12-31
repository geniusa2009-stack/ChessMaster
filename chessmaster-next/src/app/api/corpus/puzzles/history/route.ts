import { corpusRoute } from "@/lib/corpus/http.server";
import { historySchema } from "@/features/corpus/lib/schemas";
import { REF_BASE } from "@/features/corpus/lib/puzzleCodec";

export const runtime = "nodejs";

export async function GET(req: Request) {
  return corpusRoute(req, { schema: historySchema, limit: 60, name: "history" }, async ({ admin, profile, input }) => {
    let q = admin.from("corpus_attempts").select("id, puzzle_ref, mode, outcome, theme, puzzle_rating, rating_before, rating_after, wrong_move, hints, ms, created_at").eq("user_id", profile.id).order("id", { ascending: false }).limit(25);
    if (input.before) q = q.lt("id", input.before);
    if (input.outcome) q = q.eq("outcome", input.outcome);
    const [list, stats, due, me] = await Promise.all([q, admin.rpc("corpus_user_stats", { p_user: profile.id }),
      admin.from("review_state").select("item_id", { count: "exact", head: true }).eq("user_id", profile.id).gte("item_id", REF_BASE).lte("due_at", new Date().toISOString()),
      admin.from("profiles").select("puzzle_rating, puzzle_streak, best_puzzle_streak").eq("id", profile.id).single()]);
    for (const r of [list, stats, due, me]) if (r.error) throw new Error(r.error.message);
    const rows = list.data ?? [];
    return { attempts: rows, next: rows.length === 25 ? rows[24].id : null, stats: stats.data, due: due.count ?? 0, rating: me.data!.puzzle_rating, streak: me.data!.puzzle_streak, bestStreak: me.data!.best_puzzle_streak };
  });
}
