// Authenticated, verified access to corpus release assets. Tokens are only ever sent to api.github.com.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export interface Asset { name: string; size: number; sha256: string; api_url: string; records?: number; order?: number }
export interface Release {
  release_tag: string; repository: string; domain: string; source?: string; source_id?: string; source_url?: string;
  source_snapshot?: string; sha256?: string; redistribution_status: string; complete: boolean; canonical_records?: number; assets: Asset[];
}
export interface Catalog { schema_version: string; generated_at: string; releases: Release[] }

const CATALOG_REPO = "geniusa2009-stack/ChessMaster";
const CATALOG_PATH = "chessmaster-next/docs/corpus/github-corpus-catalog.json";

let cached: string | null = null;
export function githubToken(): string {
  if (cached) return cached;
  cached = process.env.CORPUS_GITHUB_TOKEN || process.env.GH_TOKEN || process.env.GITHUB_TOKEN || "";
  if (!cached) try { cached = execFileSync("gh", ["auth", "token", "--hostname", "github.com"], { encoding: "utf8" }).trim(); } catch { /* reported below */ }
  if (!cached) throw new Error("Set CORPUS_GITHUB_TOKEN (read-only contents access) or run `gh auth login`.");
  return cached;
}

async function api(url: string, accept: string, tries = 4): Promise<Response> {
  if (new URL(url).origin !== "https://api.github.com") throw new Error("Refusing to send credentials outside api.github.com");
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { headers: { Authorization: `Bearer ${githubToken()}`, Accept: accept, "X-GitHub-Api-Version": "2022-11-28" }, redirect: "follow" });
      if (r.ok) return r;
      if (i >= tries || (r.status < 500 && r.status !== 429)) throw Object.assign(new Error(`GitHub ${r.status} for ${new URL(url).pathname}`), { fatal: true });
    } catch (e) { if (i >= tries || (e as { fatal?: boolean }).fatal) throw e; }
    await new Promise((ok) => setTimeout(ok, 1000 * 2 ** i));
  }
}

// `ref` reads the live catalog from GitHub, so releases completed later are discovered without a code change.
export async function loadCatalog(from: { file?: string; ref?: string }): Promise<Catalog> {
  const text = from.file ? readFileSync(from.file, "utf8")
    : await (await api(`https://api.github.com/repos/${CATALOG_REPO}/contents/${CATALOG_PATH}?ref=${encodeURIComponent(from.ref ?? "codex/global-chess-corpus")}`, "application/vnd.github.raw+json")).text();
  const c = JSON.parse(text) as Catalog;
  if (c.schema_version !== "chessmaster-global-corpus-catalog-v1") throw new Error(`Unsupported catalog ${c.schema_version}`);
  return c;
}

// Streams an asset (never written to disk). The iterator THROWS at the end if size or SHA-256 differ,
// so callers must buffer or stage their output and commit only after normal completion.
export async function* streamAsset(asset: Asset, localDir?: string): AsyncGenerator<Buffer> {
  const h = createHash("sha256"); let size = 0;
  const local = localDir && join(localDir, asset.name);
  const src: AsyncIterable<Uint8Array> = local && existsSync(local) && statSync(local).size === asset.size
    ? createReadStream(local, { highWaterMark: 1 << 20 })
    : (await api(asset.api_url, "application/octet-stream")).body as unknown as AsyncIterable<Uint8Array>;
  for await (const c of src) { const b = Buffer.isBuffer(c) ? c : Buffer.from(c.buffer, c.byteOffset, c.byteLength); h.update(b); size += b.length; yield b; }
  if (size !== asset.size || h.digest("hex") !== asset.sha256) throw new Error(`Integrity check failed for ${asset.name}; nothing was imported from it`);
}
