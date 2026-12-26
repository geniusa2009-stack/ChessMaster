import { corpusRoute, HttpError } from "@/lib/corpus/http.server";
import { isAdmin } from "@/lib/auth/getUser";
import { libraryAccess } from "@/lib/corpus/store.server";
import { Chess } from "chess.js";
import { idSchema } from "@/features/corpus/lib/schemas";

export const runtime = "nodejs";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return corpusRoute(req, { schema: idSchema, limit: 90, name: "lib-game", input: await params }, async ({ admin, profile, input }) => {
    const ds = await libraryAccess(admin, "games", isAdmin(profile));
    if (!ds) return { locked: true };
    const { data: g, error } = await admin.from("corpus_games").select("id, white, black, event, site, date, result, eco, white_elo, black_elo, moves").eq("dataset_id", ds.id).eq("id", input.id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!g) throw new HttpError(404, "No such game");
    const c = new Chess(), moves = (g.moves as string).split(" ").map((u) => { const m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); return { uci: u, san: m.san, fen: m.after }; });
    return { locked: false, restricted: ds.restricted, game: { ...g, moves } };
  });
}
