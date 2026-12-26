"use client";
import { useEffect, useState } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { call, type Dataset } from "./api";

// Counts come from committed database rows, never from the archive's advertised totals.
export function Coverage() {
  const { t, locale } = useI18n();
  const [ds, setDs] = useState<Dataset[] | null>(null);
  useEffect(() => { call<{ datasets: Dataset[] }>("status").then((r) => setDs(r.datasets)).catch(() => setDs(null)); }, []);
  if (!ds) return null;
  const f = (n: number) => n.toLocaleString(locale), shown = ds.filter((d) => d.accessible > 0);
  return (
    <section className="cm-panel" style={{ padding: 16, fontSize: 14 }} aria-label={t("cx.cov.title")}>
      <h2 className="cx-h2">{t("cx.cov.title")}</h2>
      {!shown.length ? <p className="cx-muted">{t("cx.cov.none")}</p> : <ul style={{ margin: "8px 0 0", padding: 0, listStyle: "none", display: "grid", gap: 6 }}>
        {shown.map((d) => <li key={d.key}><b>{t(d.domain === "puzzles" ? "cx.cov.puzzles" : "cx.cov.evals", { n: f(d.accessible) })}</b> {d.archived !== null && <span className="cx-muted">{t("cx.cov.of", { n: f(d.archived) })}</span>} · <a href={d.sourceUrl} target="_blank" rel="noreferrer">{d.attribution}</a></li>)}
      </ul>}
    </section>
  );
}
