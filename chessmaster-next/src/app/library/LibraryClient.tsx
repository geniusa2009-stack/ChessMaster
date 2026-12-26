"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChessGame } from "@/features/chess/lib/chessCompat";
import { useT } from "@/i18n/I18nProvider";
import { PlayBoard } from "@/features/corpus/client/PlayBoard";
import { call, query } from "@/features/corpus/client/api";

interface Tree { locked: boolean; restricted?: boolean; name: { eco: string; name: string } | null; moves: { uci: string; san: string; lines: number; eco: string; name: string }[] }
interface OpeningRow { id: number; eco: string; name: string; uci: string; san: string; ply: number }
interface GameRow { id: number; white: string; black: string; event: string | null; date: string | null; result: string; eco: string | null; white_elo: number | null; black_elo: number | null; ply: number }
interface Game extends Omit<GameRow, "ply"> { site: string | null; moves: { uci: string; san: string; fen: string }[] }
const START = new ChessGame().fen();
const MODES = ["tree", "openings", "games"] as const;

export function LibraryClient() {
  const t = useT();
  const [mode, setMode] = useState<(typeof MODES)[number]>("tree");
  const [line, setLine] = useState<string[]>([]);           // current move sequence on the board
  const [tree, setTree] = useState<Tree | null>(null), [err, setErr] = useState(false);
  const [drill, setDrill] = useState<OpeningRow | null>(null), [note, setNote] = useState("");
  const [game, setGame] = useState<{ g: Game; n: number } | null>(null);
  const key = line.join(" ");
  useEffect(() => { let live = true; setErr(false); call<Tree>("library/tree" + query({ moves: key })).then((r) => { if (live) setTree(r); }).catch(() => { if (live) setErr(true); }); return () => { live = false; }; }, [key]);
  const fen = useMemo(() => { if (game) return game.n ? game.g.moves[game.n - 1].fen : START; const g = new ChessGame(); for (const m of line) g.safeMove({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }); return g.fen(); }, [line, game]);
  const last = game ? game.g.moves[game.n - 1]?.uci : line[line.length - 1];

  const onMove = useCallback((uci: string) => {
    if (drill) {
      const all = drill.uci.split(" ");
      if (uci !== all[line.length]) { setNote(t("cx.lib.wrong")); return; }
      const next = [...line, uci], reply = all[next.length];
      setNote(next.length >= all.length ? t("cx.lib.lineDone") : t("cx.lib.practiceOn", { x: drill.name }));
      setLine(next);
      if (reply) setTimeout(() => { setLine((x) => (x.length === next.length ? [...x, reply] : x)); if (next.length + 1 >= all.length) setNote(t("cx.lib.lineDone")); }, 350);
      return;
    }
    setLine((x) => [...x, uci]);
  }, [drill, line, t]);
  const show = (o: OpeningRow) => { setGame(null); setDrill(null); setNote(""); setLine(o.uci.split(" ")); };
  const practise = (o: OpeningRow) => { setGame(null); setDrill(o); setLine([]); setNote(t("cx.lib.practiceOn", { x: o.name })); };
  const openGame = async (id: number) => { try { const r = await call<{ game?: Game }>("library/games/" + id); if (r.game) { setDrill(null); setNote(""); setGame({ g: r.game, n: 0 }); } } catch { setErr(true); } };
  const step = (n: number) => (game ? setGame({ ...game, n: Math.max(0, Math.min(game.g.moves.length, n)) }) : setLine((x) => x.slice(0, Math.max(0, n))));

  if (tree?.locked) return (
    <main style={{ maxWidth: 640, margin: "0 auto", padding: "48px 20px", display: "grid", gap: 16 }}>
      <h1 className="cx-h2" style={{ fontSize: 24 }}>{t("cx.lib.title")}</h1><p style={{ margin: 0 }}>{t("cx.lib.locked")}</p>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}><Link className="cm-btn" href="/openings">{t("openings.title")}</Link><Link className="cm-btn cx-alt" href="/analysis">{t("nav.analysis")}</Link></div>
    </main>
  );
  if (!tree) return <main style={{ padding: 40 }}>{err ? <><p className="cx-bad">{t("cx.error")}</p><button className="cm-btn" onClick={() => setLine([])}>{t("common.retry")}</button></> : t("cx.loadingShort")}</main>;
  const at = game ? game.n : line.length;
  return (
    <main className="game-layout">
      <section>
        <h1 className="cx-h2">{t("cx.lib.title")}</h1>
        {tree.restricted && <p style={{ color: "var(--gold)", fontSize: 13 }}>{t("cx.lib.restricted")}</p>}
        <div style={{ marginTop: 12 }}><PlayBoard fen={fen} onMove={onMove} disabled={!!game} marks={last ? [last.slice(0, 2), last.slice(2, 4)] : undefined} /></div>
        <p role="status" aria-live="polite" style={{ minHeight: 24 }}>{note || (game ? t("cx.lib.moveNo", { a: game.n, b: game.g.moves.length }) : tree.name ? `${tree.name.eco} · ${tree.name.name}` : "")}</p>
        <div style={{ display: "flex", gap: 8 }} dir="ltr">
          <button className="cm-btn cx-alt" aria-label={t("cx.lib.first")} disabled={!at} onClick={() => step(0)}>«</button>
          <button className="cm-btn cx-alt" aria-label={t("cx.lib.prev")} disabled={!at || !!drill} onClick={() => step(at - 1)}>‹</button>
          {game && <><button className="cm-btn cx-alt" aria-label={t("cx.lib.nextMove")} disabled={at >= game.g.moves.length} onClick={() => step(at + 1)}>›</button><button className="cm-btn cx-alt" aria-label={t("cx.lib.last")} disabled={at >= game.g.moves.length} onClick={() => step(game.g.moves.length)}>»</button></>}
          <Link className="cm-btn cx-alt" href={"/analysis?fen=" + encodeURIComponent(fen)}>{t("cx.analyse")}</Link>
        </div>
        {game && <div style={{ marginTop: 14 }}><b>{game.g.white} – {game.g.black} <span dir="ltr">{game.g.result}</span></b><div className="cx-muted">{[game.g.event, game.g.date, game.g.eco].filter(Boolean).join(" · ")}</div>
          <div className="cx-moves" dir="ltr">{game.g.moves.map((m, i) => <button key={i} aria-current={game.n === i + 1} onClick={() => step(i + 1)}>{i % 2 ? "" : i / 2 + 1 + ". "}{m.san}</button>)}</div></div>}
      </section>
      <aside className="cm-panel cx-side">
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{MODES.map((m) => <button key={m} className={"cm-btn" + (mode === m ? "" : " cx-alt")} style={{ padding: "8px 12px" }} aria-pressed={mode === m} onClick={() => setMode(m)}>{t(`cx.lib.${m}`)}</button>)}</div>
        {err && <p className="cx-bad">{t("cx.error")}</p>}
        {mode === "tree" && (tree.moves.length ? <div>{tree.moves.map((m) => <button key={m.uci} className="cx-step" onClick={() => { setGame(null); setDrill(null); setNote(""); setLine([...(game ? game.g.moves.slice(0, game.n).map((x) => x.uci) : line), m.uci]); }}><b dir="ltr">{m.san}</b><span>{m.name} <span className="cx-muted">{t("cx.lib.lines", { n: m.lines })}</span></span></button>)}</div> : <p className="cx-muted">{t("cx.lib.noMoves")}</p>)}
        {mode === "openings" && <Search<OpeningRow> path="library/openings" field="openings" label={t("cx.lib.name")} row={(o) => <div key={o.id} className="cx-row"><button className="cx-step" style={{ flex: 1 }} onClick={() => show(o)}><b>{o.eco}</b><span>{o.name}</span></button><button className="cm-btn cx-alt" onClick={() => practise(o)}>{t("cx.lib.practice")}</button></div>} />}
        {mode === "games" && <Search<GameRow> path="library/games" field="games" label={t("cx.lib.player")} fen={fen} row={(g) => <div key={g.id} className="cx-row"><button className="cx-step" onClick={() => openGame(g.id)}><b dir="ltr">{g.result}</b><span>{g.white} – {g.black}<br /><span className="cx-muted">{[g.event, g.date, g.eco].filter(Boolean).join(" · ")}</span></span></button></div>} />}
      </aside>
    </main>
  );
}
function Search<R>({ path, field, label, fen, row }: { path: string; field: string; label: string; fen?: string; row: (r: R) => React.ReactNode }) {
  const t = useT();
  const [q, setQ] = useState(""), [eco, setEco] = useState(""), [byPos, setByPos] = useState(false);
  const [rows, setRows] = useState<R[]>([]), [next, setNext] = useState<number | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState(false);
  const board = byPos ? fen : undefined;
  const run = useCallback(async (after?: number) => {
    setBusy(true); setErr(false);
    try { const r = await call<Record<string, unknown>>(path + query({ q: q.trim(), eco: /^[a-e]\d{0,2}$/i.test(eco) ? eco : undefined, fen: board, after })); setRows((x) => (after ? [...x, ...(r[field] as R[])] : (r[field] as R[]))); setNext(r.next as number | null); } catch { setErr(true); } finally { setBusy(false); }
  }, [path, field, q, eco, board]);
  useEffect(() => { const h = setTimeout(() => void run(), 300); return () => clearTimeout(h); }, [run]);
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <input className="cm-input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={label} aria-label={label} maxLength={60} />
      <input className="cm-input" dir="ltr" value={eco} onChange={(e) => setEco(e.target.value)} placeholder={t("cx.lib.eco")} aria-label={t("cx.lib.eco")} maxLength={3} />
      {fen && <label style={{ fontSize: 14, display: "flex", gap: 8 }}><input type="checkbox" checked={byPos} onChange={(e) => setByPos(e.target.checked)} />{t("cx.lib.byPosition")}</label>}
      {err ? <p className="cx-bad">{t("cx.error")}</p> : !rows.length ? <p className="cx-muted">{t(busy ? "cx.loadingShort" : "cx.lib.noResults")}</p> : <div style={{ maxHeight: 420, overflowY: "auto" }}>{rows.map(row)}{next && <button className="cm-btn cx-alt" disabled={busy} onClick={() => run(next)}>{t("cx.h.more")}</button>}</div>}
    </div>
  );
}
