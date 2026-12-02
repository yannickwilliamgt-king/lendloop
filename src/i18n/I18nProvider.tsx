"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { LOCALES } from "../../convex/constants";
import en, { type Dict } from "./en";
import fr from "./fr";
import es from "./es";

export type Locale = (typeof LOCALES)[number];
export { LOCALES };

const DICTS: Record<Locale, Dict> = { en, fr, es };
/** BCP 47 tags used for dates and relative times. */
export const INTL_TAG: Record<Locale, string> = { en: "en-US", fr: "fr-FR", es: "es-ES" };
const STORAGE_KEY = "lendloop.locale";

const isLocale = (v: unknown): v is Locale => typeof v === "string" && (LOCALES as readonly string[]).includes(v);

/** Saved choice first, then the browser's preferred languages, then English. */
function detectLocale(): Locale {
  const saved = window.localStorage.getItem(STORAGE_KEY);
  if (isLocale(saved)) return saved;
  for (const lang of navigator.languages ?? [navigator.language]) {
    const base = lang.slice(0, 2).toLowerCase();
    if (isLocale(base)) return base;
  }
  return "en";
}

type Ctx = { locale: Locale; t: Dict; setLocale: (l: Locale) => void; tag: string };
const I18nContext = createContext<Ctx | null>(null);

// The locale is an external store (localStorage + browser languages), read with
// useSyncExternalStore: the server snapshot is English, the client switches on hydration.
const CHANGE_EVENT = "lendloop:locale";
function subscribe(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange); // other tabs
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const locale = useSyncExternalStore<Locale>(subscribe, detectLocale, () => "en");

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = useCallback((l: Locale) => {
    window.localStorage.setItem(STORAGE_KEY, l);
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);

  const value = useMemo(() => ({ locale, t: DICTS[locale], setLocale, tag: INTL_TAG[locale] }), [locale, setLocale]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): Ctx {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used inside <I18nProvider>");
  return ctx;
}

// ------------------------------------------------------------------ formatting helpers

export function formatDay(day: string, tag: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString(tag, { month: "short", day: "numeric", timeZone: "UTC" });
}

export function timeAgo(ms: number, tag: string, now = Date.now()): string {
  const rtf = new Intl.RelativeTimeFormat(tag, { numeric: "auto" });
  const s = Math.round((ms - now) / 1000);
  if (Math.abs(s) < 60) return rtf.format(0, "second");
  const m = Math.round(s / 60);
  if (Math.abs(m) < 60) return rtf.format(m, "minute");
  const h = Math.round(m / 60);
  if (Math.abs(h) < 24) return rtf.format(h, "hour");
  return rtf.format(Math.round(h / 24), "day");
}

/**
 * Turns an error thrown by a Convex function into a message in the user's language.
 * The server sends { code, key, params, message }: we translate by `key` and fall back
 * to the English `message`, then to a generic text.
 */
export function errorMessage(e: unknown, t: Dict): string {
  const data = (e as { data?: { key?: string; params?: Record<string, unknown>; message?: string } })?.data;
  const entry = data?.key ? (t.errors as Record<string, unknown>)[data.key] : undefined;
  if (typeof entry === "string") return entry;
  if (typeof entry === "function") {
    const params = { ...(data?.params ?? {}) };
    if (typeof params.field === "string") params.field = (t.fields as Record<string, string>)[params.field] ?? params.field;
    return (entry as (p: unknown) => string)(params);
  }
  return data?.message ?? t.common.genericError;
}
