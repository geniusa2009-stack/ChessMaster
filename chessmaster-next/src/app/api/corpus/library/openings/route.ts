import { corpusRoute } from "@/lib/corpus/http.server";
import { isAdmin } from "@/lib/auth/getUser";
import { libraryAccess } from "@/lib/corpus/store.server";
import { openingSearchSchema } from "@/features/corpus/lib/schemas";

export const runtime = "nodejs";

// ECO / name search over opening lines. Locked for everyone but administrators until the dataset's rights are cleared.
export async function GET(req: Request) {
  return corpusRoute(req, { schema: openingSearchSchema, limit: 90, name: "lib-openings" }, async ({ admin, profile, input }) => {
    const ds = await libraryAccess(admin, "openings", isAdmin(profile));
    if (!ds) return { locked: true, openings: [], next: null };
    let q = admin.from("corpus_openings").select("id, eco, name, uci, san, ply").eq("dataset_id", ds.id).gt("id", input.after).order("id").limit(30);
    if (input.eco) q = q.like("eco", input.eco.toUpperCase() + "%");
    if (input.q) q = q.ilike("name", `%${input.q.replace(/[%_\\]/g, "\\$&")}%`);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return { locked: false, restricted: ds.restricted, openings: data, next: data.length === 30 ? data[29].id : null };
  });
}
