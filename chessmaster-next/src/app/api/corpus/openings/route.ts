import { corpusRoute } from "@/lib/corpus/http.server";
import { openingTags } from "@/lib/corpus/store.server";
import { openingSearchSchema } from "@/features/corpus/lib/schemas";

export const runtime = "nodejs";

// Openings that have real puzzles (tags come from the CC0 puzzle records).
export async function GET(req: Request) {
  return corpusRoute(req, { schema: openingSearchSchema, limit: 120, name: "openings" }, async ({ admin, input }) => {
    const all = (await openingTags(admin)).map((t) => t.tag), set = new Set(all), q = (input.q ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const isFamily = (t: string) => { const p = t.split("_"); for (let i = 1; i < p.length; i++) if (set.has(p.slice(0, i).join("_"))) return false; return true; };
    const hits = all.filter((t) => (q ? t.toLowerCase().replace(/[^a-z0-9]+/g, " ").includes(q) : isFamily(t))).sort();
    return { total: all.length, openings: hits.slice(0, 200) };
  });
}
