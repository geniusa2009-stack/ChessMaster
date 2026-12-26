"use client";
import type { Band } from "@/features/corpus/lib/themes";

export type Mode = "training" | "daily" | "review" | "timed3" | "timed5" | "streak";
export type RunKind = "timed3" | "timed5" | "streak";
export interface PublicPuzzle { ref: number; fen: string; previousFen: string; setup: { from: string; to: string; san: string }; rating: number; solverMoves: number; mode: Mode; rated: boolean; hints: number; status: "open" | "solved" | "failed" }
export interface Step { san: string; uci: string; solver: boolean; captured?: string; promotion?: string; check: boolean; mate: boolean; forks: string[]; onlyMove: boolean }
export interface Solution { sourceId: string; sourceUrl: string; themes: string[]; openings: string[]; moves: string[]; explanation: { steps: Step[]; materialGain: number; mate: boolean } }
export interface Run { id: string; kind: RunKind; score: number; strikes: number; finished: boolean; ends_at: string | null }
export interface NextResult { puzzle: PublicPuzzle | null; reason: string; solution?: Solution; run?: Run; due?: number }
export interface AttemptResult { status: "progress" | "solved" | "failed"; reply?: string; alternative?: boolean; xpAwarded?: number; puzzleRating?: number; ratingDelta?: number; streak?: number; bestStreak?: number; run?: { score: number; strikes: number; finished: boolean } | null; solution?: Solution }
export interface NextQuery { mode: Mode; band?: Band; theme?: string; opening?: string; runId?: string; ref?: number }
export interface Attempt { id: number; puzzle_ref: number; mode: Mode; outcome: "success" | "fail"; theme: string; puzzle_rating: number; rating_before: number; rating_after: number; hints: number; ms: number; created_at: string }
export interface UserStats { attempts: number; solved: number; failed: number; distinct_solved: number; avg_ms: number; today: number; themes: { theme: string; attempts: number; fails: number }[]; rating_history: number[]; best_runs: Partial<Record<RunKind, number>> }
export interface History { attempts: Attempt[]; next: number | null; stats: UserStats; due: number; rating: number; streak: number; bestStreak: number }
export interface Line { uci: string; cp: number | null; mate: number | null; san: string[] }
export interface EvalResult { fen: string; stored: { depth: number; lines: Line[] } | null; moves: { uci: string; san: string; cp: number | null; mate: number | null; depth: number }[] }
export interface Dataset { key: string; domain: string; title: string; sourceUrl: string; rights: string; attribution: string; public: boolean; archived: number | null; archivedAssets: number; importedAssets: number; imported: number; indexed: number; accessible: number; lastImport: string | null }

export class ApiError extends Error { status: number; constructor(status: number, m: string) { super(m); this.status = status; } }
export async function call<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch("/api/corpus/" + path, body === undefined ? { cache: "no-store" } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, data?.error || "Request failed");
  return data as T;
}
export const query = (o: Record<string, string | number | undefined>) => { const s = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== "") s.set(k, String(v)); return s.size ? "?" + s : ""; };
export const formatScore = (s: { cp: number | null; mate: number | null }) => (s.mate !== null ? (s.mate < 0 ? "-" : "") + "M" + Math.abs(s.mate) : ((s.cp ?? 0) > 0 ? "+" : "") + ((s.cp ?? 0) / 100).toFixed(2));
export const asCp = (s: { cp: number | null; mate: number | null }) => (s.mate !== null ? Math.sign(s.mate) * (10000 - Math.abs(s.mate)) : s.cp ?? 0);
