import { corpusRoute, HttpError } from "@/lib/corpus/http.server";
import { getServe, settle, solvedView } from "@/lib/corpus/puzzles.server";
import { getPuzzle } from "@/lib/corpus/store.server";
import { refSchema } from "@/features/corpus/lib/schemas";

export const runtime = "nodejs";

// Giving up counts as a miss, then shows the solution.
export async function POST(req: Request) {
  return corpusRoute(req, { schema: refSchema, limit: 60, name: "reveal" }, async ({ admin, profile, input }) => {
    const [s, p] = [await getServe(admin, profile.id, input.ref), await getPuzzle(admin, input.ref)];
    if (!p) throw new HttpError(404, "No such puzzle");
    return s.status === "open" ? settle(admin, profile.id, p, false) : { status: s.status, applied: false, solution: await solvedView(admin, p) };
  });
}
