"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useT } from "@/i18n/I18nProvider";
import { call, type History } from "./api";
import { StatRow } from "./HistoryPanel";

export function StatsCard() {
  const t = useT(), [h, setH] = useState<History | null>(null);
  useEffect(() => { call<History>("puzzles/history").then(setH).catch(() => setH(null)); }, []);
  if (!h) return null;
  return <section className="cm-panel" style={{ padding: 20, display: "grid", gap: 14 }}><div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}><h2 className="cx-h2">{t("nav.puzzles")}</h2><Link href="/puzzles?tab=history">{t("cx.tab.history")}</Link></div>{h.stats.attempts ? <StatRow h={h} /> : <p className="cx-muted" style={{ margin: 0 }}>{t("cx.h.empty")}</p>}</section>;
}
