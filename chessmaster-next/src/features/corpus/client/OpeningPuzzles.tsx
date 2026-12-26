"use client";
import { useState } from "react";
import Link from "next/link";
import { useT } from "@/i18n/I18nProvider";
import { OpeningSearch } from "./Filters";

export function OpeningPuzzles() {
  const t = useT(), [o, setO] = useState<string | undefined>();
  return (
    <section className="cm-panel" style={{ padding: 16, display: "grid", gap: 10 }}>
      <h2 className="cx-h2">{t("cx.op.title")}</h2><p className="cx-muted" style={{ margin: 0 }}>{t("cx.op.info")}</p>
      <OpeningSearch value={o} onChange={setO} />
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{o && <Link className="cm-btn" href={"/puzzles?tab=training&opening=" + encodeURIComponent(o)}>{t("cx.plan.go")}</Link>}<Link className="cm-btn cx-alt" href="/library">{t("cx.op.explore")}</Link></div>
    </section>
  );
}
