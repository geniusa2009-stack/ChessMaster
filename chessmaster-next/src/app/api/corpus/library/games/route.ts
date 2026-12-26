import { corpusRoute, HttpError } from "@/lib/corpus/http.server";
import { isAdmin } from "@/lib/auth/getUser";
import { libraryAccess } from "@/lib/corpus/store.server";
import { Chess } from "chess.js";
import { positionKey } from "@/features/corpus/lib/evalCodec";
import { gameSearchSchema } from "@/features/corpus/lib/schemas";

export const runtime = "nodejs";

// Search by player/event text, ECO, or exact position (first 40 plies are indexed).
export async function GET(req: Request) {
  return corpusRoute(req, { schema: gameSearchSchema, limit: 60, name: "lib-games" }, async ({ admin, profile, input }) => {
    const ds = await libraryAccess(admin, "games", isAdmin(profile));
    if (!ds) return { locked: true, games: [], next: null };
    let key: string | null = null;
    if (input.fen) { try { const k = positionKey(new Chess(input.fen).fen()); key = String((BigInt(k.bucket) << BigInt(48)) | BigInt(k.tail)); } catch { throw new HttpError(422, "Invalid position"); } }
    const { data, error } = await admin.rpc("corpus_search_games", { p_dataset: ds.id, p_text: input.q || null, p_eco: input.eco?.toUpperCase() ?? null, p_position: key, p_after: input.after, p_limit: 20 });
    if (error) throw new Error(error.message);
    return { locked: false, restricted: ds.restricted, games: data, next: data.length === 20 ? data[19].id : null };
  });
}
