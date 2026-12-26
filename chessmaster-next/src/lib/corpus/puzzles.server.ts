import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AuthedProfile } from "@/lib/auth/getUser";
import { HttpError } from "@/lib/corpus/http.server";
import { getPuzzle, openingIds, openingTags, pickPuzzle, type Puzzle } from "@/lib/corpus/store.server";
import { explain, runRating, targetRating } from "@/features/corpus/lib/judge";
import { BAND_RANGES, bandOf, domainOf, primaryTheme, type Band } from "@/features/corpus/lib/themes";
import { REF_BASE } from "@/features/corpus/lib/puzzleCodec";
import { recordTrainingOutcome } from "@/lib/training/record";
import { puzzleXp } from "@/features/puzzles/lib/validate";

export type Mode = "training" | "daily" | "review" | "timed3" | "timed5" | "streak";
export interface Serve { puzzle_ref: number; source_id: string; mode: Mode; run_id: string | null; status: "open" | "solved" | "failed"; rated: boolean; hints: number; served_at: string }
const SERVE = "puzzle_ref, source_id, mode, run_id, status, rated, hints, served_at";

function ok<T>(r: { data: T | null; error: { message: string } | null }): T { if (r.error) throw new Error(r.error.message); return r.data as T; }

// What the browser may know BEFORE solving: position, the opponent's last move and the rating. No themes, id or solution.
export function publicView(p: Puzzle, s: Serve) {
  return { ref: p.ref, fen: p.displayFen, previousFen: p.fen, setup: { from: p.moves[0].slice(0, 2), to: p.moves[0].slice(2, 4), san: p.sans[0] }, rating: p.rating, solverMoves: p.moves.length / 2, mode: s.mode, rated: s.rated, hints: s.hints, status: s.status };
}
// Full record, only for a puzzle this user has finished.
export async function solvedView(admin: SupabaseClient, p: Puzzle) {
  const names = new Map((await openingTags(admin)).map((t) => [t.id, t.tag]));
  return { sourceId: p.sourceId, sourceUrl: `https://lichess.org/training/${p.sourceId}`, themes: p.themes, openings: p.openings.map((o) => names.get(o)).filter((x): x is string => !!x), popularity: p.popularity, plays: p.plays, moves: p.moves.slice(1), explanation: explain(p.fen, p.moves) };
}

export async function getServe(admin: SupabaseClient, userId: string, ref: number): Promise<Serve> {
  const s = ok(await admin.from("corpus_serves").select(SERVE).eq("user_id", userId).eq("puzzle_ref", ref).maybeSingle()) as Serve | null;
  if (!s) throw new HttpError(404, "Puzzle was not served to you");
  return s;
}
async function serve(admin: SupabaseClient, userId: string, p: Puzzle, mode: Mode, runId: string | null, rated: boolean): Promise<Serve> {
  return ok(await admin.from("corpus_serves").upsert({ user_id: userId, puzzle_ref: p.ref, source_id: p.sourceId, mode, run_id: runId, status: "open", rated, hints: 0, served_at: new Date().toISOString() }).select(SERVE).single()) as Serve;
}

export interface NextInput { mode: Mode; band?: Band; min?: number; max?: number; theme?: string; opening?: string; runId?: string; ref?: number }

export async function nextPuzzle(admin: SupabaseClient, profile: AuthedProfile, q: NextInput) {
  const reply = async (p: Puzzle, s: Serve, reason: string, extra: object = {}) => ({ puzzle: publicView(p, s), reason, ...(s.status !== "open" ? { solution: await solvedView(admin, p) } : {}), ...extra });

  if (q.mode === "daily") {
    const day = new Date().toISOString().slice(0, 10);
    const read = async () => (ok(await admin.from("corpus_daily").select("puzzle_ref").eq("day", day).maybeSingle()) as { puzzle_ref: number } | null)?.puzzle_ref;
    let ref = await read();
    if (!ref) {
      const p = await pickPuzzle(admin, null, { min: 1300, max: 1800, minPopularity: 90 });
      if (!p) throw new HttpError(404, "No puzzles are imported yet");
      await admin.from("corpus_daily").insert({ day, puzzle_ref: p.ref }); // unique per day: a concurrent insert simply loses
      ref = await read();
    }
    const p = ref ? await getPuzzle(admin, ref) : null;
    if (!p) throw new HttpError(404, "No puzzles are imported yet");
    const old = ok(await admin.from("corpus_serves").select(SERVE).eq("user_id", profile.id).eq("puzzle_ref", p.ref).maybeSingle()) as Serve | null;
    return reply(p, old ?? await serve(admin, profile.id, p, "daily", null, true), "daily", { day });
  }

  if (q.mode === "review") {
    const now = new Date().toISOString();
    const due = admin.from("review_state").select("item_id", { count: "exact" }).eq("user_id", profile.id).eq("item_kind", "puzzle").lte("due_at", now);
    const r = await (q.ref ? due.eq("item_id", q.ref) : due.gte("item_id", REF_BASE)).order("due_at").limit(1);
    const id = (ok(r) as { item_id: number }[])[0]?.item_id;
    const p = id ? await getPuzzle(admin, id) : null;
    if (!p) return { puzzle: null, reason: "nothing_due", due: 0 };
    return reply(p, await serve(admin, profile.id, p, "review", null, false), "due_review", { due: r.count ?? 1 });
  }

  if (q.mode !== "training") {
    const run = q.runId ? ok(await admin.from("corpus_runs").select("id, kind, score, strikes, finished, ends_at").eq("id", q.runId).eq("user_id", profile.id).maybeSingle()) as { id: string; kind: string; score: number; strikes: number; finished: boolean; ends_at: string | null } | null : null;
    if (!run || run.kind !== q.mode) throw new HttpError(404, "Challenge not found");
    if (!run.finished && run.ends_at && Date.parse(run.ends_at) < Date.now()) { await admin.from("corpus_runs").update({ finished: true }).eq("id", run.id); run.finished = true; }
    if (run.finished) return { puzzle: null, reason: "run_finished", run };
    const open = ok(await admin.from("corpus_serves").select(SERVE).eq("user_id", profile.id).eq("run_id", run.id).eq("status", "open").limit(1).maybeSingle()) as Serve | null;
    if (open) { const p = await getPuzzle(admin, open.puzzle_ref); if (p) return reply(p, open, "challenge", { run }); } // no skipping inside a run
    const at = runRating(run.kind, run.score), p = await pickPuzzle(admin, profile.id, { min: at - 60, max: at + 60 });
    if (!p) throw new HttpError(404, "No matching puzzle found");
    return reply(p, await serve(admin, profile.id, p, q.mode, run.id, false), "challenge", { run });
  }

  // training
  const openings = q.opening ? await openingIds(admin, q.opening) : undefined;
  if (openings && !openings.length) throw new HttpError(404, "Unknown opening");
  const { data: st } = await admin.from("profiles").select("puzzle_rating").eq("id", profile.id).single();
  const recent = ok(await admin.from("corpus_attempts").select("outcome, theme").eq("user_id", profile.id).order("id", { ascending: false }).limit(60)) as { outcome: string; theme: string }[];
  const target = targetRating(st?.puzzle_rating ?? 1200, recent.map((r) => r.outcome === "success"));
  let [min, max] = q.band ? BAND_RANGES[q.band] : q.min !== undefined || q.max !== undefined ? [q.min ?? 300, q.max ?? 3400] : [target - 100, target + 100];
  if (min > max) [min, max] = [max, min];

  // Resume an unfinished puzzle instead of letting a reload dodge it.
  const open = ok(await admin.from("corpus_serves").select(SERVE).eq("user_id", profile.id).eq("mode", "training").eq("status", "open").order("served_at", { ascending: false }).limit(1).maybeSingle()) as Serve | null;
  if (open) {
    const p = await getPuzzle(admin, open.puzzle_ref);
    if (p && (!q.theme || p.themes.includes(q.theme)) && (!openings || p.openings.some((o) => openings.includes(o))) && (q.theme || q.opening || (p.rating >= min && p.rating <= max))) return reply(p, open, "resume", { target });
  }
  let reason = q.theme || q.opening ? "filter" : "adaptive", theme = q.theme;
  if (reason === "adaptive" && !q.band && q.min === undefined && Math.random() < 0.3) {
    const weak = weakThemes(recent)[0];
    if (weak) { theme = weak; reason = "weakness"; }
  }
  const filter = { themes: theme ? [theme] : undefined, openings };
  const p = await pickPuzzle(admin, profile.id, { min, max, ...filter })
    ?? (q.band || q.min !== undefined || q.max !== undefined ? null : await pickPuzzle(admin, profile.id, { min: min - 300, max: max + 300, ...filter }) ?? await pickPuzzle(admin, profile.id, { min: 300, max: 3400, ...filter }));
  if (!p) throw new HttpError(404, "No matching puzzle found");
  return reply(p, await serve(admin, profile.id, p, "training", null, true), reason, { target });
}

export function weakThemes(rows: { outcome: string; theme: string }[], min = 3): string[] {
  const m = new Map<string, [number, number]>();
  for (const r of rows) { const v = m.get(r.theme) ?? [0, 0]; v[0]++; if (r.outcome === "fail") v[1]++; m.set(r.theme, v); }
  return [...m].filter(([, [n, f]]) => n >= min && f / n >= 0.4).sort((a, b) => b[1][1] / b[1][0] - a[1][1] / a[1][0] || b[1][0] - a[1][0]).map(([t]) => t);
}

export async function settle(admin: SupabaseClient, userId: string, p: Puzzle, success: boolean, wrong?: string) {
  const theme = primaryTheme(p.themes), domain = domainOf(p.themes);
  const done = await solvedView(admin, p);
  const r = (ok(await admin.rpc("corpus_finish_puzzle", { p_user: userId, p_ref: p.ref, p_success: success, p_theme: theme, p_domain: domain, p_rating: p.rating, p_xp: puzzleXp(p.rating), p_wrong: wrong ?? null, p_themes: p.themes, p_openings: done.openings })) as Record<string, unknown>[])[0];
  if (!r) throw new HttpError(404, "Puzzle was not served to you");
  if (r.applied) {
    const s = await getServe(admin, userId, p.ref);
    await recordTrainingOutcome(admin, userId, p.ref, theme, bandOf(p.rating), success && s.hints === 0 ? "success" : "fail", domain, { onlyMissed: true });
  }
  return { status: r.status, applied: r.applied, xpAwarded: r.xp_awarded, xp: r.xp, puzzleRating: r.puzzle_rating, ratingDelta: r.rating_delta, streak: r.streak, bestStreak: r.best_streak,
    run: r.run_score === null ? null : { score: r.run_score, strikes: r.run_strikes, finished: r.run_finished }, solution: done };
}
