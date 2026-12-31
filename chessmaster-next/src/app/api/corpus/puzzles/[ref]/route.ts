import { corpusRoute, HttpError } from "@/lib/corpus/http.server";
import { getServe, publicView, solvedView } from "@/lib/corpus/puzzles.server";
import { getPuzzle } from "@/lib/corpus/store.server";
import { refSchema } from "@/features/corpus/lib/schemas";

export const runtime = "nodejs";

// Re-opens a finished puzzle from the user's own history. Unfinished puzzles never expose their solution here.
export async function GET(req: Request, { params }: { params: Promise<{ ref: string }> }) {
  return corpusRoute(req, { schema: refSchema, limit: 120, name: "puzzle", input: await params }, async ({ admin, profile, input }) => {
    const [s, p] = [await getServe(admin, profile.id, input.ref), await getPuzzle(admin, input.ref)];
    if (!p) throw new HttpError(404, "No such puzzle");
    return { puzzle: publicView(p, s), ...(s.status === "open" ? {} : { solution: await solvedView(admin, p) }) };
  });
}
