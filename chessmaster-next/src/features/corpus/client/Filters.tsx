"use client";
import { useEffect, useState } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { THEME_GROUPS, type Band } from "@/features/corpus/lib/themes";
import { openingName, themeName } from "@/features/corpus/lib/themeNames";
import { call, query } from "./api";

export interface FilterValue { band?: Band; theme?: string; opening?: string }
export function OpeningSearch({ value, onChange }: { value?: string; onChange: (v?: string) => void }) {
  const { t } = useI18n();
  const [q, setQ] = useState(""); const [items, setItems] = useState<string[]>([]);
  useEffect(() => { let live = true; const h = setTimeout(() => { call<{ openings: string[] }>("openings" + query({ q })).then((r) => { if (live) setItems(r.openings); }).catch(() => {}); }, 250); return () => { live = false; clearTimeout(h); }; }, [q]);
  return (
    <div style={{ display: "grid", gap: 6 }}>
      <input className="cm-input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("cx.op.search")} aria-label={t("cx.op.search")} maxLength={60} />
      <select className="cm-input" aria-label={t("cx.opening")} value={value ?? ""} onChange={(e) => onChange(e.target.value || undefined)}>
        <option value="">{t("cx.any")}</option>
        {value && !items.includes(value) && <option value={value}>{openingName(value)}</option>}
        {items.map((o) => <option key={o} value={o}>{openingName(o)}</option>)}
      </select>
    </div>
  );
}
export function Filters({ value, onChange }: { value: FilterValue; onChange: (v: FilterValue) => void }) {
  const { t, locale } = useI18n();
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <label className="cx-field">{t("cx.level")}
        <select className="cm-input" value={value.band ?? ""} onChange={(e) => onChange({ ...value, band: (e.target.value || undefined) as Band | undefined })}>
          <option value="">{t("cx.level.auto")}</option>
          {(["easy", "medium", "hard", "expert"] as const).map((b) => <option key={b} value={b}>{t(`cx.level.${b}`)}</option>)}
        </select></label>
      <label className="cx-field">{t("cx.theme")}
        <select className="cm-input" value={value.theme ?? ""} onChange={(e) => onChange({ ...value, theme: e.target.value || undefined })}>
          <option value="">{t("cx.any")}</option>
          {THEME_GROUPS.map((g) => <optgroup key={g.key} label={t(`cx.group.${g.key}`)}>{g.themes.map((x) => <option key={g.key + x} value={x}>{themeName(x, locale)}</option>)}</optgroup>)}
        </select></label>
      <div className="cx-field">{t("cx.opening")}<OpeningSearch value={value.opening} onChange={(opening) => onChange({ ...value, opening })} /></div>
    </div>
  );
}
