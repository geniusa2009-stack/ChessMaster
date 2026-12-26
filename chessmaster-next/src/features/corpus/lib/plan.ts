// Deterministic daily plan built from the user's own recorded results.
import { THEME_GROUPS } from "@/features/corpus/lib/themes";

export interface ThemeStat { theme: string; attempts: number; fails: number }
export interface PlanStep { kind: "review" | "daily" | "weakness" | "calculation" | "endgame" | "opening" | "evaluation"; theme?: string; opening?: string; target: number; done: number; reason: "due" | "missed" | "rotation" | "every_day" }
export interface PlanInput {
  day: number; due: number; themes: ThemeStat[]; openings: string[]; dailyDone: boolean;
  today: { mode: string; theme: string; themes: string[]; openings: string[] }[]; evaluationsToday: number;
}
const ENDGAMES = THEME_GROUPS.find((g) => g.key === "endgames")!.themes.filter((t) => t !== "endgame");
const CALC = ["long", "veryLong", "quietMove"];
const START = ["fork", "pin", "mateIn2", "hangingPiece", "discoveredAttack"]; // rotation used until there is evidence

export const failRate = (s: ThemeStat) => s.fails / Math.max(1, s.attempts);
export function weaknesses(themes: ThemeStat[]): ThemeStat[] {
  return themes.filter((s) => s.attempts >= 3 && failRate(s) >= 0.4).sort((a, b) => failRate(b) - failRate(a) || b.attempts - a.attempts);
}
export function buildPlan(p: PlanInput): PlanStep[] {
  const pick = <T,>(xs: readonly T[]) => xs[p.day % xs.length], done = (t: string) => p.today.filter((x) => x.theme === t && x.mode === "training").length;
  const weak = weaknesses(p.themes), reviewed = p.today.filter((x) => x.mode === "review").length, steps: PlanStep[] = [];
  if (p.due || reviewed) steps.push({ kind: "review", target: Math.min(10, p.due + reviewed), done: Math.min(10, reviewed), reason: "due" });
  steps.push({ kind: "daily", target: 1, done: p.dailyDone ? 1 : 0, reason: "every_day" });
  const main = weak.filter((w) => !ENDGAMES.includes(w.theme as never)).slice(0, 2);
  if (main.length) for (const w of main) steps.push({ kind: "weakness", theme: w.theme, target: 5, done: done(w.theme), reason: "missed" });
  else steps.push({ kind: "weakness", theme: pick(START), target: 5, done: done(pick(START)), reason: "rotation" });
  const calc = pick(CALC); steps.push({ kind: "calculation", theme: calc, target: 3, done: p.today.filter((x) => x.themes.includes(calc)).length, reason: "rotation" });
  const end = weak.find((w) => ENDGAMES.includes(w.theme as never))?.theme; const e = end ?? pick(ENDGAMES);
  steps.push({ kind: "endgame", theme: e, target: 3, done: done(e), reason: end ? "missed" : "rotation" });
  if (p.openings.length) steps.push({ kind: "opening", opening: pick(p.openings), target: 3, done: p.today.filter((x) => x.openings.includes(pick(p.openings))).length, reason: "rotation" });
  steps.push({ kind: "evaluation", target: 5, done: p.evaluationsToday, reason: "rotation" });
  return steps.map((s) => ({ ...s, done: Math.min(s.done, s.target) }));
}
