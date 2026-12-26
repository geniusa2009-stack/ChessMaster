import { corpusRoute } from "@/lib/corpus/http.server";
import { runSchema } from "@/features/corpus/lib/schemas";

export const runtime = "nodejs";

// Starts a timed or streak challenge. The clock and the score live on the server.
export async function POST(req: Request) {
  return corpusRoute(req, { schema: runSchema, limit: 20, name: "runs" }, async ({ admin, profile, input }) => {
    await admin.from("corpus_runs").update({ finished: true }).eq("user_id", profile.id).eq("finished", false);
    const minutes = input.kind === "timed3" ? 3 : input.kind === "timed5" ? 5 : null;
    const { data, error } = await admin.from("corpus_runs").insert({ user_id: profile.id, kind: input.kind, ends_at: minutes ? new Date(Date.now() + minutes * 60_000).toISOString() : null }).select("id, kind, score, strikes, finished, ends_at").single();
    if (error) throw new Error(error.message);
    return { run: data, now: new Date().toISOString() };
  });
}
