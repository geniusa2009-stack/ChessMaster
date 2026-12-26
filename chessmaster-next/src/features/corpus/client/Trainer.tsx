"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ChessGame } from "@/features/chess/lib/chessCompat";
import { sfxCapture, sfxCheck, sfxMove, sfxWin } from "@/features/chess/lib/sounds";
import { useI18n } from "@/i18n/I18nProvider";
import { ApiError, call, type AttemptResult, type NextQuery, type NextResult, type PublicPuzzle, type Run, type Solution } from "./api";
import { Explanation } from "./Explanation";
import { PlayBoard } from "./PlayBoard";

function play(g: ChessGame, uci: string) {
  const m = g.safeMove({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  if (m) { if (g.isCheck()) sfxCheck(); else if (m.captured) sfxCapture(); else sfxMove(); }
  return m;
}
const squares = (uci: string) => [uci.slice(0, 2), uci.slice(2, 4)];
export interface Totals { rating?: number; streak?: number; best?: number }

export function Trainer({ q, children, onSettled, onRun, onEmpty }: { q: NextQuery; children?: React.ReactNode; onSettled?: (t: Totals) => void; onRun?: (r: Run) => void; onEmpty?: (r: NextResult) => void }) {
  const { t } = useI18n();
  const [p, setP] = useState<PublicPuzzle | null>(null);
  const [fen, setFen] = useState("");
  const [marks, setMarks] = useState<string[]>([]);
  const [busy, setBusy] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [empty, setEmpty] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState<{ tone: "good" | "bad" | ""; text: string }>({ tone: "", text: "" });
  const [done, setDone] = useState<{ sol: Solution; result?: AttemptResult } | null>(null);
  const [step, setStep] = useState(0);
  const played = useRef<string[]>([]), seq = useRef(0), retryMove = useRef<string | null>(null);
  const key = JSON.stringify(q);

  const load = useCallback(async () => {
    const id = ++seq.current;
    setBusy(true); setErr(null); setEmpty(null); setDone(null); setNote({ tone: "", text: "" }); played.current = []; retryMove.current = null;
    try {
      const r = await call<NextResult>("puzzles/next", JSON.parse(key));
      if (id !== seq.current) return;
      if (r.run) onRun?.(r.run);
      setReason(r.reason);
      if (!r.puzzle) { setP(null); setEmpty(r.reason); onEmpty?.(r); return; }
      setP(r.puzzle); setFen(r.puzzle.fen); setMarks([r.puzzle.setup.from, r.puzzle.setup.to]);
      if (r.solution) { setDone({ sol: r.solution }); setStep(0); }
    } catch (e) {
      if (id !== seq.current) return;
      setP(null); if (e instanceof ApiError && e.status === 404) setEmpty("none"); else setErr(e instanceof ApiError && e.status === 401 ? t("common.signInRequired") : t("cx.error"));
    } finally { if (id === seq.current) setBusy(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => { void load(); }, [load]);

  const finish = useCallback((r: AttemptResult, text: string) => {
    if (r.solution) setDone({ sol: r.solution, result: r });
    setNote({ tone: r.status === "solved" ? "good" : "bad", text });
    if (r.puzzleRating !== undefined) onSettled?.({ rating: r.puzzleRating, streak: r.streak, best: r.bestStreak });
  }, [onSettled]);

  const onMove = useCallback(async (uci: string) => {
    if (!p || done || busy) return;
    const g = new ChessGame(fen), id = seq.current, m = play(g, uci);
    if (!m) return;
    const before = { fen, marks };
    setFen(g.fen()); setMarks(squares(uci)); setBusy(true); setErr(null);
    const moves = [...played.current, uci];
    try {
      const r = await call<AttemptResult>("puzzles/attempt", { ref: p.ref, playerMoves: moves });
      if (id !== seq.current) return;
      if (r.status === "progress" && r.reply) {
        played.current = moves; setNote({ tone: "good", text: t("cx.good") });
        await new Promise((ok) => setTimeout(ok, 280));
        if (id !== seq.current) return;
        play(g, r.reply); setFen(g.fen()); setMarks(squares(r.reply));
      } else if (r.status === "solved") {
        sfxWin(); setStep(moves.length * 2 - 1); finish(r, r.alternative ? t("cx.solvedAlt") : t("cx.solved"));
      } else { setStep(played.current.length * 2); setFen(before.fen); setMarks(squares(uci)); finish(r, t("cx.failed") + " " + t("cx.yourMove", { san: m.san })); }
    } catch { if (id === seq.current) { setFen(before.fen); setMarks(before.marks); setErr(t("cx.error")); } } // the move was not judged: put it back so it can be replayed
    finally { if (id === seq.current) setBusy(false); }
  }, [busy, done, fen, finish, marks, p, t]);

  const act = useCallback(async (f: () => Promise<void>) => { setBusy(true); setErr(null); try { await f(); } catch { setErr(t("cx.error")); } finally { setBusy(false); } }, [t]);
  const hint = () => act(async () => { const h = await call<{ from: string }>("puzzles/hint", { ref: p!.ref, playerMoves: played.current }); setMarks([h.from]); setNote({ tone: "", text: t("cx.hintUsed") }); });
  const reveal = () => act(async () => { const r = await call<AttemptResult>("puzzles/reveal", { ref: p!.ref }); setStep(0); finish(r, t("cx.revealed")); });

  const line = useMemo(() => { if (!p || !done) return []; const g = new ChessGame(p.fen); return [p.fen, ...done.sol.moves.map((m) => { g.safeMove({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }); return g.fen(); })]; }, [done, p]);
  const go = (n: number) => { if (!p || !done || !line[n]) return; setStep(n); setFen(line[n]); setMarks(n ? squares(done.sol.moves[n - 1]) : [p.setup.from, p.setup.to]); };

  const black = p ? p.fen.split(" ")[1] === "b" : false, challenge = q.mode === "timed3" || q.mode === "timed5" || q.mode === "streak";
  if (!p) return (
    <div className="game-layout"><section style={{ minHeight: 220, display: "grid", placeContent: "center", gap: 12, textAlign: "center" }} aria-live="polite">
      {busy ? <p>{t("cx.loading")}</p> : err ? <><p className="cx-bad">{err}</p><button className="cm-btn" onClick={load}>{t("common.retry")}</button></>
        : <p style={{ maxWidth: 420 }}>{empty === "nothing_due" ? t("cx.reviewNone") : empty === "run_finished" ? t("cx.run.over") : t("cx.none")}</p>}
    </section><aside className="cm-panel cx-side">{children}</aside></div>
  );
  return (
    <div className="game-layout">
      <section aria-busy={busy}>
        <PlayBoard fen={fen} onMove={onMove} disabled={busy || !!done} flipped={black} marks={marks} />
        <p role="status" aria-live="polite" className={note.tone === "good" ? "cx-good" : note.tone === "bad" ? "cx-bad" : ""} style={{ minHeight: 24, margin: "12px 0 0" }}>
          {note.text || `${t(black ? "cx.toMove.b" : "cx.toMove.w")}. ${t("cx.find")}`}
        </p>
        {err && <p className="cx-bad" role="alert">{err}</p>}
        {done && (
          <div style={{ display: "flex", gap: 8 }} dir="ltr">
            <button className="cm-btn cx-alt" aria-label={t("cx.lib.prev")} disabled={step === 0} onClick={() => go(step - 1)}>‹</button>
            <button className="cm-btn cx-alt" aria-label={t("cx.lib.nextMove")} disabled={step >= line.length - 1} onClick={() => go(step + 1)}>›</button>
          </div>
        )}
      </section>
      <aside className="cm-panel cx-side">
        {children}
        <div style={{ fontSize: 14, display: "grid", gap: 4 }}>
          <div>{t("cx.rating")}: <b>{p.rating}</b> {done?.result?.ratingDelta ? <b className={done.result.ratingDelta > 0 ? "cx-good" : "cx-bad"} dir="ltr">({done.result.ratingDelta > 0 ? "+" : ""}{done.result.ratingDelta})</b> : null}{done?.result?.xpAwarded ? <span className="cx-good"> · <span dir="ltr">+{done.result.xpAwarded} XP</span></span> : null}</div>
          <div className="cx-muted">{t("cx.lastMove", { san: p.setup.san })}</div>
          {!challenge && reason && <div className="cx-muted">{t(("cx.reason." + reason) as "cx.reason.filter")}</div>}
          {!p.rated && !challenge && <div className="cx-muted">{t("cx.practice")}</div>}
          {done && q.mode === "daily" && <div className="cx-muted">{t("cx.dailyDone")}</div>}
        </div>
        <div style={{ display: "grid", gap: 8 }}>
          {done ? <>
            {q.mode !== "daily" && <button className="cm-btn" onClick={load} disabled={busy}>{t("cx.next")}</button>}
            <Link className="cm-btn cx-alt" href={"/analysis?fen=" + encodeURIComponent(fen)}>{t("cx.analyse")}</Link>
          </> : <>
            {!challenge && <button className="cm-btn cx-alt" onClick={hint} disabled={busy}>{t("cx.hint")}</button>}
            <button className="cm-btn cx-alt" onClick={reveal} disabled={busy}>{t("cx.show")}</button>
          </>}
        </div>
        {done && <Explanation data={done.sol} onStep={go} active={step} />}
      </aside>
    </div>
  );
}
