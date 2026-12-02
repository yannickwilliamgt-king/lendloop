"use client";

import { LOCALES, useI18n, type Locale } from "@/i18n/I18nProvider";

const FLAG: Record<Locale, string> = { en: "EN", fr: "FR", es: "ES" };
const NATIVE: Record<Locale, string> = { en: "English", fr: "Français", es: "Español" };

export function LanguageSwitcher() {
  const { locale, setLocale, t } = useI18n();
  return (
    <label className="flex items-center gap-1 text-sm text-zinc-600">
      <span className="sr-only">{t.meta.languageLabel}</span>
      <span aria-hidden>🌐</span>
      <select
        value={locale}
        onChange={(e) => setLocale(e.target.value as Locale)}
        className="rounded-md border border-black/10 bg-white px-1.5 py-1 text-sm"
        aria-label={t.meta.languageLabel}
      >
        {LOCALES.map((l) => (
          <option key={l} value={l} title={NATIVE[l]}>
            {FLAG[l]} · {NATIVE[l]}
          </option>
        ))}
      </select>
    </label>
  );
}
