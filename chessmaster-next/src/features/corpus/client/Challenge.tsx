"use client";
import { useCallback, useEffect, useState } from "react";
import { useT } from "@/i18n/I18nProvider";
import { call, type History, type Run, type RunKind } from "./api";
import { Trainer } from "./Trainer";

const KINDS: RunKind[] = ["timed3", "timed5", "streak"];
export function Challenge({ onSettled }: { onSettled: () => void }) {
  const t = useT();
  const [run, setRun] = useState<Run | null>(null), [skew, setSkew] = useState(0), [now, setNow] = useState(() => Date.now());
  const [best, setBest] = useState<Partial<Record<RunKind, number>>>({}), [err, setErr] = useState(false), [busy, setBusy] = useState(false);
  const refresh = useCallback(() => { call<History>("puzzles/history").then((h) => setBest(h.stats.best_runs)).catch(() => {}); }, []);
  useEffect(refresh, [refresh]);
  const start = async (kind: RunKind) => { setBusy(true); setErr(false); try { const r = await call<{ run: Run; now: string }>("runs", { kind }); setSkew(Date.parse(r.now) - Date.now()); setNow(Date.now()); setRun(r.run); } catch { setErr(true); } finally { setBusy(false); } };
  const live = !!run && !run.finished && !!run.ends_at;
  useEffect(() => { if (!live) return; const h = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(h); }, [live]);
  const left = run?.ends_at ? Math.max(0, Date.parse(run.ends_at) - now - skew) : null, over = !!run && (run.finished || left === 0);
  const onRun = useCallback((r: Run) => setRun(r), []);
  useEffect(() => { if (over) { refresh(); onSettled(); } }, [over, refresh, onSettled]);

  if (!run || over) return (
    <div style={{ maxWidth: 980, margin: "0 auto", padding: 20, display: "grid", gap: 16 }}>
      {run && <div className="cm-panel" style={{ padding: 20 }} role="status"><b>{t("cx.run.over")}</b><div style={{ fontSize: 34, fontWeight: 900, color: "var(--green-glow)" }}>{run.score}</div><div className="cx-muted">{t(`cx.run.${run.kind}`)}</div></div>}
      {err && <p className="cx-bad" role="alert">{t("cx.error")}</p>}
      <div className="cx-cards">
        {KINDS.map((k) => (
          <div key={k} className="cm-panel" style={{ padding: 18, display: "grid", gap: 10, alignContent: "start" }}>
            <h2 className="cx-h2">{t(`cx.run.${k}`)}</h2>
            <p className="cx-muted" style={{ margin: 0 }}>{t(k === "streak" ? "cx.run.streakInfo" : "cx.run.timedInfo")}</p>
            {best[k] !== undefined && <div>{t("cx.run.best", { n: best[k]! })}</div>}
            <button className="cm-btn" disabled={busy} onClick={() => start(k)}>{run?.kind === k ? t("cx.run.again") : t("cx.run.start")}</button>
          </div>
        ))}
      </div>
    </div>
  );
  const s = left === null ? null : Math.ceil(left / 1000);
  return (
    <RunTrainer run={run} onRun={onRun}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, fontSize: 18 }}>
        <span>{t("cx.run.score")}: <b>{run.score}</b></span>
        {s !== null ? <b dir="ltr" aria-label={t("cx.time")} style={{ fontVariantNumeric: "tabular-nums", color: s <= 15 ? "#e57373" : undefined }}>{Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}</b> : null}
      </div>
      {run.kind !== "streak" && <div className="cx-muted">{t("cx.run.strikes")}: {run.strikes} / 3</div>}
    </RunTrainer>
  );
}
function RunTrainer({ run, onRun, children }: { run: Run; onRun: (r: Run) => void; children: React.ReactNode }) {
  return <Trainer key={run.id} q={{ mode: run.kind, runId: run.id }} onRun={onRun}>{children}</Trainer>;
}
