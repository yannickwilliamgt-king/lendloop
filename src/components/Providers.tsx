"use client";

import { ClerkProvider } from "@clerk/nextjs";
import { enUS, esES, frFR } from "@clerk/localizations";
import type { ReactNode } from "react";
import { I18nProvider, useI18n, type Locale } from "@/i18n/I18nProvider";
import { ConvexClientProvider } from "./ConvexClientProvider";

const CLERK_LOCALIZATION: Record<Locale, typeof enUS> = { en: enUS, fr: frFR, es: esES };

/** Clerk's sign-in / sign-up screens follow the language chosen in LendLoop. */
function LocalizedClerk({ children }: { children: ReactNode }) {
  const { locale } = useI18n();
  return <ClerkProvider localization={CLERK_LOCALIZATION[locale]}>{children}</ClerkProvider>;
}

export function Providers({ children }: { children: ReactNode }) {
  return (
    <I18nProvider>
      <LocalizedClerk>
        <ConvexClientProvider>{children}</ConvexClientProvider>
      </LocalizedClerk>
    </I18nProvider>
  );
}
