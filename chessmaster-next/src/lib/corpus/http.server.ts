import "server-only";
import { NextResponse } from "next/server";
import type { z } from "zod";
import { getAuthedProfile, type AuthedProfile } from "@/lib/auth/getUser";
import { rateLimit, clientIp } from "@/lib/security/rateLimit";
import { createAdminClient } from "@/lib/supabase/admin";
import type { SupabaseClient } from "@supabase/supabase-js";

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

interface Ctx<T> { profile: AuthedProfile; admin: SupabaseClient; input: T }

// Every corpus endpoint goes through here: session check, per-user rate limit, bounded validated input,
// and errors that never leak database details.
export async function corpusRoute<S extends z.ZodTypeAny>(req: Request, opt: { schema: S; limit: number; name: string; input?: unknown }, run: (c: Ctx<z.infer<S>>) => Promise<unknown>) {
  try {
    const profile = await getAuthedProfile();
    if (!profile) throw new HttpError(401, "Unauthorized");
    const rl = rateLimit(`corpus:${opt.name}:${profile.id}:${clientIp(req)}`, opt.limit, 60_000);
    if (!rl.ok) return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": String(rl.retryAfter) } });
    let raw = opt.input;
    if (raw === undefined) {
      if (req.method === "GET") raw = Object.fromEntries(new URL(req.url).searchParams);
      else {
        const text = await req.text();
        if (text.length > 4096) throw new HttpError(413, "Request too large");
        try { raw = text ? JSON.parse(text) : {}; } catch { throw new HttpError(400, "Invalid JSON"); }
      }
    }
    const parsed = opt.schema.safeParse(raw);
    if (!parsed.success) throw new HttpError(422, "Invalid request");
    return NextResponse.json(await run({ profile, admin: createAdminClient(), input: parsed.data }), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error(`[corpus:${opt.name}]`, e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Corpus service unavailable" }, { status: 503 });
  }
}
