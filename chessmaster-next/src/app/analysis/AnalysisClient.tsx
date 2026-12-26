"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ChessGame } from "@/features/chess/lib/chessCompat";
import { useT } from "@/i18n/I18nProvider";
import { PlayBoard } from "@/features/corpus/client/PlayBoard";
import { analyse, type Analysis } from "@/features/corpus/client/engine";
import { asCp, call, formatScore, query, type EvalResult, type Line } from "@/features/corpus/client/api";

const START = new ChessGame().fen();
const valid = (fen: string) => { try { return new ChessGame(fen.trim()).fen(); } catch { return null; } };

function Lines({ lines, white, onPlay }: { lines: Line[]; white: boolean; onPlay: (uci: string) => void }) {
  const t = useT();
  const gap = (l: Line) => Math.abs(asCp(lines[0]) - asCp(l));
  const lead = lines.length > 1 ? (asCp(lines[0]) - asCp(lines[1])) * (white ? 1 : -1) : 0;
  return (
    <>
      <ol style={{ margin: 0, padding: 0, listStyle: "none" }}>
        {lines.map((l, i) => (
          <li key={l.uci + i}><button className="cx-step" onClick={() => onPlay(l.uci)}>
            <b dir="ltr">{formatScore(l)}</b><span><span dir="ltr">{l.san.join(" ")}</span>{i > 0 && gap(l) > 0 && gap(l) < 5000 && <span className="cx-muted"> · {t("cx.an.behind", { x: (gap(l) / 100).toFixed(2) })}</span>}</span>
          </button></li>
        ))}
      </ol>
      {lead >= 150 && <p style={{ margin: 0, fontSize: 13, color: "var(--gold)" }}>{lead > 5000 ? t("cx.an.onlyBig") : t("cx.an.only", { x: (lead / 100).toFixed(2) })}</p>}
    </>
  );
}

export function AnalysisClient() {
  const t = useT(), sp = useSearchParams();
  const [stack, setStack] = useState<{ fen: string; move?: string }[]>(() => [{ fen: valid(sp.get("fen") ?? "") ?? START }]);
  const { fen, move } = stack[stack.length - 1];
  const [input, setInput] = useState(""), [bad, setBad] = useState(false), [flip, setFlip] = useState(() => stack[0].fen.split(" ")[1] === "b");
  const [stored, setStored] = useState<EvalResult | null>(null), [failed, setFailed] = useState(false);
  const [fresh, setFresh] = useState<Analysis | null>(null), [state, setState] = useState<"idle" | "run" | "error">("idle");
  const [pin, setPin] = useState<{ cp: number; label: string } | null>(null);
  const job = useRef<AbortController | null>(null);
  const over = useMemo(() => new ChessGame(fen).isGameOver(), [fen]), white = fen.split(" ")[1] === "w";

  const calculate = useCallback(() => {
    job.current?.abort(); const c = new AbortController(); job.current = c;
    setState("run"); setFresh(null);
    analyse(fen, (a) => { if (!c.signal.aborted) setFresh(a); }, c.signal).then((a) => { if (c.signal.aborted) return; if (a) setFresh(a); setState("idle"); }).catch(() => { if (!c.signal.aborted) setState("error"); });
  }, [fen]);
  // Stored evaluation first; Stockfish starts by itself only when nothing is stored.
  useEffect(() => {
    let live = true; setStored(null); setFailed(false); setFresh(null); setState("idle");
    if (over) return;
    call<EvalResult>("eval" + query({ fen })).then((r) => { if (!live) return; setStored(r); if (!r.stored) calculate(); }).catch(() => { if (live) { setFailed(true); calculate(); } });
    return () => { live = false; job.current?.abort(); };
  }, [fen, over, calculate]);

  const onMove = useCallback((uci: string) => setStack((s) => { const g = new ChessGame(s[s.length - 1].fen); return g.safeMove({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }) ? [...s, { fen: g.fen(), move: uci }] : s; }), []);
  const load = (e: React.FormEvent) => { e.preventDefault(); const f = valid(input); setBad(!f); if (f) { setStack([{ fen: f }]); setInput(""); } };
  const top = stored?.stored?.lines[0] ?? fresh?.lines[0], others = (stored?.moves ?? []).filter((m) => !stored?.stored?.lines.some((l) => l.uci === m.uci)).sort((a, b) => (asCp(b) - asCp(a)) * (white ? 1 : -1)).slice(0, 6);
  const marks = useMemo(() => (move ? [move.slice(0, 2), move.slice(2, 4)] : undefined), [move]);

  return (
    <main className="game-layout">
      <section>
        <h1 className="cx-h2" style={{ marginBottom: 12 }}>{t("cx.an.title")}</h1>
        <PlayBoard fen={fen} onMove={onMove} disabled={over} flipped={flip} marks={marks} />
        <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
          <button className="cm-btn cx-alt" disabled={stack.length < 2} onClick={() => setStack((s) => s.slice(0, -1))}>{t("cx.an.undo")}</button>
          <button className="cm-btn cx-alt" onClick={() => setStack([{ fen: START }])}>{t("cx.an.reset")}</button>
          <button className="cm-btn cx-alt" onClick={() => setFlip((x) => !x)}>{t("cx.an.flip")}</button>
        </div>
        <form onSubmit={load} style={{ display: "flex", gap: 8, marginTop: 12, maxWidth: 480 }}>
          <input className="cm-input" dir="ltr" value={input} onChange={(e) => setInput(e.target.value)} placeholder={fen} aria-label={t("cx.an.fen")} aria-invalid={bad} maxLength={100} />
          <button className="cm-btn">{t("cx.an.load")}</button>
        </form>
        {bad && <p className="cx-bad" role="alert">{t("cx.an.badFen")}</p>}
      </section>
      <aside className="cm-panel cx-side" aria-live="polite">
        {over ? <b>{t("cx.an.over")}</b> : <>
          <div className="cx-muted">{t("cx.an.pov")}</div>
          <section style={{ display: "grid", gap: 6 }}>
            <h2 className="cx-h3">{t("cx.an.stored")}</h2>
            {stored?.stored ? <><div className="cx-muted">{t("cx.an.storedInfo", { d: stored.stored.depth })}</div><Lines lines={stored.stored.lines} white={white} onPlay={onMove} /></>
              : <div className="cx-muted">{failed ? t("cx.error") : stored ? t("cx.an.noStored") : t("cx.loadingShort")}</div>}
            {others.length > 0 && <><div className="cx-muted">{t("cx.an.children")}</div><div className="cx-moves" dir="ltr">{others.map((m) => <button key={m.uci} onClick={() => onMove(m.uci)}>{m.san} <b>{formatScore(m)}</b></button>)}</div></>}
          </section>
          <section style={{ display: "grid", gap: 6 }}>
            <h2 className="cx-h3">{t("cx.an.fresh")}</h2>
            {fresh && <><div className="cx-muted">{t("cx.an.freshInfo", { d: fresh.depth })}</div><Lines lines={fresh.lines} white={white} onPlay={onMove} /></>}
            {state === "error" && <div className="cx-bad">{t("cx.an.noEngine")}</div>}
            {state === "run" ? !fresh && <div className="cx-muted">{t("cx.an.thinking")}</div> : <button className="cm-btn cx-alt" onClick={calculate}>{t("cx.an.run")}</button>}
          </section>
          <section style={{ display: "grid", gap: 6 }}>
            <h2 className="cx-h3">{t("cx.an.compare")}</h2>
            {pin && top && <div style={{ fontSize: 14 }}>{t("cx.an.pinned", { a: pin.label, b: formatScore(top), d: ((asCp(top) - pin.cp) / 100).toFixed(2) })}</div>}
            <button className="cm-btn cx-alt" disabled={!top} onClick={() => top && setPin({ cp: asCp(top), label: formatScore(top) })}>{t("cx.an.pin")}</button>
          </section>
        </>}
      </aside>
    </main>
  );
}
