import { corpusRoute } from "@/lib/corpus/http.server";
import { openingTags } from "@/lib/corpus/store.server";
import { emptySchema } from "@/features/corpus/lib/schemas";
import { buildPlan, weaknesses, type ThemeStat } from "@/features/corpus/lib/plan";
import { REF_BASE } from "@/features/corpus/lib/puzzleCodec";

export const runtime = "nodejs";

// Built-in trainer openings -> the matching tag in the puzzle records.
const TAG: Record<string, string> = { italian: "Italian_Game", ruy: "Ruy_Lopez", najdorf: "Sicilian_Defense_Najdorf_Variation", french: "French_Defense", qgd: "Queens_Gambit_Declined", caro: "Caro-Kann_Defense", london: "London_System", scotch: "Scotch_Game", vienna: "Vienna_Game", scandinavian: "Scandinavian_Defense", pirc: "Pirc_Defense", kid: "Kings_Indian_Defense", slav: "Slav_Defense", english: "English_Opening", dutch: "Dutch_Defense", philidor: "Philidor_Defense" };

// Personal daily plan, derived only from this user's recorded results.
export async function GET(req: Request) {
  return corpusRoute(req, { schema: emptySchema, limit: 60, name: "plan" }, async ({ admin, profile }) => {
    const midnight = new Date(); midnight.setUTCHours(0, 0, 0, 0);
    const since = midnight.toISOString(), now = new Date().toISOString();
    const [stats, today, due, played, evals, tags] = await Promise.all([
      admin.rpc("corpus_user_stats", { p_user: profile.id }),
      admin.from("corpus_attempts").select("mode, theme, themes, openings").eq("user_id", profile.id).gte("created_at", since).order("id", { ascending: false }).limit(500),
      admin.from("review_state").select("item_id", { count: "exact", head: true }).eq("user_id", profile.id).gte("item_id", REF_BASE).lte("due_at", now),
      admin.from("opening_progress").select("opening_id").eq("user_id", profile.id),
      admin.from("corpus_eval_answers").select("id", { count: "exact", head: true }).eq("user_id", profile.id).gte("created_at", since),
      openingTags(admin)]);
    for (const r of [stats, today, due, played, evals]) if (r.error) throw new Error(r.error.message);
    const have = new Set(tags.map((t) => t.tag)), mine = (played.data ?? []).map((r) => TAG[r.opening_id]).filter((t) => have.has(t));
    const themes = stats.data.themes as ThemeStat[], rows = today.data ?? [];
    return {
      weaknesses: weaknesses(themes).slice(0, 5),
      steps: buildPlan({ day: Math.floor(midnight.getTime() / 86_400_000), due: due.count ?? 0, themes, openings: mine.length ? mine : Object.values(TAG).filter((t) => have.has(t)), dailyDone: rows.some((r) => r.mode === "daily"), today: rows, evaluationsToday: evals.count ?? 0 }),
    };
  });
}
