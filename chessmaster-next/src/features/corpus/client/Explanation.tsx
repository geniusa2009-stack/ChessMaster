"use client";
import { useI18n } from "@/i18n/I18nProvider";
import { openingName, themeName } from "@/features/corpus/lib/themeNames";
import type { Solution, Step } from "./api";

// Facts computed by replaying the legal line on the server; this component only words them.
export function Explanation({ data, onStep, active }: { data: Solution; onStep: (ply: number) => void; active: number }) {
  const { t, locale } = useI18n();
  const piece = (p: string) => t(("cx.p." + p) as "cx.p.p");
  const facts = (s: Step) => [
    s.captured && t("cx.f.capture", { p: piece(s.captured) }), s.promotion && t("cx.f.promotion", { p: piece(s.promotion) }),
    s.mate ? t("cx.f.mate") : s.check && t("cx.f.check"), s.solver && s.forks.length > 0 && t("cx.f.fork", { p: s.forks.map(piece).join(locale === "ar" ? " و" : ", ") }), !s.solver && s.onlyMove && t("cx.f.only"),
  ].filter(Boolean).join(locale === "ar" ? "، " : ", ");
  const e = data.explanation, g = e.materialGain;
  return (
    <section aria-label={t("cx.explain")} style={{ display: "grid", gap: 10 }}>
      <h3 className="cx-h3">{t("cx.explain")}</h3>
      <p style={{ margin: 0, fontSize: 14 }}>{e.mate ? t("cx.ex.mate") : g > 0 ? t("cx.ex.gain", { n: g }) : g < 0 ? t("cx.ex.loss", { n: -g }) : t("cx.ex.even")}</p>
      <ol style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: 2 }}>
        {e.steps.map((s, i) => (
          <li key={i}>
            <button className="cx-step" aria-current={active === i + 1} onClick={() => onStep(i + 1)}>
              <b dir="ltr" style={{ color: s.solver ? "var(--green-glow)" : "var(--muted)" }}>{s.san}</b><span>{facts(s)}</span>
            </button>
          </li>
        ))}
      </ol>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {data.themes.map((x) => <span key={x} className="cx-tag">{themeName(x, locale)}</span>)}
        {data.openings.slice(0, 1).map((x) => <span key={x} className="cx-tag" dir="ltr">{openingName(x)}</span>)}
      </div>
      <a href={data.sourceUrl} target="_blank" rel="noreferrer" style={{ fontSize: 12 }}>{t("cx.source", { id: data.sourceId })}</a>
    </section>
  );
}
