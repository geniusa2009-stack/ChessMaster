"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useT } from "@/i18n/I18nProvider";
import { Challenge } from "@/features/corpus/client/Challenge";
import { Coverage } from "@/features/corpus/client/Coverage";
import { Filters, type FilterValue } from "@/features/corpus/client/Filters";
import { HistoryPanel } from "@/features/corpus/client/HistoryPanel";
import { Trainer, type Totals } from "@/features/corpus/client/Trainer";
import { call, type History } from "@/features/corpus/client/api";
import { isTheme, type Band } from "@/features/corpus/lib/themes";
import { ClassicPuzzles } from "./ClassicPuzzles";

const TABS = ["training", "daily", "review", "challenge", "history", "classic"] as const;
type Tab = (typeof TABS)[number];

export function PuzzlesClient() {
  const t = useT(), router = useRouter(), sp = useSearchParams();
  // Links from the training page use ?id= for the built-in set and ?tab=&theme=&opening= for the corpus.
  const id = Number(sp.get("id")) || undefined, asked = sp.get("tab") as Tab | null;
  const tab: Tab = asked && TABS.includes(asked) ? asked : id ? "classic" : "training";
  const theme = sp.get("theme") ?? undefined, band = sp.get("band");
  const filter: FilterValue = { theme: theme && isTheme(theme) ? theme : undefined, opening: sp.get("opening") ?? undefined, band: band && ["easy", "medium", "hard", "expert"].includes(band) ? (band as Band) : undefined };
  const go = (next: Tab, f: FilterValue = {}) => { const q = new URLSearchParams({ tab: next }); for (const [k, v] of Object.entries(f)) if (v) q.set(k, v); router.replace("/puzzles?" + q, { scroll: false }); };

  const [me, setMe] = useState<Totals & { due?: number }>({});
  const refresh = useCallback(() => { call<History>("puzzles/history").then((h) => setMe({ rating: h.rating, streak: h.streak, best: h.bestStreak, due: h.due })).catch(() => {}); }, []);
  useEffect(refresh, [refresh, tab]);
  const settled = useCallback((x: Totals) => setMe((m) => ({ ...m, ...x })), []);
  const head = me.rating !== undefined && <div style={{ fontSize: 14 }}>{t("cx.puzzleRating")}: <b>{me.rating}</b> · {t("cx.streak")}: <b>{me.streak}</b> <span className="cx-muted">({t("cx.best", { n: me.best ?? 0 })})</span></div>;

  return (
    <main>
      <h1 className="cx-sr">{t("puzzles.title")}</h1>
      <div className="cx-tabs" role="tablist" aria-label={t("puzzles.title")}>
        {TABS.map((x) => <button key={x} role="tab" aria-selected={tab === x} onClick={() => go(x)}>{t(`cx.tab.${x}`)}{x === "review" && me.due ? ` (${me.due})` : ""}</button>)}
      </div>
      {tab === "training" && <Trainer q={{ mode: "training", ...filter }} onSettled={settled}>{head}<Filters value={filter} onChange={(f) => go("training", f)} /></Trainer>}
      {tab === "daily" && <Trainer q={{ mode: "daily" }} onSettled={settled}>{head}</Trainer>}
      {tab === "review" && <Trainer q={{ mode: "review" }} onSettled={(x) => { settled(x); refresh(); }}>{head}{me.due ? <div>{t("cx.reviewDue", { n: me.due })}</div> : null}</Trainer>}
      {tab === "challenge" && <Challenge onSettled={refresh} />}
      {tab === "history" && <HistoryPanel />}
      {tab === "classic" && <ClassicPuzzles initialId={id} />}
      {tab !== "challenge" && tab !== "classic" && <div style={{ maxWidth: 980, margin: "0 auto", padding: "0 20px 24px" }}><Coverage /></div>}
    </main>
  );
}
