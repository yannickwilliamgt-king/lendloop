"use client";

import Link from "next/link";
import { Show, SignInButton, UserButton } from "@clerk/nextjs";
import { useI18n } from "@/i18n/I18nProvider";
import { LanguageSwitcher } from "./LanguageSwitcher";

export function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
      <span className="grid size-8 place-items-center rounded-lg bg-brand-600 text-white" aria-hidden>
        ⟳
      </span>
      <span className="text-lg">LendLoop</span>
    </Link>
  );
}

export function Header() {
  const { t } = useI18n();
  return (
    <header className="border-b border-black/5 bg-white/80 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4">
        <Logo />
        <div className="flex items-center gap-3">
          <LanguageSwitcher />
          <Show when="signed-out">
            <SignInButton mode="modal" forceRedirectUrl="/app" signUpForceRedirectUrl="/app">
              <button className="btn hidden bg-brand-600 text-white hover:bg-brand-700 sm:inline-flex">{t.header.signIn}</button>
            </SignInButton>
          </Show>
          <Show when="signed-in">
            <Link href="/app" className="btn text-brand-700 hover:bg-brand-50">
              {t.header.dashboard}
            </Link>
            <UserButton />
          </Show>
        </div>
      </div>
    </header>
  );
}
