import { corpusRoute } from "@/lib/corpus/http.server";
import { nextPuzzle } from "@/lib/corpus/puzzles.server";
import { nextSchema } from "@/features/corpus/lib/schemas";

export const runtime = "nodejs";

export async function POST(req: Request) {
  return corpusRoute(req, { schema: nextSchema, limit: 90, name: "next" }, ({ admin, profile, input }) => nextPuzzle(admin, profile, input));
}
