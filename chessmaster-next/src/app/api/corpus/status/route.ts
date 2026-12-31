import { corpusRoute } from "@/lib/corpus/http.server";
import { coverage } from "@/lib/corpus/store.server";
import { emptySchema } from "@/features/corpus/lib/schemas";
import { isAdmin } from "@/lib/auth/getUser";

export const runtime = "nodejs";

// Real dataset coverage. Archived, imported, indexed and public are separate counts and are never merged.
export async function GET(req: Request) {
  return corpusRoute(req, { schema: emptySchema, limit: 60, name: "status" }, async ({ admin, profile }) => {
    const rows = await coverage(admin);
    return { datasets: (isAdmin(profile) ? rows : rows.filter((r) => r.public_enabled)).map((r) => ({ key: r.key, domain: r.domain, title: r.title, sourceUrl: r.source_url, rights: r.rights_status, attribution: r.attribution, snapshot: r.snapshot.slice(0, 12), public: r.public_enabled,
      archived: r.archived_records, archivedAssets: r.archived_assets, importedAssets: r.imported_assets, imported: r.imported_records, indexed: r.indexed_records, accessible: r.public_records, duplicates: r.duplicates, rejected: r.rejected, lastImport: r.last_import })) };
  });
}
