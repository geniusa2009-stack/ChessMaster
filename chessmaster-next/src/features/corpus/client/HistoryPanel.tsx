"use client";
import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { themeName } from "@/features/corpus/lib/themeNames";
import { call, query, type Attempt, type History, type PublicPuzzle, type Solution } from "./api";
import { Explanation } from "./Explanation";
import { PlayBoard } from "./PlayBoard";
import { ChessGame } from "@/features/chess/lib/chessCompat";

export function StatRow({ h }: { h: History }) {
  const { t } = useI18n(), s = h.stats;
  const cells: [string, string | number][] = [[t("cx.puzzleRating"), h.rating], [t("cx.h.solved"), s.solved], [t("cx.h.accuracy"), s.attempts ? Math.round((s.solved / s.attempts) * 100) + "%" : "–"], [t("cx.h.time"), s.attempts ? t("cx.h.seconds", { n: Math.round(s.avg_ms / 1000) }) : "–"], [t("cx.streak"), `${h.streak} (${t("cx.best", { n: h.bestStreak })})`]];
  return <dl className="cx-stats">{cells.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}
function Trend({ values }: { values: number[] }) {
  const { t } = useI18n();
  if (values.length < 2) return null;
  const lo = Math.min(...values), hi = Math.max(...values), y = (v: number) => 54 - ((v - lo) / Math.max(1, hi - lo)) * 48;
  return (
    <figure style={{ margin: 0 }} dir="ltr">
      <svg viewBox="0 0 300 60" role="img" aria-label={`${t("cx.h.trend", { n: values.length })}: ${values[0]} → ${values[values.length - 1]}`} style={{ width: "100%", height: 80 }} preserveAspectRatio="none">
        <polyline fill="none" stroke="var(--green-glow)" strokeWidth="2" vectorEffect="non-scaling-stroke" points={values.map((v, i) => `${(i / (values.length - 1)) * 300},${y(v)}`).join(" ")} />
      </svg>
      <figcaption className="cx-muted" style={{ display: "flex", justifyContent: "space-between" }}><span>{lo}–{hi}</span><span dir="auto">{t("cx.h.trend", { n: values.length })}</span></figcaption>
    </figure>
  );
}
export function HistoryPanel() {
  const { t, locale } = useI18n();
  const [h, setH] = useState<History | null>(null), [rows, setRows] = useState<Attempt[]>([]), [next, setNext] = useState<number | null>(null);
  const [missed, setMissed] = useState(false), [err, setErr] = useState(false), [open, setOpen] = useState<number | null>(null);
  const load = useCallback(async (before?: number) => {
    setErr(false);
    try { const r = await call<History>("puzzles/history" + query({ before, outcome: missed ? "fail" : undefined })); setH(r); setRows((x) => (before ? [...x, ...r.attempts] : r.attempts)); setNext(r.next); } catch { setErr(true); }
  }, [missed]);
  useEffect(() => { void load(); }, [load]);
  if (open !== null) return <Replay id={open} onBack={() => setOpen(null)} />;
  if (err && !h) return <div style={{ padding: 40 }}><p className="cx-bad">{t("cx.error")}</p><button className="cm-btn" onClick={() => load()}>{t("common.retry")}</button></div>;
  if (!h) return <p style={{ padding: 40 }}>{t("cx.loadingShort")}</p>;
  return (
    <div style={{ maxWidth: 980, margin: "0 auto", padding: 20, display: "grid", gap: 16 }}>
      <div className="cm-panel" style={{ padding: 18, display: "grid", gap: 16 }}><StatRow h={h} /><Trend values={h.stats.rating_history} /></div>
      {h.stats.themes.length > 0 && <div className="cm-panel" style={{ padding: 18 }}><h2 className="cx-h2">{t("cx.h.byTheme")}</h2><div style={{ display: "grid", gap: 8, marginTop: 10 }}>
        {h.stats.themes.slice(0, 8).map((x) => { const ok = Math.round((1 - x.fails / x.attempts) * 100); return <div key={x.theme} className="cx-bar"><span>{themeName(x.theme, locale)}</span><span className="cx-track"><span style={{ width: ok + "%" }} /></span><span className="cx-muted">{ok}% · {x.attempts}</span></div>; })}
      </div></div>}
      <div className="cm-panel" style={{ padding: 18, display: "grid", gap: 10 }}>
        <div role="group" style={{ display: "flex", gap: 8 }}>{[false, true].map((m) => <button key={String(m)} className={"cm-btn" + (missed === m ? "" : " cx-alt")} aria-pressed={missed === m} onClick={() => setMissed(m)}>{t(m ? "cx.h.missed" : "cx.h.all")}</button>)}</div>
        {!rows.length ? <p className="cx-muted">{t("cx.h.empty")}</p> : <div className="table-scroll"><table className="cx-table"><tbody>
          {rows.map((r) => <tr key={r.id}><td className={r.outcome === "success" ? "cx-good" : "cx-bad"}>{t(r.outcome === "success" ? "cx.h.solved" : "cx.h.miss")}</td><td>{themeName(r.theme, locale)}</td><td>{r.puzzle_rating}</td><td dir="ltr">{r.rating_after - r.rating_before > 0 ? "+" : ""}{r.rating_after - r.rating_before}</td><td>{new Date(r.created_at).toLocaleDateString(locale)}</td><td><button className="cm-btn cx-alt" onClick={() => setOpen(r.puzzle_ref)}>{t("cx.h.open")}</button></td></tr>)}
        </tbody></table></div>}
        {next && <button className="cm-btn cx-alt" onClick={() => load(next)}>{t("cx.h.more")}</button>}
      </div>
    </div>
  );
}
function Replay({ id, onBack }: { id: number; onBack: () => void }) {
  const { t } = useI18n();
  const [d, setD] = useState<{ puzzle: PublicPuzzle; solution?: Solution } | null>(null), [n, setN] = useState(0), [err, setErr] = useState(false);
  useEffect(() => { call<{ puzzle: PublicPuzzle; solution?: Solution }>("puzzles/" + id).then(setD).catch(() => setErr(true)); }, [id]);
  if (!d) return <div style={{ padding: 40 }}><p>{err ? t("cx.error") : t("cx.loadingShort")}</p><button className="cm-btn cx-alt" onClick={onBack}>{t("cx.back")}</button></div>;
  const g = new ChessGame(d.puzzle.fen), moves = d.solution?.moves ?? [];
  for (const m of moves.slice(0, n)) g.safeMove({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });
  const last = n ? moves[n - 1] : d.puzzle.setup.from + d.puzzle.setup.to;
  return (
    <div className="game-layout">
      <section><PlayBoard fen={g.fen()} disabled onMove={() => {}} flipped={d.puzzle.fen.split(" ")[1] === "b"} marks={[last.slice(0, 2), last.slice(2, 4)]} />
        <div style={{ display: "flex", gap: 8, marginTop: 12 }} dir="ltr"><button className="cm-btn cx-alt" aria-label={t("cx.lib.prev")} disabled={!n} onClick={() => setN(n - 1)}>‹</button><button className="cm-btn cx-alt" aria-label={t("cx.lib.nextMove")} disabled={n >= moves.length} onClick={() => setN(n + 1)}>›</button></div></section>
      <aside className="cm-panel cx-side"><button className="cm-btn cx-alt" onClick={onBack}>{t("cx.back")}</button>
        <div>{t("cx.rating")}: <b>{d.puzzle.rating}</b></div>{d.solution && <Explanation data={d.solution} onStep={setN} active={n} />}</aside>
    </div>
  );
}
