"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useI18n } from "@/i18n/I18nProvider";
import { openingName, themeName } from "@/features/corpus/lib/themeNames";
import { EVAL_BANDS, type EvalBand } from "@/features/corpus/lib/evalBand";
import type { PlanStep, ThemeStat } from "@/features/corpus/lib/plan";
import { call, formatScore } from "./api";
import { PlayBoard } from "./PlayBoard";

const href = (s: PlanStep) => s.kind === "review" ? "/puzzles?tab=review" : s.kind === "daily" ? "/puzzles?tab=daily" : s.kind === "evaluation" ? "#evaluate" : "/puzzles?tab=training&" + (s.opening ? "opening=" + encodeURIComponent(s.opening) : "theme=" + s.theme);
export function Plan() {
  const { t, locale } = useI18n();
  const [d, setD] = useState<{ steps: PlanStep[]; weaknesses: ThemeStat[] } | null>(null), [err, setErr] = useState(false);
  const load = useCallback(() => { setErr(false); call<{ steps: PlanStep[]; weaknesses: ThemeStat[] }>("plan").then(setD).catch(() => setErr(true)); }, []);
  useEffect(load, [load]);
  return (
    <section className="cm-panel" style={{ padding: 20 }}>
      <h2 className="cx-h2">{t("cx.plan.title")}</h2>
      {err ? <><p className="cx-bad">{t("cx.error")}</p><button className="cm-btn" onClick={load}>{t("common.retry")}</button></> : !d ? <p className="cx-muted">{t("cx.loadingShort")}</p> : <>
        {d.steps.map((s) => { const x = s.opening ? openingName(s.opening) : s.theme ? themeName(s.theme, locale) : "", done = s.done >= s.target; return (
          <div key={s.kind + x} className="cx-row">
            <div style={{ flex: 1, minWidth: 180 }}><div style={{ fontWeight: 600 }}>{t(`cx.plan.${s.kind}`, { x })}</div><div className="cx-muted">{t(`cx.plan.why.${s.reason}`)}</div></div>
            <span style={{ fontVariantNumeric: "tabular-nums" }} dir="ltr">{s.done} / {s.target}</span>
            {done ? <span className="cx-good" style={{ minWidth: 70, textAlign: "center" }}>✓ {t("cx.plan.done")}</span> : s.kind === "evaluation" ? <a className="cm-btn cx-alt" href="#evaluate">{t("cx.plan.go")}</a> : <Link className="cm-btn cx-alt" href={href(s)}>{t("cx.plan.go")}</Link>}
          </div>); })}
        {d.weaknesses.length > 0 && <div style={{ marginTop: 14 }}><h3 className="cx-h3">{t("cx.plan.weak")}</h3><div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>{d.weaknesses.map((w) => <Link key={w.theme} className="cx-tag" href={"/puzzles?tab=training&theme=" + w.theme}>{themeName(w.theme, locale)} · {Math.round((w.fails / w.attempts) * 100)}%</Link>)}</div></div>}
      </>}
    </section>
  );
}

interface Verdict { correct: boolean; answer: EvalBand; cp: number; depth: number; best: string }
export function EvaluationExercise() {
  const { t } = useI18n();
  const [on, setOn] = useState(false), [p, setP] = useState<{ id: number; fen: string } | null>(null), [n, setN] = useState({ answered: 0, correct: 0 });
  const [r, setR] = useState<Verdict | null>(null), [state, setState] = useState<"idle" | "busy" | "empty" | "error">("idle");
  const next = async () => { setOn(true); setState("busy"); setR(null); try { const x = await call<{ position: { id: number; fen: string } | null; answered: number; correct: number }>("eval/exercise"); setP(x.position); setN(x); setState(x.position ? "idle" : "empty"); } catch { setState("error"); } };
  const answer = async (guess: EvalBand) => { setState("busy"); try { const v = await call<Verdict>("eval/exercise", { id: p!.id, guess }); setR(v); setN((x) => ({ answered: x.answered + 1, correct: x.correct + (v.correct ? 1 : 0) })); setState("idle"); } catch { setState("error"); } };
  return (
    <section id="evaluate" className="cm-panel" style={{ padding: 20, display: "grid", gap: 12 }}>
      <h2 className="cx-h2">{t("cx.ev.title")}</h2>
      <p className="cx-muted" style={{ margin: 0 }}>{t("cx.ev.info")}</p>
      {state === "empty" && <p>{t("cx.ev.none")}</p>}{state === "error" && <p className="cx-bad" role="alert">{t("cx.error")}</p>}
      {!on || (!p && state !== "busy") ? <button className="cm-btn" style={{ justifySelf: "start" }} onClick={next}>{t("cx.ev.start")}</button> : p && (
        <div style={{ display: "flex", gap: 20, flexWrap: "wrap" }}>
          <div style={{ flex: "1 1 280px", maxWidth: 420 }}><PlayBoard fen={p.fen} disabled onMove={() => {}} /></div>
          <div style={{ flex: "1 1 200px", display: "grid", gap: 8, alignContent: "start" }} aria-live="polite">
            <div>{t(p.fen.split(" ")[1] === "w" ? "cx.toMove.w" : "cx.toMove.b")}</div>
            {!r ? EVAL_BANDS.map((b) => <button key={b} className="cm-btn cx-alt" disabled={state === "busy"} onClick={() => answer(b)}>{t(`cx.ev.${b}`)}</button>) : <>
              <b className={r.correct ? "cx-good" : "cx-bad"}>{r.correct ? t("cx.ev.right") : t("cx.ev.wrong", { x: t(`cx.ev.${r.answer}`) })}</b>
              <div style={{ fontSize: 14 }}>{t("cx.ev.detail", { cp: formatScore({ cp: r.cp, mate: null }), d: r.depth, m: r.best })}</div>
              <Link href={"/analysis?fen=" + encodeURIComponent(p.fen)} className="cm-btn cx-alt">{t("cx.analyse")}</Link><button className="cm-btn" onClick={next}>{t("cx.ev.next")}</button></>}
            <div className="cx-muted">{t("cx.ev.score", { c: n.correct, n: n.answered })}</div>
          </div>
        </div>)}
    </section>
  );
}
