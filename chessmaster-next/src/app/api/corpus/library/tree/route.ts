import { corpusRoute, HttpError } from "@/lib/corpus/http.server";
import { isAdmin } from "@/lib/auth/getUser";
import { libraryAccess } from "@/lib/corpus/store.server";
import { Chess } from "chess.js";
import { treeSchema } from "@/features/corpus/lib/schemas";

export const runtime = "nodejs";

export async function GET(req: Request) {
  return corpusRoute(req, { schema: treeSchema, limit: 180, name: "lib-tree" }, async ({ admin, profile, input }) => {
    const ds = await libraryAccess(admin, "openings", isAdmin(profile));
    if (!ds) return { locked: true, name: null, moves: [] };
    const moves = input.moves.trim(), g = new Chess();
    try { for (const m of moves ? moves.split(" ") : []) g.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }); } catch { throw new HttpError(422, "Illegal move sequence"); }
    const [next, here] = await Promise.all([admin.rpc("corpus_opening_tree", { p_dataset: ds.id, p_moves: moves }), admin.from("corpus_openings").select("eco, name").eq("dataset_id", ds.id).eq("uci", moves).limit(1)]);
    if (next.error || here.error) throw new Error((next.error ?? here.error)!.message);
    return { locked: false, restricted: ds.restricted, fen: g.fen(), name: here.data[0] ?? null, moves: next.data };
  });
}
